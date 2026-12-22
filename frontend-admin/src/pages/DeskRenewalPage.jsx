import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  MapPin,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
  User,
} from 'lucide-react'
import deskRenewalApi from '../services/deskRenewalApi'
import socketClient from '../services/socketClient'
import { getCampusDisplayName, getLockedLibrarianCampus, isAdminUser } from '../utils/qrScanParser'

function formatCurrency(amount) {
  return `${Number(amount || 0).toLocaleString('vi-VN')} đ`
}

export default function DeskRenewalPage() {
  const location = useLocation()
  const lockedCampus = getLockedLibrarianCampus()
  const isAdmin = isAdminUser()

  const [studentQuery, setStudentQuery] = useState('')
  const [loadingStudent, setLoadingStudent] = useState(false)
  const [studentData, setStudentData] = useState(null)

  const [copyInput, setCopyInput] = useState('')
  const [verifyingCopy, setVerifyingCopy] = useState(false)
  const [scanError, setScanError] = useState(null)
  const [pendingList, setPendingList] = useState([])

  const [paymentMethod, setPaymentMethod] = useState('CASH')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [qrSession, setQrSession] = useState(null)
  const [qrLoading, setQrLoading] = useState(false)
  const [successResult, setSuccessResult] = useState(null)
  const [toast, setToast] = useState(null)

  const studentDataRef = useRef(null)
  studentDataRef.current = studentData
  const pendingListRef = useRef([])
  pendingListRef.current = pendingList
  const lastStudentNonceRef = useRef(null)
  const qrPaidHandledRef = useRef(false)

  function showToast(text, type = 'success') {
    setToast({ text, type })
    setTimeout(() => setToast(null), 3500)
  }

  async function handleLookupStudent(codeToLookup) {
    const clean = String(codeToLookup ?? studentQuery).trim()
    if (!clean) return
    setLoadingStudent(true)
    setScanError(null)
    setSuccessResult(null)
    setQrSession(null)
    try {
      const data = await deskRenewalApi.lookupStudent(clean)
      setStudentData(data)
      setStudentQuery(data?.student?.studentCode || clean)
      setPendingList([])
      showToast(`Đã tải hồ sơ sinh viên ${data?.student?.fullName || clean}`)
    } catch (err) {
      setStudentData(null)
      setPendingList([])
      setScanError(err.message || 'Không tìm thấy sinh viên')
    } finally {
      setLoadingStudent(false)
    }
  }

  /* Tu dong tai sinh vien khi quet QR STU|{MSSV} tu tay quet dien thoai hoac Bluetooth */
  useEffect(() => {
    const code = location.state?.scannedStudentCode
    const nonce = location.state?.scanNonce
    if (!code) return
    const key = nonce ? `n:${nonce}` : `c:${code}`
    if (lastStudentNonceRef.current === key) return
    lastStudentNonceRef.current = key
    handleLookupStudent(code)
  }, [location.state?.scannedStudentCode, location.state?.scanNonce])

  async function handleVerifyAndAddCopy(rawCode) {
    const currentStudent = studentDataRef.current?.student
    if (!currentStudent?.id) {
      setScanError('Vui lòng nhập hoặc quét mã sinh viên trước khi quét mã bản sách.')
      return
    }
    const clean = String(rawCode || '').trim().toUpperCase()
    if (!clean) return

    setVerifyingCopy(true)
    setScanError(null)
    setQrSession(null)
    try {
      const res = await deskRenewalApi.verifyCopy(currentStudent.id, clean)
      if (res?.result !== 'MATCHED' || !res?.loan) {
        const msg = res?.message || `Bản sách ${clean} không hợp lệ để gia hạn.`
        setScanError(msg)
        showToast(msg, 'error')
        return
      }

      const loan = res.loan
      const exists = pendingListRef.current.some(
        (item) => Number(item.borrowDetailId) === Number(loan.borrowDetailId)
      )
      if (exists) {
        showToast(`Cuốn "${loan.title}" (Bản #${loan.copyNumber}) đã có trong danh sách chờ gia hạn.`, 'error')
        return
      }

      setPendingList((prev) => [
        ...prev,
        {
          ...loan,
          scannedCopyCode: loan.copyCode || clean,
        },
      ])
      setCopyInput('')
      showToast(`Đã thêm Bản #${loan.copyNumber} (${loan.copyCode}) vào danh sách chờ gia hạn`)
    } catch (err) {
      const msg = err.message || 'Không thể đối chiếu mã bản sách'
      setScanError(msg)
      showToast(msg, 'error')
    } finally {
      setVerifyingCopy(false)
    }
  }

  /* Lang nghe quet QR ban sao sach toan cuc (/topic/book-copy-scan) */
  useEffect(() => {
    const unsub = socketClient.subscribe('/topic/book-copy-scan', (event) => {
      if (!event?.copyCode) return
      handleVerifyAndAddCopy(event.copyCode)
    })
    return () => unsub?.()
  }, [])

  function handleAddLegacyLoan(loan) {
    if (!loan || !loan.canRenew) return
    if (pendingList.some((item) => Number(item.borrowDetailId) === Number(loan.borrowDetailId))) {
      return
    }
    setQrSession(null)
    setPendingList((prev) => [
      ...prev,
      {
        ...loan,
        scannedCopyCode: loan.copyCode || null,
      },
    ])
  }

  function handleRemoveFromPending(borrowDetailId) {
    setQrSession(null)
    setPendingList((prev) => prev.filter((item) => Number(item.borrowDetailId) !== Number(borrowDetailId)))
  }

  const totalLateFee = useMemo(
    () => pendingList.reduce((sum, item) => sum + Number(item.lateFee || 0), 0),
    [pendingList]
  )

  const overdueCount = useMemo(
    () => pendingList.filter((item) => item.isOverdue).length,
    [pendingList]
  )

  const returnTicketWarnings = useMemo(
    () => pendingList.filter((item) => item.pendingReturnTicketCode),
    [pendingList]
  )

  /* Polling trang thai SePay QR khi dang hien QR thu phi qua han tai quay */
  useEffect(() => {
    if (!qrSession?.sessionId || qrSession?.status === 'PAID') return undefined
    qrPaidHandledRef.current = false
    let cancelled = false
    const timer = setInterval(async () => {
      if (cancelled || qrPaidHandledRef.current) return
      try {
        const st = await deskRenewalApi.getPaymentQrStatus(qrSession.sessionId)
        if (!cancelled && st?.status === 'PAID' && !qrPaidHandledRef.current) {
          qrPaidHandledRef.current = true
          setQrSession(null)
          setSuccessResult(st.completionResult || { renewedCount: pendingListRef.current.length, totalLateFee })
          setPendingList([])
          showToast('Đã nhận chuyển khoản SePay & hoàn tất gia hạn tại quầy!')
          if (studentDataRef.current?.student?.studentCode) {
            const refreshed = await deskRenewalApi.lookupStudent(studentDataRef.current.student.studentCode)
            setStudentData(refreshed)
          }
        }
      } catch {
        /* Bo qua loi mang tam thoi */
      }
    }, 2500)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [qrSession?.sessionId, qrSession?.status])

  async function handleConfirmDeskRenewal() {
    if (!studentData?.student?.id || pendingList.length === 0) return
    const itemsPayload = pendingList.map((item) => ({
      borrowDetailId: item.borrowDetailId,
      scannedCopyCode: item.scannedCopyCode || item.copyCode || null,
    }))

    if (totalLateFee > 0 && paymentMethod === 'TRANSFER') {
      setQrLoading(true)
      setScanError(null)
      try {
        const session = await deskRenewalApi.createPaymentQr({
          studentId: studentData.student.id,
          items: itemsPayload,
          note,
        })
        setQrSession(session)
      } catch (err) {
        setScanError(err.message || 'Không thể tạo mã QR thanh toán')
      } finally {
        setQrLoading(false)
      }
      return
    }

    setSubmitting(true)
    setScanError(null)
    try {
      const res = await deskRenewalApi.confirmRenewal({
        studentId: studentData.student.id,
        items: itemsPayload,
        paymentMethod: totalLateFee > 0 ? paymentMethod : null,
        note,
      })
      setSuccessResult(res)
      setPendingList([])
      setNote('')
      setQrSession(null)
      showToast(`Gia hạn thành công ${res.renewedCount || itemsPayload.length} cuốn sách (+45 ngày)!`)
      const refreshed = await deskRenewalApi.lookupStudent(studentData.student.studentCode)
      setStudentData(refreshed)
    } catch (err) {
      setScanError(err.message || 'Không thể hoàn tất gia hạn tại quầy')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleManualConfirmQr() {
    if (!qrSession?.sessionId || submitting) return
    setSubmitting(true)
    setScanError(null)
    try {
      const res = await deskRenewalApi.confirmPaymentQrManually(qrSession.sessionId)
      qrPaidHandledRef.current = true
      setQrSession(null)
      setSuccessResult(res.completionResult || res)
      setPendingList([])
      showToast('Đã xác nhận chuyển khoản & hoàn tất gia hạn tại quầy!')
      if (studentData?.student?.studentCode) {
        const refreshed = await deskRenewalApi.lookupStudent(studentData.student.studentCode)
        setStudentData(refreshed)
      }
    } catch (err) {
      setScanError(err.message || 'Không thể xác nhận thanh toán')
    } finally {
      setSubmitting(false)
    }
  }

  const activeLoans = studentData?.loans || []
  const legacyLoans = activeLoans.filter((l) => !l.bookCopyId)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '24px',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '12px 18px',
            borderRadius: '10px',
            background: toast.type === 'error' ? '#dc2626' : '#15803d',
            color: '#ffffff',
            fontSize: '13px',
            fontWeight: 600,
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.18)',
          }}
        >
          {toast.type === 'error' ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Header */}
      <div className="card" style={{ padding: '16px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ margin: '0 0 4px', fontSize: '18px', fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CalendarClock size={20} color="#0f766e" /> Gia hạn sách trực tiếp tại quầy
          </h2>
          <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>
            Quét QR sinh viên (hoặc nhập MSSV) → Quét mã QR từng cuốn sách sinh viên mang lên để đối chiếu đúng bản và gia hạn miễn phí (+45 ngày cộng dồn, tối đa 2 lần).
          </p>
        </div>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 12px',
            borderRadius: '8px',
            background: '#f0fdfa',
            border: '1px solid #99f6e4',
            color: '#0f766e',
            fontSize: '12px',
            fontWeight: 700,
          }}
        >
          <MapPin size={14} />
          {isAdmin ? 'Admin · Toàn hệ thống' : `Quầy trực: ${getCampusDisplayName(lockedCampus)}`}
        </span>
      </div>

      {/* Buoc 1: Tra cuu Sinh vien */}
      <div className="card" style={{ padding: '16px 20px' }}>
        <div style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <User size={15} color="#2563eb" /> Bước 1: Quét mã QR sinh viên hoặc nhập MSSV
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            handleLookupStudent(studentQuery)
          }}
          style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}
        >
          <div style={{ flex: '1 1 280px', position: 'relative' }}>
            <input
              type="text"
              className="date-input"
              style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', fontSize: '13px' }}
              placeholder="Nhập MSSV (VD: 225112014512) hoặc quét QR thẻ sinh viên STU|..."
              value={studentQuery}
              onChange={(e) => setStudentQuery(e.target.value)}
            />
          </div>
          <button type="submit" className="button button--primary" disabled={loadingStudent}>
            {loadingStudent ? <RefreshCw size={15} /> : <Search size={15} />}
            {loadingStudent ? 'Đang tra cứu...' : 'Kiểm tra sinh viên'}
          </button>
        </form>

        {studentData?.student && (
          <div
            style={{
              marginTop: '14px',
              padding: '12px 14px',
              borderRadius: '10px',
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              fontSize: '12.5px',
            }}
          >
            <div>
              <strong style={{ fontSize: '14px', color: '#0f172a' }}>{studentData.student.fullName}</strong>{' '}
              <span style={{ fontFamily: 'monospace', color: '#1d4ed8', fontWeight: 700 }}>
                ({studentData.student.studentCode})
              </span>
              <div style={{ color: '#64748b', marginTop: '2px' }}>
                {studentData.student.email}
                {studentData.student.major ? ` · ${studentData.student.major}` : ''}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#eff6ff', color: '#1d4ed8', fontWeight: 700, fontSize: '12px' }}>
                Đang mượn tại cơ sở này: {activeLoans.length} cuốn
              </span>
              {studentData.otherCampusLoanCount > 0 && (
                <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a', fontWeight: 600, fontSize: '11.5px' }}>
                  +{studentData.otherCampusLoanCount} cuốn đang mượn ở cơ sở khác
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Canh bao loi quet / sai ban sach */}
      {scanError && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            background: '#fef2f2',
            border: '1.5px solid #fca5a5',
            color: '#991b1b',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          <AlertCircle size={20} style={{ flexShrink: 0, marginTop: '1px' }} />
          <div style={{ flex: 1 }}>{scanError}</div>
        </div>
      )}

      {/* Thong bao gia han thanh cong */}
      {successResult && (
        <div
          style={{
            padding: '14px 16px',
            borderRadius: '10px',
            background: '#f0fdf4',
            border: '1.5px solid #86efac',
            color: '#166534',
            fontSize: '13px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, marginBottom: '6px' }}>
            <CheckCircle2 size={18} />
            <span>
              Hoàn tất gia hạn {successResult.renewedCount || successResult.renewedItems?.length || 0} cuốn sách (+45 ngày)!
              {Number(successResult.totalLateFee || 0) > 0 && ` Đã thu phí trễ hạn: ${formatCurrency(successResult.totalLateFee)}.`}
            </span>
          </div>
          {Array.isArray(successResult.renewedItems) && successResult.renewedItems.length > 0 && (
            <ul style={{ margin: '4px 0 0', paddingLeft: '18px', fontSize: '12px', lineHeight: 1.6 }}>
              {successResult.renewedItems.map((it) => (
                <li key={it.borrowDetailId}>
                  <strong>{it.bookTitle}</strong>
                  {it.copyCode ? ` (${it.copyCode})` : ''}: {it.oldDueDate} → <strong>{it.newDueDate}</strong> (Lượt {it.renewalCount}/2)
                </li>
              ))}
            </ul>
          )}
          {Array.isArray(successResult.updatedReturnTickets) && successResult.updatedReturnTickets.length > 0 && (
            <div style={{ marginTop: '6px', fontSize: '12px', color: '#0f766e' }}>
              • Đã tự động gỡ sách vừa gia hạn khỏi phiếu hẹn trả: <strong>{successResult.updatedReturnTickets.join(', ')}</strong>
            </div>
          )}
          {Array.isArray(successResult.cancelledReturnTickets) && successResult.cancelledReturnTickets.length > 0 && (
            <div style={{ marginTop: '4px', fontSize: '12px', color: '#0f766e' }}>
              • Đã tự động hủy phiếu hẹn trả (không còn sách): <strong>{successResult.cancelledReturnTickets.join(', ')}</strong>
            </div>
          )}
        </div>
      )}

      {/* Buoc 2: Quet tung ma ban sach & Danh sach cho gia han */}
      {studentData?.student && (
        <div className="card" style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <QrCode size={15} color="#0f766e" /> Bước 2: Quét mã QR từng cuốn sách mang lên ({pendingList.length} cuốn chờ gia hạn)
            </div>
            <span style={{ fontSize: '11.5px', color: '#64748b' }}>
              Tình trạng vật lý chỉ đối soát khi trả sách · Gia hạn chỉ kiểm tra đúng bản &amp; phí trễ hạn
            </span>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleVerifyAndAddCopy(copyInput)
            }}
            style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}
          >
            <input
              type="text"
              className="date-input"
              style={{ flex: '1 1 280px', padding: '10px 12px', fontSize: '13px', fontFamily: 'monospace' }}
              placeholder="Quét mã QR dán trên sách bằng tay quét điện thoại hoặc nhập mã BC-..."
              value={copyInput}
              onChange={(e) => setCopyInput(e.target.value)}
            />
            <button type="submit" className="button button--primary" disabled={verifyingCopy || !copyInput.trim()}>
              <QrCode size={15} /> {verifyingCopy ? 'Đang đối chiếu...' : 'Đối chiếu & thêm vào DS'}
            </button>
          </form>

          {returnTicketWarnings.length > 0 && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: '8px',
                background: '#fffbeb',
                border: '1px solid #fcd34d',
                color: '#92400e',
                fontSize: '12px',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
              }}
            >
              <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: '1px' }} />
              <div>
                <strong>Lưu ý phiếu hẹn trả đang chờ:</strong> Có {returnTicketWarnings.length} cuốn trong danh sách đang nằm trong phiếu hẹn trả.
                Nếu xác nhận gia hạn, hệ thống sẽ <strong>tự động gỡ cuốn sách đó khỏi phiếu trả đã tạo</strong>. Nếu sinh viên muốn trả cuốn đó thay vì gia hạn, hãy bấm nút <strong>Xóa</strong> ở dòng tương ứng.
              </div>
            </div>
          )}

          {/* Bang Danh sach sach cho gia han */}
          {pendingList.length === 0 ? (
            <div
              style={{
                padding: '28px 16px',
                textAlign: 'center',
                borderRadius: '10px',
                border: '1.5px dashed #cbd5e1',
                background: '#f8fafc',
                color: '#64748b',
                fontSize: '12.5px',
              }}
            >
              Chưa có cuốn sách nào trong danh sách chờ gia hạn. Hãy quét mã QR trên từng cuốn sách sinh viên mang lên (nếu đưa nhầm bản khác hệ thống sẽ báo lỗi ngay).
            </div>
          ) : (
            <div className="table-wrap" style={{ border: '1px solid #e2e8f0', borderRadius: '10px', overflowX: 'auto' }}>
              <table className="order-list-table" style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse' }}>
                <thead style={{ background: '#f8fafc' }}>
                  <tr>
                    <th style={{ padding: '9px 12px', textAlign: 'left', width: '36%' }}>TÊN SÁCH &amp; MÃ BẢN SAO</th>
                    <th style={{ padding: '9px 8px', textAlign: 'center', width: '11%' }}>LƯỢT GIA HẠN</th>
                    <th style={{ padding: '9px 8px', textAlign: 'center', width: '19%' }}>HẠN CŨ → HẠN MỚI (+45d)</th>
                    <th style={{ padding: '9px 8px', textAlign: 'center', width: '22%' }}>TRẠNG THÁI HẠN</th>
                    <th style={{ padding: '9px 10px', textAlign: 'right', width: '12%' }}>THAO TÁC</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingList.map((item) => (
                    <tr key={item.borrowDetailId} style={{ borderTop: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '10px 12px' }}>
                        <strong style={{ color: '#0f172a' }}>{item.title}</strong>
                        <div style={{ marginTop: '4px', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                          {item.copyCode ? (
                            <span
                              style={{
                                fontFamily: 'monospace',
                                fontSize: '11px',
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: '4px',
                                background: '#f0fdf4',
                                color: '#15803d',
                                border: '1px solid #bbf7d0',
                              }}
                            >
                              ✓ Bản #{item.copyNumber} · {item.copyCode}
                            </span>
                          ) : (
                            <span style={{ fontSize: '11px', color: '#64748b' }}>Đơn cũ (chưa gắn mã bản)</span>
                          )}
                          <span style={{ fontSize: '11px', color: '#64748b' }}>Đơn {item.orderCode}</span>
                        </div>
                        {item.pendingReturnTicketCode && (
                          <div
                            style={{
                              marginTop: '6px',
                              padding: '5px 8px',
                              borderRadius: '6px',
                              background: '#fffbeb',
                              border: '1px solid #fcd34d',
                              color: '#92400e',
                              fontSize: '11px',
                              fontWeight: 600,
                            }}
                          >
                            ⚠ Đang nằm trong phiếu trả {item.pendingReturnTicketCode} (sẽ tự gỡ khỏi phiếu trả khi gia hạn)
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '10px 8px', textAlign: 'center', fontWeight: 700 }}>
                        {item.renewalCount}/{item.maxRenewals} → {item.renewalCount + 1}/{item.maxRenewals}
                      </td>
                      <td style={{ padding: '10px 8px', textAlign: 'center', fontFamily: 'monospace', fontSize: '11.5px' }}>
                        <span style={{ color: '#64748b' }}>{item.dueDate}</span>
                        <br />
                        <strong style={{ color: '#0f766e' }}>→ {item.projectedDueDate}</strong>
                      </td>
                      <td style={{ padding: '10px 8px', textAlign: 'center' }}>
                        {item.isOverdue ? (
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '4px 9px',
                              borderRadius: '999px',
                              background: '#fef2f2',
                              color: '#b91c1c',
                              border: '1px solid #fecaca',
                              fontWeight: 700,
                              fontSize: '11px',
                            }}
                          >
                            Trễ hạn {item.overdueDays} ngày · {formatCurrency(item.lateFee)}
                          </span>
                        ) : (
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '4px 9px',
                              borderRadius: '999px',
                              background: '#f0fdf4',
                              color: '#15803d',
                              border: '1px solid #bbf7d0',
                              fontWeight: 700,
                              fontSize: '11px',
                            }}
                          >
                            Hợp lệ · 0 đ
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '10px 10px', textAlign: 'right' }}>
                        <button
                          type="button"
                          className="button button--secondary"
                          style={{ padding: '5px 10px', fontSize: '11.5px', color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }}
                          onClick={() => handleRemoveFromPending(item.borrowDetailId)}
                        >
                          <Trash2 size={13} /> Xóa
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Thanh toan & Xac nhan gia han */}
          {pendingList.length > 0 && (
            <div
              style={{
                padding: '14px 16px',
                borderRadius: '10px',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '13px' }}>
                <div>
                  Số cuốn chờ gia hạn: <strong>{pendingList.length}</strong> ({overdueCount} cuốn trễ hạn) · Phí gia hạn tại quầy: <strong style={{ color: '#15803d' }}>Miễn phí (0 đ)</strong>
                </div>
                <div style={{ fontSize: '15px', fontWeight: 800, color: totalLateFee > 0 ? '#dc2626' : '#15803d' }}>
                  Phí quá hạn cần thu: {formatCurrency(totalLateFee)}
                </div>
              </div>

              {totalLateFee > 0 && (
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>Hình thức thu phí quá hạn:</span>
                  <button
                    type="button"
                    className={`button ${paymentMethod === 'CASH' ? 'button--primary' : 'button--secondary'}`}
                    style={{ padding: '6px 12px', fontSize: '12px' }}
                    onClick={() => {
                      setPaymentMethod('CASH')
                      setQrSession(null)
                    }}
                  >
                    <Banknote size={14} /> Tiền mặt tại quầy
                  </button>
                  <button
                    type="button"
                    className={`button ${paymentMethod === 'TRANSFER' ? 'button--primary' : 'button--secondary'}`}
                    style={{ padding: '6px 12px', fontSize: '12px' }}
                    onClick={() => setPaymentMethod('TRANSFER')}
                  >
                    <CreditCard size={14} /> Chuyển khoản VietQR (SePay)
                  </button>
                </div>
              )}

              {qrSession && (
                <div
                  style={{
                    padding: '14px',
                    borderRadius: '10px',
                    background: '#ffffff',
                    border: '1.5px solid #93c5fd',
                    display: 'flex',
                    gap: '16px',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                  }}
                >
                  <img
                    src={qrSession.qrUrl}
                    alt="VietQR thu phí quá hạn gia hạn tại quầy"
                    style={{ width: '170px', height: '170px', borderRadius: '8px', border: '1px solid #e2e8f0' }}
                  />
                  <div style={{ flex: 1, minWidth: '220px', fontSize: '12.5px', lineHeight: 1.65 }}>
                    <div style={{ fontWeight: 700, color: '#1e3a8a', marginBottom: '4px' }}>
                      Đang chờ sinh viên chuyển khoản VietQR (SePay tự xác nhận)...
                    </div>
                    <div>Ngân hàng: <strong>{qrSession.bankName}</strong> · STK: <strong>{qrSession.accountNo}</strong></div>
                    <div>Chủ TK: <strong>{qrSession.accountName}</strong></div>
                    <div>Số tiền: <strong style={{ color: '#dc2626' }}>{formatCurrency(qrSession.amount)}</strong></div>
                    <div>Nội dung CK: <strong style={{ fontFamily: 'monospace', color: '#1d4ed8' }}>{qrSession.transferContent}</strong></div>
                    <div style={{ marginTop: '8px', display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        className="button button--primary"
                        style={{ padding: '6px 12px', fontSize: '12px', background: '#16a34a', borderColor: '#16a34a' }}
                        disabled={submitting}
                        onClick={handleManualConfirmQr}
                      >
                        <CheckCircle2 size={14} /> Đã nhận tiền — Xác nhận gia hạn ngay
                      </button>
                      <button
                        type="button"
                        className="button button--secondary"
                        style={{ padding: '6px 12px', fontSize: '12px' }}
                        onClick={() => setQrSession(null)}
                      >
                        Đóng mã QR
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="date-input"
                  style={{ flex: '1 1 220px', padding: '7px 10px', fontSize: '12px' }}
                  placeholder="Ghi chú thủ thư (không bắt buộc)..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <button
                  type="button"
                  className="button button--primary"
                  style={{ background: '#0f766e', borderColor: '#0f766e', padding: '9px 18px', fontSize: '13px' }}
                  disabled={submitting || qrLoading}
                  onClick={handleConfirmDeskRenewal}
                >
                  <CheckCircle2 size={16} />
                  {submitting || qrLoading
                    ? 'Đang xử lý...'
                    : totalLateFee > 0 && paymentMethod === 'TRANSFER'
                      ? `Tạo mã QR thu ${formatCurrency(totalLateFee)} & Gia hạn`
                      : totalLateFee > 0
                        ? `Thu tiền mặt ${formatCurrency(totalLateFee)} & Gia hạn (${pendingList.length} cuốn)`
                        : `Xác nhận gia hạn miễn phí (${pendingList.length} cuốn · +45d)`}
                </button>
              </div>
            </div>
          )}

          {/* Danh sach tham khao sach dang muon cua sinh vien tai co so nay */}
          <details style={{ marginTop: '4px' }}>
            <summary style={{ cursor: 'pointer', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
              Xem toàn bộ sách sinh viên đang mượn tại cơ sở này ({activeLoans.length} cuốn
              {legacyLoans.length > 0 ? ` · ${legacyLoans.length} đơn cũ chưa có mã bản` : ''})
            </summary>
            <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {activeLoans.length === 0 ? (
                <div style={{ fontSize: '12px', color: '#94a3b8' }}>Sinh viên không có cuốn sách nào đang mượn tại cơ sở này.</div>
              ) : (
                activeLoans.map((loan) => {
                  const inPending = pendingList.some((p) => Number(p.borrowDetailId) === Number(loan.borrowDetailId))
                  return (
                    <div
                      key={loan.borrowDetailId}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '8px',
                        background: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                        fontSize: '12px',
                      }}
                    >
                      <div>
                        <strong>{loan.title}</strong>
                        <div style={{ color: '#64748b', fontSize: '11px' }}>
                          {loan.copyCode ? `Bản #${loan.copyNumber} (${loan.copyCode})` : 'Đơn cũ chưa gắn mã bản'} · Hạn: {loan.dueDate} · Lượt: {loan.renewalCount}/{loan.maxRenewals}
                          {loan.isOverdue ? ` · Trễ ${loan.overdueDays} ngày` : ' · Hợp lệ'}
                        </div>
                      </div>
                      {!loan.bookCopyId && loan.canRenew && !inPending && (
                        <button
                          type="button"
                          className="button button--secondary"
                          style={{ padding: '4px 10px', fontSize: '11px' }}
                          onClick={() => handleAddLegacyLoan(loan)}
                        >
                          <Plus size={12} /> Thêm đơn cũ
                        </button>
                      )}
                      {inPending && (
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#15803d' }}>✓ Đã ở DS gia hạn</span>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </details>
        </div>
      )}
    </div>
  )
}
