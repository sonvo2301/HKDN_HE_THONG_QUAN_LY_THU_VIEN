import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  FileCheck2,
  HelpCircle,
  Keyboard,
  Layers,
  MapPin,
  PackageCheck,
  QrCode,
  RefreshCw,
  Search,
  Smartphone,
  User,
  Wifi,
  X
} from 'lucide-react'
import scanApi from '../services/scanApi'
import orderApi from '../services/orderApi'
import socketClient from '../services/socketClient'
import { BORROW_CONDITION_OPTIONS } from '../utils/bookCondition'
import {
  SCAN_HISTORY_STORAGE_KEY,
  SCAN_HISTORY_UPDATED_EVENT,
  appendScanStationHistory,
  clearScanStationHistory,
  clearStoredScannerSession,
  getCampusDisplayName,
  getLockedLibrarianCampus,
  getScanStationHistory,
  getStoredScannerSession,
  getStoredStationCampus,
  isAdminUser,
  parseAdminQrScan,
  saveStoredScannerSession
} from '../utils/qrScanParser'
import Html5QrScanner from '../components/scanner/Html5QrScanner'
import ManualSearchModal from '../components/scanner/ManualSearchModal'
import PairingQrModal from '../components/scanner/PairingQrModal'
import ReturnVerificationView from '../components/scanner/ReturnVerificationView'

const STATION_CAMPUSES = [
  { code: 'CS1', label: 'Cơ sở 1 · Bình Thạnh' },
  { code: 'CS2', label: 'Cơ sở 2 · Thủ Đức' },
  { code: 'CS3', label: 'Cơ sở 3 · Quận 12' }
]

/*
  Trang ScanStationPage
  Tram quet ma QR va barcode tai quay danh cho thu thu thu vien UTH.
  Ket noi dong bo voi dien thoai qua PairingQrModal,
  ho tro quet QR ban giao sach muon (< 30 giay)
  va doi soat chi tiet phieu tra sach qua ReturnVerificationView.
*/
export default function ScanStationPage() {
  const navigate = useNavigate()
  const lockedCampus = getLockedLibrarianCampus()
  const isAdmin = isAdminUser()
  const [stationCampus, setStationCampus] = useState(() => lockedCampus || getStoredStationCampus())
  const [activeTab, setActiveTab] = useState('ALL') /* ALL, BORROW, RETURN */
  const [cameraActive, setCameraActive] = useState(true)
  const [isPairingModalOpen, setIsPairingModalOpen] = useState(false)
  const [isManualModalOpen, setIsManualModalOpen] = useState(false)
  const [pairedDevice, setPairedDevice] = useState(() => getStoredScannerSession())
  const [toastMessage, setToastMessage] = useState(null)

  /* Du lieu doi soat hoan tra sach */
  const [verificationData, setVerificationData] = useState(null)

  /* Du lieu don muon cho ban giao tai quay */
  const [pendingHandoverOrder, setPendingHandoverOrder] = useState(null)
  const [handoverSubmitting, setHandoverSubmitting] = useState(false)
  const [handoverSuccess, setHandoverSuccess] = useState(null)

  /* Lich su cac luot quet thuc te gan day (dong bo qua localStorage tren toan Admin Portal) */
  const [stationLog, setStationLog] = useState(() => getScanStationHistory())

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const syncHistory = () => setStationLog(getScanStationHistory())
    const handleStorage = (event) => {
      if (!event.key || event.key === SCAN_HISTORY_STORAGE_KEY) {
        syncHistory()
      }
    }
    window.addEventListener(SCAN_HISTORY_UPDATED_EVENT, syncHistory)
    window.addEventListener('storage', handleStorage)
    syncHistory()
    return () => {
      window.removeEventListener(SCAN_HISTORY_UPDATED_EVENT, syncHistory)
      window.removeEventListener('storage', handleStorage)
    }
  }, [])

  function showToast(text, type = 'success') {
    setToastMessage({ text, type })
    setTimeout(() => setToastMessage(null), 3500)
  }

  /* Lang nghe su kien truyen ma tu dien thoai hoac qua kenh WebSocket tram quet */
  useEffect(() => {
    const unsubscribe = socketClient.subscribe('/topic/scan-station', (event) => {
      if (event?.event === 'DEVICE_PAIRED') {
        saveStoredScannerSession(event)
        setPairedDevice(event)
        showToast(`Đã ghép đôi với điện thoại: ${event.deviceName}`, 'success')
      } else if (event?.event === 'SCAN_DATA_RECEIVED' && event?.code) {
        handleProcessScannedCode(event.code, event.scanType)
      } else if (event?.event === 'DEVICE_DISCONNECTED') {
        clearStoredScannerSession()
        setPairedDevice(null)
        showToast('Điện thoại đã ngắt kết nối', 'info')
      }
    })

    return () => unsubscribe()
  }, [])

  /* Xu ly lang nghe su kien ket noi mang phuc hoi de dong bo ma quet offline */
  useEffect(() => {
    if (typeof window === 'undefined') return
    function handleOnline() {
      scanApi.syncOfflineQueue().then((res) => {
        if (res?.syncedCount > 0) {
          showToast(`Đã khôi phục mạng! Đã đồng bộ ${res.syncedCount} mã quét ngoại tuyến lên hệ thống`, 'success')
        }
      })
    }
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [])

  /* Xu ly ma sau khi quet qua camera hoac nhap thu cong */
  async function handleProcessScannedCode(scannedCode, suggestedType) {
    if (!scannedCode || !scannedCode.trim()) return
    const rawCode = scannedCode.trim()

    /* Trich xuat ma don / ma phieu tu chuoi QR co cau truc (VD: RETURN|returnTicketId:RT-20261130-3049|...) */
    const parsedQr = parseAdminQrScan(rawCode)
    let code = rawCode
    let detectedType = suggestedType || 'UNKNOWN'
    const returnMatch = rawCode.match(/(?:RT|RET|TK)-[A-Z0-9-]+/i)
    const borrowMatch = rawCode.match(/(?:OD|ORD)-[A-Z0-9-]+/i)
    const legacyBorrowMatch = rawCode.match(/BORROW\|orderId:(\d+)/i)

    if (parsedQr?.type === 'RETURN_TICKET') {
      code = parsedQr.code
      detectedType = 'RETURN_TICKET'
    } else if (parsedQr?.type === 'BORROW_ORDER') {
      code = parsedQr.code || rawCode
      detectedType = 'BORROW_ORDER'
    } else if (returnMatch) {
      code = returnMatch[0].toUpperCase()
      detectedType = 'RETURN_TICKET'
    } else if (borrowMatch) {
      code = borrowMatch[0].toUpperCase()
      detectedType = 'BORROW_ORDER'
    } else if (legacyBorrowMatch) {
      code = rawCode
      detectedType = 'BORROW_ORDER'
    }
    const upper = code.toUpperCase()

    /* Kiem tra xu ly ngoai le mat mang khi quet QR */
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      scanApi.saveOfflineScan(code, detectedType)
      showToast(`Mất mạng! Mã ${code} đã lưu vào bộ nhớ đệm ngoại tuyến (Offline Queue)`, 'warning')
      recordLog(code, detectedType, 'Lưu bộ nhớ đệm ngoại tuyến (Offline)')
      return
    }

    /* Neu la ma phieu tra sach -> Dieu huong thang sang Luong don tra de mo chi tiet tuc thi */
    if (detectedType === 'RETURN_TICKET') {
      const targetCode = parsedQr?.code || (returnMatch ? returnMatch[0].toUpperCase() : code.toUpperCase())
      setVerificationData(null)
      setPendingHandoverOrder(null)
      setHandoverSuccess(null)
      showToast(`Đã quét phiếu trả ${targetCode}, đang mở chi tiết tại Luồng đơn trả...`, 'success')
      recordLog(targetCode, 'RETURN_TICKET', 'Quét phiếu trả -> Mở Luồng đơn trả')
      navigate('/returns', {
        state: {
          openTicketCode: targetCode,
          scannedQr:
            parsedQr || {
              type: 'RETURN_TICKET',
              code: targetCode,
              orderId: null,
              raw: rawCode
            },
          fromScanStation: true,
          scanNonce: Date.now() + Math.random(),
          scannedAt: Date.now()
        }
      })
      return
    }

    /* Neu la ma don muon sach -> Dieu huong thang sang Luong don muon de mo chi tiet tuc thi */
    if (detectedType === 'BORROW_ORDER') {
      const targetCode = parsedQr?.code || (borrowMatch ? code : null)
      const targetOrderId = parsedQr?.orderId || (legacyBorrowMatch ? legacyBorrowMatch[1] : null)
      const displayCode = targetCode || (targetOrderId ? `#${targetOrderId}` : code)

      setVerificationData(null)
      setPendingHandoverOrder(null)
      setHandoverSuccess(null)
      showToast(`Đã quét đơn mượn ${displayCode}, đang mở chi tiết tại Luồng đơn mượn...`, 'success')
      recordLog(displayCode, 'BORROW_ORDER', 'Quét đơn mượn -> Mở Luồng đơn mượn')
      navigate('/orders', {
        state: {
          openOrderCode: targetCode,
          openOrderId: targetOrderId,
          scannedQr:
            parsedQr || {
              type: 'BORROW_ORDER',
              code: targetCode,
              orderId: targetOrderId,
              raw: rawCode
            },
          fromScanStation: true,
          scanNonce: Date.now() + Math.random(),
          scannedAt: Date.now()
        }
      })
      return
    }

    /* Truong hop ma vach sach */
    showToast(`Đã nhận diện mã: ${code}`, 'info')
    recordLog(code, 'UNKNOWN', 'Nhận diện mã vạch')
  }

  /* Ghi lai nhat ky quet tai quay (luu ben vung) */
  function recordLog(code, type, label, extra = {}) {
    const updated = appendScanStationHistory({
      code,
      type,
      label,
      student: extra.student || 'Quét tại Trạm quét QR',
      source: extra.source || 'Trạm quét QR',
      campus: extra.campus || stationCampus,
      status: extra.status || 'SUCCESS',
      warning: extra.warning || null
    })
    setStationLog(updated)
  }

  function updatePendingHandoverBook(index, field, value) {
    setPendingHandoverOrder((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        books: prev.books.map((b, i) => (i === index ? { ...b, [field]: value } : b))
      }
    })
  }

  /* Xac nhan ban giao sach cho sinh vien tai quay (< 30 giay) */
  async function handleConfirmHandover() {
    if (!pendingHandoverOrder) return
    setHandoverSubmitting(true)
    try {
      const conditionItems = (pendingHandoverOrder.books || [])
        .filter((b) => b.borrowDetailId)
        .map((b) => ({
          borrowDetailId: b.borrowDetailId,
          borrowCondition: b.borrowCondition || 'NORMAL',
          borrowConditionNote: b.borrowConditionNote || ''
        }))
      const res = await scanApi.handoverBorrowOrder(pendingHandoverOrder.orderCode, conditionItems)
      setHandoverSuccess(res)
      showToast(`Bàn giao thành công đơn ${pendingHandoverOrder.orderCode}!`, 'success')
      setPendingHandoverOrder(null)
    } catch (err) {
      showToast(`Lỗi bàn giao: ${err.message}`, 'error')
    } finally {
      setHandoverSubmitting(false)
    }
  }

  return (
    <div className="page-content" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Toast thong bao phan hoi */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 1000,
            padding: '12px 20px',
            background: toastMessage.type === 'error' ? '#dc2626' : '#16a34a',
            color: 'white',
            borderRadius: '10px',
            fontSize: '13px',
            fontWeight: 600,
            boxShadow: '0 8px 24px rgba(0,0,0,0.2)'
          }}
        >
          {toastMessage.text}
        </div>
      )}

      {/* Thanh header trang tram quet */}
      <div
        className="card"
        style={{
          padding: '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px'
        }}
      >
        <div>
          <h1 style={{ margin: '0 0 4px', fontSize: '18px', color: '#0f172a' }}>
            Trạm quét QR tại quầy
          </h1>
          <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>
            Xử lý bàn giao đơn mượn trực tuyến và đối soát nhận trả sách sớm qua mã QR
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Bo chon quay co so thu thu dang truc (khoa cung theo co so doi voi Thu thu, Admin xem/quet tat ca) */}
          {lockedCampus ? (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 11px',
                borderRadius: '8px',
                background: '#f0fdfa',
                border: '1px solid #99f6e4',
                color: '#0f766e',
                fontSize: '12px',
                fontWeight: 700
              }}
              title="Tài khoản Thủ thư chỉ quét và tiếp nhận đơn của cơ sở được phân công"
            >
              <MapPin size={14} color="#0f766e" />
              <span>Quầy trực: {getCampusDisplayName(lockedCampus)}</span>
            </div>
          ) : (
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#334155', fontWeight: 600 }}>
              <MapPin size={14} color="#0f766e" />
              <span>{isAdmin ? 'Admin (Tất cả cơ sở) · Quầy:' : 'Quầy trực:'}</span>
              <select
                className="date-input"
                style={{ padding: '5px 8px', fontSize: '12px', fontWeight: 600 }}
                value={stationCampus}
                onChange={(e) => {
                  const next = e.target.value
                  setStationCampus(next)
                  try {
                    localStorage.setItem('uth_admin_station_campus', next)
                  } catch {
                    /* Bỏ qua */
                  }
                }}
              >
                {STATION_CAMPUSES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Nut ghep doi dien thoai lam tay quet */}
          <button
            type="button"
            className={`button ${pairedDevice ? 'button--secondary' : 'button--primary'}`}
            style={{
              borderColor: pairedDevice ? '#22c55e' : undefined,
              color: pairedDevice ? '#15803d' : undefined
            }}
            onClick={() => setIsPairingModalOpen(true)}
          >
            <Smartphone size={15} />
            {pairedDevice ? `Đã nối: ${pairedDevice.deviceName}` : 'Ghép đôi điện thoại'}
          </button>

          {/* Nut nhap ma thu cong khi QR hong */}
          <button
            type="button"
            className="button button--secondary"
            onClick={() => setIsManualModalOpen(true)}
          >
            <Keyboard size={15} /> Nhập mã thủ công
          </button>
        </div>
      </div>

      {/* Vung hien thi doi soat phieu tra sach (ReturnVerificationView) */}
      {verificationData && (
        <ReturnVerificationView
          key={verificationData.ticketCode || verificationData.ticketId || Date.now()}
          verificationData={verificationData}
          stationCampus={stationCampus}
          onComplete={(res) => {
            showToast('Hoàn tất nhận trả sách và cập nhật tồn kho thành công!', 'success')
            setVerificationData(null)
          }}
          onCancel={() => setVerificationData(null)}
        />
      )}

      {/* Vung xac nhan ban giao don muon (Handover) */}
      {pendingHandoverOrder && (
        <div
          className="card"
          style={{
            padding: '24px',
            border: '2px solid #3b82f6',
            background: 'linear-gradient(135deg, #eff6ff 0%, #ffffff 100%)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '10px',
                  background: '#2563eb',
                  color: 'white',
                  display: 'grid',
                  placeItems: 'center'
                }}
              >
                <PackageCheck size={24} />
              </span>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <h3 style={{ margin: 0, fontSize: '16px', color: '#1e3a8a' }}>
                    Xác nhận Bàn giao sách tại quầy
                  </h3>
                  <strong style={{ padding: '2px 8px', background: '#dbeafe', color: '#1d4ed8', borderRadius: '4px', fontSize: '12px' }}>
                    {pendingHandoverOrder.orderCode}
                  </strong>
                  <span style={{ padding: '2px 8px', background: '#f0fdfa', color: '#0f766e', border: '1px solid #99f6e4', borderRadius: '4px', fontSize: '11px', fontWeight: 700 }}>
                    {pendingHandoverOrder.pickupCampus || 'CS1'}
                  </span>
                </div>
                <p style={{ margin: '3px 0 0', fontSize: '12px', color: '#64748b' }}>
                  Sinh viên: <strong>{pendingHandoverOrder.studentName}</strong> ({pendingHandoverOrder.studentId}) - SĐT: {pendingHandoverOrder.phone}
                </p>
                {pendingHandoverOrder.pickupCampus && pendingHandoverOrder.pickupCampus !== stationCampus && (
                  <p style={{ margin: '6px 0 0', fontSize: '11px', color: '#b45309', background: '#fffbeb', padding: '4px 8px', borderRadius: '6px', border: '1px solid #fde68a' }}>
                    Lưu ý: Đơn này đặt nhận tại <strong>{pendingHandoverOrder.pickupCampus}</strong> (khác quầy đang chọn: {stationCampus}).
                  </p>
                )}
              </div>
            </div>

            <button className="icon-button" onClick={() => setPendingHandoverOrder(null)}>
              <X size={18} />
            </button>
          </div>

          <div style={{ margin: '16px 0' }}>
            <div style={{ fontSize: '12px', color: '#475467', marginBottom: '8px', fontWeight: 600 }}>
              Sách cần bàn giao &amp; Xác nhận tình trạng ban đầu:
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {pendingHandoverOrder.books.map((b, idx) => (
                <div
                  key={b.borrowDetailId || idx}
                  style={{
                    padding: '10px 14px',
                    background: 'white',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    flexWrap: 'wrap',
                    fontSize: '12px'
                  }}
                >
                  <div style={{ minWidth: '180px', flex: '1 1 220px' }}>
                    <strong style={{ color: '#0f172a', display: 'block' }}>{b.title}</strong>
                    <span style={{ color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}>
                      <MapPin size={12} /> {b.shelfLocation}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <select
                      className="date-input"
                      style={{ padding: '5px 8px', fontSize: '11px' }}
                      value={b.borrowCondition || 'NORMAL'}
                      onChange={(e) => updatePendingHandoverBook(idx, 'borrowCondition', e.target.value)}
                    >
                      {BORROW_CONDITION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      className="date-input"
                      style={{ padding: '5px 8px', fontSize: '11px', width: '170px' }}
                      placeholder="Ghi chú lúc mượn..."
                      value={b.borrowConditionNote || ''}
                      onChange={(e) => updatePendingHandoverBook(idx, 'borrowConditionNote', e.target.value)}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '20px' }}>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setPendingHandoverOrder(null)}
              disabled={handoverSubmitting}
            >
              Hủy
            </button>
            <button
              type="button"
              className="button button--primary"
              style={{ background: '#16a34a', borderColor: '#16a34a' }}
              onClick={handleConfirmHandover}
              disabled={handoverSubmitting}
            >
              <Check size={15} />
              {handoverSubmitting ? 'Đang bàn giao...' : 'Xác nhận Bàn giao sách (< 30s)'}
            </button>
          </div>
        </div>
      )}

      {/* Ket qua ban giao thanh cong */}
      {handoverSuccess && (
        <div className="card" style={{ padding: '20px', textAlign: 'center', background: '#f0fdf4', border: '1px solid #86efac' }}>
          <CheckCircle2 size={32} color="#16a34a" style={{ margin: '0 auto 8px' }} />
          <h3 style={{ margin: '0 0 4px', fontSize: '15px', color: '#166534' }}>
            Đã bàn giao sách thành công!
          </h3>
          <p style={{ margin: '0 0 12px', fontSize: '12px', color: '#15803d' }}>
            Hạn trả mới đã được thiết lập: 45 ngày tới. Trạng thái đơn mượn đã chuyển sang Đang mượn.
          </p>
          <button className="button button--primary" onClick={() => setHandoverSuccess(null)}>
            Tiếp tục quét đơn khác
          </button>
        </div>
      )}

      {/* Luoi giao dien quet camera va nhat ky thao tac */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '20px' }}>
        {/* Vung camera quet tren laptop */}
        <div className="card" style={{ padding: '20px' }}>
          <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Camera size={16} color="#2563eb" />
              <h3 style={{ margin: 0, fontSize: '14px', color: '#0f172a' }}>
                Camera quét trực tiếp tại quầy
              </h3>
            </div>
            <button
              type="button"
              className="button button--secondary"
              style={{ fontSize: '11px', padding: '4px 8px' }}
              onClick={() => setCameraActive((v) => !v)}
            >
              {cameraActive ? 'Tắt camera' : 'Bật camera'}
            </button>
          </header>

          {cameraActive ? (
            <Html5QrScanner
              onScanSuccess={(decodedText) => {
                const parsed = parseAdminQrScan(decodedText)
                if (parsed) {
                  socketClient.publishLocal('/topic/admin-qr-navigate', {
                    event: 'NAVIGATE_QR_SCAN',
                    code: decodedText,
                    source: 'CAMERA'
                  })
                  return
                }
                handleProcessScannedCode(decodedText)
              }}
            />
          ) : (
            <div className="empty-state" style={{ minHeight: '260px' }}>
              <span className="empty-state__icon"><Camera size={24} /></span>
              <h4 style={{ margin: '12px 0 6px', fontSize: '14px' }}>Camera đang tắt</h4>
              <p style={{ fontSize: '12px', color: '#64748b' }}>
                Bật lại camera hoặc dùng điện thoại ghép đôi để quét mã không dây.
              </p>
            </div>
          )}

          {/* Phim tat quet thu nghiem nhanh */}
          <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid #f1f5f9' }}>
            <div style={{ fontSize: '11px', color: '#64748b', marginBottom: '6px' }}>
              Thử nghiệm nhanh mã QR mẫu:
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              <button
                type="button"
                className="button button--secondary"
                style={{ fontSize: '10px', padding: '4px 8px' }}
                onClick={() => handleProcessScannedCode('RT-2026-001', 'RETURN_TICKET')}
              >
                + Phiếu trả RT-2026-001
              </button>
              <button
                type="button"
                className="button button--secondary"
                style={{ fontSize: '10px', padding: '4px 8px' }}
                onClick={() => handleProcessScannedCode('ORD-2026-1001', 'BORROW_ORDER')}
              >
                + Đơn mượn ORD-2026-1001
              </button>
            </div>
          </div>
        </div>

        {/* Nhat ky quet tai quay */}
        <div className="card" style={{ padding: '20px' }}>
          <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Clock size={16} color="#2563eb" />
              <h3 style={{ margin: 0, fontSize: '14px', color: '#0f172a' }}>
                Nhật ký quét gần đây ({stationLog.length})
              </h3>
            </div>
            {stationLog.length > 0 && (
              <button
                type="button"
                className="button button--secondary"
                style={{ fontSize: '11px', padding: '4px 8px' }}
                onClick={() => {
                  clearScanStationHistory()
                  setStationLog([])
                }}
              >
                Xóa nhật ký
              </button>
            )}
          </header>

          {stationLog.length === 0 ? (
            <div
              style={{
                padding: '32px 16px',
                textAlign: 'center',
                border: '1px dashed #cbd5e1',
                borderRadius: '10px',
                background: '#f8fafc',
                color: '#64748b',
                fontSize: '12px'
              }}
            >
              <QrCode size={24} color="#94a3b8" style={{ margin: '0 auto 8px' }} />
              <div style={{ fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                Chưa có lượt quét nào gần đây
              </div>
              <div>
                Các mã QR đơn mượn / phiếu trả vừa quét bằng điện thoại, camera hoặc máy quét sẽ tự động hiển thị tại đây.
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '360px', overflowY: 'auto' }}>
              {stationLog.map((log) => {
                const isWarning = log.status === 'WARNING' || Boolean(log.warning)
                const isClickable = log.type === 'RETURN_TICKET' || log.type === 'BORROW_ORDER'
                return (
                  <div
                    key={log.id}
                    role={isClickable ? 'button' : undefined}
                    tabIndex={isClickable ? 0 : undefined}
                    onClick={() => {
                      if (log.type === 'RETURN_TICKET') {
                        navigate('/returns', {
                          state: {
                            openTicketCode: log.code,
                            scanNonce: Date.now() + Math.random()
                          }
                        })
                      } else if (log.type === 'BORROW_ORDER') {
                        navigate('/orders', {
                          state: {
                            openOrderCode: log.code,
                            scanNonce: Date.now() + Math.random()
                          }
                        })
                      }
                    }}
                    onKeyDown={(e) => {
                      if (!isClickable) return
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        e.currentTarget.click()
                      }
                    }}
                    style={{
                      padding: '10px 12px',
                      background: isWarning ? '#fef2f2' : '#f8fafc',
                      border: isWarning ? '1px solid #fecaca' : '1px solid #e2e8f0',
                      borderRadius: '8px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      fontSize: '11px',
                      cursor: isClickable ? 'pointer' : 'default'
                    }}
                    title={isClickable ? 'Bấm để mở lại chi tiết đơn này' : undefined}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <strong style={{ color: '#0f172a' }}>{log.code}</strong>
                        <span
                          style={{
                            padding: '1px 6px',
                            borderRadius: '4px',
                            fontSize: '9px',
                            fontWeight: 600,
                            background: log.type === 'RETURN_TICKET' ? '#ecfdf5' : '#eff6ff',
                            color: log.type === 'RETURN_TICKET' ? '#047857' : '#1d4ed8'
                          }}
                        >
                          {log.label}
                        </span>
                        {log.campus && (
                          <span
                            style={{
                              padding: '1px 5px',
                              borderRadius: '4px',
                              fontSize: '9px',
                              fontWeight: 600,
                              background: '#f1f5f9',
                              color: '#475569'
                            }}
                          >
                            Quầy {log.campus}
                          </span>
                        )}
                      </div>
                      <div style={{ color: '#64748b', marginTop: '3px' }}>
                        {log.student}
                        {log.source && log.student !== log.source ? ` · ${log.source}` : ''}
                      </div>
                      {log.warning && (
                        <div style={{ color: '#b91c1c', fontWeight: 600, marginTop: '3px', fontSize: '10.5px' }}>
                          ⚠ {log.warning}
                        </div>
                      )}
                    </div>

                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <time style={{ color: '#94a3b8' }}>{log.time}</time>
                      <div
                        style={{
                          color: isWarning ? '#dc2626' : '#16a34a',
                          fontWeight: 600,
                          fontSize: '10px'
                        }}
                      >
                        {isWarning ? '⚠ Sai cơ sở' : '✓ Thành công'}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Modal ghep doi dien thoai */}
      <PairingQrModal
        isOpen={isPairingModalOpen}
        onClose={() => setIsPairingModalOpen(false)}
        onDevicePaired={(device) => {
          setPairedDevice(device)
          showToast(`Đã ghép đôi thành công với ${device.deviceName}!`, 'success')
        }}
      />

      {/* Modal nhap ma thu cong */}
      <ManualSearchModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        onConfirmOrder={(selected) => {
          setIsManualModalOpen(false)
          handleProcessScannedCode(selected.orderCode || String(selected.id), 'BORROW_ORDER')
        }}
      />
    </div>
  )
}
