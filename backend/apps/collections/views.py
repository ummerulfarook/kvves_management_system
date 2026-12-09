from rest_framework import generics, status, filters
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from django.utils import timezone
from django.db.models import Sum
from .models import DailyEntry, OtherIncome, OtherIncomeAuditLog
from .serializers import DailyEntrySerializer, OtherIncomeSerializer
from apps.accounts.permissions import IsAdminOrStaffOrReadOnly


class DailyEntryListCreateView(generics.ListCreateAPIView):
    """GET /api/collections/daily/ | POST — create daily entry."""
    permission_classes = [IsAuthenticated, IsAdminOrStaffOrReadOnly]
    serializer_class = DailyEntrySerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = [
        'description', 'receipt_no', 'member__full_name', 'member__member_no',
        'chit_payment__enrollment__non_member_name', 'curry_payment__participant__participant_name',
    ]
    ordering_fields = ['date', 'amount', 'created_at']

    def get_queryset(self):
        qs = DailyEntry.objects.select_related(
            'member', 'recorded_by', 'chit_payment__enrollment', 'curry_payment__participant'
        ).all()

        # Filter by date range
        date_param = self.request.query_params.get('date')
        if date_param:
            if isinstance(date_param, str) and 'T' in date_param:
                date_param = date_param.split('T')[0]
            qs = qs.filter(date=date_param)

        month_param = self.request.query_params.get('month')
        if month_param:
            try:
                parts = month_param.split('-')
                qs = qs.filter(date__year=int(parts[0]), date__month=int(parts[1]))
            except (ValueError, IndexError):
                pass

        year_param = self.request.query_params.get('year')
        if year_param:
            try:
                qs = qs.filter(date__year=int(year_param))
            except ValueError:
                pass

        entry_type = self.request.query_params.get('entry_type')
        if entry_type:
            qs = qs.filter(entry_type=entry_type)

        category = self.request.query_params.get('category')
        if category:
            qs = qs.filter(category=category)

        member_param = self.request.query_params.get('member')
        if member_param:
            qs = qs.filter(member_id=member_param)

        return qs

    def paginate_queryset(self, queryset):
        if self.request.query_params.get('all') in ['true', '1'] or self.request.query_params.get('page_size') in ['all', '0']:
            return None
        page_size = self.request.query_params.get('page_size')
        if page_size and self.paginator:
            try:
                self.paginator.page_size = int(page_size)
            except (ValueError, TypeError):
                pass
        return super().paginate_queryset(queryset)

    def create(self, request, *args, **kwargs):
        from django.db import transaction
        from apps.accounts.utils import get_local_today
        # We override create to handle automatic payment logging for members
        data = request.data.copy()
        category = data.get('category')
        member_id = data.get('member')
        amount = data.get('amount')
        date_str = data.get('date')
        if not date_str:
            date_str = get_local_today().isoformat()
        elif isinstance(date_str, str) and 'T' in date_str:
            date_str = date_str.split('T')[0]
        data['date'] = date_str

        # Optional description handling
        desc = data.get('description')
        if not desc or not str(desc).strip():
            cat_label = category.replace('_', ' ').title() if category else 'Collection'
            data['description'] = f"{cat_label} entry"
            request._full_data = data

        payment_mode = data.get('payment_mode', 'cash')

        if not amount:
            return Response({'error': True, 'message': 'Amount is required.'}, status=400)

        amount = float(amount)

        with transaction.atomic():
            if category == 'welfare_payment':
                enrollment_id = data.get('welfare_group') or data.get('enrollment')
                month_number = data.get('month_number')
                if not enrollment_id or not month_number:
                    return Response({'error': True, 'message': 'Welfare Scheme enrollment and Month Number are required.'}, status=400)

                from apps.chits.models import ChitEnrollment, ChitPayment
                enrollment = None
                try:
                    enrollment = ChitEnrollment.objects.select_related('member', 'chit_group').get(pk=enrollment_id)
                except (ChitEnrollment.DoesNotExist, ValueError):
                    if member_id:
                        enrollment = ChitEnrollment.objects.filter(member_id=member_id, chit_group_id=enrollment_id).first()

                if not enrollment:
                    return Response({'error': True, 'message': 'Selected welfare enrollment could not be found.'}, status=400)

                from decimal import Decimal
                auction = enrollment.chit_group.auctions.filter(month_number=int(month_number), is_completed=True).first()
                inst_amt = auction.installment_amount if auction else enrollment.chit_group.monthly_instalment

                payment, created = ChitPayment.objects.get_or_create(
                    enrollment=enrollment,
                    month_number=int(month_number),
                    defaults={
                        'installment_amount': inst_amt,
                        'amount_paid': Decimal('0.00'),
                        'due_date': date_str,
                    }
                )
                if not created and auction and payment.installment_amount != auction.installment_amount:
                    payment.installment_amount = auction.installment_amount

                amount_dec = Decimal(str(amount))
                receipt_no = data.get('receipt_no', '') or ''
                payment.amount_paid += amount_dec
                payment.paid_date = date_str
                payment.payment_mode = payment_mode
                if receipt_no:
                    payment.receipt_no = receipt_no
                payment.recorded_by = request.user
                if payment.amount_paid >= payment.installment_amount:
                    payment.is_paid = True
                else:
                    payment.is_paid = False
                payment.save()

                entry = DailyEntry.objects.create(
                    date=date_str,
                    entry_type='income',
                    category='welfare_payment',
                    amount=amount_dec,
                    description=data.get('description') or f"Welfare Payment — Month {payment.month_number} for {enrollment.member.full_name if enrollment.member else enrollment.non_member_name} (Ticket #{enrollment.ticket_number})",
                    member=enrollment.member,
                    payment_mode=payment_mode,
                    receipt_no=receipt_no,
                    recorded_by=request.user,
                    chit_payment=payment,
                )

                if enrollment.member:
                    try:
                        from apps.activities.models import ActivityLog
                        ActivityLog.objects.create(
                            member=enrollment.member,
                            activity_type='chit_payment',
                            description=entry.description,
                            amount=amount_dec,
                            reference_id=str(payment.id),
                            reference_type='ChitPayment',
                            performed_by=request.user,
                        )
                    except Exception:
                        pass

                serializer = self.get_serializer(entry)
                return Response(serializer.data, status=status.HTTP_201_CREATED)

            elif category == 'loan_emi':
                loan_id = data.get('loan')
                instalment_no = data.get('month_number')
                if not member_id or not loan_id or not instalment_no:
                    return Response({'error': True, 'message': 'Member, Loan, and Installment Number are required.'}, status=400)

                from apps.loans.models import Loan, LoanRepayment
                from decimal import Decimal
                try:
                    loan = Loan.objects.get(pk=loan_id, member_id=member_id)
                except Loan.DoesNotExist:
                    return Response({'error': True, 'message': 'Loan not found for this member.'}, status=400)

                receipt_no = data.get('receipt_no', '') or ''
                loan.apply_loan_payment(
                    start_instalment_no=int(instalment_no),
                    amount=amount,
                    paid_date=date_str,
                    payment_mode=payment_mode,
                    receipt_no=receipt_no,
                    recorded_by=request.user
                )

                repayment = LoanRepayment.objects.filter(loan=loan, instalment_no=int(instalment_no)).first()
                entry = DailyEntry.objects.create(
                    date=date_str,
                    entry_type='income',
                    category='loan_emi',
                    amount=amount,
                    description=data.get('description') or f"Loan EMI Payment — Installment {instalment_no} for {loan.member.full_name} (Loan {loan.loan_no})",
                    member=loan.member,
                    payment_mode=payment_mode,
                    receipt_no=receipt_no,
                    recorded_by=request.user,
                    loan_repayment=repayment,
                )

                try:
                    from apps.activities.models import ActivityLog
                    ActivityLog.objects.create(
                        member=loan.member,
                        activity_type='loan_repayment',
                        description=entry.description,
                        amount=Decimal(str(amount)),
                        reference_id=str(repayment.id) if repayment else str(loan.id),
                        reference_type='LoanRepayment' if repayment else 'Loan',
                        performed_by=request.user,
                    )
                except Exception:
                    pass

                serializer = self.get_serializer(entry)
                return Response(serializer.data, status=status.HTTP_201_CREATED)

            elif category in ['registration_fee', 'share_capital']:
                if not member_id:
                    return Response({'error': True, 'message': 'Member is required for Registration Fee or Share Capital.'}, status=400)

                from apps.dues.models import Deposit
                from decimal import Decimal
                dep_type = 'membership_fee' if category == 'registration_fee' else 'share_capital'

                deposit = Deposit.objects.create(
                    member_id=member_id,
                    deposit_type=dep_type,
                    amount=amount,
                    deposit_date=date_str,
                    payment_mode=payment_mode,
                    receipt_no=data.get('receipt_no', ''),
                    status='active',
                    recorded_by=request.user,
                )

                # Create the DailyEntry
                serializer = self.get_serializer(data=data)
                serializer.is_valid(raise_exception=True)
                serializer.save(recorded_by=request.user, deposit=deposit)

                try:
                    from apps.activities.models import ActivityLog
                    from apps.members.models import Member
                    mem = Member.objects.filter(pk=member_id).first()
                    if mem:
                        ActivityLog.objects.create(
                            member=mem,
                            activity_type='deposit_made',
                            description=f"{'Registration Fee' if category == 'registration_fee' else 'Share Capital'} of ₹{amount} received.",
                            amount=Decimal(str(amount)),
                            reference_id=str(deposit.id),
                            reference_type='Deposit',
                            performed_by=request.user,
                        )
                except Exception:
                    pass

                return Response(serializer.data, status=status.HTTP_201_CREATED)

            elif category == 'masavari':
                # Record Masavari (monthly membership fee) payment
                month_number = data.get('month_number')
                if not member_id or not month_number:
                    return Response({'error': True, 'message': 'Member and Month Number (1-12) are required for Masavari.'}, status=400)

                import datetime
                from apps.dues.models import MasavariPayment
                from apps.members.models import Member
                from decimal import Decimal

                try:
                    member = Member.objects.get(pk=member_id)
                except Member.DoesNotExist:
                    return Response({'error': True, 'message': 'Member not found.'}, status=400)

                paid_date = date_str
                try:
                    parsed_date = datetime.date.fromisoformat(str(date_str))
                    year = parsed_date.year
                except (ValueError, TypeError):
                    parsed_date = get_local_today()
                    year = parsed_date.year

                from apps.members.views import get_default_masavari_amount_for_period

                remaining_amount = Decimal(str(amount))
                curr_month = int(month_number)
                curr_year = year
                paid_periods = []

                while remaining_amount > 0:
                    period_rate = get_default_masavari_amount_for_period(curr_year, curr_month, member)

                    existing_payment = MasavariPayment.objects.filter(
                        member=member,
                        year=curr_year,
                        month=curr_month
                    ).first()

                    already_paid = existing_payment.amount if (existing_payment and existing_payment.status == 'paid') else Decimal('0.00')
                    needed = period_rate - already_paid

                    if needed <= 0:
                        curr_month += 1
                        if curr_month > 12:
                            curr_month = 1
                            curr_year += 1
                        continue

                    pay_here = min(remaining_amount, needed)
                    remaining_amount -= pay_here
                    paid_periods.append(f"{curr_month}/{curr_year}")

                    due_date_for_month = datetime.date(curr_year, curr_month, 5)

                    payment, _ = MasavariPayment.objects.update_or_create(
                        member=member,
                        year=curr_year,
                        month=curr_month,
                        defaults={
                            'amount': already_paid + pay_here,
                            'due_date': due_date_for_month,
                            'paid_date': parsed_date,
                            'payment_mode': payment_mode,
                            'status': 'paid' if (already_paid + pay_here >= period_rate) else 'pending',
                            'receipt_no': data.get('receipt_no', ''),
                            'recorded_by': request.user,
                        }
                    )

                    try:
                        from apps.activities.models import ActivityLog
                        ActivityLog.objects.create(
                            member=member,
                            activity_type='masavari_paid',
                            description=f"Masavari (Monthly Due) paid for {curr_month}/{curr_year} — ₹{pay_here}.",
                            amount=pay_here,
                            reference_id=str(payment.id),
                            reference_type='MasavariPayment',
                            performed_by=request.user,
                        )
                    except Exception:
                        pass

                    curr_month += 1
                    if curr_month > 12:
                        curr_month = 1
                        curr_year += 1

                if member.status == 'inactive':
                    from apps.members.utils import check_and_reactivate_member
                    check_and_reactivate_member(member)

                entry = DailyEntry.objects.create(
                    date=paid_date,
                    entry_type='income',
                    category='masavari',
                    amount=amount,
                    description=data.get('description') or f"Masavari (Monthly Due) paid for {', '.join(paid_periods)} — ₹{amount}.",
                    member=member,
                    payment_mode=payment_mode,
                    receipt_no=data.get('receipt_no', ''),
                    recorded_by=request.user,
                )
                serializer = self.get_serializer(entry)
                return Response(serializer.data, status=status.HTTP_201_CREATED)

            else:
                serializer = self.get_serializer(data=data)
                serializer.is_valid(raise_exception=True)
                serializer.save(recorded_by=request.user)
                headers = self.get_success_headers(serializer.data)
                return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)


class DailySummaryView(APIView):
    """GET /api/collections/summary/ — summary of incoming/outgoing/profit-loss."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from decimal import Decimal
        from apps.activities.models import DistrictTransaction
        qs = DailyEntry.objects.all()
        oi_qs = OtherIncome.objects.filter(is_voided=False)
        dt_qs = DistrictTransaction.objects.all()

        # Filter by date, month, year
        date_param = request.query_params.get('date')
        if date_param:
            if isinstance(date_param, str) and 'T' in date_param:
                date_param = date_param.split('T')[0]
            qs = qs.filter(date=date_param)
            oi_qs = oi_qs.filter(date=date_param)
            dt_qs = dt_qs.filter(date=date_param)

        month_param = request.query_params.get('month')
        if month_param:
            try:
                parts = month_param.split('-')
                qs = qs.filter(date__year=int(parts[0]), date__month=int(parts[1]))
                oi_qs = oi_qs.filter(date__year=int(parts[0]), date__month=int(parts[1]))
                dt_qs = dt_qs.filter(date__year=int(parts[0]), date__month=int(parts[1]))
            except (ValueError, IndexError):
                pass

        year_param = request.query_params.get('year')
        if year_param:
            try:
                qs = qs.filter(date__year=int(year_param))
                oi_qs = oi_qs.filter(date__year=int(year_param))
                dt_qs = dt_qs.filter(date__year=int(year_param))
            except ValueError:
                pass

        daily_income = qs.filter(entry_type='income').aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
        daily_expense = qs.filter(entry_type='expense').aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
        other_income_total = oi_qs.aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
        other_income_count = oi_qs.count()

        district_income_total = dt_qs.filter(transaction_type='income').aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
        district_income_count = dt_qs.filter(transaction_type='income').count()
        district_expense_total = dt_qs.filter(transaction_type='expense').aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
        district_expense_count = dt_qs.filter(transaction_type='expense').count()

        welfare_total = qs.filter(entry_type='income', category='welfare_payment').aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
        loan_total = qs.filter(entry_type='income', category='loan_emi').aggregate(total=Sum('amount'))['total'] or Decimal('0.00')

        income = daily_income + other_income_total + district_income_total
        expense = daily_expense + district_expense_total
        profit_loss = income - expense

        categories_list = [
            {
                'category': c['category'],
                'entry_type': c['entry_type'],
                'total': Decimal(str(c['total'] or 0))
            }
            for c in qs.values('category', 'entry_type').annotate(total=Sum('amount')).order_by('-total')
        ]

        if other_income_total > Decimal('0.00'):
            merged = False
            for c in categories_list:
                if c['category'] == 'other_income' and c['entry_type'] == 'income':
                    c['total'] += other_income_total
                    merged = True
                    break
            if not merged:
                categories_list.append({
                    'category': 'other_income',
                    'entry_type': 'income',
                    'total': other_income_total,
                })

        if district_income_total > Decimal('0.00'):
            categories_list.append({
                'category': 'district_tcr_commission',
                'entry_type': 'income',
                'total': district_income_total,
            })

        if district_expense_total > Decimal('0.00'):
            categories_list.append({
                'category': 'district_tcr_expense',
                'entry_type': 'expense',
                'total': district_expense_total,
            })

        categories_list.sort(key=lambda x: x['total'], reverse=True)

        return Response({
            'total_income': str(income),
            'total_expense': str(expense),
            'net_profit_loss': str(profit_loss),
            'welfare_total': str(welfare_total),
            'loan_total': str(loan_total),
            'other_income_total': str(other_income_total),
            'other_income_count': other_income_count,
            'district_income_total': str(district_income_total),
            'district_income_count': district_income_count,
            'district_expense_total': str(district_expense_total),
            'district_expense_count': district_expense_count,
            'categories': [
                {
                    'category': c['category'],
                    'entry_type': c['entry_type'],
                    'total': str(c['total'])
                } for c in categories_list
            ]
        })


class DailyEntryDetailView(generics.RetrieveUpdateDestroyAPIView):
    """GET/PUT/PATCH/DELETE /api/collections/daily/{id}/ — retrieve, edit or delete collection entry with cascading updates."""
    queryset = DailyEntry.objects.all()
    serializer_class = DailyEntrySerializer
    permission_classes = [IsAuthenticated, IsAdminOrStaffOrReadOnly]

    def perform_update(self, serializer):
        from django.db import transaction
        from decimal import Decimal
        with transaction.atomic():
            old_obj = self.get_object()
            old_amount = old_obj.amount or Decimal('0.00')

            non_entry_paid = Decimal('0.00')
            if old_obj.loan_repayment:
                loan_before = old_obj.loan_repayment.loan
                total_repayments_before = loan_before.repayments.aggregate(total=Sum('amount_paid'))['total'] or Decimal('0.00')
                total_entries_before = DailyEntry.objects.filter(
                    loan_repayment__loan=loan_before,
                    category='loan_emi'
                ).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
                non_entry_paid = max(Decimal('0.00'), total_repayments_before - total_entries_before)

            instance = serializer.save()

            # 1. Update linked Loan Repayment
            if instance.loan_repayment:
                repayment = instance.loan_repayment
                loan = repayment.loan

                loan.repayments.all().update(
                    amount_paid=Decimal('0.00'),
                    principal_paid=Decimal('0.00'),
                    interest_paid=Decimal('0.00'),
                    is_paid=False,
                    paid_date=None
                )

                if non_entry_paid > Decimal('0.00'):
                    loan.apply_loan_payment(
                        start_instalment_no=1,
                        amount=non_entry_paid,
                    )

                remaining_entries = DailyEntry.objects.filter(
                    loan_repayment__loan=loan,
                    category='loan_emi'
                ).order_by('date', 'created_at', 'id')

                for entry in remaining_entries:
                    first_unpaid = loan.repayments.filter(is_paid=False).order_by('instalment_no').first()
                    start_no = first_unpaid.instalment_no if first_unpaid else 1
                    loan.apply_loan_payment(
                        start_instalment_no=start_no,
                        amount=entry.amount,
                        paid_date=entry.date,
                        payment_mode=entry.payment_mode,
                        receipt_no=getattr(entry, 'receipt_no', '') or '',
                        recorded_by=entry.recorded_by
                    )
                    matched_repayment = loan.repayments.filter(instalment_no=start_no).first()
                    if matched_repayment and entry.loan_repayment != matched_repayment:
                        entry.loan_repayment = matched_repayment
                        entry.save(update_fields=['loan_repayment'])

                loan.update_outstanding_balance()

            # 2. Update linked Chit Payment
            if instance.chit_payment:
                payment = instance.chit_payment
                delta = (instance.amount or Decimal('0.00')) - old_amount
                delta_total = max(Decimal('0.00'), (payment.amount_paid or Decimal('0.00')) + delta)
                entries_total = DailyEntry.objects.filter(chit_payment=payment).aggregate(
                    total=Sum('amount')
                )['total'] or Decimal('0.00')
                payment.amount_paid = max(delta_total, entries_total)
                payment.paid_date = instance.date
                payment.payment_mode = instance.payment_mode
                if instance.receipt_no:
                    payment.receipt_no = instance.receipt_no
                payment.is_paid = (payment.amount_paid >= payment.installment_amount)
                payment.save()

            # 3. Update linked Deposit
            if instance.deposit:
                deposit = instance.deposit
                deposit.amount = instance.amount
                deposit.deposit_date = instance.date
                deposit.payment_mode = instance.payment_mode
                deposit.save()

            # 4. Update linked Masavari Payment
            if instance.category == 'masavari' and instance.member:
                from apps.dues.models import MasavariPayment
                MasavariPayment.objects.filter(member=instance.member, paid_date=instance.date).update(
                    amount=instance.amount,
                    payment_mode=instance.payment_mode
                )

            # 5. Update linked Due or Curry Payment
            if instance.due:
                due = instance.due
                due.paid_amount = instance.amount
                due.paid_date = instance.date
                due.save()

            if instance.curry_payment:
                cp = instance.curry_payment
                cp.amount = instance.amount
                cp.paid_date = instance.date
                cp.payment_mode = instance.payment_mode
                cp.save()


            # 5. Sync ActivityLog
            try:
                from apps.activities.models import ActivityLog
                if instance.chit_payment:
                    ActivityLog.objects.filter(reference_id=str(instance.chit_payment.id), reference_type='ChitPayment').update(
                        amount=instance.amount,
                        description=instance.description or f"Welfare Payment updated (Ticket #{instance.chit_payment.enrollment.ticket_number})"
                    )
                elif instance.loan_repayment:
                    ActivityLog.objects.filter(reference_id=str(instance.loan_repayment.id), reference_type='LoanRepayment').update(
                        amount=instance.amount,
                        description=instance.description
                    )
                elif instance.deposit:
                    ActivityLog.objects.filter(reference_id=str(instance.deposit.id), reference_type='Deposit').update(
                        amount=instance.amount
                    )
                elif instance.category == 'masavari' and instance.member:
                    ActivityLog.objects.filter(member=instance.member, activity_type='masavari_paid', timestamp__date=instance.date).update(
                        amount=instance.amount
                    )
            except Exception:
                pass

    def perform_destroy(self, instance):
        from django.db import transaction
        from decimal import Decimal
        from apps.chits.models import ChitPayment
        from apps.loans.models import LoanRepayment
        from apps.dues.models import Deposit, MasavariPayment
        
        with transaction.atomic():
            # Clean up ActivityLogs
            try:
                from apps.activities.models import ActivityLog
                if instance.chit_payment:
                    ActivityLog.objects.filter(reference_id=str(instance.chit_payment.id), reference_type='ChitPayment').delete()
                if instance.loan_repayment:
                    ActivityLog.objects.filter(reference_id=str(instance.loan_repayment.id), reference_type='LoanRepayment').delete()
                if instance.deposit:
                    ActivityLog.objects.filter(reference_id=str(instance.deposit.id), reference_type='Deposit').delete()
                if instance.due:
                    ActivityLog.objects.filter(reference_id=str(instance.due.id), reference_type='Due').delete()
                if instance.curry_payment:
                    ActivityLog.objects.filter(reference_id=str(instance.curry_payment.id), reference_type='CurryPayment').delete()
                if instance.category == 'masavari' and instance.member:
                    ActivityLog.objects.filter(member=instance.member, activity_type='masavari_paid', timestamp__date=instance.date).delete()
            except Exception:
                pass


            # 1. Revert Chit (Welfare) Payment
            if instance.chit_payment:
                payment = instance.chit_payment
                payment.amount_paid -= instance.amount
                if payment.amount_paid <= 0:
                    payment.delete()
                else:
                    payment.is_paid = False
                    payment.save()

            # 2. Revert Loan Repayment / EMI
            if instance.loan_repayment:
                repayment = instance.loan_repayment
                loan = repayment.loan

                # Reset all repayments for this loan first
                loan.repayments.all().update(
                    amount_paid=Decimal('0.00'),
                    principal_paid=Decimal('0.00'),
                    interest_paid=Decimal('0.00'),
                    is_paid=False,
                    paid_date=None
                )

                # Fetch all other active loan_emi daily entries for this loan (excluding the current one)
                remaining_entries = DailyEntry.objects.filter(
                    loan_repayment__loan=loan,
                    category='loan_emi'
                ).exclude(id=instance.id).order_by('date', 'created_at')

                # Re-apply them sequentially in chronological order
                for entry in remaining_entries:
                    first_unpaid = loan.repayments.filter(is_paid=False).order_by('instalment_no').first()
                    start_no = first_unpaid.instalment_no if first_unpaid else 1
                    loan.apply_loan_payment(
                        start_instalment_no=start_no,
                        amount=entry.amount,
                        paid_date=entry.date,
                        payment_mode=entry.payment_mode,
                        receipt_no=entry.receipt_no or '',
                        recorded_by=entry.recorded_by
                    )
                    # Link entry to the first repayment record it actually paid
                    matched_repayment = loan.repayments.filter(instalment_no=start_no).first()
                    if matched_repayment and entry.loan_repayment != matched_repayment:
                        entry.loan_repayment = matched_repayment
                        entry.save(update_fields=['loan_repayment'])

                loan.update_outstanding_balance()

            # 3. Revert Deposit (Registration Fee / Share Capital)
            if instance.deposit:
                instance.deposit.delete()

            # 4. Revert Due
            if instance.due:
                due = instance.due
                due.status = 'pending'
                due.paid_amount = Decimal('0.00')
                due.paid_date = None
                due.save()

            # 5. Revert Curry Payment
            if instance.curry_payment:
                cp = instance.curry_payment
                cp.is_paid = False
                cp.paid_date = None
                cp.save()

            # 6. Revert Masavari Payment
            if instance.category == 'masavari' and instance.member:
                import re
                pairs = re.findall(r'(\d+)/(\d+)', instance.description or '')
                if pairs:
                    for month_str, year_str in pairs:
                        month = int(month_str)
                        year = int(year_str)
                        MasavariPayment.objects.filter(member=instance.member, year=year, month=month).delete()
                else:
                    match = re.search(r'paid for (\d+)/(\d+)', instance.description or '')
                    if match:
                        month = int(match.group(1))
                        year = int(match.group(2))
                        MasavariPayment.objects.filter(member=instance.member, year=year, month=month).delete()
                    else:
                        MasavariPayment.objects.filter(member=instance.member, paid_date=instance.date, amount=instance.amount).delete()

            # 7. Delete the DailyEntry itself
            instance.delete()


def _snapshot_other_income(obj):
    return {
        'date': obj.date.isoformat() if hasattr(obj.date, 'isoformat') else str(obj.date),
        'payer_type': obj.payer_type,
        'member': obj.member_id,
        'payer_name': obj.payer_name,
        'description': obj.description,
        'amount': str(obj.amount),
        'payment_mode': obj.payment_mode,
        'receipt_no': obj.receipt_no or '',
        'remarks': obj.remarks or '',
    }


class OtherIncomeListCreateView(generics.ListCreateAPIView):
    """
    GET /api/collections/other-income/ — list Other Income entries + subtotal (excluding voided).
    POST /api/collections/other-income/ — create a new Other Income entry.
    """
    permission_classes = [IsAuthenticated, IsAdminOrStaffOrReadOnly]
    serializer_class = OtherIncomeSerializer
    pagination_class = None
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['payer_name', 'description', 'receipt_no', 'remarks', 'member__full_name', 'member__member_no']
    ordering_fields = ['date', 'amount', 'created_at']

    def get_queryset(self):
        qs = OtherIncome.objects.select_related('member', 'created_by', 'voided_by').prefetch_related('audit_logs__changed_by').all()

        date_param = self.request.query_params.get('date')
        if date_param:
            if isinstance(date_param, str) and 'T' in date_param:
                date_param = date_param.split('T')[0]
            qs = qs.filter(date=date_param)

        month_param = self.request.query_params.get('month')
        if month_param:
            try:
                parts = month_param.split('-')
                qs = qs.filter(date__year=int(parts[0]), date__month=int(parts[1]))
            except (ValueError, IndexError):
                pass

        year_param = self.request.query_params.get('year')
        if year_param:
            try:
                qs = qs.filter(date__year=int(year_param))
            except ValueError:
                pass

        payer_type = self.request.query_params.get('payer_type')
        if payer_type:
            qs = qs.filter(payer_type=payer_type)

        include_voided = self.request.query_params.get('include_voided', 'true').lower()
        if include_voided in ('false', '0', 'no'):
            qs = qs.filter(is_voided=False)

        return qs

    def list(self, request, *args, **kwargs):
        from decimal import Decimal
        queryset = self.filter_queryset(self.get_queryset())
        active_qs = queryset.filter(is_voided=False)
        subtotal = active_qs.aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
        serializer = self.get_serializer(queryset, many=True)
        return Response({
            'results': serializer.data,
            'subtotal': str(subtotal),
            'active_count': active_qs.count(),
            'voided_count': queryset.filter(is_voided=True).count(),
        })

    def create(self, request, *args, **kwargs):
        from apps.accounts.utils import get_local_today
        data = request.data.copy()
        date_str = data.get('date')
        if not date_str:
            date_str = get_local_today().isoformat()
        elif isinstance(date_str, str) and 'T' in date_str:
            date_str = date_str.split('T')[0]
        data['date'] = date_str

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        instance = serializer.save(created_by=request.user)

        if instance.member:
            try:
                from apps.activities.models import ActivityLog
                ActivityLog.objects.create(
                    member=instance.member,
                    activity_type='other',
                    description=f"Other Income recorded: {instance.description} — ₹{instance.amount}",
                    amount=instance.amount,
                    reference_id=str(instance.id),
                    reference_type='OtherIncome',
                    performed_by=request.user,
                )
            except Exception:
                pass

        return Response(self.get_serializer(instance).data, status=status.HTTP_201_CREATED)


class OtherIncomeDetailView(generics.RetrieveUpdateAPIView):
    """
    GET/PUT/PATCH /api/collections/other-income/{id}/
    Note: Permanent deletion is intentionally disallowed; entries can only be voided.
    Edits create an OtherIncomeAuditLog record with original vs updated values.
    """
    queryset = OtherIncome.objects.select_related('member', 'created_by', 'voided_by').prefetch_related('audit_logs__changed_by').all()
    serializer_class = OtherIncomeSerializer
    permission_classes = [IsAuthenticated, IsAdminOrStaffOrReadOnly]

    def update(self, request, *args, **kwargs):
        from django.db import transaction
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        if instance.is_voided:
            return Response(
                {'error': True, 'message': 'Cannot edit a voided Other Income entry.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        data = request.data.copy()
        if 'date' in data and isinstance(data['date'], str) and 'T' in data['date']:
            data['date'] = data['date'].split('T')[0]

        prev_snapshot = _snapshot_other_income(instance)
        serializer = self.get_serializer(instance, data=data, partial=partial)
        serializer.is_valid(raise_exception=True)

        with transaction.atomic():
            updated = serializer.save()
            new_snapshot = _snapshot_other_income(updated)

            prev_changed = {}
            new_changed = {}
            for key, old_val in prev_snapshot.items():
                new_val = new_snapshot.get(key)
                if str(old_val) != str(new_val):
                    prev_changed[key] = old_val
                    new_changed[key] = new_val

            if prev_changed:
                OtherIncomeAuditLog.objects.create(
                    other_income=updated,
                    action='edit',
                    previous_values=prev_changed,
                    new_values=new_changed,
                    changed_by=request.user,
                )

        updated.refresh_from_db()
        return Response(self.get_serializer(updated).data)


class OtherIncomeVoidView(APIView):
    """POST /api/collections/other-income/{id}/void/ — void an Other Income entry with reason (never deleted)."""
    permission_classes = [IsAuthenticated, IsAdminOrStaffOrReadOnly]

    def post(self, request, pk):
        from django.db import transaction
        try:
            obj = OtherIncome.objects.get(pk=pk)
        except OtherIncome.DoesNotExist:
            return Response({'error': True, 'message': 'Other Income entry not found.'}, status=404)

        if obj.is_voided:
            return Response({'error': True, 'message': 'This entry is already voided.'}, status=400)

        reason = (request.data.get('void_reason') or request.data.get('reason') or '').strip()
        if not reason:
            return Response({'error': True, 'message': 'A void reason is required.'}, status=400)

        with transaction.atomic():
            obj.is_voided = True
            obj.void_reason = reason
            obj.voided_at = timezone.now()
            obj.voided_by = request.user
            obj.save(update_fields=['is_voided', 'void_reason', 'voided_at', 'voided_by', 'updated_at'])

            OtherIncomeAuditLog.objects.create(
                other_income=obj,
                action='void',
                previous_values={'is_voided': False},
                new_values={'is_voided': True, 'void_reason': reason},
                changed_by=request.user,
            )

        return Response(OtherIncomeSerializer(obj).data, status=status.HTTP_200_OK)

