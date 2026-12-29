import { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Menu,
  QrCode,
} from 'lucide-react'
import Sidebar from './Sidebar'
import { TopbarActionsContext } from './TopbarContext'
import { useGlobalQrScanner } from '../hooks/useGlobalQrScanner'
import socketClient from '../services/socketClient'
import {
  appendScanStationHistory,
  getStoredStationCampus,
  parseAdminQrScan,
} from '../utils/qrScanParser'

const pageTitles = {
  '/dashboard': 'Tổng quan thư viện',
  '/inventory': 'Quản lý kho sách',
  '/orders': 'Đơn mượn',
  '/returns': 'Đơn trả',
  '/desk-renewal': 'Gia hạn',
  '/scan-station': 'Trạm quét tại quầy',
  '/fines': 'Quản lý tiền phạt',
  '/users': 'Quản lý người dùng',
  '/audit-logs': 'Nhật ký hoạt động',
}

const pageSubtitles = {
  '/inventory': 'Quản lý danh mục đầu sách, vị trí kệ và kiểm soát số lượng tổng và số lượng khả dụng trong kho.',
  '/orders': 'Theo dõi tiến trình từ khâu gom sách, sẵn sàng tại quầy, bàn giao đến khi hoàn tất trả sách.',
  '/returns': 'Theo dõi lịch hẹn trả sách kèm mã QR, đối soát tình trạng sách và xác nhận trả đúng cơ sở.',
  '/fines': 'Theo dõi danh sách nợ phạt trễ hạn, phụ thu hư hỏng tài liệu và ghi nhận phiếu thu tại quầy.',
  '/users': 'Tra cứu tài khoản sinh viên, thủ thư và kiểm soát trạng thái khóa/mở khóa thẻ thư viện.',
  '/audit-logs': 'Giám sát toàn bộ thao tác duyệt đơn, xuất/nhập kho, bàn giao sách và thu phí phạt của nhân viên.',
}

function playGlobalScanBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const audioCtx = new AudioCtx()
    const osc = audioCtx.createOscillator()
    const gain = audioCtx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(980, audioCtx.currentTime)
    gain.gain.setValueAtTime(0.12, audioCtx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.12)
    osc.connect(gain)
    gain.connect(audioCtx.destination)
    osc.start()
    osc.stop(audioCtx.currentTime + 0.12)
  } catch {
    /* Bỏ qua nếu trình duyệt chưa cho phép phát âm thanh */
  }
}

/*
  Khung bo cuc chinh cho trang Admin va Thu thu.
  Bao gom Sidebar ben trai, thanh topbar va vung noi dung chinh.
*/
export default function AdminLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [topbarActionsEl, setTopbarActionsEl] = useState(null)
  const [scanToast, setScanToast] = useState(null)
  const toastTimerRef = useRef(null)
  const location = useLocation()
  const navigate = useNavigate()
  const title = pageTitles[location.pathname] ?? 'Quản trị thư viện'

  function showGlobalScanToast(text) {
    setScanToast(text)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => {
      setScanToast(null)
    }, 3500)
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [])

  function formatScanSourceLabel(source) {
    if (source === 'REMOTE_SCANNER') return 'Tay quét điện thoại'
    if (source === 'CAMERA') return 'Camera tại quầy'
    if (source === 'BLUETOOTH_HID') return 'Máy quét Bluetooth'
    if (source === 'TOPBAR_INPUT') return 'Thanh tìm kiếm'
    return 'Trạm quét QR'
  }

  function handleGlobalQrScan(parsed, source) {
    if (!parsed) return
    playGlobalScanBeep()
    const displayCode = parsed.code || (parsed.orderId ? `#${parsed.orderId}` : '')
    const stationCampus = getStoredStationCampus()
    const scanState = {
      scannedQr: parsed,
      openOrderCode: parsed.type === 'BORROW_ORDER' ? (parsed.code || null) : null,
      openOrderId: parsed.type === 'BORROW_ORDER' ? (parsed.orderId || null) : null,
      openTicketCode: parsed.type === 'RETURN_TICKET' ? (parsed.code || null) : null,
      scanNonce: Date.now() + Math.random(),
    }

    if (parsed.type === 'BOOK_COPY') {
      appendScanStationHistory({
        code: displayCode,
        type: 'BOOK_COPY',
        label: 'Quét mã bản sao sách',
        student: formatScanSourceLabel(source),
        source: formatScanSourceLabel(source),
        campus: stationCampus,
        status: 'SUCCESS',
      })
      const nonce = Date.now() + Math.random()
      socketClient.publishLocal('/topic/book-copy-scan', {
        copyCode: displayCode,
        raw: parsed.raw,
        source,
        nonce,
      })
      showGlobalScanToast(`Đã quét bản sao sách ${displayCode}`)
      return
    }

    if (parsed.type === 'STUDENT_CARD') {
      appendScanStationHistory({
        code: displayCode,
        type: 'STUDENT_CARD',
        label: 'Quét mã QR sinh viên',
        student: `MSSV: ${displayCode}`,
        source: formatScanSourceLabel(source),
        campus: stationCampus,
        status: 'SUCCESS',
      })
      showGlobalScanToast(`Đã quét QR sinh viên ${displayCode} — Đang mở Gia hạn tại quầy...`)
      navigate('/desk-renewal', {
        state: {
          scannedStudentCode: displayCode,
          scanNonce: Date.now() + Math.random(),
        },
      })
      return
    }

    if (parsed.type === 'RETURN_TICKET') {
      appendScanStationHistory({
        code: displayCode,
        type: 'RETURN_TICKET',
        label: 'Quét phiếu trả sách',
        student: formatScanSourceLabel(source),
        source: formatScanSourceLabel(source),
        campus: stationCampus,
        status: 'SUCCESS',
      })
      showGlobalScanToast(`Đã quét QR phiếu trả ${displayCode} — Đang mở chi tiết...`)
      navigate('/returns', { state: scanState })
      return
    }

    if (parsed.type === 'BORROW_ORDER') {
      appendScanStationHistory({
        code: displayCode,
        type: 'BORROW_ORDER',
        label: 'Quét đơn mượn sách',
        student: formatScanSourceLabel(source),
        source: formatScanSourceLabel(source),
        campus: stationCampus,
        status: 'SUCCESS',
      })
      showGlobalScanToast(`Đã quét QR đơn mượn ${displayCode} — Đang mở chi tiết...`)
      navigate('/orders', { state: scanState })
    }
  }

  useGlobalQrScanner({
    onQrDetected: handleGlobalQrScan,
  })

  return (
    <div className="admin-shell">
      {sidebarOpen && <button className="sidebar-backdrop" aria-label="Đóng menu" onClick={() => setSidebarOpen(false)} />}
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="admin-main">
        <header className="topbar">
          <div className="topbar__title">
            <button className="icon-button menu-button" aria-label="Mở menu" onClick={() => setSidebarOpen(true)}><Menu size={21} /></button>
            <div><h1>{title}</h1></div>
          </div>
          <div className="topbar__actions">
            <button
              type="button"
              onClick={() => navigate('/scan-station')}
              title={
                pairedDevice?.deviceName
                  ? `Đang kết nối tay quét: ${pairedDevice.deviceName}`
                  : 'Máy quét Bluetooth / HID đang bật sẵn trên mọi trang Admin. Bấm để mở Trạm quét hoặc ghép đôi điện thoại.'
              }
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 11px',
                borderRadius: '999px',
                border: pairedDevice?.deviceName ? '1px solid #86efac' : '1px solid #bae6fd',
                background: pairedDevice?.deviceName ? '#f0fdf4' : '#f0f9ff',
                color: pairedDevice?.deviceName ? '#15803d' : '#0369a1',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {pairedDevice?.deviceName ? <Smartphone size={14} /> : <Bluetooth size={14} />}
              <span>
                {pairedDevice?.deviceName
                  ? `Tay quét: ${pairedDevice.deviceName}`
                  : 'Sẵn sàng quét QR (Bluetooth)'}
              </span>
            </button>
            <label className="search-box">
              <Search size={17} />
              <span className="sr-only">Tìm kiếm</span>
              <input
                type="search"
                value={topbarQuery}
                onChange={(e) => setTopbarQuery(e.target.value)}
                onKeyDown={handleTopbarKeyDown}
                placeholder="Quét QR hoặc nhập mã OD-/RT-..."
              />
            </label>
            <button className="icon-button notification-button" aria-label="Thông báo"><Bell size={20} /><span aria-hidden="true" /></button>
          </div>
          <div className="topbar__actions" ref={setTopbarActionsEl} />
        </header>
        <TopbarActionsContext.Provider value={topbarActionsEl}>
          <main className="page-content"><Outlet /></main>
        </TopbarActionsContext.Provider>

        {scanToast && (
          <div
            role="status"
            style={{
              position: 'fixed',
              bottom: '22px',
              right: '22px',
              zIndex: 1200,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '11px 16px',
              borderRadius: '10px',
              background: '#0f172a',
              color: '#ffffff',
              fontSize: '12.5px',
              fontWeight: 600,
              boxShadow: '0 10px 25px rgba(15, 23, 42, 0.25)',
            }}
          >
            <QrCode size={16} color="#38bdf8" />
            <span>{scanToast}</span>
          </div>
        )}
      </div>
    </div>
  )
}
