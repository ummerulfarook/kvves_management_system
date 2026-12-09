import { useEffect, useState, useCallback } from 'react'
import {
  Row, Col, Card, Form, Input, InputNumber, Button, Select, DatePicker,
  Table, Tag, Space, Tabs, Statistic, message, Divider, Typography, Modal, Radio,
  AutoComplete, Tooltip, Popconfirm
} from 'antd'
import {
  PlusOutlined, UnorderedListOutlined, BarChartOutlined, SearchOutlined, DeleteOutlined,
  EditOutlined, StopOutlined, HistoryOutlined, DollarOutlined, ApartmentOutlined
} from '@ant-design/icons'
import dayjs from 'dayjs'
import * as collectionsApi from '../../api/collections'
import * as districtApi from '../../api/district'
import * as membersApi from '../../api/members'
import * as curriesApi from '../../api/curries'
import * as chitsApi from '../../api/chits'
import { formatCurrency, formatDate } from '../../utils/formatters'
import usePermissions from '../../hooks/usePermissions'

const { Title, Text } = Typography
const { Option } = Select
const { TextArea } = Input

const safeParseFloat = (val) => {
  const parsed = parseFloat(val)
  return isNaN(parsed) ? undefined : parsed
}

const CollectionsPage = () => {
  const { canWrite } = usePermissions()
  const [form] = Form.useForm()
  const [editForm] = Form.useForm()

  const [activeTab, setActiveTab] = useState('entry')

  // Data lists
  const [entries, setEntries] = useState([])
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const [editModal, setEditModal] = useState(false)
  const [editingEntry, setEditingEntry] = useState(null)

  // Filters
  const [filterDate, setFilterDate] = useState(dayjs())
  const [filterMonth, setFilterMonth] = useState(dayjs())
  const [period, setPeriod] = useState('daily') // daily, monthly, yearly

  // Form options state
  const [members, setMembers] = useState([])
  const [membersLoading, setMembersLoading] = useState(false)
  const [selectedMember, setSelectedMember] = useState(null)

  const [memberWelfares, setMemberWelfares] = useState([])
  const [memberLoans, setMemberLoans] = useState([])
  const [memberMasavari, setMemberMasavari] = useState(null)
  const [detailsLoading, setDetailsLoading] = useState(false)

  // Welfare non-members & all enrollments state
  const [nonMemberEnrollments, setNonMemberEnrollments] = useState([])
  const [nonMembersLoading, setNonMembersLoading] = useState(false)
  const [welfarePayerType, setWelfarePayerType] = useState('member')

  // Curry-specific state (loaded independently)
  const [allCurries, setAllCurries] = useState([])
  const [curriesLoading, setCurriesLoading] = useState(false)
  const [selectedCurry, setSelectedCurry] = useState(null)
  const [curryParticipants, setCurryParticipants] = useState([])
  const [participantsLoading, setParticipantsLoading] = useState(false)

  const [entryType, setEntryType] = useState('income')
  const [category, setCategory] = useState('')

  // ─── Other Income state ───
  const [otherIncomeForm] = Form.useForm()
  const [editOtherIncomeForm] = Form.useForm()
  const [otherIncomePayerType, setOtherIncomePayerType] = useState('member')
  const [editOtherIncomePayerType, setEditOtherIncomePayerType] = useState('member')
  const [otherIncomeDate, setOtherIncomeDate] = useState(dayjs())
  const [otherIncomes, setOtherIncomes] = useState([])
  const [otherIncomeSubtotal, setOtherIncomeSubtotal] = useState(0)
  const [otherIncomeLoading, setOtherIncomeLoading] = useState(false)
  const [otherIncomeSubmitting, setOtherIncomeSubmitting] = useState(false)
  const [editOtherIncomeModal, setEditOtherIncomeModal] = useState(false)
  const [editingOtherIncome, setEditingOtherIncome] = useState(null)
  const [voidOtherIncomeModal, setVoidOtherIncomeModal] = useState(false)
  const [voidingOtherIncome, setVoidingOtherIncome] = useState(null)
  const [voidReason, setVoidReason] = useState('')
  const [auditModal, setAuditModal] = useState(false)
  const [auditRecord, setAuditRecord] = useState(null)

  const otherIncomeDescOptions = [
    { value: 'Old Welfare Repayment' },
    { value: 'Previous Loan Settlement' },
    { value: 'Old Welfare Arrears' },
    { value: 'Miscellaneous Collection' },
  ]

  // ─── District (TCR) Commission & Expenses state ───
  const [districtTxForm] = Form.useForm()
  const [editDistrictTxForm] = Form.useForm()
  const [districtTxType, setDistrictTxType] = useState('income')
  const [editDistrictTxType, setEditDistrictTxType] = useState('income')
  const [districtPayerType, setDistrictPayerType] = useState('member')
  const [editDistrictPayerType, setEditDistrictPayerType] = useState('member')
  const [districtTxDate, setDistrictTxDate] = useState(dayjs())
  const [districtTransactions, setDistrictTransactions] = useState([])
  const [districtTxTotals, setDistrictTxTotals] = useState({ total_income: 0, total_expense: 0 })
  const [districtTxLoading, setDistrictTxLoading] = useState(false)
  const [districtTxSubmitting, setDistrictTxSubmitting] = useState(false)
  const [districtSchemes, setDistrictSchemes] = useState([])
  const [editDistrictTxModal, setEditDistrictTxModal] = useState(false)
  const [editingDistrictTx, setEditingDistrictTx] = useState(null)

  // ─── Unified Transaction History state & filters ───
  const [historyOtherIncomes, setHistoryOtherIncomes] = useState([])
  const [historyDistrictTx, setHistoryDistrictTx] = useState([])
  const [historySourceFilter, setHistorySourceFilter] = useState('all') // all | daily_entry | other_income | district_tx
  const [historyPayerFilter, setHistoryPayerFilter] = useState('all') // all | member | non_member
  const [historySearch, setHistorySearch] = useState('')

  const districtHeadingOptions = (txType) => txType === 'income'
    ? [
        { value: 'District Welfare Commission — TCR' },
        { value: 'District Scheme Collection Commission' },
        { value: 'District Level Welfare Fee / Share' },
        { value: 'Unit Service Commission from District' },
      ]
    : [
        { value: 'Remittance to TCR District Office' },
        { value: 'District Meeting / Travel Expense' },
        { value: 'District Collection Staff Allowance' },
        { value: 'Courier / Stationery for District Work' },
      ]

  // Load lists (Regular DailyEntry + OtherIncome + DistrictTransaction for unified Transaction History)
  const loadEntries = useCallback(async () => {
    setLoading(true)
    try {
      let params = { page_size: 1000 }
      let periodParams = {}
      if (period === 'daily') {
        params.date = filterDate.format('YYYY-MM-DD')
        periodParams.date = filterDate.format('YYYY-MM-DD')
      } else if (period === 'monthly') {
        params.month = filterMonth.format('YYYY-MM')
        periodParams.month = filterMonth.format('YYYY-MM')
      } else if (period === 'yearly') {
        params.year = filterMonth.format('YYYY')
        periodParams.year = filterMonth.format('YYYY')
      }
      const [res, sumRes, oiRes, dtRes] = await Promise.all([
        collectionsApi.getDailyEntries(params),
        collectionsApi.getDailySummary(params),
        collectionsApi.getOtherIncomes({ ...periodParams, include_voided: 'true' }),
        districtApi.getDistrictTransactions(periodParams),
      ])
      setEntries(res.data.results || res.data || [])
      setSummary(sumRes.data)
      setHistoryOtherIncomes(oiRes.data.results || [])
      setHistoryDistrictTx(dtRes.data.results || [])
    } catch (_) {
      message.error('Failed to load collections.')
    }
    setLoading(false)
  }, [period, filterDate, filterMonth])

  useEffect(() => {
    loadEntries()
  }, [loadEntries])

  // Load District Schemes for dropdown
  useEffect(() => {
    districtApi.getDistrictSchemes().then((res) => {
      setDistrictSchemes(res.data.results || res.data || [])
    }).catch(() => {})
  }, [])

  // Load District (TCR) transactions for the selected date in Tab 1
  const loadDistrictTransactions = useCallback(async (targetDate = districtTxDate) => {
    setDistrictTxLoading(true)
    try {
      const res = await districtApi.getDistrictTransactions({
        date: (targetDate || dayjs()).format('YYYY-MM-DD'),
      })
      setDistrictTransactions(res.data.results || [])
      setDistrictTxTotals({
        total_income: parseFloat(res.data.total_income || 0) || 0,
        total_expense: parseFloat(res.data.total_expense || 0) || 0,
      })
    } catch (_) {
      message.error('Failed to load District (TCR) income/expense entries.')
    }
    setDistrictTxLoading(false)
  }, [districtTxDate])

  useEffect(() => {
    loadDistrictTransactions(districtTxDate)
  }, [loadDistrictTransactions, districtTxDate])

  const handleDistrictTxSubmit = async (values) => {
    setDistrictTxSubmitting(true)
    try {
      const payload = {
        date: values.date ? values.date.format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD'),
        transaction_type: districtTxType,
        heading: values.heading,
        payer_type: districtPayerType,
        member: districtPayerType === 'member' ? values.member : null,
        party_name: districtPayerType === 'member' ? '' : (values.party_name || ''),
        district_scheme: values.district_scheme || null,
        description: values.description || '',
        amount: values.amount,
        payment_mode: values.payment_mode || 'cash',
        receipt_no: values.receipt_no || '',
        remarks: values.remarks || '',
      }
      await districtApi.createDistrictTransaction(payload)
      message.success('District (TCR) transaction saved.')
      const savedDate = values.date || dayjs()
      districtTxForm.resetFields(['heading', 'member', 'party_name', 'district_scheme', 'amount', 'receipt_no', 'description', 'remarks'])
      if (!savedDate.isSame(districtTxDate, 'day')) {
        setDistrictTxDate(savedDate)
      } else {
        loadDistrictTransactions(savedDate)
      }
      loadEntries()
    } catch (err) {
      const d = err?.response?.data
      message.error(d?.message || d?.heading?.[0] || d?.amount?.[0] || d?.member?.[0] || d?.party_name?.[0] || 'Failed to save District transaction.')
    } finally {
      setDistrictTxSubmitting(false)
    }
  }

  const openEditDistrictTx = (row) => {
    setEditingDistrictTx(row)
    const tType = row.transaction_type || 'income'
    const pType = row.payer_type || 'other'
    setEditDistrictTxType(tType)
    setEditDistrictPayerType(pType)
    if (pType === 'member' && members.length === 0) {
      loadMembersForSelect('')
    }
    editDistrictTxForm.setFieldsValue({
      ...row,
      date: row.date ? dayjs(row.date) : dayjs(),
      amount: safeParseFloat(row.amount),
      member: row.member || undefined,
      district_scheme: row.district_scheme || undefined,
    })
    setEditDistrictTxModal(true)
  }

  const handleUpdateDistrictTx = async () => {
    setDistrictTxSubmitting(true)
    try {
      const values = await editDistrictTxForm.validateFields()
      const payload = {
        date: values.date ? values.date.format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD'),
        transaction_type: editDistrictTxType,
        heading: values.heading,
        payer_type: editDistrictPayerType,
        member: editDistrictPayerType === 'member' ? values.member : null,
        party_name: editDistrictPayerType === 'member' ? '' : (values.party_name || ''),
        district_scheme: values.district_scheme || null,
        description: values.description || '',
        amount: values.amount,
        payment_mode: values.payment_mode || 'cash',
        receipt_no: values.receipt_no || '',
        remarks: values.remarks || '',
      }
      await districtApi.updateDistrictTransaction(editingDistrictTx.id, payload)
      message.success('District (TCR) transaction updated.')
      setEditDistrictTxModal(false)
      setEditingDistrictTx(null)
      loadDistrictTransactions(districtTxDate)
      loadEntries()
    } catch (err) {
      const d = err?.response?.data
      message.error(d?.message || d?.heading?.[0] || d?.amount?.[0] || 'Failed to update District transaction.')
    } finally {
      setDistrictTxSubmitting(false)
    }
  }

  const handleDeleteDistrictTx = async (id) => {
    try {
      await districtApi.deleteDistrictTransaction(id)
      message.success('District transaction deleted.')
      loadDistrictTransactions(districtTxDate)
      loadEntries()
    } catch (_) {
      message.error('Failed to delete District transaction.')
    }
  }

  // Load Other Income entries for the selected date
  const loadOtherIncomes = useCallback(async (targetDate = otherIncomeDate) => {
    setOtherIncomeLoading(true)
    try {
      const res = await collectionsApi.getOtherIncomes({
        date: (targetDate || dayjs()).format('YYYY-MM-DD'),
        include_voided: 'true',
      })
      setOtherIncomes(res.data.results || [])
      setOtherIncomeSubtotal(parseFloat(res.data.subtotal || 0) || 0)
    } catch (_) {
      message.error('Failed to load Other Income entries.')
    }
    setOtherIncomeLoading(false)
  }, [otherIncomeDate])

  useEffect(() => {
    loadOtherIncomes(otherIncomeDate)
  }, [loadOtherIncomes, otherIncomeDate])

  const handleOtherIncomeSubmit = async (values) => {
    setOtherIncomeSubmitting(true)
    try {
      const payload = {
        date: values.date ? values.date.format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD'),
        payer_type: otherIncomePayerType,
        member: otherIncomePayerType === 'member' ? values.member : null,
        payer_name: otherIncomePayerType === 'non_member' ? values.payer_name : '',
        description: values.description,
        amount: values.amount,
        payment_mode: values.payment_mode || 'cash',
        receipt_no: values.receipt_no || '',
        remarks: values.remarks || '',
      }
      await collectionsApi.createOtherIncome(payload)
      message.success('Other Income entry saved.')
      const savedDate = values.date || dayjs()
      otherIncomeForm.resetFields(['member', 'payer_name', 'description', 'amount', 'receipt_no', 'remarks'])
      if (!savedDate.isSame(otherIncomeDate, 'day')) {
        setOtherIncomeDate(savedDate)
      } else {
        loadOtherIncomes(savedDate)
      }
      loadEntries()
    } catch (err) {
      const errData = err?.response?.data
      const errMsg = errData?.message || errData?.amount?.[0] || errData?.member?.[0] || errData?.payer_name?.[0] || errData?.description?.[0] || 'Failed to save Other Income entry.'
      message.error(errMsg)
    } finally {
      setOtherIncomeSubmitting(false)
    }
  }

  const openEditOtherIncome = (row) => {
    setEditingOtherIncome(row)
    const pType = row.payer_type || 'member'
    setEditOtherIncomePayerType(pType)
    if (pType === 'member' && members.length === 0) {
      loadMembersForSelect('')
    }
    editOtherIncomeForm.setFieldsValue({
      date: row.date ? dayjs(row.date) : dayjs(),
      payer_type: pType,
      member: row.member || undefined,
      payer_name: row.payer_name || '',
      description: row.description || '',
      amount: safeParseFloat(row.amount),
      payment_mode: row.payment_mode || 'cash',
      receipt_no: row.receipt_no || '',
      remarks: row.remarks || '',
    })
    setEditOtherIncomeModal(true)
  }

  const handleUpdateOtherIncome = async () => {
    setOtherIncomeSubmitting(true)
    try {
      const values = await editOtherIncomeForm.validateFields()
      const payload = {
        date: values.date ? values.date.format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD'),
        payer_type: editOtherIncomePayerType,
        member: editOtherIncomePayerType === 'member' ? values.member : null,
        payer_name: editOtherIncomePayerType === 'non_member' ? values.payer_name : '',
        description: values.description,
        amount: values.amount,
        payment_mode: values.payment_mode || 'cash',
        receipt_no: values.receipt_no || '',
        remarks: values.remarks || '',
      }
      await collectionsApi.updateOtherIncome(editingOtherIncome.id, payload)
      message.success('Other Income entry updated and audit log recorded.')
      setEditOtherIncomeModal(false)
      setEditingOtherIncome(null)
      loadOtherIncomes(otherIncomeDate)
      loadEntries()
    } catch (err) {
      const errData = err?.response?.data
      const errMsg = errData?.message || errData?.amount?.[0] || errData?.description?.[0] || 'Failed to update Other Income entry.'
      message.error(errMsg)
    } finally {
      setOtherIncomeSubmitting(false)
    }
  }

  const openVoidOtherIncome = (row) => {
    setVoidingOtherIncome(row)
    setVoidReason('')
    setVoidOtherIncomeModal(true)
  }

  const handleConfirmVoidOtherIncome = async () => {
    if (!voidReason.trim()) {
      message.warning('Please provide a reason for voiding this entry.')
      return
    }
    setOtherIncomeSubmitting(true)
    try {
      await collectionsApi.voidOtherIncome(voidingOtherIncome.id, { void_reason: voidReason.trim() })
      message.success('Other Income entry marked as voided.')
      setVoidOtherIncomeModal(false)
      setVoidingOtherIncome(null)
      setVoidReason('')
      loadOtherIncomes(otherIncomeDate)
      loadEntries()
    } catch (err) {
      message.error(err?.response?.data?.message || 'Failed to void Other Income entry.')
    } finally {
      setOtherIncomeSubmitting(false)
    }
  }

  // Search members
  const loadMembersForSelect = useCallback(async (search = '') => {
    setMembersLoading(true)
    try {
      const res = await membersApi.getMembers({ search, page_size: 100 })
      setMembers(res.data.results || res.data)
    } catch (_) {}
    setMembersLoading(false)
  }, [])

  // Load all active curries for curry payment
  const loadAllCurries = useCallback(async () => {
    setCurriesLoading(true)
    try {
      const res = await curriesApi.getCurries({ status: 'active', page_size: 100 })
      setAllCurries(res.data.results || res.data)
    } catch (_) {}
    setCurriesLoading(false)
  }, [])

  // When a curry is selected, load its participants
  const handleCurryChange = async (curryId) => {
    setSelectedCurry(curryId)
    setCurryParticipants([])
    form.setFieldsValue({ participant_id: undefined, month_number: undefined })
    if (!curryId) return
    setParticipantsLoading(true)
    try {
      const res = await curriesApi.getCurryParticipants(curryId)
      setCurryParticipants((res.data.results || res.data).filter(p => p.status === 'active'))
    } catch (_) {
      message.error('Failed to load curry participants.')
    }
    setParticipantsLoading(false)
  }

  const autofillFields = (cat, memId, welfares = memberWelfares, loans = memberLoans, masavari = memberMasavari) => {
    if (!memId) return

    if (cat === 'masavari') {
      if (masavari && masavari.pending && masavari.pending.length === 0) {
        Modal.confirm({
          title: 'Masavari Up-to-Date',
          content: 'Masavari payments for this member are up-to-date. Do you want to record a payment for the next month?',
          okText: 'Yes, pay next month',
          cancelText: 'No, dismiss',
          onOk() {
            let nextMonth = new Date().getMonth() + 2
            if (nextMonth > 12) nextMonth = 1
            if (masavari && masavari.history && masavari.history.length > 0) {
              const latest = masavari.history[0]
              nextMonth = latest.month + 1
              if (nextMonth > 12) nextMonth = 1
            }
            const amt = safeParseFloat(masavari?.default_amount) || 50
            form.setFieldsValue({
              month_number: nextMonth,
              amount: amt,
            })
          },
          onCancel() {
            form.setFieldsValue({
              category: undefined,
              month_number: undefined,
              amount: undefined,
            })
            setCategory('')
          }
        })
      } else {
        const nextPending = masavari?.pending?.[0]
        const nextMonth = nextPending?.month || undefined
        const amt = safeParseFloat(nextPending?.amount) || safeParseFloat(masavari?.default_amount) || 30
        form.setFieldsValue({
          month_number: nextMonth,
          amount: amt,
        })
      }
    } else if (cat === 'welfare_payment') {
      if (welfares.length === 1) {
        const w = welfares[0]
        const m = w.next_pending_month || 1
        form.setFieldsValue({
          welfare_group: w.id,
          month_number: m,
          amount: getWelfareDueForMonth(w, m),
        })
      } else {
        form.setFieldsValue({ welfare_group: undefined, month_number: undefined, amount: undefined })
      }
    } else if (cat === 'loan_emi') {
      if (loans.length === 1) {
        const l = loans[0]
        form.setFieldsValue({
          loan: l.id,
          month_number: l.next_pending_instalment || undefined,
          amount: safeParseFloat(l.emi_amount),
        })
      } else {
        form.setFieldsValue({ loan: undefined, month_number: undefined, amount: undefined })
      }
    } else {
      form.setFieldsValue({ welfare_group: undefined, loan: undefined, month_number: undefined, amount: undefined })
    }
  }

  const getWelfareDueForMonth = (enrollment, monthNo) => {
    if (!enrollment) return 0
    if (enrollment.payments && enrollment.payments.length > 0) {
      const p = enrollment.payments.find(pmt => Number(pmt.month_number) === Number(monthNo))
      if (p) {
        const remaining = safeParseFloat(p.installment_amount) - safeParseFloat(p.amount_paid)
        return remaining > 0 ? remaining : safeParseFloat(p.installment_amount)
      }
    }
    if (enrollment.next_pending_installment) {
      return safeParseFloat(enrollment.next_pending_installment)
    }
    return safeParseFloat(enrollment.monthly_instalment)
  }

  const handleWelfareMonthChange = (monthNo) => {
    if (!monthNo) return
    const wId = form.getFieldValue('welfare_group')
    const list = welfarePayerType === 'non_member' ? nonMemberEnrollments : memberWelfares
    const selected = list.find(w => w.id === wId)
    if (selected) {
      const amt = getWelfareDueForMonth(selected, monthNo)
      form.setFieldsValue({ amount: amt })
    }
  }

  const loadNonMemberEnrollments = useCallback(async () => {
    setNonMembersLoading(true)
    try {
      const res = await chitsApi.getAllEnrollments()
      const list = res.data.results || res.data || []
      // Non-member enrollments don't have a registered member
      setNonMemberEnrollments(list.filter(e => !e.member && (e.status === 'active' || e.status === 'awarded')))
    } catch (_) {
      message.error('Failed to load non-member subscribers.')
    }
    setNonMembersLoading(false)
  }, [])

  const handleWelfarePayerTypeChange = (type) => {
    setWelfarePayerType(type)
    form.setFieldsValue({ welfare_group: undefined, member: undefined, month_number: undefined, amount: undefined })
    if (type === 'non_member' && nonMemberEnrollments.length === 0) {
      loadNonMemberEnrollments()
    }
  }

  const handleWelfareEnrollmentSelect = (enrollmentId) => {
    const selected = nonMemberEnrollments.find(e => e.id === enrollmentId)
    if (selected) {
      const m = selected.next_pending_month || 1
      form.setFieldsValue({
        welfare_group: selected.id,
        member: undefined,
        month_number: m,
        amount: getWelfareDueForMonth(selected, m),
      })
    }
  }

  const handleCategoryChange = (val) => {
    setCategory(val)
    form.setFieldsValue({ category: val || undefined })
    if (val === 'welfare_payment') {
      setWelfarePayerType('member')
    }
    autofillFields(val, selectedMember, memberWelfares, memberLoans, memberMasavari)
  }

  // When a member is selected, load their active sub-systems (welfares, loans, masavari)
  const handleMemberChange = async (memberId) => {
    setSelectedMember(memberId)
    setMemberWelfares([])
    setMemberLoans([])
    setMemberMasavari(null)
    form.setFieldsValue({ welfare_group: undefined, loan: undefined, month_number: undefined, amount: undefined })

    if (!memberId) return

    setDetailsLoading(true)
    try {
      const [welfaresRes, loansRes, masavariRes] = await Promise.all([
        membersApi.getMemberChits(memberId),
        membersApi.getMemberLoans(memberId),
        membersApi.getMemberMasavari(memberId),
      ])

      const activeWelfares = (welfaresRes.data.results || welfaresRes.data).filter(w => w.status === 'active' || w.status === 'awarded')
      const activeLoans = (loansRes.data.results || loansRes.data).filter(l => l.status === 'active')
      const masavariData = masavariRes.data

      setMemberWelfares(activeWelfares)
      setMemberLoans(activeLoans)
      setMemberMasavari(masavariData)

      autofillFields(category, memberId, activeWelfares, activeLoans, masavariData)
    } catch (_) {
      message.error('Failed to load member program details.')
    }
    setDetailsLoading(false)
  }

  const handleWelfareGroupSelect = (enrollmentId) => {
    const selected = memberWelfares.find(w => w.id === enrollmentId)
    if (selected) {
      const m = selected.next_pending_month || 1
      form.setFieldsValue({
        month_number: m,
        amount: getWelfareDueForMonth(selected, m),
      })
    }
  }

  const handleLoanSelect = (loanId) => {
    const selected = memberLoans.find(l => l.id === loanId)
    if (selected) {
      form.setFieldsValue({
        month_number: selected.next_pending_instalment || undefined,
        amount: safeParseFloat(selected.emi_amount),
      })
    }
  }

  const handleFormSubmit = async (values) => {
    setSubmitting(true)
    try {
      const payload = {
        ...values,
        entry_type: entryType,
        date: values.date?.format('YYYY-MM-DD') || dayjs().format('YYYY-MM-DD')
      }

      await collectionsApi.createDailyEntry(payload)
      message.success('Collection entry recorded successfully.')
      form.resetFields(['amount', 'description', 'welfare_group', 'loan', 'curry', 'participant_id', 'month_number', 'receipt_no'])
      setSelectedMember(null)
      setSelectedCurry(null)
      setCurryParticipants([])
      setMemberWelfares([])
      setMemberLoans([])
      setMemberMasavari(null)
      loadEntries()
    } catch (err) {
      message.error(err?.response?.data?.message || 'Failed to record entry.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteEntry = (row) => {
    Modal.confirm({
      title: 'Are you sure you want to delete this collection entry?',
      content: (
        <div>
          <p>This will permanently delete the entry for <strong>₹{parseFloat(row.amount).toFixed(2)}</strong>.</p>
          <p style={{ color: '#ef4444', fontWeight: 600 }}>WARNING: This deletion will also automatically revert any associated loan repayments, welfare installment records, deposits, or masavari payments connected to this entry!</p>
        </div>
      ),
      okText: 'Yes, Delete',
      okType: 'danger',
      cancelText: 'No, Keep',
      async onOk() {
        try {
          await collectionsApi.deleteDailyEntry(row.id)
          message.success('Entry deleted and linked records reverted successfully.')
          loadEntries()
        } catch (err) {
          message.error(err?.response?.data?.message || 'Failed to delete entry.')
        }
      }
    })
  }

  const handleEditEntry = (row) => {
    setEditingEntry(row)
    editForm.setFieldsValue({
      amount: safeParseFloat(row.amount),
      payment_mode: row.payment_mode || 'cash',
      date: row.date ? dayjs(row.date) : dayjs(),
      description: row.description || '',
      receipt_no: row.receipt_no || '',
    })
    setEditModal(true)
  }

  const handleUpdateEntrySubmit = async () => {
    setSubmitting(true)
    try {
      const values = await editForm.validateFields()
      const payload = {
        ...values,
        date: values.date ? values.date.format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD'),
      }
      await collectionsApi.updateDailyEntry(editingEntry.id, payload)
      message.success('Collection entry updated successfully!')
      setEditModal(false)
      setEditingEntry(null)
      if (period === 'daily' && values.date && !values.date.isSame(filterDate, 'day')) {
        setFilterDate(values.date)
      } else {
        loadEntries()
      }
    } catch (err) {
      message.error(err?.response?.data?.message || 'Failed to update entry.')
    } finally {
      setSubmitting(false)
    }
  }

  // Build unified Transaction History (DailyEntry + OtherIncome + DistrictTransaction)
  const unifiedHistory = [
    ...(entries || []).map((r) => ({
      ...r,
      _rowKey: `de-${r.id}`,
      _source: 'daily_entry',
      _isNonMember: Boolean(r.is_non_member || r.member_no === 'Non-Member'),
      _isMember: Boolean(r.member),
      _raw: r,
    })),
    ...(historyOtherIncomes || []).map((oi) => ({
      id: oi.id,
      date: oi.date,
      created_at: oi.created_at,
      entry_type: 'income',
      category: 'other_income',
      member_name: oi.payer_name,
      member_no: oi.payer_type === 'member' ? oi.member_no : 'Non-Member',
      description: oi.description + (oi.remarks ? ` (${oi.remarks})` : ''),
      amount: oi.amount,
      payment_mode: oi.payment_mode,
      receipt_no: oi.receipt_no,
      recorded_by_name: oi.created_by_name,
      is_voided: oi.is_voided,
      void_reason: oi.void_reason,
      _rowKey: `oi-${oi.id}`,
      _source: 'other_income',
      _isNonMember: oi.payer_type === 'non_member',
      _isMember: oi.payer_type === 'member',
      _raw: oi,
    })),
    ...(historyDistrictTx || []).map((dt) => ({
      id: dt.id,
      date: dt.date,
      created_at: dt.created_at,
      entry_type: dt.transaction_type,
      category: dt.transaction_type === 'income' ? 'district_tcr_commission' : 'district_tcr_expense',
      member_name: dt.party_name || 'District / Unit',
      member_no: dt.payer_type === 'member' ? dt.member_no : (dt.payer_type === 'non_member' ? 'Non-Member' : 'District / TCR'),
      description: `${dt.heading}${dt.scheme_name ? ` [${dt.scheme_name}]` : ''}${dt.description ? ` — ${dt.description}` : ''}`,
      amount: dt.amount,
      payment_mode: dt.payment_mode,
      receipt_no: dt.receipt_no,
      recorded_by_name: dt.created_by_name,
      _rowKey: `dt-${dt.id}`,
      _source: 'district_tx',
      _isNonMember: dt.payer_type === 'non_member',
      _isMember: dt.payer_type === 'member',
      _raw: dt,
    })),
  ]
    .filter((row) => {
      if (historySourceFilter !== 'all' && row._source !== historySourceFilter) return false
      if (historyPayerFilter === 'member' && !row._isMember) return false
      if (historyPayerFilter === 'non_member' && !row._isNonMember) return false
      if (historySearch && historySearch.trim()) {
        const q = historySearch.trim().toLowerCase()
        const hay = [
          row.member_name,
          row.member_no,
          row.description,
          row.category,
          row.receipt_no,
        ].filter(Boolean).join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    .sort((a, b) => {
      const dateCmp = String(b.date || '').localeCompare(String(a.date || ''))
      if (dateCmp !== 0) return dateCmp
      return String(b.created_at || '').localeCompare(String(a.created_at || ''))
    })

  const columns = [
    {
      title: 'Date',
      dataIndex: 'date',
      key: 'date',
      render: (v) => formatDate(v)
    },
    {
      title: 'Type',
      dataIndex: 'entry_type',
      key: 'entry_type',
      render: (v, row) => (
        <Space direction="vertical" size={2}>
          <Tag color={v === 'income' ? 'success' : 'error'} style={{ textTransform: 'uppercase' }}>
            {v}
          </Tag>
          {row._source === 'other_income' && <Tag color="cyan" style={{ fontSize: 10 }}>Other Income</Tag>}
          {row._source === 'district_tx' && <Tag color="geekblue" style={{ fontSize: 10 }}>District TCR</Tag>}
          {row.is_voided && <Tag color="error" style={{ fontSize: 10 }}>VOIDED</Tag>}
        </Space>
      )
    },
    {
      title: 'Category',
      dataIndex: 'category',
      key: 'category',
      render: (v) => <Text style={{ textTransform: 'capitalize' }}>{(v || '').replace(/_/g, ' ')}</Text>
    },
    {
      title: 'Member / Non-Member & Description',
      key: 'description',
      render: (_, row) => (
        <div style={{ opacity: row.is_voided ? 0.6 : 1 }}>
          {row.member_name ? (
            <div>
              <Text strong delete={row.is_voided} style={{ color: row._isNonMember ? '#d97706' : '#2563eb' }}>
                {row.member_name}
              </Text>
              {row._isNonMember ? (
                <Tag color="orange" style={{ fontSize: 10, marginLeft: 8 }}>Non-Member</Tag>
              ) : row.member_no ? (
                <Text type="secondary" style={{ fontSize: 11, marginLeft: 8 }}>({row.member_no})</Text>
              ) : null}
            </div>
          ) : null}
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
            <Text delete={row.is_voided}>{row.description}</Text>
          </div>
          {row.is_voided && row.void_reason && (
            <div style={{ fontSize: 11, color: '#dc2626' }}>Void reason: {row.void_reason}</div>
          )}
        </div>
      )
    },
    {
      title: 'Amount',
      dataIndex: 'amount',
      key: 'amount',
      render: (v, row) => (
        <Text
          strong
          delete={row.is_voided}
          style={{ color: row.is_voided ? '#94a3b8' : (row.entry_type === 'income' ? '#16a34a' : '#dc2626') }}
        >
          {row.entry_type === 'income' ? '+' : '-'} {formatCurrency(v)}
        </Text>
      )
    },
    {
      title: 'Mode',
      dataIndex: 'payment_mode',
      key: 'payment_mode',
      render: (v, row) => (
        <div>
          <Tag color="blue">{(v || 'cash').replace(/_/g, ' ')}</Tag>
          {row.receipt_no && <div style={{ fontSize: 10, color: '#64748b' }}>Ref: {row.receipt_no}</div>}
        </div>
      )
    },
    {
      title: 'Recorded By',
      dataIndex: 'recorded_by_name',
      key: 'recorded_by_name',
    },
    canWrite ? {
      title: 'Action',
      key: 'action',
      render: (_, row) => {
        if (row._source === 'other_income') {
          return (
            <Space size={4}>
              {!row.is_voided && (
                <Tooltip title="Edit">
                  <Button type="text" icon={<EditOutlined />} onClick={() => openEditOtherIncome(row._raw)} />
                </Tooltip>
              )}
              <Tooltip title="Audit Trail">
                <Button type="text" icon={<HistoryOutlined />} onClick={() => { setAuditRecord(row._raw); setAuditModal(true) }} />
              </Tooltip>
              {!row.is_voided && (
                <Tooltip title="Void">
                  <Button type="text" danger icon={<StopOutlined />} onClick={() => openVoidOtherIncome(row._raw)} />
                </Tooltip>
              )}
            </Space>
          )
        }
        if (row._source === 'district_tx') {
          return (
            <Space size={4}>
              <Tooltip title="Edit">
                <Button type="text" icon={<EditOutlined />} onClick={() => openEditDistrictTx(row._raw)} />
              </Tooltip>
              <Popconfirm
                title="Delete this District transaction?"
                onConfirm={() => handleDeleteDistrictTx(row._raw.id)}
                okText="Delete"
                okButtonProps={{ danger: true }}
              >
                <Button type="text" danger icon={<DeleteOutlined />} />
              </Popconfirm>
            </Space>
          )
        }
        return (
          <Space>
            <Button
              type="text"
              icon={<EditOutlined />}
              onClick={() => handleEditEntry(row._raw)}
            />
            <Button
              type="text"
              danger
              icon={<DeleteOutlined />}
              onClick={() => handleDeleteEntry(row._raw)}
            />
          </Space>
        )
      }
    } : {}
  ].filter(c => Object.keys(c).length > 0)

  return (
    <div>
      <div className="page-header">
        <div>
          <Title level={3} style={{ color: 'var(--color-text-primary)', margin: 0 }}>Daily Collections Log</Title>
          <Text style={{ color: 'var(--color-text-secondary)' }}>Central ledger to manage incoming payments, outgoing expenses, and profit/loss</Text>
        </div>
      </div>

      {/* Summary Cards */}
      {summary && (
        <div style={{ marginBottom: 24 }}>
          <Row gutter={[16, 16]}>
            <Col xs={24} sm={8}>
              <Card bodyStyle={{ padding: 20 }} style={{ background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                <Statistic
                  title={<Text style={{ color: '#16a34a', fontWeight: 600 }}>Total Income</Text>}
                  value={parseFloat(summary.total_income || 0)}
                  prefix="₹"
                  valueStyle={{ color: '#16a34a', fontWeight: 700 }}
                  formatter={(v) => v.toLocaleString('en-IN')}
                />
              </Card>
            </Col>
            <Col xs={24} sm={8}>
              <Card bodyStyle={{ padding: 20 }} style={{ background: '#fef2f2', border: '1px solid #fecaca' }}>
                <Statistic
                  title={<Text style={{ color: '#dc2626', fontWeight: 600 }}>Total Expenses</Text>}
                  value={parseFloat(summary.total_expense || 0)}
                  prefix="₹"
                  valueStyle={{ color: '#dc2626', fontWeight: 700 }}
                  formatter={(v) => v.toLocaleString('en-IN')}
                />
              </Card>
            </Col>
            <Col xs={24} sm={8}>
              <Card bodyStyle={{ padding: 20 }} style={{
                background: parseFloat(summary.net_profit_loss || 0) >= 0 ? '#eff6ff' : '#fffbeb',
                border: parseFloat(summary.net_profit_loss || 0) >= 0 ? '1px solid #bfdbfe' : '1px solid #fde68a'
              }}>
                <Statistic
                  title={<Text style={{
                    color: parseFloat(summary.net_profit_loss || 0) >= 0 ? '#2563eb' : '#d97706',
                    fontWeight: 600
                  }}>Net Profit / Loss</Text>}
                  value={parseFloat(summary.net_profit_loss || 0)}
                  prefix="₹"
                  valueStyle={{
                    color: parseFloat(summary.net_profit_loss || 0) >= 0 ? '#2563eb' : '#d97706',
                    fontWeight: 700
                  }}
                  formatter={(v) => v.toLocaleString('en-IN')}
                />
              </Card>
            </Col>
          </Row>

          {/* Daily Collection Income Subtotals (Welfare + Loan + Other Income + District TCR) */}
          <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
            <Col xs={24} sm={12} md={6}>
              <Card size="small" style={{ borderColor: '#ddd6fe', background: '#f5f3ff' }}>
                <Text style={{ fontSize: 12, color: '#6d28d9', fontWeight: 600 }}>Welfare Collections</Text>
                <div style={{ fontSize: 18, fontWeight: 700, color: '#5b21b6' }}>
                  {formatCurrency(summary.welfare_total || 0)}
                </div>
              </Card>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Card size="small" style={{ borderColor: '#a5f3fc', background: '#ecfeff' }}>
                <Text style={{ fontSize: 12, color: '#0e7490', fontWeight: 600 }}>Loan Collections</Text>
                <div style={{ fontSize: 18, fontWeight: 700, color: '#155e75' }}>
                  {formatCurrency(summary.loan_total || 0)}
                </div>
              </Card>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Card size="small" style={{ borderColor: '#99f6e4', background: '#f0fdfa' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 12, color: '#0f766e', fontWeight: 600 }}>Other Income Subtotal</Text>
                  <Tag color="cyan" style={{ margin: 0 }}>{summary.other_income_count || 0} entries</Tag>
                </div>
                <div style={{ fontSize: 18, fontWeight: 700, color: '#115e59' }}>
                  {formatCurrency(summary.other_income_total || 0)}
                </div>
              </Card>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Card size="small" style={{ borderColor: '#bfdbfe', background: '#eff6ff' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 12, color: '#1e40af', fontWeight: 600 }}>District (TCR) Comm. / Exp.</Text>
                </div>
                <div style={{ fontSize: 14, fontWeight: 700 }}>
                  <span style={{ color: '#16a34a' }}>+{formatCurrency(summary.district_income_total || 0)}</span>
                  {' / '}
                  <span style={{ color: '#dc2626' }}>-{formatCurrency(summary.district_expense_total || 0)}</span>
                </div>
              </Card>
            </Col>
          </Row>
        </div>
      )}

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          /* --- TAB 1: ADD TRANSACTION --- */
          {
            key: 'entry',
            label: (
              <span>
                <PlusOutlined />
                Add Collection Entry
              </span>
            ),
            children: (
              <div>
              <Card title="New Collection or Expense Record" style={{ maxWidth: 800, margin: '0 auto' }}>
                <Form
                  form={form}
                  layout="vertical"
                  onFinish={handleFormSubmit}
                  initialValues={{ date: dayjs(), payment_mode: 'cash' }}
                >
                  <Row gutter={16}>
                    <Col xs={12}>
                      <Form.Item label="Transaction Type" required>
                        <Select value={entryType} onChange={(v) => { setEntryType(v); handleCategoryChange('') }}>
                          <Option value="income">Income (Incoming Cash / Payments)</Option>
                          <Option value="expense">Expense (Outgoing Payments / Cost)</Option>
                        </Select>
                      </Form.Item>
                    </Col>
                    <Col xs={12}>
                      <Form.Item label="Date" name="date" rules={[{ required: true }]}>
                        <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                      </Form.Item>
                    </Col>
                    <Col xs={24}>
                      <Form.Item label="Category" name="category" rules={[{ required: true }]}>
                        <Select placeholder="Select category" value={category} onChange={handleCategoryChange}>
                          {entryType === 'income' ? (
                            <>
                              <Option value="welfare_payment">Welfare Payment (Record installment paid by member)</Option>
                              <Option value="loan_emi">Loan EMI (Record repayment paid by member)</Option>
                              <Option value="masavari">Masavari / Monthly Fee (Record monthly membership fee)</Option>
                              <Option value="registration_fee">Registration Fee (Membership fee deposit)</Option>
                              <Option value="due">Due (Fines / Membership renewals)</Option>
                              <Option value="other_income">Other Income (Misc)</Option>
                            </>
                          ) : (
                            <>
                              <Option value="salary">Salary Expense</Option>
                              <Option value="rent">Rent Expense</Option>
                              <Option value="current_bill">Current Bill</Option>
                              <Option value="district_counsil">District Council</Option>
                              <Option value="cycle_expense">Cycle Expense</Option>
                              <Option value="printing_stationary">Printing & Stationary</Option>
                              <Option value="office_expense">Office Expense</Option>
                              <Option value="internet">Internet</Option>
                              <Option value="water">Water</Option>
                              <Option value="pothuyokam">Pothuyokam</Option>
                              <Option value="sitting_fees">Sitting Fees</Option>
                              <Option value="misc_expense">Miscellaneous Expense</Option>
                              <Option value="other_expense">Other Expense</Option>
                            </>
                          )}
                        </Select>
                      </Form.Item>
                    </Col>
                  </Row>

                  <Divider style={{ margin: '12px 0 20px' }} />

                  {/* Program selection block for member payments */}
                  {entryType === 'income' && ['welfare_payment', 'loan_emi', 'masavari', 'registration_fee', 'share_capital'].includes(category) && (
                    <div style={{ background: 'var(--color-bg-hover)', padding: '16px 20px', borderRadius: 8, marginBottom: 20, border: '1px solid var(--color-border)' }}>
                      <Title level={5} style={{ marginTop: 0, marginBottom: 12 }}>Link Payment</Title>
                      
                      {category === 'welfare_payment' && (
                        <div style={{ marginBottom: 16 }}>
                          <Text strong style={{ marginRight: 12 }}>Welfare Subscriber Type:</Text>
                          <Radio.Group value={welfarePayerType} onChange={(e) => handleWelfarePayerTypeChange(e.target.value)}>
                            <Radio value="member">Registered Member</Radio>
                            <Radio value="non_member">Non-Member Subscriber</Radio>
                          </Radio.Group>
                        </div>
                      )}

                      <Row gutter={16}>
                        {category === 'welfare_payment' && welfarePayerType === 'non_member' ? (
                          <Col xs={24} md={24}>
                            <Form.Item
                              label="Select Non-Member Subscriber & Token"
                              name="welfare_group"
                              rules={[{ required: true, message: 'Select subscriber/token' }]}
                            >
                              <Select
                                placeholder="Search non-member subscriber name or token..."
                                loading={nonMembersLoading}
                                onChange={handleWelfareEnrollmentSelect}
                                showSearch
                                filterOption={(input, option) =>
                                  String(option?.children ?? '').toLowerCase().includes(input.toLowerCase())
                                }
                              >
                                {nonMemberEnrollments.map((e) => (
                                  <Option key={e.id} value={e.id}>
                                    {`${e.non_member_name || ''} (Token #${e.ticket_number || ''}) · ${e.group_name || ''} (${e.group_no || ''})`}
                                  </Option>
                                ))}
                              </Select>
                            </Form.Item>
                          </Col>
                        ) : (
                          <>
                            <Col xs={24} md={12}>
                              <Form.Item
                                label="Select Member"
                                name="member"
                                rules={[{ required: true, message: 'Select member to update' }]}
                              >
                                <Select
                                  showSearch
                                  loading={membersLoading}
                                  filterOption={false}
                                  onSearch={loadMembersForSelect}
                                  onFocus={() => members.length === 0 && loadMembersForSelect('')}
                                  onChange={handleMemberChange}
                                  placeholder="Type name or number to search..."
                                >
                                  {members.map((m) => (
                                    <Option key={m.id} value={m.id}>
                                      {m.full_name} ({m.member_no})
                                    </Option>
                                  ))}
                                </Select>
                              </Form.Item>
                            </Col>

                            {category === 'welfare_payment' && (
                              <Col xs={24} md={12}>
                                <Form.Item
                                  label="Select Welfare Group / Token"
                                  name="welfare_group"
                                  rules={[{ required: true, message: 'Select welfare group' }]}
                                >
                                  <Select placeholder="Select welfare" loading={detailsLoading} onChange={handleWelfareGroupSelect}>
                                    {memberWelfares.map((w) => (
                                      <Option key={w.id} value={w.id}>
                                        {w.group_name} ({w.group_no}) · Token #{w.ticket_number}
                                      </Option>
                                    ))}
                                  </Select>
                                </Form.Item>
                              </Col>
                            )}
                          </>
                        )}

                        {category === 'loan_emi' && (
                          <Col xs={24} md={12}>
                            <Form.Item
                              label="Select Active Loan"
                              name="loan"
                              rules={[{ required: true, message: 'Select loan' }]}
                            >
                               <Select placeholder="Select loan" loading={detailsLoading} onChange={handleLoanSelect}>
                                 {memberLoans.map((l) => (
                                   <Option key={l.id} value={l.id}>
                                     {l.loan_no} ({l.loan_type}) · Outstanding: ₹{l.outstanding_balance}
                                   </Option>
                                 ))}
                               </Select>
                            </Form.Item>
                          </Col>
                        )}

                        {['welfare_payment', 'loan_emi', 'masavari'].includes(category) && (
                          <Col xs={12}>
                            <Form.Item
                              label="Month / Instalment Number"
                              name="month_number"
                              rules={[{ required: true, message: 'Enter number' }]}
                            >
                              <InputNumber
                                min={1}
                                style={{ width: '100%' }}
                                placeholder="e.g. 1"
                                onChange={(val) => {
                                  if (category === 'welfare_payment') {
                                    handleWelfareMonthChange(val)
                                  }
                                }}
                              />
                            </Form.Item>
                          </Col>
                        )}
                      </Row>
                    </div>
                  )}

                  <Row gutter={16}>
                    <Col xs={12}>
                      <Form.Item label="Amount (₹)" name="amount" rules={[{ required: true, message: 'Enter amount' }]}>
                        <InputNumber min={0} style={{ width: '100%' }} prefix="₹" placeholder="0.00" />
                      </Form.Item>
                    </Col>
                    <Col xs={12}>
                      <Form.Item label="Payment Mode" name="payment_mode" rules={[{ required: true }]}>
                        <Select>
                          <Option value="cash">Cash</Option>
                          <Option value="bank_transfer">Bank Transfer</Option>
                          <Option value="upi">UPI</Option>
                          <Option value="cheque">Cheque</Option>
                        </Select>
                      </Form.Item>
                    </Col>
                    <Col xs={24}>
                      <Form.Item label="Receipt / Voucher No (optional)" name="receipt_no">
                        <Input placeholder="Receipt number or transaction ref" />
                      </Form.Item>
                    </Col>
                    <Col xs={24}>
                      <Form.Item label="Description (optional)" name="description">
                        <TextArea rows={2} placeholder="Voucher description, details, or notes..." />
                      </Form.Item>
                    </Col>
                  </Row>

                  <Form.Item style={{ marginTop: 16 }}>
                    <Button type="primary" htmlType="submit" loading={submitting} disabled={!canWrite} style={{ width: '100%' }}>
                      Record Entry
                    </Button>
                  </Form.Item>
                </Form>
              </Card>

              {/* ─── SEPARATE SECTION: OTHER INCOME (Old Welfares / Old Loans / Misc) ─── */}
              <Card
                title={
                  <Space>
                    <DollarOutlined style={{ color: '#0d9488' }} />
                    <span>Other Income</span>
                    <Tag color="cyan">Old Welfares · Old Loans · Misc Receipts</Tag>
                  </Space>
                }
                style={{ maxWidth: 1000, margin: '24px auto 0', border: '1px solid #99f6e4' }}
              >
                <Form
                  form={otherIncomeForm}
                  layout="vertical"
                  onFinish={handleOtherIncomeSubmit}
                  initialValues={{ date: dayjs(), payment_mode: 'cash' }}
                >
                  <Row gutter={16}>
                    <Col xs={24} sm={8}>
                      <Form.Item label="Date" name="date" rules={[{ required: true, message: 'Select date' }]}>
                        <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={8}>
                      <Form.Item label="Payer Type" required>
                        <Radio.Group
                          value={otherIncomePayerType}
                          onChange={(e) => {
                            setOtherIncomePayerType(e.target.value)
                            otherIncomeForm.setFieldsValue({ member: undefined, payer_name: '' })
                          }}
                        >
                          <Radio value="member">Member</Radio>
                          <Radio value="non_member">Non-member</Radio>
                        </Radio.Group>
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={8}>
                      <Form.Item label="Payment Mode" name="payment_mode" rules={[{ required: true }]}>
                        <Select>
                          <Option value="cash">Cash</Option>
                          <Option value="bank_transfer">Bank Transfer</Option>
                          <Option value="upi">UPI</Option>
                          <Option value="cheque">Cheque</Option>
                        </Select>
                      </Form.Item>
                    </Col>

                    {otherIncomePayerType === 'member' ? (
                      <Col xs={24} sm={12}>
                        <Form.Item
                          label="Payer Name (Member)"
                          name="member"
                          rules={[{ required: true, message: 'Select a member' }]}
                        >
                          <Select
                            showSearch
                            loading={membersLoading}
                            filterOption={false}
                            onSearch={loadMembersForSelect}
                            onFocus={() => members.length === 0 && loadMembersForSelect('')}
                            placeholder="Search member by name or number..."
                          >
                            {members.map((m) => (
                              <Option key={m.id} value={m.id}>
                                {m.full_name} ({m.member_no})
                              </Option>
                            ))}
                          </Select>
                        </Form.Item>
                      </Col>
                    ) : (
                      <Col xs={24} sm={12}>
                        <Form.Item
                          label="Payer Name (Non-member)"
                          name="payer_name"
                          rules={[{ required: true, whitespace: true, message: 'Enter payer name' }]}
                        >
                          <Input placeholder="Enter payer full name..." />
                        </Form.Item>
                      </Col>
                    )}

                    <Col xs={24} sm={12}>
                      <Form.Item
                        label="Payment Type / Description"
                        name="description"
                        rules={[{ required: true, whitespace: true, message: 'Enter payment type or description' }]}
                      >
                        <AutoComplete
                          options={otherIncomeDescOptions}
                          placeholder='e.g. Old Welfare — W-005 repayment, Previous loan settlement'
                          allowClear
                          filterOption={(inputValue, option) =>
                            option.value.toUpperCase().includes(inputValue.toUpperCase())
                          }
                        />
                      </Form.Item>
                    </Col>

                    <Col xs={24} sm={8}>
                      <Form.Item
                        label="Amount (₹)"
                        name="amount"
                        rules={[
                          { required: true, message: 'Enter amount' },
                          {
                            validator: (_, val) =>
                              val && parseFloat(val) > 0
                                ? Promise.resolve()
                                : Promise.reject(new Error('Amount must be greater than 0')),
                          },
                        ]}
                      >
                        <InputNumber min={0.01} step={1} style={{ width: '100%' }} prefix="₹" placeholder="0.00" />
                      </Form.Item>
                    </Col>

                    <Col xs={24} sm={8}>
                      <Form.Item label="Receipt Number (optional)" name="receipt_no">
                        <Input placeholder="Optional receipt / ref no" />
                      </Form.Item>
                    </Col>

                    <Col xs={24} sm={8}>
                      <Form.Item label="Remarks (optional)" name="remarks">
                        <Input placeholder="Additional notes..." />
                      </Form.Item>
                    </Col>
                  </Row>

                  <Button
                    type="primary"
                    htmlType="submit"
                    icon={<PlusOutlined />}
                    loading={otherIncomeSubmitting}
                    disabled={!canWrite}
                    style={{ background: '#0d9488', borderColor: '#0d9488' }}
                  >
                    Add Other Income Entry
                  </Button>
                </Form>

                <Divider style={{ margin: '20px 0 16px' }} />

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
                  <Space wrap>
                    <Text strong>Other Income Entries for:</Text>
                    <DatePicker
                      value={otherIncomeDate}
                      onChange={(d) => d && setOtherIncomeDate(d)}
                      format="DD/MM/YYYY"
                      allowClear={false}
                    />
                  </Space>
                  <div style={{ background: '#f0fdfa', border: '1px solid #99f6e4', padding: '6px 14px', borderRadius: 8 }}>
                    <Text style={{ color: '#0f766e', fontWeight: 600 }}>
                      Other Income Subtotal ({otherIncomeDate.format('DD/MM/YYYY')}):{' '}
                    </Text>
                    <Text strong style={{ color: '#0f766e', fontSize: 16 }}>
                      {formatCurrency(otherIncomeSubtotal)}
                    </Text>
                  </div>
                </div>

                <Table
                  dataSource={otherIncomes}
                  rowKey="id"
                  size="small"
                  loading={otherIncomeLoading}
                  pagination={false}
                  scroll={{ x: true }}
                  locale={{ emptyText: 'No Other Income entries recorded for this date.' }}
                  columns={[
                    {
                      title: 'Payer',
                      key: 'payer',
                      render: (_, row) => (
                        <div style={{ opacity: row.is_voided ? 0.6 : 1 }}>
                          <Text strong delete={row.is_voided}>{row.payer_name}</Text>
                          <div>
                            {row.payer_type === 'member' ? (
                              <Tag color="blue" style={{ fontSize: 10 }}>Member {row.member_no ? `(${row.member_no})` : ''}</Tag>
                            ) : (
                              <Tag color="default" style={{ fontSize: 10 }}>Non-member</Tag>
                            )}
                          </div>
                        </div>
                      ),
                    },
                    {
                      title: 'Description',
                      dataIndex: 'description',
                      render: (v, row) => (
                        <div style={{ opacity: row.is_voided ? 0.6 : 1 }}>
                          <Text delete={row.is_voided}>{v}</Text>
                          {row.remarks && <div style={{ fontSize: 11, color: '#64748b' }}>{row.remarks}</div>}
                          {row.is_voided && (
                            <div style={{ fontSize: 11, color: '#dc2626', marginTop: 2 }}>
                              Voided reason: {row.void_reason}
                            </div>
                          )}
                        </div>
                      ),
                    },
                    {
                      title: 'Mode / Receipt',
                      key: 'mode',
                      render: (_, row) => (
                        <div>
                          <Tag color="cyan" style={{ textTransform: 'capitalize' }}>{row.payment_mode?.replace(/_/g, ' ')}</Tag>
                          {row.receipt_no && <div style={{ fontSize: 11, color: '#64748b' }}>Ref: {row.receipt_no}</div>}
                        </div>
                      ),
                    },
                    {
                      title: 'Amount',
                      dataIndex: 'amount',
                      align: 'right',
                      render: (v, row) => (
                        <Text
                          strong
                          delete={row.is_voided}
                          style={{ color: row.is_voided ? '#94a3b8' : '#0f766e' }}
                        >
                          {formatCurrency(v)}
                        </Text>
                      ),
                    },
                    {
                      title: 'Status',
                      key: 'status',
                      render: (_, row) => (
                        <Space direction="vertical" size={2}>
                          {row.is_voided ? (
                            <Tag color="error">VOIDED</Tag>
                          ) : (
                            <Tag color="success">Active</Tag>
                          )}
                          {row.audit_logs && row.audit_logs.length > 0 && (
                            <Tag color="orange" style={{ fontSize: 10 }}>
                              {row.audit_logs.filter(l => l.action === 'edit').length} edit(s)
                            </Tag>
                          )}
                        </Space>
                      ),
                    },
                    {
                      title: 'Action',
                      key: 'action',
                      render: (_, row) => (
                        <Space size={4}>
                          {canWrite && !row.is_voided && (
                            <Tooltip title="Edit entry">
                              <Button
                                type="text"
                                size="small"
                                icon={<EditOutlined />}
                                onClick={() => openEditOtherIncome(row)}
                              />
                            </Tooltip>
                          )}
                          <Tooltip title="View audit trail">
                            <Button
                              type="text"
                              size="small"
                              icon={<HistoryOutlined />}
                              onClick={() => { setAuditRecord(row); setAuditModal(true) }}
                            />
                          </Tooltip>
                          {canWrite && !row.is_voided && (
                            <Tooltip title="Void / Cancel entry">
                              <Button
                                type="text"
                                size="small"
                                danger
                                icon={<StopOutlined />}
                                onClick={() => openVoidOtherIncome(row)}
                              />
                            </Tooltip>
                          )}
                        </Space>
                      ),
                    },
                  ]}
                />
              </Card>

              {/* ─── SEPARATE SECTION: DISTRICT (TCR) COMMISSION / INCOME & EXPENSES ─── */}
              <Card
                title={
                  <Space>
                    <ApartmentOutlined style={{ color: '#2563eb' }} />
                    <span>District (TCR) Commission &amp; Expenses</span>
                    <Tag color="geekblue">District Welfare Commission · Remittances · Expenses</Tag>
                  </Space>
                }
                style={{ maxWidth: 1000, margin: '24px auto 0', border: '1px solid #bfdbfe' }}
              >
                <Form
                  form={districtTxForm}
                  layout="vertical"
                  onFinish={handleDistrictTxSubmit}
                  initialValues={{ date: dayjs(), payment_mode: 'cash' }}
                >
                  <Row gutter={16}>
                    <Col xs={24} sm={8}>
                      <Form.Item label="Transaction Type" required>
                        <Radio.Group
                          value={districtTxType}
                          onChange={(e) => setDistrictTxType(e.target.value)}
                        >
                          <Radio.Button value="income">Income / Commission</Radio.Button>
                          <Radio.Button value="expense">Expense</Radio.Button>
                        </Radio.Group>
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={8}>
                      <Form.Item label="Date" name="date" rules={[{ required: true, message: 'Select date' }]}>
                        <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={8}>
                      <Form.Item label="Payment Mode" name="payment_mode" rules={[{ required: true }]}>
                        <Select>
                          <Option value="cash">Cash</Option>
                          <Option value="bank_transfer">Bank Transfer</Option>
                          <Option value="upi">UPI</Option>
                          <Option value="cheque">Cheque</Option>
                        </Select>
                      </Form.Item>
                    </Col>

                    <Col xs={24} sm={12}>
                      <Form.Item
                        label={districtTxType === 'income' ? 'Heading / Income Source (From where it comes)' : 'Heading / Expense Destination (To where it goes)'}
                        name="heading"
                        rules={[{ required: true, whitespace: true, message: 'Enter heading' }]}
                      >
                        <AutoComplete
                          options={districtHeadingOptions(districtTxType)}
                          placeholder={districtTxType === 'income' ? 'e.g. District Welfare Commission — TCR' : 'e.g. Remittance to TCR District Office'}
                          allowClear
                          filterOption={(inputValue, option) =>
                            option.value.toUpperCase().includes(inputValue.toUpperCase())
                          }
                        />
                      </Form.Item>
                    </Col>

                    <Col xs={24} sm={12}>
                      <Form.Item label="District Scheme (optional)" name="district_scheme">
                        <Select allowClear placeholder="Link to a district scheme (optional)">
                          {districtSchemes.map((s) => (
                            <Option key={s.id} value={s.id}>{s.name} {s.scheme_code ? `(${s.scheme_code})` : ''}</Option>
                          ))}
                        </Select>
                      </Form.Item>
                    </Col>

                    <Col xs={24} sm={12}>
                      <Form.Item label={districtTxType === 'income' ? 'Paid By / Party Type' : 'Paid To / Party Type'} required>
                        <Radio.Group
                          value={districtPayerType}
                          onChange={(e) => {
                            setDistrictPayerType(e.target.value)
                            districtTxForm.setFieldsValue({ member: undefined, party_name: '' })
                          }}
                        >
                          <Radio value="member">Member</Radio>
                          <Radio value="non_member">Non-member</Radio>
                          <Radio value="other">District / Unit</Radio>
                        </Radio.Group>
                      </Form.Item>
                    </Col>

                    {districtPayerType === 'member' ? (
                      <Col xs={24} sm={12}>
                        <Form.Item label="Member Name" name="member" rules={[{ required: true, message: 'Select a member' }]}>
                          <Select
                            showSearch
                            loading={membersLoading}
                            filterOption={false}
                            onSearch={loadMembersForSelect}
                            onFocus={() => members.length === 0 && loadMembersForSelect('')}
                            placeholder="Search member by name or number..."
                          >
                            {members.map((m) => (
                              <Option key={m.id} value={m.id}>{m.full_name} ({m.member_no})</Option>
                            ))}
                          </Select>
                        </Form.Item>
                      </Col>
                    ) : (
                      <Col xs={24} sm={12}>
                        <Form.Item
                          label={districtPayerType === 'non_member' ? 'Person Name (Non-member)' : 'Name / Office / Payee (optional)'}
                          name="party_name"
                          rules={districtPayerType === 'non_member' ? [{ required: true, whitespace: true, message: 'Enter name' }] : []}
                        >
                          <Input placeholder={districtPayerType === 'non_member' ? 'Enter full name...' : 'e.g. TCR District Welfare Committee'} />
                        </Form.Item>
                      </Col>
                    )}

                    <Col xs={24} sm={8}>
                      <Form.Item
                        label="Amount (₹)"
                        name="amount"
                        rules={[
                          { required: true, message: 'Enter amount' },
                          {
                            validator: (_, val) =>
                              val && parseFloat(val) > 0
                                ? Promise.resolve()
                                : Promise.reject(new Error('Amount must be greater than 0')),
                          },
                        ]}
                      >
                        <InputNumber min={0.01} step={1} style={{ width: '100%' }} prefix="₹" placeholder="0.00" />
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={8}>
                      <Form.Item label="Receipt / Voucher No (optional)" name="receipt_no">
                        <Input placeholder="Optional ref no" />
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={8}>
                      <Form.Item label="Remarks (optional)" name="remarks">
                        <Input placeholder="Additional notes..." />
                      </Form.Item>
                    </Col>
                    <Col xs={24}>
                      <Form.Item label="Description" name="description">
                        <Input placeholder="Details about the commission / district welfare / expense..." />
                      </Form.Item>
                    </Col>
                  </Row>

                  <Button
                    type="primary"
                    htmlType="submit"
                    icon={<PlusOutlined />}
                    loading={districtTxSubmitting}
                    disabled={!canWrite}
                    style={{
                      background: districtTxType === 'income' ? '#1e40af' : '#dc2626',
                      borderColor: districtTxType === 'income' ? '#1e40af' : '#dc2626',
                    }}
                  >
                    {districtTxType === 'income' ? 'Add District Commission / Income' : 'Add District Expense'}
                  </Button>
                </Form>

                <Divider style={{ margin: '20px 0 16px' }} />

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
                  <Space wrap>
                    <Text strong>District (TCR) Entries for:</Text>
                    <DatePicker
                      value={districtTxDate}
                      onChange={(d) => d && setDistrictTxDate(d)}
                      format="DD/MM/YYYY"
                      allowClear={false}
                    />
                  </Space>
                  <Space wrap>
                    <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '4px 12px', borderRadius: 8 }}>
                      <Text style={{ color: '#16a34a', fontWeight: 600 }}>Income: {formatCurrency(districtTxTotals.total_income)}</Text>
                    </div>
                    <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: '4px 12px', borderRadius: 8 }}>
                      <Text style={{ color: '#dc2626', fontWeight: 600 }}>Expense: {formatCurrency(districtTxTotals.total_expense)}</Text>
                    </div>
                  </Space>
                </div>

                <Table
                  dataSource={districtTransactions}
                  rowKey="id"
                  size="small"
                  loading={districtTxLoading}
                  pagination={false}
                  scroll={{ x: true }}
                  locale={{ emptyText: 'No District (TCR) entries recorded for this date.' }}
                  columns={[
                    {
                      title: 'Type',
                      dataIndex: 'transaction_type',
                      render: (v) => (
                        <Tag color={v === 'income' ? 'success' : 'error'}>
                          {v === 'income' ? 'INCOME' : 'EXPENSE'}
                        </Tag>
                      ),
                    },
                    {
                      title: 'Heading & Description',
                      key: 'heading',
                      render: (_, row) => (
                        <div>
                          <Text strong>{row.heading}</Text>
                          {row.scheme_name && <div><Tag color="blue" style={{ fontSize: 10 }}>{row.scheme_name}</Tag></div>}
                          {row.description && <div style={{ fontSize: 11, color: '#64748b' }}>{row.description}</div>}
                        </div>
                      ),
                    },
                    {
                      title: 'Name / Party',
                      key: 'party',
                      render: (_, row) => (
                        <div>
                          <Text>{row.party_name || '—'}</Text>
                          <div>
                            {row.payer_type === 'member' ? (
                              <Tag color="blue" style={{ fontSize: 10 }}>Member {row.member_no ? `(${row.member_no})` : ''}</Tag>
                            ) : row.payer_type === 'non_member' ? (
                              <Tag color="orange" style={{ fontSize: 10 }}>Non-member</Tag>
                            ) : (
                              <Tag color="default" style={{ fontSize: 10 }}>District / Unit</Tag>
                            )}
                          </div>
                        </div>
                      ),
                    },
                    {
                      title: 'Mode / Ref',
                      key: 'mode',
                      render: (_, row) => (
                        <div>
                          <Tag color="cyan" style={{ textTransform: 'capitalize' }}>{(row.payment_mode || 'cash').replace(/_/g, ' ')}</Tag>
                          {row.receipt_no && <div style={{ fontSize: 11, color: '#64748b' }}>Ref: {row.receipt_no}</div>}
                        </div>
                      ),
                    },
                    {
                      title: 'Amount',
                      dataIndex: 'amount',
                      align: 'right',
                      render: (v, row) => (
                        <Text strong style={{ color: row.transaction_type === 'income' ? '#16a34a' : '#dc2626' }}>
                          {row.transaction_type === 'income' ? '+' : '-'} {formatCurrency(v)}
                        </Text>
                      ),
                    },
                    canWrite ? {
                      title: 'Action',
                      key: 'action',
                      render: (_, row) => (
                        <Space size={4}>
                          <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openEditDistrictTx(row)} />
                          <Popconfirm
                            title="Delete this District entry?"
                            onConfirm={() => handleDeleteDistrictTx(row.id)}
                            okText="Delete"
                            okButtonProps={{ danger: true }}
                          >
                            <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                          </Popconfirm>
                        </Space>
                      ),
                    } : {},
                  ].filter(c => Object.keys(c).length > 0)}
                />
              </Card>
            </div>
          )
        },
          /* --- TAB 2: HISTORY LIST --- */
          {
            key: 'history',
            label: (
              <span>
                <UnorderedListOutlined />
                Transaction History
              </span>
            ),
            children: (
              <div>
                <Card style={{ marginBottom: 16 }}>
                  <Space wrap size={16}>
                    <Text strong>Filter by:</Text>
                    <Select value={period} onChange={setPeriod} style={{ width: 120 }}>
                      <Option value="daily">Daily</Option>
                      <Option value="monthly">Monthly</Option>
                      <Option value="yearly">Yearly</Option>
                      <Option value="all">All Dates</Option>
                    </Select>
                    {period === 'daily' && (
                      <DatePicker value={filterDate} onChange={(d) => d && setFilterDate(d)} format="DD/MM/YYYY" allowClear={false} />
                    )}
                    {period === 'monthly' && (
                      <DatePicker picker="month" value={filterMonth} onChange={(m) => m && setFilterMonth(m)} format="MMM YYYY" allowClear={false} />
                    )}
                    {period === 'yearly' && (
                      <DatePicker picker="year" value={filterMonth} onChange={(y) => y && setFilterMonth(y)} format="YYYY" allowClear={false} />
                    )}
                    <Select value={historySourceFilter} onChange={setHistorySourceFilter} style={{ width: 170 }}>
                      <Option value="all">All Sources</Option>
                      <Option value="daily_entry">Regular Collections</Option>
                      <Option value="other_income">Other Income</Option>
                      <Option value="district_tx">District (TCR)</Option>
                    </Select>
                    <Select value={historyPayerFilter} onChange={setHistoryPayerFilter} style={{ width: 160 }}>
                      <Option value="all">All Payers</Option>
                      <Option value="member">Members Only</Option>
                      <Option value="non_member">Non-Members Only</Option>
                    </Select>
                    <Input.Search
                      placeholder="Search name, non-member, desc..."
                      allowClear
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      style={{ width: 220 }}
                    />
                    <Button type="primary" icon={<SearchOutlined />} onClick={loadEntries}>
                      Search
                    </Button>
                  </Space>
                </Card>

                <Table
                  dataSource={unifiedHistory}
                  columns={columns}
                  rowKey="_rowKey"
                  loading={loading}
                  pagination={{ pageSize: 20 }}
                  scroll={{ x: true }}
                />
              </div>
            )
          },
          /* --- TAB 3: BREAKDOWN & SUMMARY --- */
          {
            key: 'breakdown',
            label: (
              <span>
                <BarChartOutlined />
                P&L Breakdown
              </span>
            ),
            children: (
              <div>
                <Card title="Category Summary Breakdown" loading={loading}>
                  <Table
                    dataSource={summary?.categories || []}
                    rowKey="category"
                    pagination={false}
                    columns={[
                      {
                        title: 'Category',
                        dataIndex: 'category',
                        render: (v) => <Text strong style={{ textTransform: 'capitalize' }}>{v.replace(/_/g, ' ')}</Text>
                      },
                      {
                        title: 'Flow Type',
                        dataIndex: 'entry_type',
                        render: (v) => (
                          <Tag color={v === 'income' ? 'success' : 'error'} style={{ textTransform: 'uppercase' }}>
                            {v}
                          </Tag>
                        )
                      },
                      {
                        title: 'Total Sum',
                        dataIndex: 'total',
                        render: (v, row) => (
                          <Text strong style={{ color: row.entry_type === 'income' ? '#16a34a' : '#dc2626' }}>
                            {formatCurrency(v)}
                          </Text>
                        )
                      }
                    ]}
                  />
                </Card>
              </div>
            )
          }
        ]}
      />
      {/* Edit Entry Modal */}
      <Modal
        title="Edit Collection Entry"
        open={editModal}
        onCancel={() => { setEditModal(false); setEditingEntry(null) }}
        onOk={handleUpdateEntrySubmit}
        confirmLoading={submitting}
        okText="Save Changes"
        width={500}
      >
        <Form form={editForm} layout="vertical">
          {editingEntry && (
            <div style={{ marginBottom: 16, background: 'var(--color-bg-hover)', padding: 12, borderRadius: 6, border: '1px solid var(--color-border)' }}>
              <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
                Category: <strong style={{ textTransform: 'capitalize' }}>{editingEntry.category?.replace(/_/g, ' ')}</strong> ({editingEntry.entry_type})
              </Text>
              {editingEntry.member_name && (
                <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 4 }}>
                  Member: <strong>{editingEntry.member_name} ({editingEntry.member_no})</strong>
                </Text>
              )}
            </div>
          )}
          <Row gutter={16}>
            <Col xs={12}>
              <Form.Item label="Amount (₹)" name="amount" rules={[{ required: true, message: 'Enter amount' }]}>
                <InputNumber min={0} style={{ width: '100%' }} prefix="₹" />
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item label="Payment Mode" name="payment_mode" rules={[{ required: true }]}>
                <Select>
                  <Option value="cash">Cash</Option>
                  <Option value="bank_transfer">Bank Transfer</Option>
                  <Option value="upi">UPI</Option>
                  <Option value="cheque">Cheque</Option>
                </Select>
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item label="Date" name="date" rules={[{ required: true }]}>
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item label="Receipt / Voucher No" name="receipt_no">
                <Input placeholder="Receipt ref" />
              </Form.Item>
            </Col>
            <Col xs={24}>
              <Form.Item label="Description (optional)" name="description">
                <TextArea rows={2} placeholder="Description or details..." />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>

      {/* Edit Other Income Modal */}
      <Modal
        title="Edit Other Income Entry"
        open={editOtherIncomeModal}
        onCancel={() => { setEditOtherIncomeModal(false); setEditingOtherIncome(null) }}
        onOk={handleUpdateOtherIncome}
        confirmLoading={otherIncomeSubmitting}
        okText="Save Changes"
        width={600}
      >
        <Form form={editOtherIncomeForm} layout="vertical">
          <Row gutter={16}>
            <Col xs={12}>
              <Form.Item label="Date" name="date" rules={[{ required: true }]}>
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item label="Payer Type" required>
                <Radio.Group
                  value={editOtherIncomePayerType}
                  onChange={(e) => {
                    setEditOtherIncomePayerType(e.target.value)
                    editOtherIncomeForm.setFieldsValue({ member: undefined, payer_name: '' })
                  }}
                >
                  <Radio value="member">Member</Radio>
                  <Radio value="non_member">Non-member</Radio>
                </Radio.Group>
              </Form.Item>
            </Col>
            {editOtherIncomePayerType === 'member' ? (
              <Col xs={24}>
                <Form.Item label="Select Member" name="member" rules={[{ required: true, message: 'Select a member' }]}>
                  <Select
                    showSearch
                    loading={membersLoading}
                    filterOption={false}
                    onSearch={loadMembersForSelect}
                    onFocus={() => members.length === 0 && loadMembersForSelect('')}
                    placeholder="Search member..."
                  >
                    {members.map((m) => (
                      <Option key={m.id} value={m.id}>{m.full_name} ({m.member_no})</Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
            ) : (
              <Col xs={24}>
                <Form.Item label="Payer Name (Non-member)" name="payer_name" rules={[{ required: true, whitespace: true, message: 'Enter payer name' }]}>
                  <Input />
                </Form.Item>
              </Col>
            )}
            <Col xs={24}>
              <Form.Item label="Payment Type / Description" name="description" rules={[{ required: true, whitespace: true }]}>
                <AutoComplete options={otherIncomeDescOptions} />
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item
                label="Amount (₹)"
                name="amount"
                rules={[
                  { required: true, message: 'Enter amount' },
                  {
                    validator: (_, val) =>
                      val && parseFloat(val) > 0
                        ? Promise.resolve()
                        : Promise.reject(new Error('Amount must be greater than 0')),
                  },
                ]}
              >
                <InputNumber min={0.01} step={1} style={{ width: '100%' }} prefix="₹" />
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item label="Payment Mode" name="payment_mode" rules={[{ required: true }]}>
                <Select>
                  <Option value="cash">Cash</Option>
                  <Option value="bank_transfer">Bank Transfer</Option>
                  <Option value="upi">UPI</Option>
                  <Option value="cheque">Cheque</Option>
                </Select>
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item label="Receipt Number" name="receipt_no">
                <Input />
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item label="Remarks" name="remarks">
                <Input />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>

      {/* Void Other Income Modal */}
      <Modal
        title="Void / Cancel Other Income Entry"
        open={voidOtherIncomeModal}
        onCancel={() => { setVoidOtherIncomeModal(false); setVoidingOtherIncome(null); setVoidReason('') }}
        onOk={handleConfirmVoidOtherIncome}
        confirmLoading={otherIncomeSubmitting}
        okText="Confirm Void"
        okButtonProps={{ danger: true }}
      >
        {voidingOtherIncome && (
          <div style={{ marginBottom: 16 }}>
            <p>
              You are about to void the Other Income entry from <strong>{voidingOtherIncome.payer_name}</strong> for{' '}
              <strong>{formatCurrency(voidingOtherIncome.amount)}</strong> ({voidingOtherIncome.description}).
            </p>
            <Text type="secondary" style={{ fontSize: 12 }}>
              Note: This record will remain visible for audit purposes but will be marked as VOIDED and excluded from all totals.
            </Text>
          </div>
        )}
        <Form layout="vertical">
          <Form.Item label="Void Reason" required>
            <TextArea
              rows={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Enter reason for voiding/cancelling this entry..."
            />
          </Form.Item>
        </Form>
      </Modal>

      {/* Other Income Audit Trail Modal */}
      <Modal
        title={`Audit Trail — ${auditRecord?.payer_name || ''}`}
        open={auditModal}
        onCancel={() => { setAuditModal(false); setAuditRecord(null) }}
        footer={<Button onClick={() => { setAuditModal(false); setAuditRecord(null) }}>Close</Button>}
        width={650}
      >
        {auditRecord && (
          <div>
            <div style={{ marginBottom: 12, fontSize: 12, color: '#64748b' }}>
              Created by: <strong>{auditRecord.created_by_name || 'System'}</strong> on{' '}
              {dayjs(auditRecord.created_at).format('DD/MM/YYYY hh:mm A')}
              {auditRecord.is_voided && (
                <div style={{ color: '#dc2626', marginTop: 4 }}>
                  Voided by: <strong>{auditRecord.voided_by_name || 'Admin'}</strong> on{' '}
                  {auditRecord.voided_at ? dayjs(auditRecord.voided_at).format('DD/MM/YYYY hh:mm A') : ''} — Reason: {auditRecord.void_reason}
                </div>
              )}
            </div>
            {auditRecord.audit_logs && auditRecord.audit_logs.length > 0 ? (
              <Table
                dataSource={auditRecord.audit_logs}
                rowKey="id"
                size="small"
                pagination={false}
                columns={[
                  {
                    title: 'Action',
                    dataIndex: 'action',
                    render: (v) => <Tag color={v === 'void' ? 'error' : 'orange'}>{v?.toUpperCase()}</Tag>,
                  },
                  {
                    title: 'Changes (Original → New)',
                    key: 'changes',
                    render: (_, log) => (
                      <div style={{ fontSize: 12 }}>
                        {Object.keys(log.new_values || {}).map((field) => (
                          <div key={field}>
                            <strong style={{ textTransform: 'capitalize' }}>{field.replace(/_/g, ' ')}:</strong>{' '}
                            <Text delete type="secondary">{String(log.previous_values?.[field] ?? '—')}</Text> →{' '}
                            <Text strong>{String(log.new_values?.[field] ?? '—')}</Text>
                          </div>
                        ))}
                      </div>
                    ),
                  },
                  {
                    title: 'Changed By / Time',
                    key: 'who',
                    render: (_, log) => (
                      <div style={{ fontSize: 11 }}>
                        <div>{log.changed_by_name || 'Admin'}</div>
                        <div style={{ color: '#64748b' }}>{dayjs(log.changed_at).format('DD/MM/YYYY hh:mm A')}</div>
                      </div>
                    ),
                  },
                ]}
              />
            ) : (
              <Text type="secondary">No edits or void actions recorded for this entry.</Text>
            )}
          </div>
        )}
      </Modal>

      {/* Edit District (TCR) Transaction Modal */}
      <Modal
        title="Edit District (TCR) Commission / Expense"
        open={editDistrictTxModal}
        onCancel={() => { setEditDistrictTxModal(false); setEditingDistrictTx(null) }}
        onOk={handleUpdateDistrictTx}
        confirmLoading={districtTxSubmitting}
        okText="Save Changes"
        width={620}
      >
        <Form form={editDistrictTxForm} layout="vertical">
          <Row gutter={16}>
            <Col xs={12}>
              <Form.Item label="Transaction Type" required>
                <Radio.Group value={editDistrictTxType} onChange={(e) => setEditDistrictTxType(e.target.value)}>
                  <Radio.Button value="income">Income / Comm.</Radio.Button>
                  <Radio.Button value="expense">Expense</Radio.Button>
                </Radio.Group>
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item label="Date" name="date" rules={[{ required: true }]}>
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col xs={24}>
              <Form.Item
                label={editDistrictTxType === 'income' ? 'Heading / Income Source' : 'Heading / Expense Destination'}
                name="heading"
                rules={[{ required: true, whitespace: true }]}
              >
                <AutoComplete options={districtHeadingOptions(editDistrictTxType)} />
              </Form.Item>
            </Col>
            <Col xs={24}>
              <Form.Item label="Party Type" required>
                <Radio.Group
                  value={editDistrictPayerType}
                  onChange={(e) => {
                    setEditDistrictPayerType(e.target.value)
                    editDistrictTxForm.setFieldsValue({ member: undefined, party_name: '' })
                  }}
                >
                  <Radio value="member">Member</Radio>
                  <Radio value="non_member">Non-member</Radio>
                  <Radio value="other">District / Unit</Radio>
                </Radio.Group>
              </Form.Item>
            </Col>
            {editDistrictPayerType === 'member' ? (
              <Col xs={12}>
                <Form.Item label="Member" name="member" rules={[{ required: true, message: 'Select member' }]}>
                  <Select
                    showSearch
                    loading={membersLoading}
                    filterOption={false}
                    onSearch={loadMembersForSelect}
                    onFocus={() => members.length === 0 && loadMembersForSelect('')}
                  >
                    {members.map((m) => (
                      <Option key={m.id} value={m.id}>{m.full_name} ({m.member_no})</Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
            ) : (
              <Col xs={12}>
                <Form.Item
                  label={editDistrictPayerType === 'non_member' ? 'Person Name' : 'Name / Office'}
                  name="party_name"
                  rules={editDistrictPayerType === 'non_member' ? [{ required: true, whitespace: true }] : []}
                >
                  <Input />
                </Form.Item>
              </Col>
            )}
            <Col xs={12}>
              <Form.Item label="District Scheme" name="district_scheme">
                <Select allowClear>
                  {districtSchemes.map((s) => (
                    <Option key={s.id} value={s.id}>{s.name}</Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item
                label="Amount (₹)"
                name="amount"
                rules={[
                  { required: true },
                  {
                    validator: (_, val) =>
                      val && parseFloat(val) > 0
                        ? Promise.resolve()
                        : Promise.reject(new Error('Amount must be > 0')),
                  },
                ]}
              >
                <InputNumber min={0.01} step={1} style={{ width: '100%' }} prefix="₹" />
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item label="Payment Mode" name="payment_mode" rules={[{ required: true }]}>
                <Select>
                  <Option value="cash">Cash</Option>
                  <Option value="bank_transfer">Bank Transfer</Option>
                  <Option value="upi">UPI</Option>
                  <Option value="cheque">Cheque</Option>
                </Select>
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item label="Receipt No" name="receipt_no"><Input /></Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item label="Remarks" name="remarks"><Input /></Form.Item>
            </Col>
            <Col xs={24}>
              <Form.Item label="Description" name="description"><TextArea rows={2} /></Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>
    </div>
  )
}

export default CollectionsPage
