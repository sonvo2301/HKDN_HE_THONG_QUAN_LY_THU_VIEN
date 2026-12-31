import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Eye,
  LayoutGrid,
  List,
  MapPin,
  QrCode,
  RefreshCw,
  Search,
  User,
  X,
  XCircle
} from 'lucide-react'
import returnApi from '../services/returnApi'
import paymentApi from '../services/paymentApi'
import bookCopyApi from '../services/bookCopyApi'
import socketClient from '../services/socketClient'
import VietQrPaymentBox from '../components/VietQrPaymentBox'
import ReturnConditionMultiSelect from '../components/ReturnConditionMultiSelect'
import { TopbarActions } from '../components/TopbarContext'
import { useAutoRefresh } from '../hooks/useAutoRefresh'
import {
  getCampusDisplayName,
  getLockedLibrarianCampus,
  getStoredStationCampus,
  isAdminUser,
  parseAdminQrScan,
  updateScanStationHistory
} from '../utils/qrScanParser'
import {
  calculateSetDiffDamageFee,
  getBookConditionMeta,
  getHighestSeverityCondition,
  normalizeBorrowConditions,
  normalizeReturnConditions
} from '../utils/bookCondition'

const RETURN_STAGES = [
  {
    id: 'PENDING_RETURN',
    title: 'Chờ nhận trả',
    dotClass: 'kanban-dot--orange',
    dotColor: '#f59e0b',
    description:
      'Sinh viên đã đặt lịch hẹn trả kèm mã QR (trong vòng 48 giờ), chờ đối soát sách tại quầy'
  },
  {
    id: 'COMPLETED',
    title: 'Đã hoàn tất trả',
    dotClass: 'kanban-dot--green',
    dotColor: '#10b981',
    description: 'Đã nhận sách về đúng kho cơ sở và hoàn tất đối soát'
  },
  {
    id: 'EXPIRED_RETURN',
    title: 'Phiếu trả quá hạn',
    dotClass: '',
    dotColor: '#dc2626',
    description: 'Phiếu hẹn trả đã hết ngày hẹn nhưng chưa hoàn tất trả sách (tự động hủy)'
  },
  {
    id: 'CANCELLED',
    title: 'Đã hủy phiếu',
    dotClass: '',
    dotColor: '#ef4444',
    description: 'Phiếu hẹn trả đã bị hủy bởi sinh viên hoặc thủ thư'
  }
]

const CAMPUS_OPTIONS = [
  { value: 'CS1', label: 'Cơ sở 1 (CS1 · Bình Thạnh)' },
  { value: 'CS2', label: 'Cơ sở 2 (CS2 · Thủ Đức)' },
  { value: 'CS3', label: 'Cơ sở 3 (CS3 · Quận 12)' }
]

function formatCurrency(amount) {
  return `${Number(amount || 0).toLocaleString('vi-VN')} đ`
}

function formatDateTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return String(value).slice(0, 16).replace('T', ' ')
  }
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function getAccountFineItemKey(item, idx = 0) {
  if (item?.fineId != null) return `fine:${item.fineId}`
  if (item?.borrowDetailId != null) return `bd:${item.borrowDetailId}`
  return `idx:${idx}`
}

/*
  Trang ReturnWorkflowPage
  Giao dien quan ly luong phieu hen tra sach danh cho thu thu (Danh sach ngang & Kanban).
*/
export default function ReturnWorkflowPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const lockedCampus = getLockedLibrarianCampus()
  const isAdmin = isAdminUser()
  const [tickets, setTickets] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [selectedDate, setSelectedDate] = useState('')
  const [selectedCampus, setSelectedCampus] = useState(() => lockedCampus || 'ALL')
  const [campusMismatchAlert, setCampusMismatchAlert] = useState(null)
  const [viewMode, setViewMode] = useState('list')
  const [highlightedStage, setHighlightedStage] = useState(null)
  const stageSectionRefs = useRef({})
  const highlightTimerRef = useRef(null)
  const lastScanTriggerRef = useRef(null)

  const [toastMessage, setToastMessage] = useState(null)
  const toastTimerRef = useRef(null)

  /* Modal chi tiet va doi soat nhan tra */
  const [selectedTicket, setSelectedTicket] = useState(null)
  const [inspectionItems, setInspectionItems] = useState([])
  const [stationCampus, setStationCampus] = useState(() => getStoredStationCampus())
  const [paymentMethod, setPaymentMethod] = useState('CASH')
  const [librarianNote, setLibrarianNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [qrPaymentSession, setQrPaymentSession] = useState(null)
  const [qrLoading, setQrLoading] = useState(false)
  const [selectedAccountFineKeys, setSelectedAccountFineKeys] = useState([])
  const [returnCopyScanInput, setReturnCopyScanInput] = useState('')
  const [returnCopyScanError, setReturnCopyScanError] = useState('')
  const selectedTicketRef = useRef(null)
  selectedTicketRef.current = selectedTicket
  const inspectionItemsRef = useRef([])
  inspectionItemsRef.current = inspectionItems
  const searchKeywordRef = useRef(searchKeyword)
  searchKeywordRef.current = searchKeyword
  const selectedDateRef = useRef(selectedDate)
  selectedDateRef.current = selectedDate
  const selectedCampusRef = useRef(selectedCampus)
  selectedCampusRef.current = selectedCampus

  /* Modal tra cuu nhanh bang ma QR */
  const [isQrModalOpen, setIsQrModalOpen] = useState(false)
  const [qrInputCode, setQrInputCode] = useState('')
  const [qrSearching, setQrSearching] = useState(false)

  function showToast(text, type = 'success', durationMs) {
    setToastMessage({ text, type })
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    const timeout = durationMs ?? (type === 'error' ? 6000 : 3500)
    toastTimerRef.current = setTimeout(() => setToastMessage(null), timeout)
  }

  async function fetchTickets({ silent = false } = {}) {
    if (!silent) setLoading(true)
    try {
      const data = await returnApi.getAll({
        search: searchKeywordRef.current,
        scheduledReturnDate: selectedDateRef.current || undefined,
        campus: selectedCampusRef.current
      })
      setTickets(data)
      const currentOpen = selectedTicketRef.current
      if (silent && currentOpen?.id != null && Array.isArray(data)) {
        const matched = data.find((t) => String(t.id) === String(currentOpen.id))
        if (matched && matched.status !== currentOpen.status) {
          setSelectedTicket(matched)
        }
      }
    } catch (err) {
      console.error('Lỗi khi tải danh sách đơn trả:', err)
      if (!silent) showToast(err.message || 'Không thể tải danh sách đơn trả', 'error')
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    fetchTickets()
  }, [])

  useAutoRefresh(() => fetchTickets({ silent: true }), {
    topics: ['/topic/orders'],
    intervalMs: 12000
  })

  /* Tu dong nhay den muc phieu tra tuong ung va mo modal chi tiet khi quet QR toan cuc */
  useEffect(() => {
    const queryCode = new URLSearchParams(location.search || '').get('openCode')
    const scannedFromState = location.state?.scannedQr
    const openTicketCode = location.state?.openTicketCode
    const scanNonce = location.state?.scanNonce
    const triggerKey = scanNonce
      ? `nonce:${scanNonce}`
      : openTicketCode
        ? `open:${openTicketCode}`
        : queryCode
          ? `open:${queryCode}`
          : null

    if (!triggerKey || lastScanTriggerRef.current === triggerKey) return

    const parsed = scannedFromState || parseAdminQrScan(openTicketCode || queryCode || '')
    const lookupCode = (openTicketCode || parsed?.code)
      ? String(openTicketCode || parsed.code).trim().toUpperCase()
      : null
    if (!lookupCode) return

    lastScanTriggerRef.current = triggerKey

    let cancelled = false
    async function openScannedReturnTicket() {
      try {
        const found = await returnApi.getByCode(lookupCode)
        if (cancelled) return

        const activeStationCampus = lockedCampus || getStoredStationCampus()
        const isCampusMismatch =
          Boolean(found?.campusMismatch) ||
          (!isAdmin &&
            Boolean(lockedCampus) &&
            Boolean(found?.returnCampus) &&
            found.returnCampus !== lockedCampus)

        if (isCampusMismatch) {
          const expectedCode = found?.returnCampus || ''
          const expectedLabel =
            found?.returnCampusLabel || found?.campusLabel || getCampusDisplayName(expectedCode)
          const currentLabel =
            found?.librarianCampusLabel || getCampusDisplayName(activeStationCampus)
          setSelectedTicket(null)
          setCampusMismatchAlert({
            code: found?.ticketCode || lookupCode,
            currentCampusLabel: currentLabel,
            expectedCampusLabel: expectedLabel,
            message:
              found?.message ||
              `Tài khoản Thủ thư của bạn thuộc ${currentLabel}, nhưng phiếu trả ${found?.ticketCode || lookupCode} thuộc ${expectedLabel}.`
          })
          updateScanStationHistory(found?.ticketCode || lookupCode, {
            campus: activeStationCampus,
            status: 'WARNING',
            warning: `Sai cơ sở: Trạm ${activeStationCampus} ≠ Phiếu ${expectedCode || expectedLabel}`
          })
          return
        }

        handleClearFilters()
        returnApi.getAll({ campus: lockedCampus || undefined }).then(setTickets).catch(() => {})

        const stageId = found.isExpiredReturn ? 'EXPIRED_RETURN' : found.status || 'PENDING_RETURN'

        setTimeout(() => {
          scrollToStage(stageId)
        }, 160)

        setCampusMismatchAlert(null)
        openDetailModal(found, { useStationCampus: Boolean(lockedCampus) })

        updateScanStationHistory(found.ticketCode, {
          student: found.studentName
            ? `${found.studentName}${found.studentId ? ` (${found.studentId})` : ''}`
            : undefined,
          campus: activeStationCampus,
          status: 'SUCCESS',
          warning: null
        })
        showToast(`Đã quét QR & mở chi tiết phiếu trả #${found.ticketCode}`)
      } catch (err) {
        if (!cancelled) {
          showToast(err?.message || `Không tìm thấy phiếu trả khớp với mã ${lookupCode}`, 'error')
        }
      }
    }

    openScannedReturnTicket()
    return () => {
      cancelled = true
    }
  }, [location.state?.scanNonce, location.state?.scannedQr, location.state?.openTicketCode, location.search])

  useEffect(() => {
    const refreshEvents = new Set([
      'NEW_RETURN_TICKET',
      'RETURN_COMPLETED',
      'RETURN_CANCELLED',
      'PAYMENT_CONFIRMED'
    ])
    const handleSocketEvent = (payload) => {
      if (payload?.event && refreshEvents.has(payload.event)) {
        fetchTickets()
      }
    }
    const unsubOrders = socketClient.subscribe('/topic/orders', handleSocketEvent)
    const unsubScan = socketClient.subscribe('/topic/scan-station', handleSocketEvent)
    return () => {
      unsubOrders?.()
      unsubScan?.()
    }
  }, [searchKeyword, selectedDate, selectedCampus])

  function openDetailModal(ticket, options = {}) {
    setSelectedTicket(ticket)
    setStationCampus(
      options.useStationCampus ? getStoredStationCampus() : (ticket.returnCampus || getStoredStationCampus())
    )
    setPaymentMethod('CASH')
    setLibrarianNote(ticket.librarianNote || '')
    setQrPaymentSession(null)
    setSelectedAccountFineKeys([])
    setInspectionItems(
      (ticket.items || []).map((item) => {
        const borrowConds = normalizeBorrowConditions(
          Array.isArray(item.borrowConditions) && item.borrowConditions.length > 0
            ? item.borrowConditions
            : [item.borrowCondition || 'NORMAL']
        )
        const borrowCond = getHighestSeverityCondition(borrowConds)
        const initialReturnConds = normalizeReturnConditions(
          borrowConds,
          Array.isArray(item.bookConditions) && item.bookConditions.length > 0
            ? item.bookConditions
            : borrowConds
        )
        const initialReturnCond = getHighestSeverityCondition(initialReturnConds)
        const existingDamage = Number(item.damageFee || 0)
        const resolvedDamage =
          existingDamage > 0
            ? existingDamage
            : calculateSetDiffDamageFee(borrowConds, initialReturnConds)
        const lateFee = Number(item.estimatedLateFee || 0)
        return {
          borrowDetailId: item.borrowDetailId,
          bookId: item.bookId,
          bookCopyId: item.bookCopyId || null,
          copyCode: item.copyCode || '',
          copyNumber: item.copyNumber ?? null,
          copyVerified: !item.bookCopyId,
          scannedCopyCode: '',
          title: item.title,
          code: item.code,
          shelfLocation: item.shelfLocation,
          dueDate: item.dueDate,
          overdueDays: item.overdueDays || 0,
          estimatedLateFee: lateFee,
          borrowCondition: borrowCond,
          borrowConditions: borrowConds,
          borrowConditionNote: item.borrowConditionNote || '',
          bookCondition: initialReturnCond,
          bookConditions: initialReturnConds,
          damageFee: resolvedDamage,
          totalSurcharge: lateFee + resolvedDamage,
          note: item.note || ''
        }
      })
    )
    setReturnCopyScanInput('')
    setReturnCopyScanError('')
  }

  async function handleVerifyReturnCopyCode(rawCode) {
    const ticket = selectedTicketRef.current
    if (!ticket || ticket.status !== 'PENDING_RETURN') return
    const clean = String(rawCode || '').trim().toUpperCase()
    if (!clean) return

    setReturnCopyScanError('')
    const items = inspectionItemsRef.current
    const exactMatch = items.find(
      (it) => it.copyCode && it.copyCode.toUpperCase() === clean
    )
    if (exactMatch) {
      if (exactMatch.copyVerified) {
        showToast(`Bản #${exactMatch.copyNumber} (${exactMatch.copyCode}) đã được xác nhận khớp rồi`)
        setReturnCopyScanInput('')
        return
      }
      setInspectionItems((prev) =>
        prev.map((it) =>
          it.borrowDetailId === exactMatch.borrowDetailId
            ? { ...it, copyVerified: true, scannedCopyCode: exactMatch.copyCode }
            : it
        )
      )
      setReturnCopyScanInput('')
      showToast(`Đã đối chiếu khớp Bản #${exactMatch.copyNumber} (${exactMatch.copyCode})`)
      return
    }

    try {
      const scannedCopy = await bookCopyApi.lookup(clean)
      const sameTitleItem = items.find(
        (it) => it.bookCopyId && Number(it.bookId) === Number(scannedCopy.bookId)
      )
      if (sameTitleItem) {
        const msg = `Sai bản sách khi trả! Sinh viên mượn Bản #${sameTitleItem.copyNumber} (${sameTitleItem.copyCode}) của cuốn "${sameTitleItem.title}", nhưng bạn vừa quét Bản #${scannedCopy.copyNumber} (${scannedCopy.copyCode}).`
        setReturnCopyScanError(msg)
        showToast(msg, 'error')
        return
      }
      const msg = `Bản sao ${scannedCopy.copyCode} ("${scannedCopy.bookTitle}") không nằm trong phiếu trả ${ticket.ticketCode}.`
      setReturnCopyScanError(msg)
      showToast(msg, 'error')
    } catch (err) {
      const msg = err.message || `Mã bản sao ${clean} không hợp lệ hoặc không khớp phiếu trả này.`
      setReturnCopyScanError(msg)
      showToast(msg, 'error')
    }
  }

  useEffect(() => {
    const unsub = socketClient.subscribe('/topic/book-copy-scan', (event) => {
      const ticket = selectedTicketRef.current
      if (!ticket || ticket.status !== 'PENDING_RETURN' || !event?.copyCode) return
      handleVerifyReturnCopyCode(event.copyCode)
    })
    return () => unsub?.()
  }, [])

  function updateInspectionItem(borrowDetailId, field, value) {
    setQrPaymentSession(null)
    setInspectionItems((prev) =>
      prev.map((item) => {
        if (item.borrowDetailId !== borrowDetailId) return item
        const lateFee = Number(item.estimatedLateFee || 0)
        if (field === 'bookConditions') {
          const borrowScope = item.borrowConditions || item.borrowCondition
          const nextConds = normalizeReturnConditions(borrowScope, value)
          const nextHighest = getHighestSeverityCondition(nextConds)
          const nextDamage = calculateSetDiffDamageFee(borrowScope, nextConds)
          return {
            ...item,
            bookConditions: nextConds,
            bookCondition: nextHighest,
            damageFee: nextDamage,
            totalSurcharge: lateFee + nextDamage
          }
        }
        if (field === 'bookCondition') {
          const borrowScope = item.borrowConditions || item.borrowCondition
          const nextConds = normalizeReturnConditions(borrowScope, [value])
          const nextHighest = getHighestSeverityCondition(nextConds)
          const nextDamage = calculateSetDiffDamageFee(borrowScope, nextConds)
          return {
            ...item,
            bookConditions: nextConds,
            bookCondition: nextHighest,
            damageFee: nextDamage,
            totalSurcharge: lateFee + nextDamage
          }
        }
        if (field === 'totalSurcharge') {
          const parsedTotal = Math.max(lateFee, Number(value || 0))
          return {
            ...item,
            totalSurcharge: parsedTotal,
            damageFee: Math.max(0, parsedTotal - lateFee)
          }
        }
        return { ...item, [field]: value }
      })
    )
  }

  function toggleAccountFineSelection(itemKey) {
    setQrPaymentSession(null)
    setSelectedAccountFineKeys((prev) =>
      prev.includes(itemKey) ? prev.filter((k) => k !== itemKey) : [...prev, itemKey]
    )
  }

  function handleToggleAllAccountFines() {
    const items = selectedTicket?.accountFineItems || []
    if (items.length === 0) return
    setQrPaymentSession(null)
    const allKeys = items.map((fi, idx) => getAccountFineItemKey(fi, idx))
    const allSelected = allKeys.every((k) => selectedAccountFineKeys.includes(k))
    setSelectedAccountFineKeys(allSelected ? [] : allKeys)
  }

  async function handleGenerateQrPayment(actionType = 'RETURN') {
    if (!selectedTicket) return
    if (stationCampus !== selectedTicket.returnCampus) {
      showToast(
        `Sai cơ sở! Phiếu ${selectedTicket.ticketCode} bắt buộc trả về đúng ${selectedTicket.campusLabel}`,
        'error'
      )
      return
    }
    const normalizedAction = actionType === 'RENEW' ? 'RENEW' : 'RETURN'
    setQrLoading(true)
    try {
      const settledFineIds = selectedAccountFineItems
        .map((fi) => fi.fineId)
        .filter((id) => id != null)
      const settledBorrowDetailIds = selectedAccountFineItems
        .filter((fi) => fi.sourceType === 'OVERDUE_BORROW_DETAIL' && fi.borrowDetailId != null)
        .map((fi) => fi.borrowDetailId)

      const payload = {
        items: inspectionItems.map((item) => ({
          borrowDetailId: item.borrowDetailId,
          scannedCopyCode: item.scannedCopyCode || null,
          bookCondition: item.bookCondition || 'NORMAL',
          bookConditions: normalizeReturnConditions(
            item.borrowConditions || item.borrowCondition,
            item.bookConditions || [item.bookCondition]
          ),
          damageFee: Number(item.damageFee || 0),
          note: item.note?.trim() || null
        })),
        librarianNote: librarianNote.trim() || null,
        stationCampus,
        includeAccountFines: selectedAccountFineItems.length > 0,
        settledFineIds,
        settledBorrowDetailIds,
        actionType: normalizedAction
      }
      const session = await paymentApi.createReturnTicketQr(selectedTicket.id, payload)
      setQrPaymentSession({ ...session, actionType: normalizedAction })
    } catch (err) {
      showToast(err.message || 'Không thể tạo mã QR thanh toán', 'error')
    } finally {
      setQrLoading(false)
    }
  }

  function handlePaymentAutoConfirmed() {
    if (!selectedTicket) return
    const isRenew = qrPaymentSession?.actionType === 'RENEW'
    showToast(
      isRenew
        ? `Đã nhận chuyển khoản thành công! Tự động đóng phạt & gia hạn trực tiếp (+45 ngày) cho phiếu ${selectedTicket.ticketCode}.`
        : `Đã nhận chuyển khoản thành công! Tự động đóng phạt và hoàn tất trả phiếu ${selectedTicket.ticketCode}.`
    )
    setQrPaymentSession(null)
    setSelectedTicket(null)
    fetchTickets()
  }

  async function handleRenewAtDesk(overrideMethod = null) {
    if (!selectedTicket) return
    if (stationCampus !== selectedTicket.returnCampus) {
      showToast(
        `Sai cơ sở! Phiếu ${selectedTicket.ticketCode} bắt buộc xử lý tại đúng ${selectedTicket.campusLabel}`,
        'error'
      )
      return
    }
    const hasLostBook = inspectionItems.some(
      (item) => item.bookCondition === 'LOST' || (item.bookConditions || []).includes('LOST')
    )
    if (hasLostBook) {
      showToast('Không thể gia hạn khi có sách bị đánh dấu Mất sách. Vui lòng hoàn tất trả & bồi thường.', 'error')
      return
    }

    const effectiveMethod = overrideMethod || paymentMethod
    if (modalGrandTotalFine > 0 && effectiveMethod === 'TRANSFER' && !overrideMethod) {
      handleGenerateQrPayment('RENEW')
      return
    }

    setSubmitting(true)
    try {
      const settledFineIds = selectedAccountFineItems
        .map((fi) => fi.fineId)
        .filter((id) => id != null)
      const settledBorrowDetailIds = selectedAccountFineItems
        .filter((fi) => fi.sourceType === 'OVERDUE_BORROW_DETAIL' && fi.borrowDetailId != null)
        .map((fi) => fi.borrowDetailId)

      const payload = {
        items: inspectionItems.map((item) => ({
          borrowDetailId: item.borrowDetailId,
          bookCondition: item.bookCondition || 'NORMAL',
          bookConditions: normalizeReturnConditions(
            item.borrowConditions || item.borrowCondition,
            item.bookConditions || [item.bookCondition]
          ),
          damageFee: Number(item.damageFee || 0),
          note: item.note?.trim() || null
        })),
        librarianNote: librarianNote.trim() || null,
        paymentMethod: modalGrandTotalFine > 0 ? effectiveMethod : null,
        stationCampus,
        includeAccountFines: selectedAccountFineItems.length > 0,
        settledFineIds,
        settledBorrowDetailIds
      }
      await returnApi.renewAtDesk(selectedTicket.id, payload)
      showToast(
        modalGrandTotalFine > 0
          ? `Đã thu ${formatCurrency(modalGrandTotalFine)} và gia hạn trực tiếp (+45 ngày) thành công cho phiếu ${selectedTicket.ticketCode}!`
          : `Đã gia hạn trực tiếp (+45 ngày) và cập nhật ngày mượn mới cho phiếu ${selectedTicket.ticketCode}!`
      )
      setQrPaymentSession(null)
      setSelectedTicket(null)
      fetchTickets()
    } catch (err) {
      showToast(err.message || 'Không thể gia hạn sách trực tiếp tại quầy', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCompleteReturn(overrideMethod = null) {
    if (!selectedTicket) return
    if (stationCampus !== selectedTicket.returnCampus) {
      showToast(
        `Sai cơ sở! Phiếu ${selectedTicket.ticketCode} bắt buộc trả về đúng ${selectedTicket.campusLabel}`,
        'error'
      )
      return
    }

    const effectiveMethod = overrideMethod || paymentMethod
    setSubmitting(true)
    try {
      const settledFineIds = selectedAccountFineItems
        .map((fi) => fi.fineId)
        .filter((id) => id != null)
      const settledBorrowDetailIds = selectedAccountFineItems
        .filter((fi) => fi.sourceType === 'OVERDUE_BORROW_DETAIL' && fi.borrowDetailId != null)
        .map((fi) => fi.borrowDetailId)

      const payload = {
        items: inspectionItems.map((item) => ({
          borrowDetailId: item.borrowDetailId,
          scannedCopyCode: item.scannedCopyCode || null,
          bookCondition: item.bookCondition || 'NORMAL',
          bookConditions: normalizeReturnConditions(
            item.borrowConditions || item.borrowCondition,
            item.bookConditions || [item.bookCondition]
          ),
          damageFee: Number(item.damageFee || 0),
          note: item.note?.trim() || null
        })),
        librarianNote: librarianNote.trim() || null,
        paymentMethod: modalGrandTotalFine > 0 ? effectiveMethod : null,
        stationCampus,
        includeAccountFines: selectedAccountFineItems.length > 0,
        settledFineIds,
        settledBorrowDetailIds
      }
      await returnApi.complete(selectedTicket.id, payload)
      showToast(`Đã hoàn tất nhận trả phiếu ${selectedTicket.ticketCode}`)
      setQrPaymentSession(null)
      setSelectedTicket(null)
      fetchTickets()
    } catch (err) {
      showToast(err.message || 'Không thể hoàn tất nhận trả sách', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCancelTicket(ticket) {
    if (!ticket) return
    if (!window.confirm(`Xác nhận hủy phiếu hẹn trả ${ticket.ticketCode}?`)) {
      return
    }

    setSubmitting(true)
    try {
      await returnApi.cancel(ticket.id)
      showToast(`Đã hủy phiếu hẹn trả ${ticket.ticketCode}`)
      if (selectedTicket?.id === ticket.id) {
        setSelectedTicket(null)
      }
      fetchTickets()
    } catch (err) {
      showToast(err.message || 'Không thể hủy phiếu hẹn trả', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleQuickVerifyQr(e) {
    e.preventDefault()
    const raw = qrInputCode.trim()
    if (!raw) return

    setQrSearching(true)
    try {
      const parsed = parseAdminQrScan(raw)
      const match = raw.match(/RT-[A-Z0-9-]+/i)
      const lookupCode = parsed?.code || (match ? match[0].toUpperCase() : raw)
      const found = await returnApi.getByCode(lookupCode)
      setIsQrModalOpen(false)
      setQrInputCode('')
      if (
        found?.campusMismatch ||
        (!isAdmin && lockedCampus && found?.returnCampus && found.returnCampus !== lockedCampus)
      ) {
        const expectedLabel =
          found?.returnCampusLabel || found?.campusLabel || getCampusDisplayName(found?.returnCampus)
        const currentLabel =
          found?.librarianCampusLabel || getCampusDisplayName(lockedCampus || getStoredStationCampus())
        setSelectedTicket(null)
        setCampusMismatchAlert({
          code: found?.ticketCode || lookupCode,
          currentCampusLabel: currentLabel,
          expectedCampusLabel: expectedLabel,
          message:
            found?.message ||
            `Tài khoản Thủ thư của bạn thuộc ${currentLabel}, nhưng phiếu trả ${found?.ticketCode || lookupCode} thuộc ${expectedLabel}.`
        })
        return
      }
      openDetailModal(found, { useStationCampus: Boolean(lockedCampus) })
    } catch (err) {
      showToast(err.message || 'Không tìm thấy phiếu hẹn trả phù hợp', 'error')
    } finally {
      setQrSearching(false)
    }
  }

  function handleClearFilters() {
    setSearchKeyword('')
    setSelectedDate('')
    setSelectedCampus(lockedCampus || 'ALL')
  }

  function scrollToStage(stageId) {
    const el = stageSectionRefs.current[stageId]
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' })
    setHighlightedStage(stageId)
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current)
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedStage(null)
    }, 1800)
  }

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current)
    }
  }, [])

  /* Loc client-side bo sung theo tu khoa, ngay, co so */
  const baseFilteredTickets = tickets.filter((t) => {
    if (selectedDate && t.scheduledReturnDate !== selectedDate) return false
    if (selectedCampus !== 'ALL' && t.returnCampus !== selectedCampus) return false
    if (searchKeyword.trim()) {
      const q = searchKeyword.trim().toLowerCase()
      const matchesTicket =
        (t.ticketCode || '').toLowerCase().includes(q) ||
        (t.studentName || '').toLowerCase().includes(q) ||
        (t.studentId || '').toLowerCase().includes(q)
      if (!matchesTicket) return false
    }
    return true
  })

  const filteredTickets = baseFilteredTickets

  const pendingTickets = baseFilteredTickets.filter(
    (t) => t.status === 'PENDING_RETURN' && !t.isExpiredReturn
  )
  const completedTickets = baseFilteredTickets.filter((t) => t.status === 'COMPLETED')
  const expiredReturnTickets = baseFilteredTickets.filter((t) => t.isExpiredReturn)
  const cancelledTickets = baseFilteredTickets.filter(
    (t) => t.status === 'CANCELLED' && !t.isAutoCancelledExpired
  )

  const stageTicketsMap = {
    PENDING_RETURN: pendingTickets,
    COMPLETED: completedTickets,
    EXPIRED_RETURN: expiredReturnTickets,
    CANCELLED: cancelledTickets
  }

  const visibleStages = RETURN_STAGES

  const hasActiveFilter =
    Boolean(searchKeyword.trim()) ||
    Boolean(selectedDate) ||
    selectedCampus !== 'ALL'

  function renderStatusBadge(ticket) {
    const stylesByStatus = {
      PENDING_RETURN: { background: '#fff7ed', color: '#c2410c' },
      COMPLETED: { background: '#ecfdf5', color: '#15803d' },
      CANCELLED: { background: '#fef2f2', color: '#b91c1c' }
    }
    const st = ticket.isExpiredReturn
      ? { background: '#fef2f2', color: '#dc2626' }
      : stylesByStatus[ticket.status] || { background: '#eff6ff', color: '#1d4ed8' }
    const mainLabel = ticket.isAutoCancelledExpired
      ? 'Hết hạn · Tự động hủy'
      : ticket.isTicketExpired48h
      ? 'Quá hạn >48h'
      : ticket.statusLabel || ticket.status

    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center' }}>
        <span
          style={{
            display: 'inline-block',
            fontSize: '10px',
            fontWeight: 600,
            padding: '2px 7px',
            borderRadius: '4px',
            whiteSpace: 'nowrap',
            background: st.background,
            color: st.color
          }}
        >
          {mainLabel}
        </span>
        {ticket.status === 'PENDING_RETURN' && ticket.hasOverdue && (
          <span
            style={{
              display: 'inline-block',
              fontSize: '10px',
              fontWeight: 600,
              padding: '2px 6px',
              borderRadius: '4px',
              whiteSpace: 'nowrap',
              background: '#fee2e2',
              color: '#b91c1c'
            }}
          >
            {ticket.isTicketExpired48h ? 'Sách quá hạn' : 'Quá hạn'}
          </span>
        )}
      </div>
    )
  }

  function renderBookRows(ticket) {
    const items = ticket.items || ticket.books || []
    if (items.length === 0) {
      return <span style={{ fontSize: '11px', color: '#94a3b8' }}>Chưa có dữ liệu tài liệu</span>
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
        {items.slice(0, 3).map((item, idx) => (
          <div key={idx} className="order-book-row">
            <span className="order-book-title" title={item.title}>
              {item.title}
            </span>
            <span className="order-shelf-pill">{item.shelfLocation || 'A1'}</span>
          </div>
        ))}
        {items.length > 3 && (
          <div style={{ fontSize: '10px', color: '#94a3b8', fontStyle: 'italic' }}>
            +{items.length - 3} tài liệu khác...
          </div>
        )}
      </div>
    )
  }

  function renderBookAndShelfTableCells(ticket) {
    const items = ticket.items || ticket.books || []
    if (items.length === 0) {
      return (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 4fr) minmax(0, 1fr)',
            alignItems: 'center'
          }}
        >
          <span style={{ fontSize: '11px', color: '#94a3b8', padding: '0 12px' }}>
            Chưa có dữ liệu tài liệu
          </span>
          <span style={{ fontSize: '11px', color: '#94a3b8', textAlign: 'center', padding: '0 8px' }}>
            —
          </span>
        </div>
      )
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {items.slice(0, 2).map((item, idx) => (
          <div
            key={idx}
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 4fr) minmax(0, 1fr)',
              alignItems: 'center'
            }}
          >
            <div className="order-book-title" style={{ padding: '0 12px' }} title={item.title}>
              {item.title}
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', padding: '0 8px' }}>
              <span className="order-shelf-pill">{item.shelfLocation || 'A1'}</span>
            </div>
          </div>
        ))}
        {items.length > 2 && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 4fr) minmax(0, 1fr)'
            }}
          >
            <button
              type="button"
              onClick={() => openDetailModal(ticket)}
              style={{
                border: 0,
                background: 'transparent',
                textAlign: 'left',
                fontSize: '10px',
                color: '#2563eb',
                fontStyle: 'italic',
                padding: '0 12px',
                cursor: 'pointer'
              }}
            >
              +{items.length - 2} tài liệu khác...
            </button>
            <div />
          </div>
        )}
      </div>
    )
  }

  function renderTimeAndCampus(ticket) {
    const showCompletedTime = ticket.status === 'COMPLETED' && ticket.actualReturnDate
    const noteParts = [`Cơ sở ${ticket.campusLabel}`]
    if (ticket.librarianNote) {
      noteParts.push(ticket.librarianNote)
    }

    return (
      <>
        <div
          className="order-card__meta"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '12px',
            color: '#334155',
            lineHeight: 1.4,
            whiteSpace: 'nowrap'
          }}
        >
          <Calendar size={14} style={{ flexShrink: 0, color: '#64748b' }} />
          {showCompletedTime ? (
            <span>
              Đã trả: <strong style={{ color: '#15803d' }}>{formatDateTime(ticket.actualReturnDate)}</strong>
            </span>
          ) : (
            <span>
              Hẹn trả: <strong style={{ color: '#0f172a' }}>{ticket.scheduledReturnDate || 'Chưa rõ'}</strong>
            </span>
          )}
        </div>
        <div
          style={{
            fontSize: '11px',
            lineHeight: 1.4,
            color: '#475569',
            marginTop: '6px',
            background: '#fffbeb',
            padding: '5px 8px',
            borderRadius: '6px',
            borderLeft: '3px solid #f59e0b'
          }}
        >
          {noteParts.join(' · ')}
        </div>
        {ticket.status === 'PENDING_RETURN' && (ticket.totalPayableAmount || 0) > 0 && (
          <div
            style={{
              fontSize: '11px',
              color: (ticket.estimatedLateFee || 0) > 0 ? '#b91c1c' : '#9a3412',
              background: (ticket.estimatedLateFee || 0) > 0 ? '#fef2f2' : '#fff7ed',
              border: (ticket.estimatedLateFee || 0) > 0 ? '1px solid #fecaca' : '1px solid #fed7aa',
              borderRadius: '6px',
              padding: '4px 8px',
              marginTop: '6px',
              fontWeight: 600
            }}
          >
            {(ticket.estimatedLateFee || 0) > 0 ? (
              <>
                Phạt trễ hạn phiếu: {formatCurrency(ticket.estimatedLateFee)}
                {(ticket.accountFineAmount || 0) > 0 && (
                  <span style={{ color: '#9a3412', fontWeight: 500 }}>
                    {' '}
                    · Nợ TK khác {formatCurrency(ticket.accountFineAmount)}
                  </span>
                )}
              </>
            ) : (
              <>
                Còn nợ quá hạn TK: {formatCurrency(ticket.accountFineAmount)} (tích chọn thu gộp)
              </>
            )}
          </div>
        )}
        {ticket.status === 'COMPLETED' && (ticket.totalPayableAmount || 0) > 0 && (
          <div
            style={{
              fontSize: '11px',
              color: '#15803d',
              background: '#f0fdf4',
              border: '1px solid #bbf7d0',
              borderRadius: '6px',
              padding: '4px 8px',
              marginTop: '6px',
              fontWeight: 600
            }}
          >
            Đã thu phạt: {formatCurrency(ticket.totalPayableAmount)}
          </div>
        )}
        {ticket.isTicketExpired48h && ticket.createdAt && (
          <div
            style={{
              fontSize: '11px',
              color: '#dc2626',
              marginTop: '4px',
              fontWeight: 600
            }}
          >
            Tạo phiếu: {formatDateTime(ticket.createdAt)} (quá {ticket.hoursSinceCreated}h)
          </div>
        )}
      </>
    )
  }

  const modalLateTotal = inspectionItems.reduce(
    (sum, item) => sum + Number(item.estimatedLateFee || 0),
    0
  )
  const modalDamageTotal = inspectionItems.reduce(
    (sum, item) => sum + Number(item.damageFee || 0),
    0
  )
  const selectedAccountFineItems = (selectedTicket?.accountFineItems || []).filter((fi, idx) =>
    selectedAccountFineKeys.includes(getAccountFineItemKey(fi, idx))
  )
  const modalAccountFineTotal = selectedAccountFineItems.reduce(
    (sum, fi) => sum + Number(fi.amount || 0),
    0
  )
  const modalGrandTotalFine = modalLateTotal + modalDamageTotal + modalAccountFineTotal
  const isWrongStation =
    selectedTicket && stationCampus !== selectedTicket.returnCampus

  return (
    <div className="order-workflow-page">
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '24px',
            zIndex: 100,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 18px',
            borderRadius: '10px',
            background: toastMessage.type === 'error' ? '#dc2626' : '#15803d',
            color: '#ffffff',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.18)',
            fontSize: '13px',
            fontWeight: 600
          }}
        >
          {toastMessage.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Nut thao tac dua len Topbar */}
      <TopbarActions>
        {!isAdmin && (
          <button
            type="button"
            className="button button--primary"
            style={{ whiteSpace: 'nowrap' }}
            onClick={() => setIsQrModalOpen(true)}
            title="Nhập hoặc quét mã QR phiếu hẹn trả để đối soát nhanh"
          >
            <QrCode size={15} /> Quét QR nhận trả
          </button>
        )}
        <button
          type="button"
          className="button button--secondary"
          style={{ whiteSpace: 'nowrap' }}
          onClick={fetchTickets}
          title="Tải lại danh sách phiếu trả"
        >
          <RefreshCw size={15} /> Làm mới
        </button>
      </TopbarActions>

      {/* 4 the thong ke nhanh */}
      <div className="metric-grid" style={{ marginBottom: '16px' }}>
        <div
          className="metric-card"
          role="button"
          tabIndex={0}
          onClick={() => scrollToStage('PENDING_RETURN')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              scrollToStage('PENDING_RETURN')
            }
          }}
          title="Chuyển tới khung Chờ nhận trả"
          style={{
            cursor: 'pointer',
            outline: highlightedStage === 'PENDING_RETURN' ? '2px solid #f59e0b' : 'none'
          }}
        >
          <span
            className="metric-card__icon metric-card__icon--orange"
            style={{ background: '#fff7ed', color: '#f59e0b' }}
          >
            <Clock size={20} />
          </span>
          <div className="metric-card__body">
            <p>Chờ nhận trả</p>
            <strong>{pendingTickets.length} phiếu</strong>
          </div>
        </div>

        <div
          className="metric-card"
          role="button"
          tabIndex={0}
          onClick={() => scrollToStage('COMPLETED')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              scrollToStage('COMPLETED')
            }
          }}
          title="Chuyển tới khung Đã hoàn tất trả"
          style={{
            cursor: 'pointer',
            outline: highlightedStage === 'COMPLETED' ? '2px solid #10b981' : 'none'
          }}
        >
          <span
            className="metric-card__icon metric-card__icon--green"
            style={{ background: '#ecfdf5', color: '#10b981' }}
          >
            <CheckCircle2 size={20} />
          </span>
          <div className="metric-card__body">
            <p>Đã hoàn tất trả</p>
            <strong>{completedTickets.length} phiếu</strong>
          </div>
        </div>

        <div
          className="metric-card"
          role="button"
          tabIndex={0}
          onClick={() => scrollToStage('EXPIRED_RETURN')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              scrollToStage('EXPIRED_RETURN')
            }
          }}
          title="Phiếu hẹn trả đã hết ngày hẹn trả hoặc quá 48 giờ nhưng chưa hoàn tất trả"
          style={{
            cursor: 'pointer',
            outline: highlightedStage === 'EXPIRED_RETURN' ? '2px solid #dc2626' : 'none'
          }}
        >
          <span
            className="metric-card__icon"
            style={{ background: '#fef2f2', color: '#dc2626' }}
          >
            <AlertTriangle size={20} />
          </span>
          <div className="metric-card__body">
            <p>Phiếu trả quá hạn</p>
            <strong>{expiredReturnTickets.length} phiếu</strong>
          </div>
        </div>

        <div
          className="metric-card"
          role="button"
          tabIndex={0}
          onClick={() => scrollToStage('CANCELLED')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              scrollToStage('CANCELLED')
            }
          }}
          title="Chuyển tới khung Đã hủy phiếu"
          style={{
            cursor: 'pointer',
            outline: highlightedStage === 'CANCELLED' ? '2px solid #ef4444' : 'none'
          }}
        >
          <span
            className="metric-card__icon"
            style={{ background: '#fef2f2', color: '#ef4444' }}
          >
            <XCircle size={20} />
          </span>
          <div className="metric-card__body">
            <p>Đã hủy phiếu</p>
            <strong>{cancelledTickets.length} phiếu</strong>
          </div>
        </div>
      </div>

      {/* Thanh tim kiem va bo loc */}
      <div
        className="panel"
        style={{
          padding: '14px 18px',
          marginBottom: '16px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
          <label className="filter-search" style={{ minWidth: '260px' }}>
            <Search size={16} />
            <input
              type="search"
              placeholder="Tìm theo mã phiếu trả, tên sinh viên, MSSV..."
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') fetchTickets()
              }}
            />
          </label>

          <input
            type="date"
            className="date-input"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            title="Lọc theo ngày hẹn trả"
          />

          {lockedCampus ? (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 10px',
                borderRadius: '8px',
                background: '#f0fdfa',
                border: '1px solid #99f6e4',
                color: '#0f766e',
                fontSize: '12px',
                fontWeight: 700
              }}
            >
              <MapPin size={13} /> Cơ sở trực: {getCampusDisplayName(lockedCampus)}
            </span>
          ) : (
            <select
              className="date-input"
              value={selectedCampus}
              onChange={(e) => setSelectedCampus(e.target.value)}
              title="Lọc theo cơ sở trả sách"
            >
              <option value="ALL">Tất cả cơ sở</option>
              <option value="CS1">Cơ sở 1 (CS1)</option>
              <option value="CS2">Cơ sở 2 (CS2)</option>
              <option value="CS3">Cơ sở 3 (CS3)</option>
            </select>
          )}

          {hasActiveFilter && (
            <button
              type="button"
              className="button button--secondary"
              onClick={handleClearFilters}
            >
              <X size={14} /> Xóa lọc
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '12px', color: '#64748b' }}>
            Hiển thị <strong>{filteredTickets.length}</strong> phiếu trả
          </span>

          <div className="view-switch" role="group" aria-label="Chế độ hiển thị luồng đơn trả">
            <button
              type="button"
              className={`view-switch__btn ${viewMode === 'list' ? 'view-switch__btn--active' : ''}`}
              onClick={() => setViewMode('list')}
            >
              <List size={14} /> Danh sách ngang
            </button>
            <button
              type="button"
              className={`view-switch__btn ${viewMode === 'kanban' ? 'view-switch__btn--active' : ''}`}
              onClick={() => setViewMode('kanban')}
            >
              <LayoutGrid size={14} /> Bảng Kanban
            </button>
          </div>
        </div>
      </div>

      {/* Hien thi danh sach hoac Kanban */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '60px 0', color: '#667085' }}>
          Đang tải dữ liệu phiếu hẹn trả...
        </div>
      ) : viewMode === 'list' ? (
        <div className="order-stage-stack">
          {visibleStages.map((stage) => {
            const list = stageTicketsMap[stage.id] || []
            return (
              <section
                key={stage.id}
                ref={(el) => {
                  stageSectionRefs.current[stage.id] = el
                }}
                className="panel order-stage-panel"
                style={{
                  scrollMarginTop: '18px',
                  transition: 'box-shadow 0.25s ease, outline-color 0.25s ease',
                  outline:
                    highlightedStage === stage.id
                      ? `2px solid ${stage.dotColor}`
                      : '2px solid transparent',
                  boxShadow:
                    highlightedStage === stage.id ? `0 0 0 4px ${stage.dotColor}22` : undefined
                }}
              >
                <header className="panel__header order-stage-panel__header">
                  <div className="order-stage-title">
                    <span
                      className={`kanban-dot ${stage.dotClass}`}
                      style={stage.dotClass ? undefined : { background: stage.dotColor }}
                    />
                    <h2>{stage.title}</h2>
                    <strong className="order-stage-count">{list.length}</strong>
                  </div>
                  <p style={{ margin: 0, fontSize: '11px', color: '#64748b' }}>{stage.description}</p>
                </header>

                {list.length === 0 ? (
                  <div
                    style={{
                      padding: '18px',
                      textAlign: 'center',
                      color: '#94a3b8',
                      fontSize: '12px'
                    }}
                  >
                    Không có phiếu trả nào trong giai đoạn này
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="order-list-table">
                      <thead>
                        <tr>
                          <th
                            style={{
                              width: '17%',
                              textAlign: 'left',
                              padding: '10px 10px 10px 18px'
                            }}
                          >
                            MÃ PHIẾU &amp; TRẠNG THÁI
                          </th>
                          <th style={{ width: '15%', textAlign: 'left' }}>SINH VIÊN</th>
                          <th style={{ width: '28%', textAlign: 'left' }}>TÀI LIỆU</th>
                          <th style={{ width: '7%', textAlign: 'center', whiteSpace: 'nowrap' }}>
                            VỊ TRÍ KỆ
                          </th>
                          <th style={{ width: '19%', textAlign: 'left' }}>THỜI GIAN &amp; CƠ SỞ</th>
                          <th style={{ width: '14%', textAlign: 'center' }}>THAO TÁC</th>
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((ticket) => (
                          <tr key={ticket.id}>
                            <td style={{ paddingLeft: '18px', paddingRight: '10px' }}>
                              <button
                                type="button"
                                onClick={() => openDetailModal(ticket)}
                                style={{
                                  border: 0,
                                  background: 'transparent',
                                  padding: 0,
                                  marginBottom: '4px',
                                  color: 'var(--primary)',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                {ticket.ticketCode}
                              </button>
                              {renderStatusBadge(ticket)}
                            </td>

                            <td>
                              <strong
                                style={{
                                  display: 'block',
                                  color: '#172033',
                                  fontSize: '12px',
                                  marginBottom: '3px'
                                }}
                              >
                                {ticket.studentName}
                              </strong>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  fontSize: '11px',
                                  color: '#64748b'
                                }}
                              >
                                <User size={12} color="#94a3b8" /> MSSV:{' '}
                                <strong>{ticket.studentId}</strong>
                              </span>
                            </td>

                            <td colSpan={2} style={{ padding: '12px 0' }}>
                              {renderBookAndShelfTableCells(ticket)}
                            </td>

                            <td>{renderTimeAndCampus(ticket)}</td>

                            <td style={{ textAlign: 'center', padding: '12px 8px' }}>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: '8px',
                                  flexWrap: 'nowrap'
                                }}
                              >
                                { !isAdmin && ticket.status === 'PENDING_RETURN' ? (
                                  <button
                                    type="button"
                                    className="button button--primary"
                                    style={{
                                      padding: '5px 10px',
                                      fontSize: '11px',
                                      whiteSpace: 'nowrap'
                                    }}
                                    onClick={() => openDetailModal(ticket)}
                                  >
                                    Nhận trả <Check size={12} />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="text-button"
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '3px',
                                      whiteSpace: 'nowrap'
                                    }}
                                    onClick={() => openDetailModal(ticket)}
                                  >
                                    <Eye size={12} /> Chi tiết
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )
          })}
        </div>
      ) : (
        <div className="kanban">
          {visibleStages.map((stage) => {
            const list = stageTicketsMap[stage.id] || []
            return (
              <div
                key={stage.id}
                ref={(el) => {
                  stageSectionRefs.current[stage.id] = el
                }}
                className="kanban-column"
                style={{
                  scrollMarginTop: '18px',
                  transition: 'box-shadow 0.25s ease, outline-color 0.25s ease',
                  outline:
                    highlightedStage === stage.id
                      ? `2px solid ${stage.dotColor}`
                      : '2px solid transparent',
                  boxShadow:
                    highlightedStage === stage.id ? `0 0 0 4px ${stage.dotColor}22` : undefined
                }}
              >
                <header>
                  <span
                    className={`kanban-dot ${stage.dotClass}`}
                    style={stage.dotClass ? undefined : { background: stage.dotColor }}
                  />
                  <h2>{stage.title}</h2>
                  <strong>{list.length}</strong>
                </header>

                <div className="kanban-list">
                  {list.length === 0 ? (
                    <div
                      style={{
                        padding: '24px 12px',
                        textAlign: 'center',
                        color: '#94a3b8',
                        fontSize: '11px',
                        background: '#ffffff',
                        borderRadius: '8px',
                        border: '1px dashed #cbd5e1'
                      }}
                    >
                      Không có phiếu trả nào trong giai đoạn này
                    </div>
                  ) : (
                    list.map((ticket) => (
                      <div
                        key={ticket.id}
                        className="order-card"
                        style={{ boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}
                      >
                        <div className="order-card__header">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <strong>{ticket.ticketCode}</strong>
                            <span
                              style={{
                                fontSize: '9px',
                                fontWeight: 700,
                                padding: '1px 5px',
                                borderRadius: '4px',
                                background: '#f0fdfa',
                                color: '#0f766e',
                                border: '1px solid #99f6e4'
                              }}
                            >
                              {ticket.returnCampus}
                            </span>
                          </div>
                          {renderStatusBadge(ticket)}
                        </div>

                        <h3>{ticket.studentName}</h3>
                        <p
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            margin: '2px 0 8px',
                            flexWrap: 'wrap'
                          }}
                        >
                          <User size={12} color="#94a3b8" /> MSSV:{' '}
                          <strong>{ticket.studentId}</strong>
                        </p>

                        <div className="order-book-box">
                          <div
                            style={{
                              fontSize: '10px',
                              color: '#64748b',
                              fontWeight: 600,
                              marginBottom: '6px',
                              display: 'flex',
                              justifyContent: 'space-between',
                              gap: '8px'
                            }}
                          >
                            <span>Tài liệu ({ticket.items.length})</span>
                            <span style={{ color: '#2563eb', flexShrink: 0 }}>Vị trí kệ</span>
                          </div>
                          {renderBookRows(ticket)}
                        </div>

                        {renderTimeAndCampus(ticket)}

                        <div
                          style={{
                            marginTop: '10px',
                            paddingTop: '8px',
                            borderTop: '1px solid #f0f2f5',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: !isAdmin && ticket.status === 'PENDING_RETURN' ? 'flex-end' : 'space-between',
                            gap: '6px',
                            flexWrap: 'wrap'
                          }}
                        >
                          {!isAdmin && ticket.status === 'PENDING_RETURN' ? (
                            <button
                              type="button"
                              className="button button--primary"
                              style={{
                                padding: '4px 8px',
                                fontSize: '10px',
                                whiteSpace: 'nowrap'
                              }}
                              onClick={() => openDetailModal(ticket)}
                            >
                              Nhận trả <Check size={11} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="text-button"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                              onClick={() => openDetailModal(ticket)}
                            >
                              <Eye size={12} /> Chi tiết
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL THONG BAO SAI CO SO (KHONG HIEN THI SACH TRONG PHIEU)               */}
      {/* ========================================================================= */}
      {campusMismatchAlert && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 80,
            padding: '16px'
          }}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '14px',
              maxWidth: '460px',
              width: '100%',
              padding: '24px',
              textAlign: 'center',
              boxShadow: '0 20px 40px rgba(0, 0, 0, 0.2)',
              border: '1.5px solid #fecaca'
            }}
          >
            <div
              style={{
                width: '54px',
                height: '54px',
                borderRadius: '50%',
                background: '#fee2e2',
                color: '#dc2626',
                display: 'grid',
                placeItems: 'center',
                margin: '0 auto 14px'
              }}
            >
              <AlertTriangle size={28} />
            </div>
            <h3 style={{ margin: '0 0 8px', fontSize: '17px', fontWeight: 700, color: '#991b1b' }}>
              Sai cơ sở tiếp nhận!
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#334155', lineHeight: 1.6 }}>
              {campusMismatchAlert.message}
            </p>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '8px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                fontSize: '12px',
                color: '#7f1d1d',
                marginBottom: '18px',
                textAlign: 'left',
                lineHeight: 1.55
              }}
            >
              <div>
                <strong>Mã phiếu:</strong> {campusMismatchAlert.code}
              </div>
              <div>
                <strong>Cơ sở của bạn:</strong> {campusMismatchAlert.currentCampusLabel}
              </div>
              <div>
                <strong>Cơ sở của phiếu trả:</strong> {campusMismatchAlert.expectedCampusLabel}
              </div>
            </div>
            <button
              type="button"
              className="button button--primary"
              style={{
                width: '100%',
                justifyContent: 'center',
                background: '#dc2626',
                borderColor: '#dc2626'
              }}
              onClick={() => setCampusMismatchAlert(null)}
            >
              Đóng thông báo
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: Chi tiet & Doi soat hoan tat phieu hen tra                        */}
      {/* ========================================================================= */}
      {selectedTicket && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.5)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 60,
            padding: '16px'
          }}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '14px',
              maxWidth: '880px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0, 0, 0, 0.15)',
              maxHeight: '90vh',
              overflowY: 'auto'
            }}
          >
            {/* Header modal */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '16px',
                paddingBottom: '12px',
                borderBottom: '1px solid #edf2f7'
              }}
            >
              <div>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    color: '#2563eb',
                    letterSpacing: '0.5px'
                  }}
                >
                  CHI TIẾT PHIẾU HẸN TRẢ
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
                  <h3 style={{ margin: 0, fontSize: '18px', color: '#172033' }}>
                    {selectedTicket.ticketCode}
                  </h3>
                  {renderStatusBadge(selectedTicket)}
                </div>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setSelectedTicket(null)}
              >
                <X size={18} />
              </button>
            </div>

            {/* Canh bao sai co so noi bat ngay dau modal khi quay dang truc khac co so voi phieu tra */}
            {selectedTicket.status === 'PENDING_RETURN' && isWrongStation && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  padding: '12px 14px',
                  marginBottom: '14px',
                  borderRadius: '10px',
                  background: '#fef2f2',
                  border: '1.5px solid #fca5a5',
                  color: '#991b1b',
                  fontSize: '12.5px',
                  lineHeight: 1.5
                }}
              >
                <AlertTriangle size={18} color="#dc2626" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <strong style={{ display: 'block', color: '#b91c1c', marginBottom: '2px' }}>
                    Cảnh báo sai cơ sở tiếp nhận!
                  </strong>
                  <span>
                    Trạm quét hiện tại đang chọn <strong>{getCampusDisplayName(stationCampus)}</strong>, trong khi phiếu{' '}
                    <strong>{selectedTicket.ticketCode}</strong> bắt buộc trả về đúng{' '}
                    <strong>{selectedTicket.campusLabel || getCampusDisplayName(selectedTicket.returnCampus)}</strong>.
                    Không thể hoàn tất nhận trả khi sai cơ sở.
                  </span>
                </div>
              </div>
            )}

            {/* Thong tin sinh vien & lich hen */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: '12px',
                padding: '14px',
                background: '#f8fafc',
                borderRadius: '8px',
                fontSize: '12px',
                marginBottom: '16px'
              }}
            >
              <div>
                <span style={{ color: '#64748b' }}>Họ và tên:</span>
                <strong style={{ display: 'block', color: '#0f172a', fontSize: '13px' }}>
                  {selectedTicket.studentName}
                </strong>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>Mã số sinh viên (MSSV):</span>
                <strong style={{ display: 'block', color: '#0f172a', fontSize: '13px' }}>
                  {selectedTicket.studentId}
                </strong>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>Email:</span>
                <div style={{ color: '#334155' }}>
                  {selectedTicket.studentEmail || 'Chưa cập nhật'}
                </div>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>Số điện thoại:</span>
                <div style={{ color: '#334155' }}>
                  {selectedTicket.studentPhone || 'Chưa cập nhật'}
                </div>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>Ngày hẹn trả:</span>
                <strong style={{ display: 'block', color: '#2563eb' }}>
                  {selectedTicket.scheduledReturnDate || 'Chưa rõ'}
                </strong>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>Cơ sở tiếp nhận bắt buộc:</span>
                <strong style={{ display: 'block', color: '#0f766e' }}>
                  {selectedTicket.campusLabel}
                </strong>
              </div>
              {selectedTicket.actualReturnDate && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <span style={{ color: '#64748b' }}>Ngày trả thực tế:</span>
                  <strong style={{ display: 'block', color: '#15803d' }}>
                    {formatDateTime(selectedTicket.actualReturnDate)}
                  </strong>
                </div>
              )}
            </div>

            {/* Danh sach sach tra & doi soat */}
            <div style={{ marginBottom: '16px' }}>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#334155',
                  marginBottom: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <BookOpen size={14} color="#2563eb" /> Danh sách tài liệu hẹn trả (
                {selectedTicket.items.length})
              </div>

              {selectedTicket.status === 'PENDING_RETURN' && (
                <div
                  style={{
                    padding: '9px 12px',
                    marginBottom: '10px',
                    borderRadius: '8px',
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    fontSize: '11px',
                    color: '#475569',
                    lineHeight: 1.5
                  }}
                >
                  <strong>Mức phạt mặc định (từ nguyên vẹn):</strong> Mất sách 120.000đ · Ướt nước/ẩm mốc 50.000đ · Vẽ bẩn/rách trang 30.000đ · Rách bìa 20.000đ · Nguyên vẹn 0đ{' '}
                  <span style={{ color: '#0f766e', fontWeight: 600 }}>
                    (tự động khấu trừ mức hư hại có sẵn lúc mượn).
                  </span>
                </div>
              )}

              {selectedTicket.status === 'CANCELLED' && (
                <div
                  style={{
                    padding: '9px 12px',
                    marginBottom: '10px',
                    borderRadius: '8px',
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    fontSize: '11px',
                    color: '#991b1b',
                    lineHeight: 1.5
                  }}
                >
                  Phiếu hẹn trả này đã bị hủy trước khi đối soát tại quầy nên không có tình trạng sách lúc trả và phụ thu.
                </div>
              )}

              {!isAdmin && selectedTicket.status === 'PENDING_RETURN' &&
                inspectionItems.some((it) => it.bookCopyId) && (
                <div
                  style={{
                    marginBottom: '10px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                  }}
                >
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <QrCode size={15} color="#1d4ed8" />
                    <strong style={{ fontSize: '12px', color: '#0f172a' }}>
                      Quét QR đối chiếu đúng bản sách trả:
                    </strong>
                    <input
                      type="text"
                      className="date-input"
                      style={{ flex: '1 1 220px', padding: '6px 9px', fontSize: '12px', fontFamily: 'monospace' }}
                      placeholder="Quét QR dán trên sách hoặc nhập mã (VD: UTH-CNTT-006-BC001)..."
                      value={returnCopyScanInput}
                      onChange={(e) => setReturnCopyScanInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          handleVerifyReturnCopyCode(e.currentTarget.value)
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="button button--primary"
                      style={{ padding: '6px 12px', fontSize: '11.5px' }}
                      onClick={() => handleVerifyReturnCopyCode(returnCopyScanInput)}
                    >
                      Đối chiếu bản sách
                    </button>
                  </div>
                  {returnCopyScanError && (
                    <div
                      style={{
                        padding: '8px 10px',
                        borderRadius: '6px',
                        background: '#fef2f2',
                        border: '1px solid #fca5a5',
                        color: '#991b1b',
                        fontSize: '11.5px',
                        fontWeight: 600
                      }}
                    >
                      ⚠ {returnCopyScanError}
                    </div>
                  )}
                </div>
              )}

              <div className="table-wrap" style={{ border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                {!isAdmin && selectedTicket.status === 'PENDING_RETURN' ? (
                  <table
                    className="order-list-table"
                    style={{ width: '100%', minWidth: '100%', fontSize: '12px', tableLayout: 'fixed' }}
                  >
                    <thead style={{ background: '#f8fafc' }}>
                      <tr>
                        <th style={{ width: '28%', padding: '8px 12px', textAlign: 'left' }}>
                          TÊN ĐẦU SÁCH
                        </th>
                        <th style={{ width: '16%', padding: '8px 8px', textAlign: 'left' }}>
                          LÚC MƯỢN
                        </th>
                        <th style={{ width: '26%', padding: '8px 8px', textAlign: 'left' }}>
                          LÚC TRẢ &amp; ĐỐI CHIẾU
                        </th>
                        <th style={{ width: '14%', padding: '8px 8px', textAlign: 'left' }}>
                          PHỤ THU (đ)
                        </th>
                        <th style={{ width: '16%', padding: '8px 8px', textAlign: 'left' }}>
                          GHI CHÚ
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {inspectionItems.map((item) => {
                        const borrowList = normalizeBorrowConditions(
                          item.borrowConditions || item.borrowCondition
                        )
                        return (
                          <tr key={item.borrowDetailId} style={{ borderTop: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '8px 12px', wordBreak: 'break-word' }}>
                              <strong>{item.title}</strong>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>
                                Mã: {item.code} · Kệ: <strong style={{ color: '#1d4ed8' }}>{item.shelfLocation}</strong>
                                {item.dueDate ? ` · Hạn: ${item.dueDate}` : ''}
                              </div>
                              {item.bookCopyId ? (
                                <div style={{ marginTop: '4px', display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center' }}>
                                  <span
                                    style={{
                                      fontFamily: 'monospace',
                                      fontSize: '10.5px',
                                      fontWeight: 700,
                                      padding: '1px 6px',
                                      borderRadius: '4px',
                                      background: '#eff6ff',
                                      color: '#1d4ed8',
                                      border: '1px solid #bfdbfe'
                                    }}
                                  >
                                    Bản #{item.copyNumber} · {item.copyCode}
                                  </span>
                                  {item.bookCondition === 'LOST' || (item.bookConditions || []).includes('LOST') ? (
                                    <span style={{ fontSize: '10px', fontWeight: 700, color: '#9f1239' }}>
                                      Báo mất (không cần quét)
                                    </span>
                                  ) : item.copyVerified ? (
                                    <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#15803d' }}>
                                      ✓ Đã khớp bản #{item.copyNumber}
                                    </span>
                                  ) : (
                                    <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#d97706' }}>
                                      Chờ quét đối chiếu
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '2px' }}>
                                  Đơn cũ (chưa gắn mã bản)
                                </div>
                              )}
                              {item.overdueDays > 0 && (
                                <span
                                  style={{
                                    display: 'inline-block',
                                    marginTop: '3px',
                                    fontSize: '10px',
                                    fontWeight: 600,
                                    padding: '1px 6px',
                                    borderRadius: '4px',
                                    background: '#fee2e2',
                                    color: '#b91c1c'
                                  }}
                                >
                                  Quá hạn {item.overdueDays} ngày ({formatCurrency(item.estimatedLateFee)})
                                </span>
                              )}
                            </td>
                            <td style={{ padding: (item.estimatedLateFee || 0) > 0 ? '12px 8px 30px' : '8px 8px', verticalAlign: 'middle' }}>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                {borrowList.map((bCode, bIdx) => {
                                  const bMeta = getBookConditionMeta(bCode)
                                  return (
                                    <span
                                      key={bIdx}
                                      style={{
                                        display: 'inline-block',
                                        fontSize: '10.5px',
                                        fontWeight: 600,
                                        padding: '2px 7px',
                                        borderRadius: '4px',
                                        background: bMeta.bg,
                                        color: bMeta.color,
                                        border: `1px solid ${bMeta.border}`
                                      }}
                                    >
                                      {bMeta.label}
                                    </span>
                                  )
                                })}
                              </div>
                              {item.borrowConditionNote && (
                                <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '3px' }}>
                                  {item.borrowConditionNote}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: (item.estimatedLateFee || 0) > 0 ? '12px 8px 30px' : '8px 8px', verticalAlign: 'middle' }}>
                              <ReturnConditionMultiSelect
                                mode="return"
                                borrowCondition={item.borrowCondition}
                                borrowConditions={item.borrowConditions}
                                selectedConditions={item.bookConditions}
                                onChange={(nextConds) =>
                                  updateInspectionItem(item.borrowDetailId, 'bookConditions', nextConds)
                                }
                              />
                            </td>
                            <td style={{ padding: (item.estimatedLateFee || 0) > 0 ? '12px 8px 30px' : '8px 8px', verticalAlign: 'middle' }}>
                              <div style={{ position: 'relative' }}>
                                <input
                                  type="number"
                                  min={item.estimatedLateFee || 0}
                                  step="1000"
                                  className="date-input"
                                  style={{ width: '100%', padding: '6px 8px', boxSizing: 'border-box' }}
                                  value={item.totalSurcharge ?? item.damageFee ?? 0}
                                  onChange={(e) =>
                                    updateInspectionItem(
                                      item.borrowDetailId,
                                      'totalSurcharge',
                                      e.target.value
                                    )
                                  }
                                />
                                {(item.estimatedLateFee || 0) > 0 && (
                                  <div
                                    style={{
                                      position: 'absolute',
                                      top: 'calc(100% + 3px)',
                                      left: '2px',
                                      fontSize: '10px',
                                      lineHeight: 1.35,
                                      color: '#9a3412',
                                      fontWeight: 600,
                                      whiteSpace: 'nowrap'
                                    }}
                                  >
                                    <div>Trễ {formatCurrency(item.estimatedLateFee)}</div>
                                    {Number(item.damageFee || 0) > 0 && (
                                      <div>Hư hại {formatCurrency(item.damageFee)}</div>
                                    )}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td style={{ padding: (item.estimatedLateFee || 0) > 0 ? '12px 8px 30px' : '8px 8px', verticalAlign: 'middle' }}>
                              <input
                                type="text"
                                className="date-input"
                                style={{ width: '100%', padding: '6px 8px', boxSizing: 'border-box' }}
                                placeholder="Ghi chú..."
                                value={item.note}
                                onChange={(e) =>
                                  updateInspectionItem(item.borrowDetailId, 'note', e.target.value)
                                }
                              />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                ) : selectedTicket.status === 'COMPLETED' ? (
                  <table
                    className="order-list-table"
                    style={{ width: '100%', minWidth: '100%', fontSize: '12px', tableLayout: 'fixed' }}
                  >
                    <thead style={{ background: '#f8fafc' }}>
                      <tr>
                        <th style={{ width: '38%', padding: '8px 12px', textAlign: 'left' }}>
                          TÊN ĐẦU SÁCH
                        </th>
                        <th style={{ width: '10%', padding: '8px 6px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                          VỊ TRÍ KỆ
                        </th>
                        <th style={{ width: '19%', padding: '8px 8px', textAlign: 'center' }}>
                          LÚC MƯỢN
                        </th>
                        <th style={{ width: '19%', padding: '8px 8px', textAlign: 'center' }}>
                          LÚC TRẢ
                        </th>
                        <th style={{ width: '14%', padding: '8px 14px 8px 6px', textAlign: 'center' }}>
                          PHỤ THU
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedTicket.items.map((item, idx) => {
                        const borrowList = normalizeBorrowConditions(
                          item.borrowConditions || item.borrowCondition
                        )
                        return (
                          <tr key={idx} style={{ borderTop: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '8px 12px', wordBreak: 'break-word' }}>
                              <strong>{item.title}</strong>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>
                                {item.code}{item.author ? ` · ${item.author}` : ''}
                                {item.note ? ` · ${item.note}` : ''}
                              </div>
                            </td>
                            <td style={{ padding: '8px 6px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px',
                                  color: '#1d4ed8',
                                  fontWeight: 600
                                }}
                              >
                                <MapPin size={12} /> {item.shelfLocation}
                              </span>
                            </td>
                            <td style={{ padding: '8px 8px', textAlign: 'center' }}>
                              <div
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  justifyContent: 'center',
                                  gap: '4px'
                                }}
                              >
                                {borrowList.map((bCode, bIdx) => {
                                  const bMeta = getBookConditionMeta(bCode)
                                  return (
                                    <span
                                      key={bIdx}
                                      style={{
                                        display: 'inline-block',
                                        fontSize: '10.5px',
                                        fontWeight: 600,
                                        padding: '2px 7px',
                                        borderRadius: '4px',
                                        background: bMeta.bg,
                                        color: bMeta.color,
                                        border: `1px solid ${bMeta.border}`
                                      }}
                                    >
                                      {bMeta.label}
                                    </span>
                                  )
                                })}
                              </div>
                              {item.borrowConditionNote && (
                                <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '2px' }}>
                                  {item.borrowConditionNote}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: '8px 8px', textAlign: 'center' }}>
                              <div
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  justifyContent: 'center',
                                  gap: '4px'
                                }}
                              >
                                {(Array.isArray(item.bookConditions) && item.bookConditions.length > 0
                                  ? item.bookConditions
                                  : [item.bookCondition || 'NORMAL']
                                ).map((condCode, cIdx) => {
                                  const cMeta = getBookConditionMeta(condCode)
                                  return (
                                    <span
                                      key={cIdx}
                                      style={{
                                        display: 'inline-block',
                                        fontSize: '10.5px',
                                        fontWeight: 600,
                                        padding: '2px 7px',
                                        borderRadius: '4px',
                                        background: cMeta.bg,
                                        color: cMeta.color,
                                        border: `1px solid ${cMeta.border}`
                                      }}
                                    >
                                      {cMeta.label}
                                    </span>
                                  )
                                })}
                              </div>
                            </td>
                            <td style={{ padding: '8px 14px 8px 6px', textAlign: 'center', fontWeight: 600 }}>
                              {formatCurrency(item.damageFee)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                ) : (
                  <table
                    className="order-list-table"
                    style={{ width: '100%', minWidth: '100%', fontSize: '12px', tableLayout: 'fixed' }}
                  >
                    <thead style={{ background: '#f8fafc' }}>
                      <tr>
                        <th style={{ width: '48%', padding: '8px 12px', textAlign: 'left' }}>
                          TÊN ĐẦU SÁCH
                        </th>
                        <th style={{ width: '18%', padding: '8px 8px', textAlign: 'left', whiteSpace: 'nowrap' }}>
                          MÃ TÀI LIỆU
                        </th>
                        <th style={{ width: '12%', padding: '8px 6px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                          VỊ TRÍ KỆ
                        </th>
                        <th style={{ width: '22%', padding: '8px 8px', textAlign: 'center' }}>
                          LÚC MƯỢN
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedTicket.items.map((item, idx) => {
                        const borrowList = normalizeBorrowConditions(
                          item.borrowConditions || item.borrowCondition
                        )
                        return (
                          <tr key={idx} style={{ borderTop: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '8px 12px', wordBreak: 'break-word' }}>
                              <strong>{item.title}</strong>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>{item.author}</div>
                            </td>
                            <td style={{ padding: '8px 8px', color: '#475569', whiteSpace: 'nowrap' }}>
                              {item.code}
                            </td>
                            <td style={{ padding: '8px 6px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px',
                                  color: '#1d4ed8',
                                  fontWeight: 600
                                }}
                              >
                                <MapPin size={12} /> {item.shelfLocation}
                              </span>
                            </td>
                            <td style={{ padding: '8px 8px', textAlign: 'center' }}>
                              <div
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  justifyContent: 'center',
                                  gap: '4px'
                                }}
                              >
                                {borrowList.map((bCode, bIdx) => {
                                  const bMeta = getBookConditionMeta(bCode)
                                  return (
                                    <span
                                      key={bIdx}
                                      style={{
                                        display: 'inline-block',
                                        fontSize: '10.5px',
                                        fontWeight: 600,
                                        padding: '2px 7px',
                                        borderRadius: '4px',
                                        background: bMeta.bg,
                                        color: bMeta.color,
                                        border: `1px solid ${bMeta.border}`
                                      }}
                                    >
                                      {bMeta.label}
                                    </span>
                                  )
                                })}
                              </div>
                              {item.borrowConditionNote && (
                                <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '2px' }}>
                                  {item.borrowConditionNote}
                                </div>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            {selectedTicket.status === 'COMPLETED' && (selectedTicket.totalPayableAmount || 0) > 0 && (
              <div
                style={{
                  padding: '12px',
                  background: '#f0fdf4',
                  borderRadius: '8px',
                  border: '1px solid #bbf7d0',
                  fontSize: '12px',
                  marginBottom: '16px'
                }}
              >
                <div style={{ fontWeight: 700, color: '#166534', marginBottom: '6px' }}>
                  Tổng kết phí phạt đã thu cùng phiếu trả (1 lần)
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                    gap: '8px'
                  }}
                >
                  <div>
                    <span style={{ color: '#15803d' }}>Phí trễ hạn phiếu:</span>
                    <strong style={{ display: 'block', color: '#0f172a' }}>
                      {formatCurrency(selectedTicket.estimatedLateFee || 0)}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: '#15803d' }}>Phụ thu hư hại / mất:</span>
                    <strong style={{ display: 'block', color: '#0f172a' }}>
                      {formatCurrency(selectedTicket.totalDamageFee || 0)}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: '#15803d' }}>Nợ tài khoản thu gộp:</span>
                    <strong style={{ display: 'block', color: '#c2410c' }}>
                      {formatCurrency(selectedTicket.accountFineAmount || 0)}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: '#15803d' }}>Tổng đã thu:</span>
                    <strong style={{ display: 'block', color: '#166534' }}>
                      {formatCurrency(selectedTicket.totalPayableAmount || 0)}
                    </strong>
                  </div>
                </div>
                {selectedTicket.accountFineItems?.length > 0 && (
                  <div
                    style={{
                      marginTop: '8px',
                      paddingTop: '8px',
                      borderTop: '1px dashed #86efac',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px'
                    }}
                  >
                    {selectedTicket.accountFineItems.map((fineItem, fIdx) => (
                      <div
                        key={fIdx}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: '8px',
                          fontSize: '11.5px',
                          color: '#166534'
                        }}
                      >
                        <span>
                          • {fineItem.bookTitle || fineItem.note}
                          {fineItem.fineCode ? ` (${fineItem.fineCode})` : ''}
                        </span>
                        <strong>{formatCurrency(fineItem.amount || 0)}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Phan kiem tra co so quay, phi phat va ghi chu khi PENDING_RETURN */}
            {!isAdmin && selectedTicket.status === 'PENDING_RETURN' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '16px' }}>
                <div
                  style={{
                    padding: '12px',
                    background: isWrongStation ? '#fef2f2' : '#f8fafc',
                    borderRadius: '8px',
                    border: isWrongStation ? '1px solid #fecaca' : '1px solid #e2e8f0'
                  }}
                >
                  <label
                    style={{
                      display: 'block',
                      fontSize: '12px',
                      fontWeight: 700,
                      color: '#334155',
                      marginBottom: '6px'
                    }}
                  >
                    Quầy tiếp nhận hiện tại
                  </label>
                  <select
                    className="date-input"
                    style={{ width: '100%', boxSizing: 'border-box' }}
                    value={stationCampus}
                    onChange={(e) => setStationCampus(e.target.value)}
                  >
                    {CAMPUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  {isWrongStation && (
                    <div
                      style={{
                        marginTop: '8px',
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#b91c1c',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <AlertTriangle size={14} /> Sai cơ sở! Phiếu này bắt buộc trả về đúng{' '}
                      {selectedTicket.campusLabel}
                    </div>
                  )}
                </div>

                {(modalGrandTotalFine > 0 || (selectedTicket.accountFineItems?.length || 0) > 0) && (
                  <div
                    style={{
                      padding: '12px',
                      background: '#fffbeb',
                      borderRadius: '8px',
                      border: '1px solid #fde68a',
                      fontSize: '12px'
                    }}
                  >
                    <div style={{ fontWeight: 700, color: '#92400e', marginBottom: '6px' }}>
                      Tổng kết phí phạt cần thu (gộp 1 lần)
                    </div>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                        gap: '8px',
                        marginBottom: '10px'
                      }}
                    >
                      <div>
                        <span style={{ color: '#78350f' }}>Phí trễ hạn phiếu (5.000đ/ngày):</span>
                        <strong style={{ display: 'block', color: '#0f172a' }}>
                          {formatCurrency(modalLateTotal)}
                        </strong>
                      </div>
                      <div>
                        <span style={{ color: '#78350f' }}>Phụ thu hư hại / mất:</span>
                        <strong style={{ display: 'block', color: '#0f172a' }}>
                          {formatCurrency(modalDamageTotal)}
                        </strong>
                      </div>
                      <div>
                        <span style={{ color: '#78350f' }}>Nợ tài khoản đã chọn:</span>
                        <strong
                          style={{
                            display: 'block',
                            color: modalAccountFineTotal > 0 ? '#c2410c' : '#0f172a'
                          }}
                        >
                          {formatCurrency(modalAccountFineTotal)}
                        </strong>
                      </div>
                      <div>
                        <span style={{ color: '#78350f' }}>Tổng thu 1 lần:</span>
                        <strong style={{ display: 'block', color: modalGrandTotalFine > 0 ? '#b91c1c' : '#15803d' }}>
                          {formatCurrency(modalGrandTotalFine)}
                        </strong>
                      </div>
                    </div>

                    {selectedTicket.accountFineItems?.length > 0 && (
                      <div
                        style={{
                          marginBottom: modalGrandTotalFine > 0 ? '10px' : 0,
                          padding: '8px 10px',
                          borderRadius: '6px',
                          background: '#fff7ed',
                          border: '1px solid #fed7aa'
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            marginBottom: '6px',
                            flexWrap: 'wrap'
                          }}
                        >
                          <span style={{ fontSize: '11px', fontWeight: 700, color: '#9a3412' }}>
                            Sách quá hạn / nợ phạt còn lại trên tài khoản (tích chọn để thu gộp):
                          </span>
                          <button
                            type="button"
                            onClick={handleToggleAllAccountFines}
                            style={{
                              border: '1px solid #fdba74',
                              background: '#ffffff',
                              color: '#c2410c',
                              fontSize: '10.5px',
                              fontWeight: 700,
                              borderRadius: '5px',
                              padding: '2px 8px',
                              cursor: 'pointer'
                            }}
                          >
                            {selectedAccountFineKeys.length === selectedTicket.accountFineItems.length
                              ? 'Bỏ chọn tất cả'
                              : 'Chọn tất cả'}
                          </button>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {selectedTicket.accountFineItems.map((fineItem, fIdx) => {
                            const itemKey = getAccountFineItemKey(fineItem, fIdx)
                            const isChecked = selectedAccountFineKeys.includes(itemKey)
                            return (
                              <label
                                key={itemKey}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '8px',
                                  fontSize: '11.5px',
                                  color: '#7c2d12',
                                  padding: '5px 8px',
                                  borderRadius: '6px',
                                  background: isChecked ? '#ffedd5' : '#ffffff',
                                  border: isChecked ? '1px solid #fb923c' : '1px solid #fed7aa',
                                  cursor: 'pointer'
                                }}
                              >
                                <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => toggleAccountFineSelection(itemKey)}
                                    style={{ cursor: 'pointer', flexShrink: 0 }}
                                  />
                                  <span>{fineItem.label || fineItem.bookTitle || fineItem.note}</span>
                                </span>
                                <strong style={{ flexShrink: 0 }}>
                                  {formatCurrency(fineItem.amount || 0)}
                                </strong>
                              </label>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    {modalGrandTotalFine > 0 && (
                      <>
                        <label
                          style={{
                            display: 'block',
                            fontSize: '11px',
                            fontWeight: 700,
                            color: '#78350f',
                            marginBottom: '6px'
                          }}
                        >
                          Hình thức thanh toán phạt
                        </label>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          <button
                            type="button"
                            className={`button ${paymentMethod === 'CASH' ? 'button--primary' : 'button--secondary'}`}
                            style={{ justifyContent: 'center', fontSize: '12px', padding: '8px 10px' }}
                            onClick={() => {
                              setPaymentMethod('CASH')
                              setQrPaymentSession(null)
                            }}
                          >
                            <Banknote size={15} /> Tiền mặt tại quầy
                          </button>
                          <button
                            type="button"
                            className={`button ${paymentMethod === 'TRANSFER' ? 'button--primary' : 'button--secondary'}`}
                            style={{ justifyContent: 'center', fontSize: '12px', padding: '8px 10px' }}
                            onClick={() => setPaymentMethod('TRANSFER')}
                          >
                            <CreditCard size={15} /> Chuyển khoản VietQR
                          </button>
                        </div>

                        {paymentMethod === 'TRANSFER' && !qrPaymentSession && (
                          <div
                            style={{
                              marginTop: '10px',
                              padding: '10px 12px',
                              background: '#eff6ff',
                              border: '1px dashed #93c5fd',
                              borderRadius: '8px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '10px',
                              flexWrap: 'wrap'
                            }}
                          >
                            <span style={{ fontSize: '11.5px', color: '#1e3a8a' }}>
                              Tạo mã VietQR MB Bank (<strong>0000679240256 · Võ Tùng Sơn</strong>) tự điền sẵn số tiền &amp; nội dung đối soát.
                            </span>
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="button button--primary"
                                style={{ whiteSpace: 'nowrap' }}
                                disabled={
                                  qrLoading ||
                                  isWrongStation ||
                                  inspectionItems.some(
                                    (it) =>
                                      it.bookCopyId &&
                                      !it.copyVerified &&
                                      it.bookCondition !== 'LOST' &&
                                      !(it.bookConditions || []).includes('LOST')
                                  )
                                }
                                onClick={() => handleGenerateQrPayment('RETURN')}
                              >
                                <QrCode size={14} />
                                {qrLoading ? 'Đang tạo mã QR...' : `QR thu phí & Trả (${formatCurrency(modalGrandTotalFine)})`}
                              </button>
                            </div>
                          </div>
                        )}

                        {paymentMethod === 'TRANSFER' && qrPaymentSession && (
                          <VietQrPaymentBox
                            session={qrPaymentSession}
                            currentAmount={modalGrandTotalFine}
                            disabled={isWrongStation}
                            submitting={submitting || qrLoading}
                            onRefreshQr={() => handleGenerateQrPayment(qrPaymentSession.actionType || 'RETURN')}
                            onPaymentAutoConfirmed={handlePaymentAutoConfirmed}
                            onManualConfirm={() =>
                              qrPaymentSession.actionType === 'RENEW'
                                ? handleRenewAtDesk('TRANSFER')
                                : handleCompleteReturn('TRANSFER')
                            }
                          />
                        )}
                      </>
                    )}
                  </div>
                )}

                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '12px',
                      fontWeight: 700,
                      color: '#334155',
                      marginBottom: '6px'
                    }}
                  >
                    Ghi chú thủ thư
                  </label>
                  <input
                    type="text"
                    className="date-input"
                    style={{ width: '100%', boxSizing: 'border-box' }}
                    placeholder="Nhập ghi chú đối soát khi nhận trả sách (nếu có)..."
                    value={librarianNote}
                    onChange={(e) => setLibrarianNote(e.target.value)}
                  />
                </div>
              </div>
            )}

            {/* Footer modal */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                paddingTop: '14px',
                borderTop: '1px solid #edf2f7'
              }}
            >
              <div>
                {!isAdmin && selectedTicket.status === 'PENDING_RETURN' && (
                  <button
                    type="button"
                    className="button button--secondary"
                    style={{ color: '#dc2626', borderColor: '#fecaca' }}
                    disabled={submitting}
                    onClick={() => handleCancelTicket(selectedTicket)}
                  >
                    Hủy phiếu
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="button button--secondary"
                  disabled={submitting}
                  onClick={() => {
                    setQrPaymentSession(null)
                    setSelectedTicket(null)
                  }}
                >
                  Đóng
                </button>

                {!isAdmin && selectedTicket.status === 'PENDING_RETURN' &&
                  (modalGrandTotalFine > 0 && paymentMethod === 'TRANSFER' ? (
                    !qrPaymentSession && (
                      <button
                        type="button"
                        className="button button--primary"
                        disabled={
                          qrLoading ||
                          isWrongStation ||
                          inspectionItems.some(
                            (it) =>
                              it.bookCopyId &&
                              !it.copyVerified &&
                              it.bookCondition !== 'LOST' &&
                              !(it.bookConditions || []).includes('LOST')
                          )
                        }
                        onClick={() => handleGenerateQrPayment('RETURN')}
                      >
                        <QrCode size={14} />
                        {qrLoading ? 'Đang tạo mã QR...' : 'Tạo mã QR & Hoàn tất trả'}
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      className="button button--primary"
                      disabled={
                        submitting ||
                        isWrongStation ||
                        inspectionItems.some(
                          (it) =>
                            it.bookCopyId &&
                            !it.copyVerified &&
                            it.bookCondition !== 'LOST' &&
                            !(it.bookConditions || []).includes('LOST')
                        )
                      }
                      title={
                        inspectionItems.some(
                          (it) =>
                            it.bookCopyId &&
                            !it.copyVerified &&
                            it.bookCondition !== 'LOST' &&
                            !(it.bookConditions || []).includes('LOST')
                        )
                          ? 'Vui lòng quét QR đối chiếu đủ mã bản sách trước khi hoàn tất trả'
                          : 'Xác nhận hoàn tất nhận trả sách và cập nhật tình trạng bản sao'
                      }
                      onClick={() => handleCompleteReturn()}
                    >
                      {submitting
                        ? 'Đang xử lý...'
                        : modalGrandTotalFine > 0
                        ? 'Xác nhận thu tiền mặt & Hoàn tất trả'
                        : 'Xác nhận hoàn tất trả'}
                    </button>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: Quet / Tra cuu nhanh phieu tra bang ma QR                         */}
      {/* ========================================================================= */}
      {isQrModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 65,
            padding: '16px'
          }}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              maxWidth: '460px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0, 0, 0, 0.2)'
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '16px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <QrCode size={20} color="#2563eb" />
                <h3 style={{ margin: 0, fontSize: '16px', color: '#172033' }}>
                  Tra cứu &amp; Đối soát phiếu trả qua QR
                </h3>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setIsQrModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleQuickVerifyQr}
              style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>
                Nhập mã phiếu hẹn trả hoặc dán chuỗi quét QR của sinh viên để mở bảng đối soát nhanh:
              </p>

              <input
                type="text"
                required
                className="date-input"
                style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace' }}
                placeholder="Ví dụ: RT-20261210-1234"
                value={qrInputCode}
                onChange={(e) => setQrInputCode(e.target.value)}
                autoFocus
              />

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap'
                }}
              >
                <button
                  type="button"
                  className="text-button"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  onClick={() => {
                    setIsQrModalOpen(false)
                    navigate('/scan-station')
                  }}
                >
                  <ExternalLink size={13} /> Mở Trạm quét QR
                </button>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="button button--secondary"
                    onClick={() => setIsQrModalOpen(false)}
                  >
                    Đóng
                  </button>
                  <button
                    type="submit"
                    className="button button--primary"
                    disabled={qrSearching}
                  >
                    {qrSearching ? 'Đang tìm...' : 'Tra cứu & Đối soát'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
