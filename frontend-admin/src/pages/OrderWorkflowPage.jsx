import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  Filter,
  Layers,
  LayoutGrid,
  List,
  MapPin,
  PackageCheck,
  QrCode,
  RefreshCw,
  Search,
  Send,
  User,
  X,
  XCircle
} from 'lucide-react'
import orderApi from '../services/orderApi'
import ReturnConditionMultiSelect from '../components/ReturnConditionMultiSelect'
import {
  getBookConditionMeta,
  getHighestSeverityCondition,
  normalizeBorrowConditions
} from '../utils/bookCondition'
import {
  getCampusDisplayName,
  getLockedLibrarianCampus,
  isAdminUser,
  parseAdminQrScan,
  updateScanStationHistory
} from '../utils/qrScanParser'

/*
  Dinh nghia 4 cot quy trinh Kanban theo tien trinh don muon sach.
*/
const KANBAN_COLUMNS = [
  {
    id: 'PENDING',
    title: 'Chờ soạn sách',
    dotClass: 'kanban-dot--orange',
    badgeColor: '#f59e0b',
    description: 'Đơn mới gửi trực tuyến, thủ thư cần gom sách từ kệ'
  },
  {
    id: 'READY_FOR_PICKUP',
    title: 'Sẵn sàng lấy sách',
    dotClass: 'kanban-dot',
    badgeColor: '#2563eb',
    description: 'Đã gom xong sách tại quầy, chờ sinh viên đến nhận'
  },
  {
    id: 'BORROWED',
    title: 'Đang mượn',
    dotClass: 'kanban-dot--green',
    badgeColor: '#16a34a',
    description: 'Đã bàn giao sách, sinh viên đang trong thời hạn mượn'
  },
  {
    id: 'COMPLETED_OR_OVERDUE',
    title: 'Quá hạn / Đã hủy',
    dotClass: 'kanban-dot--violet',
    badgeColor: '#8b5cf6',
    description: 'Đơn mượn đã quá hạn trả cần đôn đốc hoặc đơn mượn đã bị hủy'
  }
]

function formatDateTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return String(value).slice(0, 16).replace('T', ' ')
  }
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/*
  Trang OrderWorkflowPage
  Giao dien Kanban board theo doi va dieu phoi tien trinh don muon sach.
*/
export default function OrderWorkflowPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const lockedCampus = getLockedLibrarianCampus()
  const isAdmin = isAdminUser()
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [selectedDate, setSelectedDate] = useState('')
  const [selectedSlot, setSelectedSlot] = useState('ALL')
  const [campusMismatchAlert, setCampusMismatchAlert] = useState(null)

  /* Toast phan hoi */
  const [toastMessage, setToastMessage] = useState(null)

  /* Modal chi tiet don */
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [borrowConditions, setBorrowConditions] = useState([])
  const [savingConditions, setSavingConditions] = useState(false)

  /* Modal ban giao nhanh bang ma QR */
  const [isQrModalOpen, setIsQrModalOpen] = useState(false)
  const [qrInputCode, setQrInputCode] = useState('')

  /* Che do hien thi: danh sach ngang (mac dinh) hoac bang Kanban */
  const [viewMode, setViewMode] = useState('list')
  const [highlightedStage, setHighlightedStage] = useState(null)
  const stageSectionRefs = useRef({})
  const highlightTimerRef = useRef(null)
  const lastScanTriggerRef = useRef(null)

  function scrollToStage(stageId) {
    const el = stageSectionRefs.current[stageId]
    if (!el) return
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' })
    }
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

  /* Hien thi thong bao toast */
  function showToast(text, type = 'success') {
    setToastMessage({ text, type })
    setTimeout(() => setToastMessage(null), 3000)
  }

  /* Tai danh sach don muon tu orderApi */
  async function fetchOrders() {
    setLoading(true)
    try {
      const data = await orderApi.getAll({
        search: searchKeyword,
        pickupDate: selectedDate || undefined
      })
      setOrders(data)
    } catch (err) {
      console.error('Lỗi khi tải danh sách đơn mượn:', err)
      showToast('Không thể tải danh sách đơn mượn', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchOrders()
  }, [])

  /* Tu dong cuon va nhan manh muc trang thai khi dieu huong tu trang Tong quan (VD: Don moi cho soan) */
  useEffect(() => {
    const focusStage = location.state?.focusStage
    if (!focusStage || loading) return
    const timer = setTimeout(() => {
      scrollToStage(focusStage)
    }, 180)
    return () => clearTimeout(timer)
  }, [location.state?.focusStage, loading])

  /* Tu dong mo modal Chi tiet don muon sach khi dieu huong tu Tram quet QR hoac may quet toan cuc */
  useEffect(() => {
    const searchParams = new URLSearchParams(location.search || '')
    const scannedFromState = location.state?.scannedQr
    const scanNonce = location.state?.scanNonce
    const queryCode = searchParams.get('orderCode') || searchParams.get('openCode')
    const targetOrderCode =
      location.state?.openOrderCode ||
      scannedFromState?.code ||
      queryCode ||
      null
    const targetOrderId =
      location.state?.openOrderId ||
      scannedFromState?.orderId ||
      null

    if (!targetOrderCode && !targetOrderId) return

    const triggerKey = scanNonce
      ? `nonce:${scanNonce}`
      : `order:${targetOrderCode || ''}:${targetOrderId || ''}`
    if (lastScanTriggerRef.current === triggerKey) return
    lastScanTriggerRef.current = triggerKey

    let active = true
    async function openTargetOrder() {
      const upperTarget = targetOrderCode ? String(targetOrderCode).trim().toUpperCase() : ''
      let matched = orders.find(
        (o) =>
          (upperTarget && o.orderCode?.toUpperCase() === upperTarget) ||
          (targetOrderId != null && String(o.id) === String(targetOrderId))
      )

      if (!matched) {
        try {
          matched = await orderApi.getById(targetOrderCode || targetOrderId)
        } catch {
          matched = null
        }
      }

      if (!active) return
      if (
        matched?.campusMismatch ||
        (!isAdmin && lockedCampus && matched?.pickupCampus && matched.pickupCampus !== lockedCampus)
      ) {
        const expectedCode = matched?.orderCampus || matched?.pickupCampus || ''
        const expectedLabel =
          matched?.orderCampusLabel || matched?.campusLabel || getCampusDisplayName(expectedCode)
        const currentLabel =
          matched?.librarianCampusLabel || getCampusDisplayName(lockedCampus)
        setSelectedOrder(null)
        setCampusMismatchAlert({
          code: matched?.orderCode || targetOrderCode || `#${targetOrderId}`,
          currentCampusLabel: currentLabel,
          expectedCampusLabel: expectedLabel,
          message:
            matched?.message ||
            `Tài khoản Thủ thư của bạn thuộc ${currentLabel}, nhưng đơn mượn ${matched?.orderCode || targetOrderCode} thuộc ${expectedLabel}.`
        })
        updateScanStationHistory(matched?.orderCode || targetOrderCode || `#${targetOrderId}`, {
          campus: lockedCampus,
          status: 'WARNING',
          warning: `Sai cơ sở: Trạm ${lockedCampus} ≠ Đơn ${expectedCode || expectedLabel}`
        })
        return
      }
      if (matched) {
        setCampusMismatchAlert(null)
        setSearchKeyword('')
        setSelectedDate('')
        setSelectedSlot('ALL')
        orderApi.getAll({}).then(setOrders).catch(() => {})
        openOrderDetail(matched)
        updateScanStationHistory(matched.orderCode || targetOrderCode || `#${matched.id}`, {
          student: matched.studentName
            ? `${matched.studentName}${matched.studentId ? ` (${matched.studentId})` : ''}`
            : undefined
        })
        const stageId =
          matched.status === 'NEW' || matched.status === 'PENDING' || matched.status === 'PROCESSING'
            ? 'PENDING'
            : matched.status === 'READY_FOR_PICKUP'
              ? 'READY_FOR_PICKUP'
              : matched.status === 'BORROWED' && !matched.isOverdue
                ? 'BORROWED'
                : 'COMPLETED_OR_OVERDUE'
        setTimeout(() => {
          scrollToStage(stageId)
        }, 160)
        showToast(
          `Đã quét QR & mở chi tiết đơn ${matched.orderCode || targetOrderCode || `#${targetOrderId}`}`
        )
      } else {
        showToast(`Không tìm thấy đơn mượn ${targetOrderCode || targetOrderId}`, 'error')
      }
    }

    openTargetOrder()
    return () => {
      active = false
    }
  }, [
    location.state?.scanNonce,
    location.state?.scannedQr,
    location.state?.openOrderCode,
    location.state?.openOrderId,
    location.search
  ])

  /* Loc don theo ca nhan sach */
  const filteredOrders = orders.filter((order) => {
    if (selectedSlot !== 'ALL' && order.pickupSlot !== selectedSlot) {
      return false
    }
    return true
  })

  function openOrderDetail(order) {
    setSelectedOrder(order)
    const items = order?.items || order?.books || []
    setBorrowConditions(
      items.map((item) => {
        const conds = normalizeBorrowConditions(
          Array.isArray(item.borrowConditions) && item.borrowConditions.length > 0
            ? item.borrowConditions
            : [item.borrowCondition || 'NORMAL']
        )
        return {
          borrowDetailId: item.borrowDetailId,
          title: item.title,
          author: item.author,
          code: item.code,
          shelfLocation: item.shelfLocation,
          quantity: item.quantity || 1,
          borrowConditions: conds,
          borrowCondition: getHighestSeverityCondition(conds),
          borrowConditionNote: item.borrowConditionNote || ''
        }
      })
    )
  }

  function updateBorrowConditionItem(borrowDetailId, field, value) {
    setBorrowConditions((prev) =>
      prev.map((item) => {
        if (item.borrowDetailId !== borrowDetailId) return item
        if (field === 'borrowConditions') {
          const normalized = normalizeBorrowConditions(value)
          return {
            ...item,
            borrowConditions: normalized,
            borrowCondition: getHighestSeverityCondition(normalized)
          }
        }
        return { ...item, [field]: value }
      })
    )
  }

  function mergeOrderConditions(orderObj, savedList = []) {
    if (!orderObj || !Array.isArray(savedList) || savedList.length === 0) return orderObj
    const byId = new Map(savedList.map((entry) => [entry.borrowDetailId, entry]))
    const applyPatch = (arr) =>
      Array.isArray(arr)
        ? arr.map((it) => {
            const matched = byId.get(it.borrowDetailId)
            return matched
              ? {
                  ...it,
                  borrowCondition: matched.borrowCondition,
                  borrowConditions: matched.borrowConditions,
                  borrowConditionNote: matched.borrowConditionNote
                }
              : it
          })
        : arr
    return {
      ...orderObj,
      items: applyPatch(orderObj.items),
      books: applyPatch(orderObj.books)
    }
  }

  async function handleSaveBorrowConditions() {
    if (!selectedOrder) return
    setSavingConditions(true)
    try {
      const payload = borrowConditions
        .filter((item) => item.borrowDetailId)
        .map((item) => {
          const normalized = normalizeBorrowConditions(item.borrowConditions || [item.borrowCondition])
          return {
            borrowDetailId: item.borrowDetailId,
            borrowCondition: getHighestSeverityCondition(normalized),
            borrowConditions: normalized,
            borrowConditionNote: item.borrowConditionNote || ''
          }
        })
      await orderApi.saveBorrowConditions(selectedOrder.id, payload)
      setSelectedOrder((prev) => (prev && prev.id === selectedOrder.id ? mergeOrderConditions(prev, payload) : prev))
      showToast(`Đã lưu tình trạng sách ban đầu cho đơn #${selectedOrder.orderCode}`)
      fetchOrders()
    } catch (err) {
      showToast('Lỗi lưu tình trạng sách: ' + err.message, 'error')
    } finally {
      setSavingConditions(false)
    }
  }

  /* Chuyen trang thai don muon sach */
  async function handleAdvanceStatus(order, newStatus, actionName, conditionItems = null) {
    try {
      const payloadConditions = Array.isArray(conditionItems)
        ? conditionItems
          .filter((item) => item.borrowDetailId)
          .map((item) => {
            const normalized = normalizeBorrowConditions(item.borrowConditions || [item.borrowCondition])
            return {
              borrowDetailId: item.borrowDetailId,
              borrowCondition: getHighestSeverityCondition(normalized),
              borrowConditions: normalized,
              borrowConditionNote: item.borrowConditionNote || ''
            }
          })
        : null

      const updatedOrder = await orderApi.updateStatus(order.id, newStatus, '', payloadConditions)
      showToast(`Đã chuyển đơn #${order.orderCode} sang trạng thái ${actionName}`)
      fetchOrders()
      if (selectedOrder && selectedOrder.id === order.id) {
        const updatedItems = (selectedOrder.items || selectedOrder.books || []).map((item) => {
          const cond = payloadConditions?.find((c) => c.borrowDetailId === item.borrowDetailId)
          return cond
            ? {
                ...item,
                borrowCondition: cond.borrowCondition,
                borrowConditionNote: cond.borrowConditionNote
              }
            : item
        })
        setSelectedOrder({
          ...selectedOrder,
          status: newStatus,
          statusLabel: actionName,
          items: updatedItems,
          books: updatedItems
        })
      }
    } catch (err) {
      alert('Lỗi cập nhật trạng thái đơn: ' + err.message)
    }
  }

  /* Xu ly ban giao nhanh qua nhap/quet ma QR -> Mo chi tiet don de kiem tra tinh trang truoc khi ban giao */
  async function handleQuickVerifyQr(e) {
    e.preventDefault()
    if (!qrInputCode.trim()) return

    try {
      const raw = qrInputCode.trim()
      const parsed = parseAdminQrScan(raw)
      const orderCodeMatch = raw.match(/(?:OD|ORD)-[A-Z0-9-]+/i)
      const legacyIdMatch = raw.match(/orderId:(\d+)/i)
      let targetKey = raw

      if (orderCodeMatch) {
        targetKey = orderCodeMatch[0].toUpperCase()
      } else if (legacyIdMatch) {
        targetKey = legacyIdMatch[1]
      } else if (raw.includes('|')) {
        const parts = raw.split('|')
        targetKey = parts[1] || raw
      }

      const upperTarget = String(targetKey).toUpperCase()
      let matched = orders.find(
        (o) =>
          o.orderCode?.toUpperCase() === upperTarget ||
          String(o.id) === String(targetKey)
      )

      if (!matched) {
        matched = await orderApi.getById(targetKey)
      }

      setIsQrModalOpen(false)
      setQrInputCode('')

      if (
        matched?.campusMismatch ||
        (!isAdmin && lockedCampus && matched?.pickupCampus && matched.pickupCampus !== lockedCampus)
      ) {
        const expectedCode = matched?.orderCampus || matched?.pickupCampus || ''
        const expectedLabel =
          matched?.orderCampusLabel || matched?.campusLabel || getCampusDisplayName(expectedCode)
        const currentLabel =
          matched?.librarianCampusLabel || getCampusDisplayName(lockedCampus)
        setSelectedOrder(null)
        setCampusMismatchAlert({
          code: matched?.orderCode || upperTarget,
          currentCampusLabel: currentLabel,
          expectedCampusLabel: expectedLabel,
          message:
            matched?.message ||
            `Tài khoản Thủ thư của bạn thuộc ${currentLabel}, nhưng đơn mượn ${matched?.orderCode || upperTarget} thuộc ${expectedLabel}.`
        })
        return
      }

      openOrderDetail(matched)
      showToast(`Đã nhận diện đơn #${matched.orderCode}. Vui lòng kiểm tra tình trạng sách và xác nhận bàn giao.`)
    } catch (err) {
      alert('Không thể tra cứu mã QR: ' + err.message)
    }
  }

  /* Loai bo don da tra sach (da duoc quan ly ben Luong don tra) */
  const visibleOrders = filteredOrders.filter((o) => o.status !== 'RETURNED')

  /* Phan loai don vao cac cot Kanban */
  const pendingOrders = visibleOrders.filter(
    (o) => o.status === 'NEW' || o.status === 'PENDING' || o.status === 'PROCESSING'
  )
  const readyOrders = visibleOrders.filter((o) => o.status === 'READY_FOR_PICKUP')
  const borrowedOrders = visibleOrders.filter((o) => o.status === 'BORROWED' && !o.isOverdue)
  const overdueOrCancelledOrders = visibleOrders.filter(
    (o) => o.isOverdue || o.status === 'OVERDUE' || o.status === 'CANCELLED'
  )

  const columnMap = {
    PENDING: pendingOrders,
    READY_FOR_PICKUP: readyOrders,
    BORROWED: borrowedOrders,
    COMPLETED_OR_OVERDUE: overdueOrCancelledOrders
  }

  /* Hien thi nhan trang thai cua don muon */
  function renderStatusBadge(order) {
    const isDanger = order.isOverdue || order.status === 'OVERDUE' || order.status === 'CANCELLED'
    const label = order.isOverdue && order.status === 'BORROWED'
      ? 'Quá hạn'
      : order.statusLabel || order.status

    return (
      <span
        style={{
          display: 'inline-block',
          fontSize: '10px',
          fontWeight: 600,
          padding: '2px 7px',
          borderRadius: '4px',
          whiteSpace: 'nowrap',
          background: isDanger
            ? '#fee2e2'
            : order.status === 'RETURNED'
              ? '#f0fdf4'
              : '#eff6ff',
          color: isDanger
            ? '#b91c1c'
            : order.status === 'RETURNED'
              ? '#15803d'
              : '#1d4ed8'
        }}
      >
        {label}
      </span>
    )
  }

  /* Hien thi danh sach tai lieu va vi tri ke gon trong khung */
  function renderBookRows(order) {
    const items = order.items || order.books || []
    if (items.length === 0) {
      return <span style={{ fontSize: '11px', color: '#94a3b8' }}>Chưa có dữ liệu tài liệu</span>
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
        {items.slice(0, 2).map((item, idx) => (
          <div key={idx} className="order-book-row">
            <span className="order-book-title" title={item.title}>
              {item.title}
            </span>
            <span className="order-shelf-pill">
              {item.shelfLocation || 'Chưa định vị'}
            </span>
          </div>
        ))}
        {items.length > 2 && (
          <div style={{ fontSize: '10px', color: '#94a3b8', fontStyle: 'italic' }}>
            +{items.length - 2} tài liệu khác...
          </div>
        )}
      </div>
    )
  }

  /* Hien thi dong thoi cot TÀI LIỆU va VỊ TRÍ KỆ tren cung hang ngang tuong ung tung cuon */
  function renderBookAndShelfTableCells(order) {
    const items = order.items || order.books || []
    if (items.length === 0) {
      return (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 28fr) minmax(0, 9fr)',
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
              gridTemplateColumns: 'minmax(0, 28fr) minmax(0, 9fr)',
              alignItems: 'center'
            }}
          >
            <div className="order-book-title" style={{ padding: '0 12px' }} title={item.title}>
              {item.title}
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', padding: '0 8px' }}>
              <span className="order-shelf-pill">
                {item.shelfLocation || 'Chưa định vị'}
              </span>
            </div>
          </div>
        ))}
        {items.length > 2 && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 28fr) minmax(0, 9fr)'
            }}
          >
            <div style={{ fontSize: '10px', color: '#94a3b8', fontStyle: 'italic', padding: '0 12px' }}>
              +{items.length - 2} tài liệu khác...
            </div>
            <div />
          </div>
        )}
      </div>
    )
  }

  /* Hien thi nut chuyen trang thai theo tung giai doan don */
  function renderStageActionButtons(order, compact = false) {
    const btnPadding = compact ? '4px 6px' : '5px 9px'
    const btnFont = compact ? '10px' : '11px'

    if (order.status === 'NEW' || order.status === 'PENDING') {
      return (
        <button
          type="button"
          className="button button--primary"
          style={{ padding: btnPadding, fontSize: btnFont, whiteSpace: 'nowrap' }}
          title="Chuyển sang trạng thái Sẵn sàng lấy sách"
          onClick={() => handleAdvanceStatus(order, 'READY_FOR_PICKUP', 'Sẵn sàng lấy sách')}
        >
          Soạn xong <Check size={10} />
        </button>
      )
    }

    if (order.status === 'PROCESSING') {
      return (
        <button
          type="button"
          className="button button--primary"
          style={{ padding: compact ? '4px 8px' : '5px 10px', fontSize: btnFont, whiteSpace: 'nowrap' }}
          title="Gom sách xong, chuyển sang Sẵn sàng"
          onClick={() => handleAdvanceStatus(order, 'READY_FOR_PICKUP', 'Sẵn sàng')}
        >
          Sẵn sàng <Check size={12} />
        </button>
      )
    }

    if (order.status === 'READY_FOR_PICKUP') {
      return (
        <button
          type="button"
          className="button button--primary"
          style={{
            padding: compact ? '4px 8px' : '5px 10px',
            fontSize: btnFont,
            background: '#16a34a',
            borderColor: '#16a34a',
            whiteSpace: 'nowrap'
          }}
          title="Kiểm tra tình trạng sách ban đầu và xác nhận bàn giao"
          onClick={() => openOrderDetail(order)}
        >
          Bàn giao <Check size={12} />
        </button>
      )
    }

    return null
  }

  return (
    <div className="order-workflow-page">
      {/* Toast phan hoi noi o goc tren */}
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

      {/* Thanh hanh dong va tieu de */}
      <div className="page-actions" style={{ marginBottom: '16px', flexWrap: 'wrap' }}>
        <div style={{ display: 'block', minWidth: 0, flex: '1 1 320px' }}>
          <h2 style={{ margin: '0 0 4px', fontSize: '18px', fontWeight: 700, color: '#172033' }}>
            Bảng điều phối đơn mượn
          </h2>
          <p className="page-description">
            Theo dõi tiến trình từ khâu gom sách, sẵn sàng tại quầy, bàn giao đến khi hoàn tất trả sách.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
          <button
            type="button"
            className="button button--secondary"
            style={{ whiteSpace: 'nowrap' }}
            onClick={() => setIsQrModalOpen(true)}
            title="Nhập hoặc quét chuỗi QR để bàn giao nhanh"
          >
            <QrCode size={15} /> Quét nhận sách
          </button>
          <button
            type="button"
            className="button button--secondary"
            style={{ whiteSpace: 'nowrap' }}
            onClick={fetchOrders}
            title="Tải lại danh sách đơn"
          >
            <RefreshCw size={15} /> Làm mới
          </button>
        </div>
      </div>

      {/* Cac the thong ke nhanh */}
      <div className="metric-grid" style={{ marginBottom: '16px' }}>
        <div
          className="metric-card"
          role="button"
          tabIndex={0}
          onClick={() => scrollToStage('PENDING')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              scrollToStage('PENDING')
            }
          }}
          title="Chuyển tới khung Chờ soạn sách"
          style={{
            cursor: 'pointer',
            outline: highlightedStage === 'PENDING' ? '2px solid #f59e0b' : 'none'
          }}
        >
          <span className="metric-card__icon metric-card__icon--orange">
            <Clock size={20} />
          </span>
          <div className="metric-card__body">
            <p>Chờ soạn sách</p>
            <strong>{pendingOrders.length} đơn</strong>
          </div>
        </div>

        <div
          className="metric-card"
          role="button"
          tabIndex={0}
          onClick={() => scrollToStage('READY_FOR_PICKUP')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              scrollToStage('READY_FOR_PICKUP')
            }
          }}
          title="Chuyển tới khung Sẵn sàng lấy sách"
          style={{
            cursor: 'pointer',
            outline: highlightedStage === 'READY_FOR_PICKUP' ? '2px solid #2563eb' : 'none'
          }}
        >
          <span className="metric-card__icon metric-card__icon--blue">
            <PackageCheck size={20} />
          </span>
          <div className="metric-card__body">
            <p>Sẵn sàng lấy sách</p>
            <strong>{readyOrders.length} đơn</strong>
          </div>
        </div>

        <div
          className="metric-card"
          role="button"
          tabIndex={0}
          onClick={() => scrollToStage('BORROWED')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              scrollToStage('BORROWED')
            }
          }}
          title="Chuyển tới khung Đang mượn"
          style={{
            cursor: 'pointer',
            outline: highlightedStage === 'BORROWED' ? '2px solid #16a34a' : 'none'
          }}
        >
          <span className="metric-card__icon metric-card__icon--green">
            <BookOpen size={20} />
          </span>
          <div className="metric-card__body">
            <p>Sinh viên đang mượn</p>
            <strong>{borrowedOrders.length} đơn</strong>
          </div>
        </div>

        <div
          className="metric-card"
          role="button"
          tabIndex={0}
          onClick={() => scrollToStage('COMPLETED_OR_OVERDUE')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              scrollToStage('COMPLETED_OR_OVERDUE')
            }
          }}
          title="Chuyển tới khung Quá hạn / Đã hủy"
          style={{
            cursor: 'pointer',
            outline: highlightedStage === 'COMPLETED_OR_OVERDUE' ? '2px solid #8b5cf6' : 'none'
          }}
        >
          <span className="metric-card__icon metric-card__icon--violet">
            <AlertCircle size={20} />
          </span>
          <div className="metric-card__body">
            <p>Quá hạn / Đã hủy</p>
            <strong>{overdueOrCancelledOrders.length} đơn</strong>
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
              placeholder="Tìm theo mã đơn, tên sinh viên, MSSV..."
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') fetchOrders()
              }}
            />
          </label>

          <input
            type="date"
            className="date-input"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            title="Lọc theo ngày hẹn lấy sách"
          />

          <select
            className="date-input"
            value={selectedSlot}
            onChange={(e) => setSelectedSlot(e.target.value)}
            title="Lọc theo ca nhận sách"
          >
            <option value="ALL">Tất cả ca nhận</option>
            <option value="08:00 - 09:30">08:00 - 09:30</option>
            <option value="09:00 - 10:30">09:00 - 10:30</option>
            <option value="10:00 - 11:30">10:00 - 11:30</option>
            <option value="13:30 - 15:00">13:30 - 15:00</option>
            <option value="15:00 - 16:30">15:00 - 16:30</option>
          </select>

          <button type="button" className="button button--secondary" onClick={fetchOrders}>
            <Filter size={14} /> Áp dụng
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '12px', color: '#64748b' }}>
            Hiển thị <strong>{visibleOrders.length}</strong> đơn mượn
          </span>

          <div className="view-switch" role="group" aria-label="Chế độ hiển thị luồng đơn">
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

      {/* Hien thi danh sach don theo che do Danh sach ngang hoac Kanban */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '60px 0', color: '#667085' }}>
          Đang tải dữ liệu tiến trình đơn mượn...
        </div>
      ) : viewMode === 'list' ? (
        <div className="order-stage-stack">
          {KANBAN_COLUMNS.map((column) => {
            const list = columnMap[column.id] || []
            return (
              <section
                key={column.id}
                ref={(el) => {
                  stageSectionRefs.current[column.id] = el
                }}
                className="panel order-stage-panel"
                style={{
                  scrollMarginTop: '18px',
                  transition: 'box-shadow 0.25s ease, outline-color 0.25s ease',
                  outline:
                    highlightedStage === column.id
                      ? `2px solid ${column.badgeColor}`
                      : '2px solid transparent',
                  boxShadow:
                    highlightedStage === column.id
                      ? `0 0 0 4px ${column.badgeColor}22`
                      : undefined
                }}
              >
                <header className="panel__header order-stage-panel__header">
                  <div className="order-stage-title">
                    <span className={`kanban-dot ${column.dotClass}`} />
                    <h2>{column.title}</h2>
                    <strong className="order-stage-count">{list.length}</strong>
                  </div>
                  <p style={{ margin: 0, fontSize: '11px', color: '#64748b' }}>{column.description}</p>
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
                    Không có đơn nào trong giai đoạn này
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="order-list-table">
                      <thead>
                        <tr>
                          <th style={{ width: '16%', textAlign: 'left', padding: '10px 10px 10px 18px' }}>
                            MÃ ĐƠN &amp; TRẠNG THÁI
                          </th>
                          <th style={{ width: '13%', textAlign: 'center', padding: '10px 36px 10px 12px' }}>
                            SINH VIÊN
                          </th>
                          <th style={{ width: '28%', textAlign: 'center' }}>TÀI LIỆU</th>
                          <th style={{ width: '9%', textAlign: 'center', whiteSpace: 'nowrap' }}>VỊ TRÍ KỆ</th>
                          <th style={{ width: '17%', textAlign: 'center', padding: '10px 28px 10px 12px' }}>
                            THỜI GIAN &amp; GHI CHÚ
                          </th>
                          <th style={{ width: '17%', textAlign: 'center', padding: '10px 8px 10px 28px' }}>
                            THAO TÁC
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((order) => {
                          const stageActionBtn = renderStageActionButtons(order, false)
                          return (
                            <tr key={order.id}>
                              <td style={{ paddingLeft: '18px', paddingRight: '10px' }}>
                                <strong style={{ display: 'block', color: 'var(--primary)', fontSize: '12px', marginBottom: '4px', whiteSpace: 'nowrap' }}>
                                  {order.orderCode}
                                </strong>
                                {renderStatusBadge(order)}
                              </td>
                              <td>
                                <strong style={{ display: 'block', color: '#172033', fontSize: '12px', marginBottom: '3px' }}>
                                  {order.studentName}
                                </strong>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#64748b' }}>
                                  <User size={12} color="#94a3b8" /> MSSV: <strong>{order.studentId}</strong>
                                </span>
                              </td>
                              <td colSpan={2} style={{ padding: '10px 0' }}>
                                {renderBookAndShelfTableCells(order)}
                              </td>
                              <td>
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
                                  {order.status === 'BORROWED' || order.status === 'OVERDUE' ? (
                                    <span>
                                      Hạn trả: <strong style={{ color: order.isOverdue ? '#dc2626' : '#16a34a' }}>{order.dueDate}</strong>
                                    </span>
                                  ) : (
                                    <span>
                                      Hẹn nhận: <strong style={{ color: '#0f172a' }}>{order.pickupDate}</strong>
                                    </span>
                                  )}
                                </div>
                                {order.notes && (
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
                                    {order.notes}
                                  </div>
                                )}
                              </td>
                              <td
                                style={{
                                  textAlign: stageActionBtn ? 'right' : 'center',
                                  padding: stageActionBtn ? '12px 8px' : '12px 8px 12px 28px'
                                }}
                              >
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: stageActionBtn ? 'flex-end' : 'center',
                                    gap: '6px',
                                    flexWrap: 'nowrap'
                                  }}
                                >
                                  <button
                                    type="button"
                                    className="text-button"
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap' }}
                                    onClick={() => openOrderDetail(order)}
                                  >
                                    <Eye size={12} /> Chi tiết
                                  </button>
                                  {stageActionBtn}
                                </div>
                              </td>
                            </tr>
                          )
                        })}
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
          {KANBAN_COLUMNS.map((column) => {
            const list = columnMap[column.id] || []
            return (
              <div
                key={column.id}
                ref={(el) => {
                  stageSectionRefs.current[column.id] = el
                }}
                className="kanban-column"
                style={{
                  scrollMarginTop: '18px',
                  transition: 'box-shadow 0.25s ease, outline-color 0.25s ease',
                  outline:
                    highlightedStage === column.id
                      ? `2px solid ${column.badgeColor}`
                      : '2px solid transparent',
                  boxShadow:
                    highlightedStage === column.id
                      ? `0 0 0 4px ${column.badgeColor}22`
                      : undefined
                }}
              >
                <header>
                  <span className={`kanban-dot ${column.dotClass}`} />
                  <h2>{column.title}</h2>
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
                      Không có đơn nào trong giai đoạn này
                    </div>
                  ) : (
                    list.map((order) => (
                      <div key={order.id} className="order-card" style={{ boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
                        {/* Header the: Ma don va trang thai */}
                        <div className="order-card__header">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <strong>{order.orderCode}</strong>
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
                              {order.pickupCampus || 'CS1'}
                            </span>
                          </div>
                          {renderStatusBadge(order)}
                        </div>

                        {/* Thong tin nguoi muon */}
                        <h3>{order.studentName}</h3>
                        <p style={{ display: 'flex', alignItems: 'center', gap: '4px', margin: '2px 0 8px', flexWrap: 'wrap' }}>
                          <User size={12} color="#94a3b8" /> MSSV: <strong>{order.studentId}</strong>
                        </p>

                        {/* Danh sach sach can gom (toi da 2 quyen) */}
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
                            <span>Tài liệu ({(order.items || order.books)?.length || 0})</span>
                            <span style={{ color: '#2563eb', flexShrink: 0 }}>Vị trí kệ</span>
                          </div>
                          {renderBookRows(order)}
                        </div>

                        {/* Thoi gian hen va ngay het han */}
                        <span
                          className="order-card__meta"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            fontSize: '11px',
                            color: '#334155',
                            lineHeight: 1.4
                          }}
                        >
                          <Calendar size={13} style={{ flexShrink: 0, color: '#64748b' }} />
                          {order.status === 'BORROWED' || order.status === 'OVERDUE' ? (
                            <span>
                              Hạn trả: <strong style={{ color: order.isOverdue ? '#dc2626' : '#16a34a' }}>{order.dueDate}</strong>
                            </span>
                          ) : (
                            <span>
                              Hẹn nhận: <strong style={{ color: '#0f172a' }}>{order.pickupDate}</strong>
                            </span>
                          )}
                        </span>

                        {/* Ghi chu neu co */}
                        {order.notes && (
                          <div
                            style={{
                              fontSize: '10.5px',
                              lineHeight: 1.4,
                              color: '#475569',
                              marginTop: '6px',
                              background: '#fffbeb',
                              padding: '5px 8px',
                              borderRadius: '6px',
                              borderLeft: '3px solid #f59e0b',
                              overflowWrap: 'anywhere'
                            }}
                          >
                            {order.notes}
                          </div>
                        )}

                        {/* Nut thao tac truc tiep tren the */}
                        <div
                          style={{
                            marginTop: '10px',
                            paddingTop: '8px',
                            borderTop: '1px solid #f0f2f5',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '6px',
                            flexWrap: 'wrap'
                          }}
                        >
                          <button
                            type="button"
                            className="text-button"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                            onClick={() => openOrderDetail(order)}
                          >
                            <Eye size={12} /> Chi tiết
                          </button>

                          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                            {renderStageActionButtons(order, true)}
                          </div>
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
      {/* MODAL 1: Chi tiet don muon sach                                           */}
      {/* ========================================================================= */}
      {selectedOrder && (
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
              maxWidth: '760px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0, 0, 0, 0.15)',
              maxHeight: '90vh',
              overflowY: 'auto'
            }}
          >
            {/* Header modal chi tiet */}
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
                  CHI TIẾT ĐƠN MƯỢN SÁCH
                </span>
                <h3 style={{ margin: '2px 0 0', fontSize: '18px', color: '#172033' }}>
                  {selectedOrder.orderCode}{' '}
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: '6px',
                      background: '#f0fdfa',
                      color: '#0f766e',
                      border: '1px solid #99f6e4',
                      verticalAlign: 'middle'
                    }}
                  >
                    {selectedOrder.campusLabel || selectedOrder.pickupCampus || 'CS1'}
                  </span>
                </h3>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setSelectedOrder(null)}
              >
                <X size={18} />
              </button>
            </div>

            {/* Thong tin nguoi muon */}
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
                  {selectedOrder.studentName}
                </strong>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>Mã số sinh viên (MSSV):</span>
                <strong style={{ display: 'block', color: '#0f172a', fontSize: '13px' }}>
                  {selectedOrder.studentId}
                </strong>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>Email:</span>
                <div style={{ color: '#334155' }}>{selectedOrder.studentEmail || 'Chưa cập nhật'}</div>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>Số điện thoại:</span>
                <div style={{ color: '#334155' }}>{selectedOrder.studentPhone || 'Chưa cập nhật'}</div>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>Ngày hẹn nhận:</span>
                <strong style={{ display: 'block', color: '#2563eb' }}>
                  {selectedOrder.pickupDate} ({selectedOrder.pickupSlot})
                </strong>
              </div>
              {selectedOrder.status === 'CANCELLED' ? (
                <div>
                  <span style={{ color: '#64748b' }}>Thời gian hủy:</span>
                  <strong style={{ display: 'block', color: '#dc2626' }}>
                    {formatDateTime(selectedOrder.cancelledAt || selectedOrder.updatedAt) || 'Chưa ghi nhận'}
                  </strong>
                </div>
              ) : (
                <div>
                  <span style={{ color: '#64748b' }}>Hạn trả dự kiến:</span>
                  <strong style={{ display: 'block', color: '#16a34a' }}>
                    {selectedOrder.dueDate || '45 ngày kể từ khi nhận'}
                  </strong>
                </div>
              )}
            </div>

            {/* Danh sach sach muon trong don & xac nhan dieu kien ban dau */}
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
                <BookOpen size={14} color="#2563eb" /> Danh sách tài liệu yêu cầu (
                {(selectedOrder.items || selectedOrder.books)?.length || 0})
              </div>

              {['NEW', 'PENDING', 'PROCESSING', 'READY_FOR_PICKUP'].includes(selectedOrder.status) ? (
                <>
                  <div
                    style={{
                      padding: '9px 12px',
                      marginBottom: '10px',
                      borderRadius: '8px',
                      background: '#eff6ff',
                      border: '1px solid #bfdbfe',
                      fontSize: '11.5px',
                      color: '#1e40af'
                    }}
                  >
                    Xác nhận tình trạng ban đầu của từng cuốn sách trước khi bàn giao để làm cơ sở đối chiếu khi sinh viên trả sách.
                  </div>
                  <div className="table-wrap" style={{ border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                    <table className="order-list-table" style={{ width: '100%', minWidth: '100%', fontSize: '12px', tableLayout: 'fixed' }}>
                      <thead style={{ background: '#f8fafc' }}>
                        <tr>
                          <th style={{ width: '36%', padding: '8px 12px', textAlign: 'left' }}>TÊN ĐẦU SÁCH</th>
                          <th style={{ width: '11%', padding: '8px 8px', textAlign: 'center', whiteSpace: 'nowrap' }}>VỊ TRÍ KỆ</th>
                          <th style={{ width: '27%', padding: '8px 8px', textAlign: 'left' }}>TÌNH TRẠNG LÚC MƯỢN</th>
                          <th style={{ width: '26%', padding: '8px 10px', textAlign: 'left' }}>GHI CHÚ BAN ĐẦU</th>
                        </tr>
                      </thead>
                      <tbody>
                        {borrowConditions.map((item, idx) => (
                          <tr key={item.borrowDetailId || idx} style={{ borderTop: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '8px 12px', wordBreak: 'break-word' }}>
                              <strong>{item.title}</strong>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>
                                {item.code}{item.author ? ` · ${item.author}` : ''}
                              </div>
                            </td>
                            <td style={{ padding: '8px 8px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: '4px',
                                  color: '#1d4ed8',
                                  fontWeight: 600
                                }}
                              >
                                <MapPin size={12} /> {item.shelfLocation}
                              </span>
                            </td>
                            <td style={{ padding: '8px 8px' }}>
                              <ReturnConditionMultiSelect
                                mode="borrow"
                                selectedConditions={item.borrowConditions}
                                onChange={(nextConds) =>
                                  updateBorrowConditionItem(item.borrowDetailId, 'borrowConditions', nextConds)
                                }
                              />
                            </td>
                            <td style={{ padding: '8px 10px' }}>
                              <input
                                type="text"
                                className="date-input"
                                style={{ width: '100%', padding: '6px 8px', fontSize: '11px', boxSizing: 'border-box' }}
                                placeholder="Ví dụ: Bìa hơi quăn góc..."
                                value={item.borrowConditionNote}
                                onChange={(e) =>
                                  updateBorrowConditionItem(item.borrowDetailId, 'borrowConditionNote', e.target.value)
                                }
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : selectedOrder.status === 'CANCELLED' ? (
                <div className="table-wrap" style={{ border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <table className="order-list-table" style={{ width: '100%', minWidth: '100%', fontSize: '12px', tableLayout: 'fixed' }}>
                    <thead style={{ background: '#f8fafc' }}>
                      <tr>
                        <th style={{ width: '66%', padding: '8px 12px', textAlign: 'left' }}>TÊN ĐẦU SÁCH</th>
                        <th style={{ width: '20%', padding: '8px 10px', textAlign: 'left', whiteSpace: 'nowrap' }}>MÃ TÀI LIỆU</th>
                        <th style={{ width: '14%', padding: '8px 8px', textAlign: 'center', whiteSpace: 'nowrap' }}>VỊ TRÍ KỆ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedOrder.items || selectedOrder.books)?.map((item, idx) => (
                        <tr key={idx} style={{ borderTop: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '8px 12px', wordBreak: 'break-word' }}>
                            <strong>{item.title}</strong>
                            <div style={{ fontSize: '11px', color: '#64748b' }}>{item.author}</div>
                          </td>
                          <td style={{ padding: '8px 10px', color: '#475569', whiteSpace: 'nowrap' }}>{item.code}</td>
                          <td style={{ padding: '8px 8px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '4px',
                                color: '#1d4ed8',
                                fontWeight: 600
                              }}
                            >
                              <MapPin size={12} /> {item.shelfLocation}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="table-wrap" style={{ border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <table className="order-list-table" style={{ width: '100%', minWidth: '100%', fontSize: '12px', tableLayout: 'fixed' }}>
                    <thead style={{ background: '#f8fafc' }}>
                      <tr>
                        <th style={{ width: '53%', padding: '8px 12px', textAlign: 'left' }}>TÊN ĐẦU SÁCH</th>
                        <th style={{ width: '16%', padding: '8px 10px', textAlign: 'left', whiteSpace: 'nowrap' }}>MÃ TÀI LIỆU</th>
                        <th style={{ width: '10%', padding: '8px 8px', textAlign: 'center', whiteSpace: 'nowrap' }}>VỊ TRÍ KỆ</th>
                        <th style={{ width: '21%', padding: '8px 10px', textAlign: 'center' }}>TÌNH TRẠNG LÚC MƯỢN</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedOrder.items || selectedOrder.books)?.map((item, idx) => {
                        const condList = normalizeBorrowConditions(
                          Array.isArray(item.borrowConditions) && item.borrowConditions.length > 0
                            ? item.borrowConditions
                            : [item.borrowCondition || 'NORMAL']
                        )
                        return (
                          <tr key={idx} style={{ borderTop: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '8px 12px', wordBreak: 'break-word' }}>
                              <strong>{item.title}</strong>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>{item.author}</div>
                            </td>
                            <td style={{ padding: '8px 10px', color: '#475569', whiteSpace: 'nowrap' }}>{item.code}</td>
                            <td style={{ padding: '8px 8px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: '4px',
                                  color: '#1d4ed8',
                                  fontWeight: 600
                                }}
                              >
                                <MapPin size={12} /> {item.shelfLocation}
                              </span>
                            </td>
                            <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                              <div
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  justifyContent: 'center',
                                  gap: '4px'
                                }}
                              >
                                {condList.map((condCode, cIdx) => {
                                  const condMeta = getBookConditionMeta(condCode)
                                  return (
                                    <span
                                      key={cIdx}
                                      style={{
                                        display: 'inline-block',
                                        padding: '2px 8px',
                                        borderRadius: '4px',
                                        fontSize: '10.5px',
                                        fontWeight: 600,
                                        background: condMeta.bg,
                                        color: condMeta.color,
                                        border: `1px solid ${condMeta.border}`
                                      }}
                                    >
                                      {condMeta.label}
                                    </span>
                                  )
                                })}
                              </div>
                              {item.borrowConditionNote && (
                                <div style={{ fontSize: '11px', color: '#64748b', marginTop: '3px' }}>
                                  {item.borrowConditionNote}
                                </div>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Thong tin ma QR don muon */}
            {selectedOrder.qrCode && (
              <div
                style={{
                  padding: '12px',
                  background: '#eff6ff',
                  borderRadius: '8px',
                  border: '1px dashed #bfdbfe',
                  marginBottom: '16px',
                  fontSize: '12px'
                }}
              >
                <div style={{ fontWeight: 600, color: '#1e40af', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <QrCode size={14} /> Dữ liệu mã QR bàn giao sách
                </div>
                <div style={{ fontFamily: 'monospace', color: '#334155', wordBreak: 'break-all' }}>
                  {selectedOrder.qrCode}
                </div>
              </div>
            )}

            {/* Nut chuyen trang thai trong modal */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                alignItems: 'center',
                gap: '8px',
                paddingTop: '14px',
                borderTop: '1px solid #edf2f7'
              }}
            >
              <button
                type="button"
                className="button button--secondary"
                onClick={() => setSelectedOrder(null)}
              >
                Đóng
              </button>

              {['NEW', 'PENDING', 'PROCESSING', 'READY_FOR_PICKUP'].includes(selectedOrder.status) && (
                <button
                  type="button"
                  className="button button--secondary"
                  disabled={savingConditions}
                  onClick={handleSaveBorrowConditions}
                >
                  {savingConditions ? 'Đang lưu...' : 'Lưu tình trạng'}
                </button>
              )}

              {(selectedOrder.status === 'NEW' || selectedOrder.status === 'PENDING') && (
                <button
                  type="button"
                  className="button button--primary"
                  onClick={() =>
                    handleAdvanceStatus(selectedOrder, 'READY_FOR_PICKUP', 'Sẵn sàng lấy sách', borrowConditions)
                  }
                >
                  Xác nhận đã soạn xong
                </button>
              )}

              {selectedOrder.status === 'PROCESSING' && (
                <button
                  type="button"
                  className="button button--primary"
                  onClick={() => handleAdvanceStatus(selectedOrder, 'READY_FOR_PICKUP', 'Sẵn sàng', borrowConditions)}
                >
                  Xác nhận gom xong (Sẵn sàng)
                </button>
              )}

              {['NEW', 'PENDING', 'PROCESSING', 'READY_FOR_PICKUP'].includes(selectedOrder.status) && (
                <button
                  type="button"
                  className="button button--primary"
                  style={{ background: '#16a34a', borderColor: '#16a34a' }}
                  onClick={() => handleAdvanceStatus(selectedOrder, 'BORROWED', 'Đang mượn', borrowConditions)}
                >
                  Xác nhận bàn giao sách
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: Ban giao nhanh bang nhap ma QR                                   */}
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
                  Xác thực nhận sách qua mã QR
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

            <form onSubmit={handleQuickVerifyQr} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>
                Nhập mã đơn hoặc dán chuỗi quét QR từ máy quét tại quầy để xác nhận bàn giao:
              </p>

              <div>
                <input
                  type="text"
                  required
                  className="date-input"
                  style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace' }}
                  placeholder="Ví dụ: BORROW|1001|2251120145|... hoặc ORD-2026-1001"
                  value={qrInputCode}
                  onChange={(e) => setQrInputCode(e.target.value)}
                  autoFocus
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={() => setIsQrModalOpen(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button--primary">
                  Xác nhận bàn giao
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL THONG BAO SAI CO SO (KHONG HIEN THI SACH TRONG DON) */}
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
              <AlertCircle size={28} />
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
                <strong>Mã đơn mượn:</strong> {campusMismatchAlert.code}
              </div>
              <div>
                <strong>Cơ sở của bạn:</strong> {campusMismatchAlert.currentCampusLabel}
              </div>
              <div>
                <strong>Cơ sở của đơn mượn:</strong> {campusMismatchAlert.expectedCampusLabel}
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
    </div>
  )
}
