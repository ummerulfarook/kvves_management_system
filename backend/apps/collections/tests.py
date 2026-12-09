import datetime
from decimal import Decimal
from django.test import TestCase
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.members.models import Member
from apps.chits.models import ChitGroup, ChitEnrollment, ChitPayment
from apps.loans.models import Loan, LoanRepayment
from apps.collections.models import DailyEntry, OtherIncome, OtherIncomeAuditLog
from apps.imports.exporters import export_period_report

User = get_user_model()


class DailyCollectionEditAndOtherIncomeTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='admin_test',
            password='password123',
            role='admin',
            first_name='Test',
            last_name='Admin',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

        self.today = datetime.date(2026, 12, 9)

        self.member = Member.objects.create(
            member_no='M-001',
            full_name='Ramesh Kumar',
            gender='M',
            phone='9876543210',
            address='Azhikode',
            aadhaar_number='123456789012',
            joining_date=datetime.date(2026, 1, 1),
            status='active',
        )
        self.guarantor = Member.objects.create(
            member_no='M-002',
            full_name='Suresh Nair',
            gender='M',
            phone='9876543211',
            address='Azhikode',
            aadhaar_number='123456789013',
            joining_date=datetime.date(2026, 1, 1),
            status='active',
        )

        # Welfare setup
        self.group = ChitGroup.objects.create(
            group_no='W-01',
            group_name='Test Welfare',
            chit_value=Decimal('10000.00'),
            monthly_instalment=Decimal('1000.00'),
            duration_months=10,
            total_members=10,
            start_date=datetime.date(2026, 1, 1),
            status='active',
        )
        self.enrollment = ChitEnrollment.objects.create(
            member=self.member,
            chit_group=self.group,
            ticket_number='1',
            enrollment_date=datetime.date(2026, 1, 1),
            status='active',
        )

        # Loan setup (₹10,000 over 10 months = ₹1,000 EMI)
        self.loan = Loan.objects.create(
            loan_no='L-001',
            member=self.member,
            loan_type='personal',
            loan_amount=Decimal('10000.00'),
            duration_months=10,
            emi_amount=Decimal('1000.00'),
            disbursement_date=datetime.date(2026, 1, 1),
            guarantor=self.guarantor,
            outstanding_balance=Decimal('10000.00'),
            status='active',
        )
        for i in range(1, 11):
            LoanRepayment.objects.create(
                loan=self.loan,
                instalment_no=i,
                amount_paid=Decimal('0.00'),
                principal_paid=Decimal('0.00'),
                interest_paid=Decimal('0.00'),
                due_date=datetime.date(2026, i, 5),
                outstanding_after=Decimal(str(10000 - i * 1000)),
                is_paid=False,
            )

    def test_welfare_partial_payment_edit_preserves_total(self):
        # 1. Enter first partial welfare payment (400)
        res1 = self.client.post('/api/collections/daily/', {
            'date': self.today.isoformat(),
            'entry_type': 'income',
            'category': 'welfare_payment',
            'member': self.member.id,
            'welfare_group': self.enrollment.id,
            'month_number': 1,
            'amount': '400.00',
            'payment_mode': 'cash',
            'receipt_no': 'WR-1',
        }, format='json')
        self.assertEqual(res1.status_code, 201)

        # 2. Enter second partial welfare payment (600)
        res2 = self.client.post('/api/collections/daily/', {
            'date': self.today.isoformat(),
            'entry_type': 'income',
            'category': 'welfare_payment',
            'member': self.member.id,
            'welfare_group': self.enrollment.id,
            'month_number': 1,
            'amount': '600.00',
            'payment_mode': 'upi',
            'receipt_no': 'WR-2',
        }, format='json')
        self.assertEqual(res2.status_code, 201)
        entry2_id = res2.data['id']

        chit_pmt = ChitPayment.objects.get(enrollment=self.enrollment, month_number=1)
        self.assertEqual(chit_pmt.amount_paid, Decimal('1000.00'))
        self.assertTrue(chit_pmt.is_paid)

        # 3. Edit second payment from 600 -> 500 (total should be 900, NOT 500)
        edit1 = self.client.patch(f'/api/collections/daily/{entry2_id}/', {
            'amount': '500.00',
        }, format='json')
        self.assertEqual(edit1.status_code, 200)
        self.assertEqual(DailyEntry.objects.filter(chit_payment=chit_pmt).count(), 2)

        chit_pmt.refresh_from_db()
        self.assertEqual(chit_pmt.amount_paid, Decimal('900.00'))
        self.assertFalse(chit_pmt.is_paid)

        # 4. Edit second payment from 500 -> 700 (total should be 1100, is_paid=True)
        edit2 = self.client.patch(f'/api/collections/daily/{entry2_id}/', {
            'amount': '700.00',
        }, format='json')
        self.assertEqual(edit2.status_code, 200)

        chit_pmt.refresh_from_db()
        self.assertEqual(chit_pmt.amount_paid, Decimal('1100.00'))
        self.assertTrue(chit_pmt.is_paid)
        self.assertEqual(Decimal(str(self.enrollment.total_paid_amount)), Decimal('1100.00'))

        # Verify report reflects exact total (400 + 700 = 1100)
        rep = self.client.get('/api/reports/period/', {'period': 'daily', 'date': self.today.isoformat()})
        self.assertEqual(rep.status_code, 200)
        self.assertEqual(Decimal(rep.data['welfare_collections']), Decimal('1100.00'))

    def test_loan_partial_and_multi_payment_edit_recalculates_accurately(self):
        # 1. Partial loan EMI payment #1 (400 on instalment 1)
        res1 = self.client.post('/api/collections/daily/', {
            'date': self.today.isoformat(),
            'entry_type': 'income',
            'category': 'loan_emi',
            'member': self.member.id,
            'loan': self.loan.id,
            'month_number': 1,
            'amount': '400.00',
            'payment_mode': 'cash',
            'receipt_no': 'LR-1',
        }, format='json')
        self.assertEqual(res1.status_code, 201)
        entry1_id = res1.data['id']

        # 2. Second partial loan EMI payment #2 (600 on instalment 1) — must create 2nd DailyEntry!
        res2 = self.client.post('/api/collections/daily/', {
            'date': self.today.isoformat(),
            'entry_type': 'income',
            'category': 'loan_emi',
            'member': self.member.id,
            'loan': self.loan.id,
            'month_number': 1,
            'amount': '600.00',
            'payment_mode': 'cash',
            'receipt_no': 'LR-2',
        }, format='json')
        self.assertEqual(res2.status_code, 201)
        self.assertNotEqual(entry1_id, res2.data['id'])
        self.assertEqual(DailyEntry.objects.filter(category='loan_emi', loan_repayment__loan=self.loan).count(), 2)

        self.loan.refresh_from_db()
        r1 = self.loan.repayments.get(instalment_no=1)
        self.assertEqual(r1.amount_paid, Decimal('1000.00'))
        self.assertTrue(r1.is_paid)
        self.assertEqual(self.loan.outstanding_balance, Decimal('9000.00'))

        # 3. Edit entry1 from 400 -> 200 -> total paid on R1 becomes 800 (partial, is_paid=False)
        edit1 = self.client.patch(f'/api/collections/daily/{entry1_id}/', {
            'amount': '200.00',
        }, format='json')
        self.assertEqual(edit1.status_code, 200)

        self.loan.refresh_from_db()
        r1.refresh_from_db()
        self.assertEqual(r1.amount_paid, Decimal('800.00'))
        self.assertFalse(r1.is_paid)
        self.assertEqual(self.loan.outstanding_balance, Decimal('9200.00'))

        # Verify report still shows the 200 + 600 = 800 even though is_paid=False
        rep = self.client.get('/api/reports/period/', {'period': 'daily', 'date': self.today.isoformat()})
        self.assertEqual(rep.status_code, 200)
        self.assertEqual(Decimal(rep.data['loan_repayments']), Decimal('800.00'))
        self.assertEqual(len(rep.data['loan_list']), 2)

        # 4. Edit entry1 from 200 -> 1500 -> overflows cleanly into R2 and R3
        edit2 = self.client.patch(f'/api/collections/daily/{entry1_id}/', {
            'amount': '1500.00',
        }, format='json')
        self.assertEqual(edit2.status_code, 200)

        self.loan.refresh_from_db()
        r1 = self.loan.repayments.get(instalment_no=1)
        r2 = self.loan.repayments.get(instalment_no=2)
        r3 = self.loan.repayments.get(instalment_no=3)
        self.assertEqual(r1.amount_paid, Decimal('1000.00'))
        self.assertTrue(r1.is_paid)
        self.assertEqual(r2.amount_paid, Decimal('1000.00'))
        self.assertTrue(r2.is_paid)
        self.assertEqual(r3.amount_paid, Decimal('100.00'))
        self.assertFalse(r3.is_paid)
        self.assertEqual(self.loan.outstanding_balance, Decimal('7900.00'))

    def test_other_income_create_edit_audit_void_and_reports(self):
        # 1. Invalid amount <= 0 rejected
        bad = self.client.post('/api/collections/other-income/', {
            'date': self.today.isoformat(),
            'payer_type': 'non_member',
            'payer_name': 'Ravi',
            'description': 'Misc',
            'amount': '0',
            'payment_mode': 'cash',
        }, format='json')
        self.assertEqual(bad.status_code, 400)

        # 2. Create Member Other Income
        oi1_res = self.client.post('/api/collections/other-income/', {
            'date': self.today.isoformat(),
            'payer_type': 'member',
            'member': self.member.id,
            'description': 'Old Welfare — W-005 repayment',
            'amount': '1250.00',
            'payment_mode': 'cash',
            'receipt_no': 'OI-101',
            'remarks': 'Legacy passbook settlement',
        }, format='json')
        self.assertEqual(oi1_res.status_code, 201)
        self.assertEqual(oi1_res.data['payer_name'], 'Ramesh Kumar')
        oi1_id = oi1_res.data['id']

        # 3. Create Non-Member Other Income
        oi2_res = self.client.post('/api/collections/other-income/', {
            'date': self.today.isoformat(),
            'payer_type': 'non_member',
            'payer_name': 'Abdul Kareem',
            'description': 'Previous loan settlement',
            'amount': '750.00',
            'payment_mode': 'upi',
            'receipt_no': 'OI-102',
        }, format='json')
        self.assertEqual(oi2_res.status_code, 201)
        oi2_id = oi2_res.data['id']

        # 4. Create 3rd entry to test Void
        oi3_res = self.client.post('/api/collections/other-income/', {
            'date': self.today.isoformat(),
            'payer_type': 'non_member',
            'payer_name': 'Mistaken Payer',
            'description': 'Wrong entry',
            'amount': '500.00',
            'payment_mode': 'cash',
        }, format='json')
        self.assertEqual(oi3_res.status_code, 201)
        oi3_id = oi3_res.data['id']

        # Confirm ChitPayment & LoanRepayment untouched
        self.assertEqual(ChitPayment.objects.count(), 0)
        self.assertEqual(self.loan.repayments.filter(is_paid=True).count(), 0)

        # 5. Permanent delete disallowed
        del_res = self.client.delete(f'/api/collections/other-income/{oi1_id}/')
        self.assertEqual(del_res.status_code, 405)

        # 6. Edit oi1 amount 1250 -> 1500 and verify audit log
        edit_res = self.client.patch(f'/api/collections/other-income/{oi1_id}/', {
            'amount': '1500.00',
            'description': 'Old Welfare — W-005 full repayment',
        }, format='json')
        self.assertEqual(edit_res.status_code, 200)
        logs = OtherIncomeAuditLog.objects.filter(other_income_id=oi1_id, action='edit')
        self.assertEqual(logs.count(), 1)
        self.assertEqual(logs.first().previous_values['amount'], '1250.00')
        self.assertEqual(logs.first().new_values['amount'], '1500.00')

        # 7. Void oi3 with reason (missing reason fails, valid succeeds)
        bad_void = self.client.post(f'/api/collections/other-income/{oi3_id}/void/', {}, format='json')
        self.assertEqual(bad_void.status_code, 400)
        void_res = self.client.post(f'/api/collections/other-income/{oi3_id}/void/', {
            'void_reason': 'Entered twice by mistake',
        }, format='json')
        self.assertEqual(void_res.status_code, 200)
        self.assertTrue(void_res.data['is_voided'])

        # 8. List returns all 3 (voided visible), subtotal excludes voided (1500 + 750 = 2250)
        list_res = self.client.get('/api/collections/other-income/', {'date': self.today.isoformat()})
        self.assertEqual(list_res.status_code, 200)
        self.assertEqual(len(list_res.data['results']), 3)
        self.assertEqual(Decimal(list_res.data['subtotal']), Decimal('2250.00'))

        # 9. DailySummaryView includes Other Income subtotal
        sum_res = self.client.get('/api/collections/summary/', {'date': self.today.isoformat()})
        self.assertEqual(sum_res.status_code, 200)
        self.assertEqual(Decimal(sum_res.data['other_income_total']), Decimal('2250.00'))
        self.assertEqual(Decimal(sum_res.data['total_income']), Decimal('2250.00'))

        # 10. Add a welfare payment (1000) and an expense (250) on same day and check PeriodReportView (daily & monthly)
        self.client.post('/api/collections/daily/', {
            'date': self.today.isoformat(),
            'entry_type': 'income',
            'category': 'welfare_payment',
            'member': self.member.id,
            'welfare_group': self.enrollment.id,
            'month_number': 1,
            'amount': '1000.00',
            'payment_mode': 'cash',
        }, format='json')
        self.client.post('/api/collections/daily/', {
            'date': self.today.isoformat(),
            'entry_type': 'expense',
            'category': 'office_expense',
            'amount': '250.00',
            'payment_mode': 'cash',
            'description': 'Stationery',
        }, format='json')

        for params in [
            {'period': 'daily', 'date': self.today.isoformat()},
            {'period': 'monthly', 'month': '2026-12'},
        ]:
            rep = self.client.get('/api/reports/period/', params)
            self.assertEqual(rep.status_code, 200)
            self.assertEqual(Decimal(rep.data['welfare_collections']), Decimal('1000.00'))
            self.assertEqual(Decimal(rep.data['direct_other_incomes']), Decimal('2250.00'))
            self.assertEqual(rep.data['direct_other_incomes_count'], 2)
            self.assertEqual(len(rep.data['direct_other_incomes_list']), 2)
            self.assertEqual(Decimal(rep.data['total_inflow']), Decimal('3250.00'))
            self.assertEqual(Decimal(str(rep.data['total_expenses'])), Decimal('250.00'))

        # Verify Excel exporter runs cleanly with Other Income data
        rep_data = self.client.get('/api/reports/period/', {'period': 'daily', 'date': self.today.isoformat()}).data
        excel_bytes = export_period_report(rep_data)
        self.assertTrue(len(excel_bytes) > 0)

    def test_district_transactions_and_non_member_history(self):
        from apps.activities.models import DistrictScheme

        # 1. Non-member welfare payment shows non_member_name in DailyEntrySerializer & search
        nm_enrollment = ChitEnrollment.objects.create(
            member=None,
            non_member_name='Ali NonMember',
            non_member_phone='9000011111',
            chit_group=self.group,
            ticket_number='2',
            enrollment_date=datetime.date(2026, 1, 1),
            status='active',
        )
        nm_res = self.client.post('/api/collections/daily/', {
            'date': self.today.isoformat(),
            'entry_type': 'income',
            'category': 'welfare_payment',
            'welfare_group': nm_enrollment.id,
            'month_number': 1,
            'amount': '1000.00',
            'payment_mode': 'cash',
        }, format='json')
        self.assertEqual(nm_res.status_code, 201)
        self.assertEqual(nm_res.data['member_name'], 'Ali NonMember')
        self.assertEqual(nm_res.data['member_no'], 'Non-Member')
        self.assertTrue(nm_res.data['is_non_member'])

        search_nm = self.client.get('/api/collections/daily/', {'search': 'Ali NonMember'})
        self.assertEqual(search_nm.status_code, 200)
        results = search_nm.data.get('results', search_nm.data)
        self.assertEqual(len(results), 1)

        # 2. District Scheme & District (TCR) Income (commission) + Expense
        scheme = DistrictScheme.objects.create(
            name='TCR Traders Welfare 2026',
            scheme_code='TCR-W-26',
            status='active',
        )

        # Invalid amount rejected
        bad_dt = self.client.post('/api/district-transactions/', {
            'date': self.today.isoformat(),
            'transaction_type': 'income',
            'heading': 'Commission',
            'amount': '0',
        }, format='json')
        self.assertEqual(bad_dt.status_code, 400)

        # Income / Commission from member payment through unit
        dt_inc = self.client.post('/api/district-transactions/', {
            'date': self.today.isoformat(),
            'transaction_type': 'income',
            'heading': 'District Welfare Commission — TCR',
            'payer_type': 'member',
            'member': self.member.id,
            'district_scheme': scheme.id,
            'description': '5% commission for collecting TCR welfare from unit member',
            'amount': '350.00',
            'payment_mode': 'cash',
            'receipt_no': 'DT-01',
        }, format='json')
        self.assertEqual(dt_inc.status_code, 201)
        self.assertEqual(dt_inc.data['party_name'], 'Ramesh Kumar')
        self.assertEqual(dt_inc.data['scheme_name'], 'TCR Traders Welfare 2026')

        # Expense from District (TCR) section
        dt_exp = self.client.post('/api/district-transactions/', {
            'date': self.today.isoformat(),
            'transaction_type': 'expense',
            'heading': 'Remittance / Travel to TCR District Office',
            'payer_type': 'other',
            'party_name': 'TCR District Office',
            'district_scheme': scheme.id,
            'description': 'District meeting travel & courier expenses',
            'amount': '120.00',
            'payment_mode': 'cash',
            'receipt_no': 'DT-02',
        }, format='json')
        self.assertEqual(dt_exp.status_code, 201)

        # Verify /api/district-transactions/ totals
        dt_list = self.client.get('/api/district-transactions/', {'date': self.today.isoformat()})
        self.assertEqual(dt_list.status_code, 200)
        self.assertEqual(Decimal(dt_list.data['total_income']), Decimal('350.00'))
        self.assertEqual(Decimal(dt_list.data['total_expense']), Decimal('120.00'))
        self.assertEqual(Decimal(dt_list.data['net_balance']), Decimal('230.00'))

        # Verify DailySummaryView includes District Income (350) & District Expense (120) + Welfare (1000)
        sum_res = self.client.get('/api/collections/summary/', {'date': self.today.isoformat()})
        self.assertEqual(sum_res.status_code, 200)
        self.assertEqual(Decimal(sum_res.data['district_income_total']), Decimal('350.00'))
        self.assertEqual(Decimal(sum_res.data['district_expense_total']), Decimal('120.00'))
        self.assertEqual(Decimal(sum_res.data['total_income']), Decimal('1350.00'))
        self.assertEqual(Decimal(sum_res.data['total_expense']), Decimal('120.00'))
        self.assertEqual(Decimal(sum_res.data['net_profit_loss']), Decimal('1230.00'))

        # Verify PeriodReportView & Excel export reflect District Commission & Expenses
        rep = self.client.get('/api/reports/period/', {'period': 'daily', 'date': self.today.isoformat()})
        self.assertEqual(rep.status_code, 200)
        self.assertEqual(Decimal(rep.data['district_incomes']), Decimal('350.00'))
        self.assertEqual(Decimal(rep.data['district_expenses']), Decimal('120.00'))
        self.assertEqual(Decimal(rep.data['total_inflow']), Decimal('1350.00'))
        self.assertEqual(Decimal(str(rep.data['total_expenses'])), Decimal('120.00'))
        self.assertEqual(len(rep.data['district_incomes_list']), 1)
        self.assertEqual(len(rep.data['district_expenses_list']), 1)

        excel_bytes = export_period_report(rep.data)
        self.assertTrue(len(excel_bytes) > 0)
