import { useEffect, useRef, useState } from 'react'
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
  DollarSign,
  Download,
  Eye,
  FileText,
  Filter,
  Plus,
  Printer,
  Receipt,
  Search,
  User,
  X
} from 'lucide-react'
import axiosClient from '../services/axiosClient'
import { useAutoRefresh } from '../hooks/useAutoRefresh'

const fineStatusLabels = {
  UNPAID: 'Chưa thanh toán',
  PAID: 'Đã thanh toán',
  WAIVED: 'Được miễn giảm'
}

/* Định dạng ngày giờ thu phạt gọn gàng (DD/MM/YYYY HH:mm) */
function formatReceiptDateTime(value) {
  if (!value) return '—'
  const str = String(value)
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/)
  if (!match) return str
  const [, yyyy, mm, dd, hm] = match
  return hm ? `${dd}/${mm}/${yyyy} · ${hm}` : `${dd}/${mm}/${yyyy}`
}

/* Chuan hoa ban ghi bien lai phat tu DB hoac API sang dinh dang bang */
function mapFineRecord(fine) {
  return {
    id: fine.id,
    fineCode: fine.fineCode,
    receiptCode: fine.receiptCode || (fine.id ? `BL-UTH-${fine.id}` : '—'),
    studentName: fine.studentName || fine.user?.fullName || 'Sinh viên',
    studentId: fine.studentId || fine.user?.username || '',
    studentPhone: fine.studentPhone || fine.user?.phone || '',
    orderCode: fine.orderCode || fine.returnTicket?.ticketCode || `FINE-${fine.id}`,
    bookTitle: fine.bookTitle || fine.borrowDetail?.book?.title || 'Biên lai đối soát trả sách',
    bookCode: fine.bookCode || fine.borrowDetail?.book?.documentCode || fine.returnTicket?.ticketCode || '',
    overdueDays: fine.overdueDays ?? 0,
    lateFee: Number(fine.lateFee ?? 0),
    damageFee: Number(fine.damageFee ?? 0),
    totalAmount: Number(fine.totalAmount ?? 0),
    status: fine.status || 'UNPAID',
    statusLabel: fine.statusLabel || fineStatusLabels[fine.status] || fine.status,
    createdAt: fine.createdAt ? String(fine.createdAt).slice(0, 10) : '',
    paymentDate: fine.paymentDate ? String(fine.paymentDate).slice(0, 10) : null,
    paymentMethod: fine.paymentMethod || null,
    note: fine.note || ''
  }
}

/*
  Component FineTrackingPage
  Quan ly danh sach no phat tre han, hu hong sach va ghi nhan thu phat truc tiep tai quay thu vien.
*/
export default function FineTrackingPage() {
  const [fines, setFines] = useState([])
  const [loading, setLoading] = useState(true)
  const [isLiveBackend, setIsLiveBackend] = useState(false)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [selectedStatus, setSelectedStatus] = useState('ALL')
  const [toastMessage, setToastMessage] = useState(null)

  /* Modal ghi nhan thu phat */
  const [isCollectModalOpen, setIsCollectModalOpen] = useState(false)
  const [collectingFine, setCollectingFine] = useState(null)
  const [collectAmount, setCollectAmount] = useState(0)
  const [paymentMethod, setPaymentMethod] = useState('CASH')
  const [transactionNote, setTransactionNote] = useState('Thu tiền phạt trễ hạn tại quầy tiếp nhận')

  /* Modal xem bien nhan chi tiet */
  const [selectedReceipt, setSelectedReceipt] = useState(null)

  function showToast(text, type = 'success') {
    setToastMessage({ text, type })
    setTimeout(() => setToastMessage(null), 3200)
  }

  /* Tai danh sach cac khoan phat that tu DB (/api/operations/fines) */
  const searchKeywordRef = useRef(searchKeyword)
  searchKeywordRef.current = searchKeyword
  const selectedStatusRef = useRef(selectedStatus)
  selectedStatusRef.current = selectedStatus

  async function fetchFines({ silent = false } = {}) {
    if (!silent) setLoading(true)
    try {
      const res = await axiosClient.get('/operations/fines', {
        params: {
          keyword: searchKeywordRef.current.trim() || undefined,
          status: selectedStatusRef.current !== 'ALL' ? selectedStatusRef.current : undefined,
          page: 0,
          size: 50
        }
      })
      const payload = res?.data || res
      const rawList = Array.isArray(payload?.content)
        ? payload.content
        : Array.isArray(payload)
          ? payload
          : null

      if (rawList) {
        const mapped = rawList.map((f) => ({
          id: f.id,
          fineCode: f.fineCode,
          receiptCode: f.receiptCode || (f.id ? `BL-UTH-${f.id}` : '—'),
          studentName: f.user?.fullName || f.studentName || 'Sinh viên',
          studentId: f.user?.username || f.studentId || '',
          studentEmail: f.user?.email || f.studentEmail || '',
          orderCode: f.returnTicket?.ticketCode || f.orderCode || '',
          bookTitle: f.borrowDetail?.book?.title || f.bookTitle || 'Phiếu trả sách',
          bookCode:
            f.bookCode ||
            f.documentCode ||
            f.borrowDetail?.book?.documentCode ||
            f.borrowDetail?.bookCopy?.copyCode ||
            f.returnTicket?.ticketCode ||
            f.orderCode ||
            '',
          overdueDays: f.overdueDays ?? 0,
          lateFee: Number(f.lateFee ?? 0),
          damageFee: Number(f.damageFee ?? 0),
          totalAmount: Number(f.totalAmount ?? 0),
          status: f.status,
          statusLabel: f.status === 'PAID' ? 'Đã thanh toán' : 'Chưa thanh toán',
          createdAt: f.createdAt ? String(f.createdAt).slice(0, 10) : '',
          paymentDate: f.paymentDate || null,
          paymentMethod: f.paymentMethod || null,
          note: f.note || ''
        }))
        setIsLiveBackend(true)
        setFines(mapped)
      } else {
        setIsLiveBackend(false)
        setFines([])
      }
    } catch (err) {
      console.error('Lỗi tải danh sách nợ phạt:', err.message)
      if (!silent) {
        setIsLiveBackend(false)
        setFines([])
        showToast('Không thể tải danh sách nợ phạt từ máy chủ', 'error')
      }
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    fetchFines()
  }, [])

  useAutoRefresh(() => fetchFines({ silent: true }), {
    topics: ['/topic/orders'],
    intervalMs: 12000
  })

  /* Mo modal thu phat cho mot bien lai */
  function handleOpenCollectModal(fine) {
    setCollectingFine(fine)
    setCollectAmount(fine.totalAmount)
    setPaymentMethod('CASH')
    setTransactionNote(`Thu tiền phạt mã đơn #${fine.orderCode}`)
    setIsCollectModalOpen(true)
  }

  /* Xac nhan thu phat truc tiep vao Database */
  async function handleConfirmCollection(e) {
    e.preventDefault()
    if (!collectingFine) return

    try {
      await axiosClient.post(`/operations/fines/${collectingFine.id}/pay`, null, {
        params: { paymentMethod }
      })
      showToast(
        `Đã ghi nhận thu phạt thành công ${Number(collectAmount).toLocaleString('vi-VN')} đ cho biên lai #${collectingFine.fineCode}!`
      )
      setIsCollectModalOpen(false)
      await fetchFines()
    } catch (err) {
      alert('Không thể ghi nhận thu tiền: ' + (err?.response?.data?.message || err.message))
    }
  }

  /* Tinh toan cac chi so tong hop */
  const unpaidList = fines.filter((f) => f.status === 'UNPAID')
  const paidList = fines.filter((f) => f.status === 'PAID')

  const totalUnpaidAmount = unpaidList.reduce((acc, cur) => acc + (Number(cur.totalAmount) || 0), 0)
  const totalPaidAmount = paidList.reduce((acc, cur) => acc + (Number(cur.totalAmount) || 0), 0)
  const unpaidStudentsCount = new Set(unpaidList.map((f) => f.studentId)).size

  return (
    <div className="fine-tracking-page">
      {/* Toast thong bao noi */}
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
          <CheckCircle2 size={18} />
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Bang 3 the thong ke tong hop su dung fine-summary */}
      <div className="fine-summary" style={{ marginBottom: '16px' }}>
        <div>
          <span>
            <AlertCircle size={22} />
          </span>
          <div>
            <p>Tổng tiền nợ phạt (chưa thu)</p>
            <strong style={{ color: '#dc2626' }}>
              {totalUnpaidAmount.toLocaleString('vi-VN')} đ
            </strong>
          </div>
        </div>

        <div>
          <span style={{ color: '#16a34a', background: '#f0fdf4' }}>
            <DollarSign size={22} />
          </span>
          <div>
            <p>Tổng tiền phạt đã thu thành công</p>
            <strong style={{ color: '#16a34a' }}>
              {totalPaidAmount.toLocaleString('vi-VN')} đ
            </strong>
          </div>
        </div>

        <div>
          <span style={{ color: '#2563eb', background: '#eff6ff' }}>
            <User size={22} />
          </span>
          <div>
            <p>Sinh viên còn tồn đọng nợ phạt</p>
            <strong>{unpaidStudentsCount} sinh viên</strong>
          </div>
        </div>
      </div>

      {/* Bo loc va tim kiem */}
      <div className="panel">
        <div className="panel__header" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2>Danh sách biên lai nợ phạt</h2>
            <p>Tra cứu theo mã số sinh viên, tên hoặc mã biên lai thu tiền</p>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <label className="filter-search" style={{ width: '280px' }}>
              <Search size={16} />
              <input
                type="search"
                placeholder="Tìm MSSV, tên sinh viên, mã biên lai..."
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') fetchFines()
                }}
              />
            </label>

            <select
              className="date-input"
              value={selectedStatus}
              onChange={(e) => {
                setSelectedStatus(e.target.value)
              }}
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="UNPAID">Chưa thanh toán</option>
              <option value="PAID">Đã thanh toán</option>
            </select>

            <button type="button" className="button button--secondary" onClick={fetchFines}>
              <Filter size={14} /> Lọc
            </button>
          </div>
        </div>

        {/* Bang danh sach bien lai */}
        <div className="table-wrap">
          {loading ? (
            <div style={{ padding: '36px', textAlign: 'center', color: '#64748b' }}>
              Đang tải danh sách nợ phạt...
            </div>
          ) : fines.length === 0 ? (
            <div style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>
              Không tìm thấy biên lai nợ phạt nào phù hợp.
            </div>
          ) : (
            <table className="fit-table">
              <thead>
                <tr>
                  <th style={{ width: '17%', whiteSpace: 'nowrap' }}>MÃ PHIẾU PHẠT</th>
                  <th style={{ width: '13%' }}>SINH VIÊN</th>
                  <th style={{ width: '19%' }}>TÀI LIỆU QUÁ HẠN</th>
                  <th style={{ width: '7%', textAlign: 'center', whiteSpace: 'nowrap' }}>SỐ NGÀY TRỄ</th>
                  <th style={{ width: '8%', textAlign: 'right', whiteSpace: 'nowrap' }}>PHÍ TRỄ HẠN</th>
                  <th style={{ width: '7%', textAlign: 'right', whiteSpace: 'nowrap' }}>PHỤ THU</th>
                  <th style={{ width: '9%', textAlign: 'right', whiteSpace: 'nowrap' }}>TỔNG TIỀN</th>
                  <th style={{ width: '10%', textAlign: 'center', whiteSpace: 'nowrap' }}>TRẠNG THÁI</th>
                  <th style={{ width: '10%', textAlign: 'center', whiteSpace: 'nowrap' }}>THAO TÁC</th>
                </tr>
              </thead>
              <tbody>
                {fines.map((fine) => {
                  const isUnpaid = fine.status === 'UNPAID'
                  return (
                    <tr key={fine.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <strong style={{ color: '#2563eb', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                          {fine.fineCode}
                        </strong>
                        {fine.orderCode && (
                          <div style={{ fontSize: '10px', color: '#98a2b3' }}>Đơn: {fine.orderCode}</div>
                        )}
                      </td>
                      <td>
                        <strong>{fine.studentName}</strong>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>
                          MSSV: {fine.studentId}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontSize: '12px', color: '#334155' }} title={fine.bookTitle}>
                          {fine.bookTitle}
                        </div>
                        <div style={{ fontSize: '10px', color: '#98a2b3', fontFamily: 'monospace' }}>
                          Mã: {fine.bookCode || '—'}
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '2px 8px',
                            borderRadius: '12px',
                            fontSize: '11px',
                            fontWeight: 700,
                            background: fine.overdueDays > 0 ? '#fee2e2' : '#f1f5f9',
                            color: fine.overdueDays > 0 ? '#b91c1c' : '#64748b'
                          }}
                        >
                          {fine.overdueDays} ngày
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {Number(fine.lateFee || 0).toLocaleString('vi-VN')} đ
                      </td>
                      <td style={{ textAlign: 'right', color: fine.damageFee > 0 ? '#ea580c' : '#64748b' }}>
                        {Number(fine.damageFee || 0).toLocaleString('vi-VN')} đ
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: isUnpaid ? '#dc2626' : '#15803d' }}>
                        {Number(fine.totalAmount).toLocaleString('vi-VN')} đ
                      </td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 8px',
                            borderRadius: '12px',
                            fontSize: '10px',
                            fontWeight: 600,
                            background:
                              fine.status === 'PAID'
                                ? '#ecfdf3'
                                : fine.status === 'UNPAID'
                                ? '#fef3f2'
                                : '#f3f4f6',
                            color:
                              fine.status === 'PAID'
                                ? '#15803d'
                                : fine.status === 'UNPAID'
                                ? '#b42318'
                                : '#475467'
                          }}
                        >
                          {fine.statusLabel || fine.status}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {isUnpaid ? (
                          <button
                            type="button"
                            className="button button--primary"
                            style={{
                              padding: '5px 7px',
                              fontSize: '10.5px',
                              background: '#16a34a',
                              borderColor: '#16a34a',
                              whiteSpace: 'nowrap'
                            }}
                            onClick={() => handleOpenCollectModal(fine)}
                          >
                            <Banknote size={12} /> Thu phạt
                          </button>
                        ) : (
                          <div style={{ display: 'flex', justifyContent: 'center', gap: '4px' }}>
                            <button
                              type="button"
                              className="button button--secondary"
                              style={{ padding: '5px 7px', fontSize: '10.5px', whiteSpace: 'nowrap' }}
                              title="Xem và in biên lai thu phạt"
                              onClick={() => setSelectedReceipt(fine)}
                            >
                              <Printer size={12} /> In biên lai
                            </button>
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

      {/* ========================================================================= */}
      {/* MODAL GHI NHAN THU PHAT TAI QUAY                                          */}
      {/* ========================================================================= */}
      {isCollectModalOpen && collectingFine && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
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
              maxWidth: '500px',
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
                marginBottom: '16px',
                paddingBottom: '12px',
                borderBottom: '1px solid #edf2f7'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '9px',
                    background: '#f0fdf4',
                    color: '#16a34a',
                    display: 'grid',
                    placeItems: 'center'
                  }}
                >
                  <Receipt size={22} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#172033' }}>
                    Ghi nhận thu tiền phạt tại quầy
                  </h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>
                    Biên lai: #{collectingFine.fineCode}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setIsCollectModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmCollection} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Thong tin tom tat khoang phat */}
              <div
                style={{
                  padding: '12px 14px',
                  background: '#f8fafc',
                  borderRadius: '8px',
                  border: '1px solid #e2e8f0',
                  fontSize: '12px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ color: '#64748b' }}>Sinh viên nộp phạt:</span>
                  <strong>{collectingFine.studentName} ({collectingFine.studentId})</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ color: '#64748b' }}>Tài liệu quá hạn:</span>
                  <span style={{ color: '#1e293b', fontWeight: 500 }}>{collectingFine.bookTitle}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ color: '#64748b' }}>Số ngày trễ:</span>
                  <span>{collectingFine.overdueDays} ngày (x 5.000 đ/ngày)</span>
                </div>
                {collectingFine.damageFee > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', color: '#ea580c' }}>
                    <span>Phụ thu hư hại tài liệu:</span>
                    <strong>{Number(collectingFine.damageFee).toLocaleString('vi-VN')} đ</strong>
                  </div>
                )}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    marginTop: '8px',
                    paddingTop: '8px',
                    borderTop: '1px dashed #cbd5e1',
                    fontSize: '14px'
                  }}
                >
                  <span style={{ fontWeight: 700, color: '#172033' }}>Tổng số tiền cần thu:</span>
                  <strong style={{ color: '#dc2626', fontSize: '16px' }}>
                    {Number(collectingFine.totalAmount).toLocaleString('vi-VN')} đ
                  </strong>
                </div>
              </div>

              {/* Phuong thuc thanh toan */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Phương thức thanh toán:
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid',
                      borderColor: paymentMethod === 'CASH' ? '#16a34a' : '#cbd5e1',
                      background: paymentMethod === 'CASH' ? '#f0fdf4' : '#ffffff',
                      cursor: 'pointer',
                      fontSize: '12px',
                      fontWeight: 600
                    }}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="CASH"
                      checked={paymentMethod === 'CASH'}
                      onChange={() => setPaymentMethod('CASH')}
                    />
                    <Banknote size={16} color="#16a34a" /> Tiền mặt tại quầy
                  </label>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid',
                      borderColor: paymentMethod === 'TRANSFER' ? '#2563eb' : '#cbd5e1',
                      background: paymentMethod === 'TRANSFER' ? '#eff6ff' : '#ffffff',
                      cursor: 'pointer',
                      fontSize: '12px',
                      fontWeight: 600
                    }}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="TRANSFER"
                      checked={paymentMethod === 'TRANSFER'}
                      onChange={() => setPaymentMethod('TRANSFER')}
                    />
                    <CreditCard size={16} color="#2563eb" /> Chuyển khoản VietQR
                  </label>
                </div>
              </div>

              {/* Ghi chu / Ma giao dich */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                  Ghi chú thu phí / Mã giao dịch ngân hàng:
                </label>
                <input
                  type="text"
                  className="date-input"
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  value={transactionNote}
                  onChange={(e) => setTransactionNote(e.target.value)}
                />
              </div>

              {/* Nut xac nhan */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={() => setIsCollectModalOpen(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="button button--primary"
                  style={{ background: '#16a34a', borderColor: '#16a34a' }}
                >
                  Xác nhận đã thu phạt
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL XEM CHI TIET BIEN NHAN THU PHAT                                     */}
      {/* ========================================================================= */}
      {selectedReceipt && (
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
              borderRadius: '14px',
              maxWidth: '540px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0, 0, 0, 0.2)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                <CheckCircle2 size={20} color="#16a34a" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ margin: 0, fontSize: '16px', color: '#172033', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                    #{selectedReceipt.fineCode}
                  </h3>
                  <span style={{ fontSize: '11px', color: '#64748b' }}>
                    Thư viện ĐH Giao thông Vận tải TP.HCM (UTH)
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setSelectedReceipt(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ fontSize: '12px', background: '#f8fafc', padding: '16px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ color: '#64748b' }}>Mã biên lai:</span>
                <strong style={{ color: '#0f766e', fontFamily: 'monospace', background: '#f0fdfa', border: '1px solid #99f6e4', padding: '2px 8px', borderRadius: '6px' }}>
                  {selectedReceipt.receiptCode || '—'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ color: '#64748b' }}>Người nộp phạt:</span>
                <strong style={{ color: '#0f172a' }}>{selectedReceipt.studentName}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ color: '#64748b' }}>Mã số sinh viên (MSSV):</span>
                <strong style={{ color: '#0f172a' }}>{selectedReceipt.studentId}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
                <span style={{ color: '#64748b', flexShrink: 0 }}>Tài liệu liên quan:</span>
                <strong style={{ color: '#1e293b', fontFamily: 'monospace', textAlign: 'right' }}>
                  {selectedReceipt.bookCode || selectedReceipt.orderCode || '—'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ color: '#64748b' }}>Phí trễ hạn ({selectedReceipt.overdueDays || 0} ngày):</span>
                <span style={{ color: '#0f172a' }}>{Number(selectedReceipt.lateFee || 0).toLocaleString('vi-VN')} đ</span>
              </div>
              {selectedReceipt.damageFee > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', color: '#ea580c' }}>
                  <span>Phí hư hại tài liệu:</span>
                  <strong>{Number(selectedReceipt.damageFee).toLocaleString('vi-VN')} đ</strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ color: '#64748b' }}>Ngày ghi nhận thu:</span>
                <span style={{ color: '#0f172a' }}>{formatReceiptDateTime(selectedReceipt.paymentDate || selectedReceipt.createdAt)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ color: '#64748b' }}>Phương thức:</span>
                <span style={{ color: '#0f172a', fontWeight: 500 }}>
                  {selectedReceipt.paymentMethod === 'TRANSFER' ? 'Chuyển khoản VietQR' : 'Tiền mặt tại quầy'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '10px', paddingTop: '10px', borderTop: '1px dashed #cbd5e1' }}>
                <span style={{ fontWeight: 700, color: '#172033', fontSize: '13px' }}>Tổng số tiền đã thu:</span>
                <strong style={{ color: '#16a34a', fontSize: '16px' }}>
                  {Number(selectedReceipt.totalAmount).toLocaleString('vi-VN')} đ
                </strong>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="button button--secondary"
                onClick={() => setSelectedReceipt(null)}
              >
                Đóng
              </button>
              <button
                type="button"
                className="button button--primary"
                onClick={() => window.print()}
              >
                <Printer size={14} /> In biên lai
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
