import { useState, useId } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Banknote,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  FileCheck2,
  HelpCircle,
  MapPin,
  Printer,
  QrCode,
  Receipt,
  RotateCcw,
  ShieldAlert,
  User,
  X
} from 'lucide-react'
import scanApi from '../../services/scanApi'
import paymentApi from '../../services/paymentApi'
import VietQrPaymentBox from '../VietQrPaymentBox'
import ReturnConditionMultiSelect from '../ReturnConditionMultiSelect'
import {
  calculateSetDiffDamageFee,
  getBookConditionMeta,
  getHighestSeverityCondition,
  normalizeBorrowConditions,
  normalizeReturnConditions
} from '../../utils/bookCondition'

const CAMPUS_LABELS = {
  CS1: 'Cơ sở 1 (Bình Thạnh)',
  CS2: 'Cơ sở 2 (Thủ Đức)',
  CS3: 'Cơ sở 3 (Quận 12)'
}

/*
  Component ReturnVerificationView
  Bang doi soat danh sach sach khi quet ma QR phieu hen tra sach tai quay thu vien.
  Ho tro thu thu kiem tra tinh trang sach, tinh toan tien phat qua han (5.000d/ngay)
  va xac nhan hoan tat nhan tra de tu dong cap nhat lai so luong ton kho.
*/
function getAccountFineItemKey(item, idx = 0) {
  if (item?.fineId != null) return `fine:${item.fineId}`
  if (item?.borrowDetailId != null) return `bd:${item.borrowDetailId}`
  return `idx:${idx}`
}

export default function ReturnVerificationView({ verificationData, stationCampus = 'CS1', onComplete, onCancel }) {
  const [data, setData] = useState(() => {
    if (!verificationData) return null
    const normalizedItems = (verificationData.items || []).map((item) => {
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
      const overdueFine = Number(item.overdueFine || 0)
      return {
        ...item,
        borrowCondition: borrowCond,
        borrowConditions: borrowConds,
        borrowConditionNote: item.borrowConditionNote || '',
        condition: initialReturnCond,
        conditions: initialReturnConds,
        overdueFine,
        damageFee: resolvedDamage,
        totalSurcharge: overdueFine + resolvedDamage,
        inspectorNote: item.note || ''
      }
    })
    const totalOverdueFine = normalizedItems.reduce((sum, item) => sum + Number(item.overdueFine || 0), 0)
    const totalDamageFee = normalizedItems.reduce((sum, item) => sum + Number(item.damageFee || 0), 0)
    const totalFineAmount = totalOverdueFine + totalDamageFee

    return {
      ...verificationData,
      items: normalizedItems,
      totalOverdueFine,
      totalDamageFee,
      totalFineAmount
    }
  })

  const [paymentMethod, setPaymentMethod] = useState('CASH') /* CASH, TRANSFER */
  const [librarianSummaryNote, setLibrarianSummaryNote] = useState('Đã đối soát sách vật lý tại quầy')
  const [submitting, setSubmitting] = useState(false)
  const [successResult, setSuccessResult] = useState(null)
  const [errorMessage, setErrorMessage] = useState(null)
  const [qrPaymentSession, setQrPaymentSession] = useState(null)
  const [qrLoading, setQrLoading] = useState(false)
  const [selectedAccountFineKeys, setSelectedAccountFineKeys] = useState([])
  const noteInputId = useId()

  if (!data) {
    return (
      <div className="card" style={{ padding: '30px', textAlign: 'center' }}>
        <AlertCircle size={36} color="#f59e0b" style={{ margin: '0 auto 12px' }} />
        <h3>Chưa có dữ liệu đối soát</h3>
        <p style={{ color: '#667085', fontSize: '13px' }}>
          Vui lòng quét mã QR phiếu trả sách hoặc nhập mã phiếu để tiến hành kiểm tra.
        </p>
        {onCancel && (
          <button className="button button--secondary" onClick={onCancel} style={{ marginTop: '16px' }}>
            <ArrowLeft size={14} /> Quay lại
          </button>
        )}
      </div>
    )
  }

  function matchesItemKey(item, targetKey) {
    if (targetKey === undefined || targetKey === null) return false
    const itemKey = item.detailId ?? item.borrowDetailId
    return itemKey === targetKey
  }

  /* Thay doi danh sach tinh trang thuc te cua mot cuon sach */
  function handleConditionsChange(detailId, nextConditions) {
    setQrPaymentSession(null)
    setData((prev) => {
      const newItems = prev.items.map((item) => {
        if (matchesItemKey(item, detailId)) {
          const borrowScope = item.borrowConditions || item.borrowCondition
          const normalized = normalizeReturnConditions(borrowScope, nextConditions)
          const highest = getHighestSeverityCondition(normalized)
          const nextDamage = calculateSetDiffDamageFee(borrowScope, normalized)
          return {
            ...item,
            conditions: normalized,
            condition: highest,
            damageFee: nextDamage,
            totalSurcharge: Number(item.overdueFine || 0) + nextDamage
          }
        }
        return item
      })
      return recalculateTotals(prev, newItems)
    })
  }

  /* Thay doi tong phu thu (mac dinh = tre han + hu hai) do thu thu nhap thu cong */
  function handleDamageFeeChange(detailId, newSurcharge) {
    setQrPaymentSession(null)
    setData((prev) => {
      const newItems = prev.items.map((item) => {
        if (matchesItemKey(item, detailId)) {
          const overdueFine = Number(item.overdueFine || 0)
          const parsedTotal = Math.max(overdueFine, parseInt(newSurcharge, 10) || 0)
          return {
            ...item,
            totalSurcharge: parsedTotal,
            damageFee: Math.max(0, parsedTotal - overdueFine)
          }
        }
        return item
      })
      return recalculateTotals(prev, newItems)
    })
  }

  /* Cap nhat ghi chu tung cuon sach */
  function handleItemNoteChange(detailId, note) {
    setData((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (matchesItemKey(item, detailId)) {
          return { ...item, inspectorNote: note }
        }
        return item
      })
    }))
  }

  /* Tinh toan lai tong hop tien phat va phi hu hai */
  function recalculateTotals(prev, items) {
    const totalOverdueFine = items.reduce((sum, item) => sum + (item.overdueFine || 0), 0)
    const totalDamageFee = items.reduce((sum, item) => sum + (item.damageFee || 0), 0)
    const totalFineAmount = totalOverdueFine + totalDamageFee

    return {
      ...prev,
      items,
      totalOverdueFine,
      totalDamageFee,
      totalFineAmount
    }
  }

  const accountFineItems = Array.isArray(data.accountFineItems) ? data.accountFineItems : []
  const selectedAccountFineItems = accountFineItems.filter((fi, idx) =>
    selectedAccountFineKeys.includes(getAccountFineItemKey(fi, idx))
  )
  const selectedAccountFineAmount = selectedAccountFineItems.reduce(
    (sum, fi) => sum + Number(fi.amount || 0),
    0
  )
  const effectiveTotalFineAmount =
    Number(data.totalOverdueFine || 0) + Number(data.totalDamageFee || 0) + selectedAccountFineAmount

  function toggleAccountFineSelection(itemKey) {
    setQrPaymentSession(null)
    setSelectedAccountFineKeys((prev) =>
      prev.includes(itemKey) ? prev.filter((k) => k !== itemKey) : [...prev, itemKey]
    )
  }

  function handleToggleAllAccountFines() {
    if (accountFineItems.length === 0) return
    setQrPaymentSession(null)
    const allKeys = accountFineItems.map((fi, idx) => getAccountFineItemKey(fi, idx))
    const allSelected = allKeys.every((k) => selectedAccountFineKeys.includes(k))
    setSelectedAccountFineKeys(allSelected ? [] : allKeys)
  }

  const requiredReturnCampus =
    data.returnCampus || data.items?.[0]?.pickupCampus || 'CS1'
  const isWrongCampus = Boolean(
    stationCampus && requiredReturnCampus && stationCampus !== requiredReturnCampus
  )

  async function handleGenerateQrPayment() {
    if (isWrongCampus) {
      setErrorMessage(
        `Sai cơ sở trả sách! Phiếu ${data.ticketCode} bắt buộc phải trả về ${CAMPUS_LABELS[requiredReturnCampus] || requiredReturnCampus}.`
      )
      return
    }
    setQrLoading(true)
    setErrorMessage(null)
    try {
      const settledFineIds = selectedAccountFineItems
        .map((fi) => fi.fineId)
        .filter((id) => id != null)
      const settledBorrowDetailIds = selectedAccountFineItems
        .filter((fi) => fi.sourceType === 'OVERDUE_BORROW_DETAIL' && fi.borrowDetailId != null)
        .map((fi) => fi.borrowDetailId)

      const payload = {
        librarianNote: librarianSummaryNote,
        stationCampus,
        includeAccountFines: selectedAccountFineItems.length > 0,
        settledFineIds,
        settledBorrowDetailIds,
        items: data.items.map((it) => ({
          borrowDetailId: it.borrowDetailId,
          bookCondition: it.condition,
          bookConditions: normalizeReturnConditions(
            it.borrowConditions || it.borrowCondition,
            it.conditions || [it.condition]
          ),
          damageFee: it.damageFee,
          note: it.inspectorNote
        }))
      }
      const session = await paymentApi.createReturnTicketQr(data.ticketId || 1, payload)
      setQrPaymentSession(session)
    } catch (err) {
      setErrorMessage(err.message || 'Không thể tạo mã QR thanh toán.')
    } finally {
      setQrLoading(false)
    }
  }

  function handlePaymentAutoConfirmed(statusRes) {
    setQrPaymentSession(null)
    setSuccessResult(statusRes)
    if (onComplete) {
      onComplete(statusRes)
    }
  }

  /* Xac nhan hoan tat nhan tra sach tai quay */
  async function handleConfirmReturn(overrideMethod = null) {
    if (isWrongCampus) {
      setErrorMessage(
        `Sai cơ sở trả sách! Phiếu ${data.ticketCode} bắt buộc phải trả về ${CAMPUS_LABELS[requiredReturnCampus] || requiredReturnCampus}.`
      )
      return
    }
    const effectiveMethod = overrideMethod || paymentMethod
    setSubmitting(true)
    setErrorMessage(null)
    try {
      const settledFineIds = selectedAccountFineItems
        .map((fi) => fi.fineId)
        .filter((id) => id != null)
      const settledBorrowDetailIds = selectedAccountFineItems
        .filter((fi) => fi.sourceType === 'OVERDUE_BORROW_DETAIL' && fi.borrowDetailId != null)
        .map((fi) => fi.borrowDetailId)

      const payload = {
        librarianNote: librarianSummaryNote,
        paymentMethod: effectiveTotalFineAmount > 0 ? effectiveMethod : null,
        stationCampus,
        includeAccountFines: selectedAccountFineItems.length > 0,
        settledFineIds,
        settledBorrowDetailIds,
        items: data.items.map((it) => ({
          borrowDetailId: it.borrowDetailId,
          bookCondition: it.condition,
          bookConditions: normalizeReturnConditions(
            it.borrowConditions || it.borrowCondition,
            it.conditions || [it.condition]
          ),
          damageFee: it.damageFee,
          note: it.inspectorNote
        }))
      }

      const res = await scanApi.completeReturn(data.ticketId || 1, payload)
      setQrPaymentSession(null)
      setSuccessResult(res)
      if (onComplete) {
        onComplete(res)
      }
    } catch (err) {
      setErrorMessage(err.message || 'Lỗi khi hoàn tất trả sách. Vui lòng thử lại.')
    } finally {
      setSubmitting(false)
    }
  }

  /* Hien thi ket qua sau khi hoan tat thanh cong */
  if (successResult) {
    return (
      <div className="card" style={{ padding: '32px', textAlign: 'center' }}>
        <div
          style={{
            width: '56px',
            height: '56px',
            borderRadius: '50%',
            background: '#ecfdf3',
            color: '#15803d',
            display: 'grid',
            placeItems: 'center',
            margin: '0 auto 16px'
          }}
        >
          <CheckCircle2 size={32} />
        </div>
        <h2 style={{ fontSize: '18px', color: '#172033', margin: '0 0 8px' }}>
          Hoàn tất trả sách thành công!
        </h2>
        <p style={{ color: '#667085', fontSize: '13px', margin: '0 0 20px' }}>
          Đã nhận lại đủ {data.items?.length || 0} cuốn sách từ sinh viên {data.student?.fullName}.
          Số lượng tồn khả dụng trong kho đã được cập nhật tự động.
        </p>

        {data.totalFineAmount > 0 && (
          <div
            style={{
              display: 'inline-block',
              padding: '12px 20px',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              marginBottom: '24px',
              textAlign: 'left'
            }}
          >
            <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '4px' }}>
              Biên nhận thanh toán tiền phạt:
            </div>
            <strong style={{ fontSize: '16px', color: '#dc2626' }}>
              {data.totalFineAmount?.toLocaleString('vi-VN')} VNĐ
            </strong>
            <span style={{ fontSize: '12px', color: '#64748b', marginLeft: '10px' }}>
              ({paymentMethod === 'TRANSFER' ? 'Chuyển khoản VietQR' : 'Tiền mặt tại quầy'})
            </span>
          </div>
        )}

        <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
          <button className="button button--secondary" onClick={() => window.print()}>
            <Printer size={14} /> In biên lai
          </button>
          {onCancel && (
            <button className="button button--primary" onClick={onCancel}>
              <Check size={14} /> Tiếp tục quét mã mới
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="return-verification" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Thanh header tieu de va ma phieu */}
      <div
        className="card"
        style={{
          padding: '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          background: 'linear-gradient(135deg, #f8fafc 0%, #eff6ff 100%)',
          borderColor: '#bfdbfe'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span
            style={{
              width: '42px',
              height: '42px',
              borderRadius: '10px',
              background: '#2563eb',
              color: 'white',
              display: 'grid',
              placeItems: 'center'
            }}
          >
            <FileCheck2 size={22} />
          </span>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: '16px', color: '#1e293b' }}>
                Đối soát Phiếu hẹn trả sách
              </h2>
              <strong
                style={{
                  padding: '2px 8px',
                  background: '#dbeafe',
                  color: '#1d4ed8',
                  borderRadius: '6px',
                  fontSize: '12px'
                }}
              >
                {data.ticketCode}
              </strong>
              <span
                style={{
                  padding: '2px 8px',
                  background: isWrongCampus ? '#fee2e2' : '#dcfce7',
                  color: isWrongCampus ? '#b91c1c' : '#15803d',
                  border: `1px solid ${isWrongCampus ? '#fca5a5' : '#86efac'}`,
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontWeight: 700
                }}
              >
                Bắt buộc trả tại: {CAMPUS_LABELS[requiredReturnCampus] || requiredReturnCampus}
              </span>
            </div>
            <p style={{ margin: '3px 0 0', fontSize: '12px', color: '#64748b' }}>
              Quét mã QR tại quầy lúc {new Date().toLocaleTimeString('vi-VN')} - Ngày hẹn trả:{' '}
              <strong>{data.scheduledReturnDate}</strong>
            </p>
          </div>
        </div>

        {onCancel && (
          <button className="button button--secondary" onClick={onCancel}>
            <X size={14} /> Đóng bảng
          </button>
        )}
      </div>

      {isWrongCampus && (
        <div
          role="alert"
          style={{
            padding: '14px 18px',
            borderRadius: '10px',
            background: '#fef2f2',
            border: '1px solid #f87171',
            color: '#991b1b',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px'
          }}
        >
          <ShieldAlert size={20} color="#dc2626" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <strong style={{ display: 'block', marginBottom: '2px' }}>
              SAI CƠ SỞ TRẢ SÁCH — KHÔNG THỂ TIẾP NHẬN TẠI QUẦY NÀY!
            </strong>
            <span>
              Phiếu trả này gồm các cuốn sách mượn tại{' '}
              <strong>{CAMPUS_LABELS[requiredReturnCampus] || requiredReturnCampus}</strong> nên bắt buộc phải trả về đúng{' '}
              <strong>{CAMPUS_LABELS[requiredReturnCampus] || requiredReturnCampus}</strong>. Quầy hiện tại đang chọn là{' '}
              <strong>{CAMPUS_LABELS[stationCampus] || stationCampus}</strong>.
            </span>
          </div>
        </div>
      )}

      {/* Thong tin sinh vien muon tra sach */}
      <div
        className="card"
        style={{
          padding: '16px 20px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '14px',
          alignItems: 'center'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <User size={18} color="#2563eb" />
          <div>
            <div style={{ fontSize: '11px', color: '#64748b' }}>Sinh viên</div>
            <strong style={{ fontSize: '13px', color: '#0f172a' }}>
              {data.student?.fullName || 'N/A'}
            </strong>
          </div>
        </div>

        <div>
          <div style={{ fontSize: '11px', color: '#64748b' }}>Mã số sinh viên (MSSV)</div>
          <strong style={{ fontSize: '13px', color: '#0f172a' }}>
            {data.student?.username || 'N/A'}
          </strong>
        </div>

        <div>
          <div style={{ fontSize: '11px', color: '#64748b' }}>Số điện thoại</div>
          <span style={{ fontSize: '13px', color: '#334155' }}>
            {data.student?.phone || 'Chưa cập nhật'}
          </span>
        </div>

        <div>
          <div style={{ fontSize: '11px', color: '#64748b' }}>Công nợ phạt tài khoản</div>
          {(data.accountFineAmount ?? data.unpaidPreviousFines ?? 0) > 0 ? (
            <span
              style={{
                color: '#dc2626',
                fontWeight: 600,
                fontSize: '12px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <AlertTriangle size={13} /> Thu gộp {Number(data.accountFineAmount ?? data.unpaidPreviousFines ?? 0).toLocaleString('vi-VN')} đ
            </span>
          ) : (
            <span style={{ color: '#16a34a', fontWeight: 600, fontSize: '12px' }}>
              ✓ Không có nợ phạt cũ
            </span>
          )}
        </div>
      </div>

      {/* Bang doi soat tung cuon sach */}
      <div className="card" style={{ padding: '0', overflow: 'hidden' }}>
        <header
          style={{
            padding: '14px 20px',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BookOpen size={16} color="#2563eb" />
            <h3 style={{ margin: 0, fontSize: '13px', color: '#1e293b' }}>
              Danh sách sách cần kiểm tra ({data.items?.length || 0} cuốn)
            </h3>
          </div>
          <span style={{ fontSize: '11px', color: '#64748b' }}>
            * Phí quá hạn áp dụng 5.000 VNĐ / ngày / cuốn
          </span>
        </header>

        <div style={{ overflowX: 'auto' }}>
          <table className="table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '10px 16px' }}>Đầu sách & Vị trí</th>
                <th style={{ padding: '10px 16px' }}>Hạn trả gốc</th>
                <th style={{ padding: '10px 16px' }}>Quá hạn</th>
                <th style={{ padding: '10px 16px' }}>Lúc mượn</th>
                <th style={{ padding: '10px 16px' }}>Tình trạng vật lý tại quầy</th>
                <th style={{ padding: '10px 16px', textAlign: 'right' }}>Phí hư hại (đ)</th>
                <th style={{ padding: '10px 16px' }}>Ghi chú kiểm tra</th>
              </tr>
            </thead>
            <tbody>
              {(data.items || []).map((item, idx) => (
                <tr
                  key={item.detailId || idx}
                  style={{
                    borderBottom: '1px solid #f1f5f9',
                    background: item.overdueDays > 0 ? '#fffbeb' : 'white'
                  }}
                >
                  <td style={{ padding: '12px 16px' }}>
                    <strong style={{ display: 'block', color: '#0f172a', marginBottom: '2px' }}>
                      {item.title}
                    </strong>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '11px', color: '#64748b', flexWrap: 'wrap' }}>
                      <span>{item.author}</span>
                      {item.shelfLocation && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                          <MapPin size={11} /> {item.shelfLocation}
                        </span>
                      )}
                      <span
                        style={{
                          padding: '1px 6px',
                          borderRadius: '4px',
                          background: '#f0fdfa',
                          color: '#0f766e',
                          border: '1px solid #99f6e4',
                          fontWeight: 700
                        }}
                      >
                        Mượn tại {item.pickupCampus || requiredReturnCampus}
                      </span>
                    </div>
                  </td>

                  <td style={{ padding: '12px 16px', color: '#334155' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Calendar size={13} color="#64748b" />
                      <span>{item.dueDate || 'Theo phiếu'}</span>
                    </div>
                  </td>

                  <td style={{ padding: '12px 16px' }}>
                    {item.overdueDays > 0 ? (
                      <div>
                        <span
                          style={{
                            color: '#b45309',
                            background: '#fef3c7',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            fontSize: '11px',
                            fontWeight: 600
                          }}
                        >
                          +{item.overdueDays} ngày
                        </span>
                        <div style={{ color: '#dc2626', fontSize: '11px', marginTop: '2px', fontWeight: 600 }}>
                          +{item.overdueFine?.toLocaleString('vi-VN')} đ
                        </div>
                      </div>
                    ) : (
                      <span style={{ color: '#16a34a', fontSize: '11px', fontWeight: 600 }}>
                        Đúng hạn
                      </span>
                    )}
                  </td>

                  <td style={{ padding: (item.overdueFine || 0) > 0 ? '12px 16px 30px' : '12px 16px', verticalAlign: 'middle' }}>
                    {(() => {
                      const borrowList = normalizeBorrowConditions(
                        item.borrowConditions || item.borrowCondition
                      )
                      return (
                        <div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                            {borrowList.map((bCode, bIdx) => {
                              const borrowMeta = getBookConditionMeta(bCode)
                              return (
                                <span
                                  key={bIdx}
                                  style={{
                                    display: 'inline-block',
                                    padding: '2px 7px',
                                    borderRadius: '4px',
                                    fontSize: '10.5px',
                                    fontWeight: 600,
                                    background: borrowMeta.bg,
                                    color: borrowMeta.color,
                                    border: `1px solid ${borrowMeta.border}`,
                                    whiteSpace: 'nowrap'
                                  }}
                                >
                                  {borrowMeta.label}
                                </span>
                              )
                            })}
                          </div>
                          {item.borrowConditionNote && (
                            <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '3px' }}>
                              {item.borrowConditionNote}
                            </div>
                          )}
                        </div>
                      )
                    })()}
                  </td>

                  <td style={{ padding: (item.overdueFine || 0) > 0 ? '12px 16px 30px' : '12px 16px', verticalAlign: 'middle' }}>
                    <ReturnConditionMultiSelect
                      mode="return"
                      borrowCondition={item.borrowCondition}
                      borrowConditions={item.borrowConditions}
                      selectedConditions={item.conditions}
                      width="210px"
                      onChange={(nextConds) =>
                        handleConditionsChange(item.detailId || item.borrowDetailId, nextConds)
                      }
                    />
                  </td>

                  <td style={{ padding: (item.overdueFine || 0) > 0 ? '12px 16px 30px' : '12px 16px', verticalAlign: 'middle', textAlign: 'right' }}>
                    <div style={{ position: 'relative', display: 'inline-block' }}>
                      <input
                        type="number"
                        className="date-input"
                        style={{ padding: '6px 8px', fontSize: '11px', width: '100px', textAlign: 'right', boxSizing: 'border-box' }}
                        min={item.overdueFine || 0}
                        step="5000"
                        value={item.totalSurcharge ?? item.damageFee ?? 0}
                        onChange={(e) => handleDamageFeeChange(item.detailId || item.borrowDetailId, e.target.value)}
                      />
                      {(item.overdueFine || 0) > 0 && (
                        <div
                          style={{
                            position: 'absolute',
                            top: 'calc(100% + 3px)',
                            right: 0,
                            fontSize: '10px',
                            lineHeight: 1.35,
                            color: '#9a3412',
                            fontWeight: 600,
                            whiteSpace: 'nowrap',
                            textAlign: 'right'
                          }}
                        >
                          <div>Trễ {(item.overdueFine || 0).toLocaleString('vi-VN')} đ</div>
                          {Number(item.damageFee || 0) > 0 && (
                            <div>Hư hại {Number(item.damageFee).toLocaleString('vi-VN')} đ</div>
                          )}
                        </div>
                      )}
                    </div>
                  </td>

                  <td style={{ padding: (item.overdueFine || 0) > 0 ? '12px 16px 30px' : '12px 16px', verticalAlign: 'middle' }}>
                    <input
                      type="text"
                      className="date-input"
                      style={{ padding: '6px 8px', fontSize: '11px', width: '150px', boxSizing: 'border-box' }}
                      placeholder="Ghi chú thêm..."
                      value={item.inspectorNote}
                      onChange={(e) => handleItemNoteChange(item.detailId || item.borrowDetailId, e.target.value)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tong ket tai chinh va hanh dong xac nhan */}
      <div
        className="card"
        style={{
          padding: '20px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '20px',
          alignItems: 'start'
        }}
      >
        {/* Phan tong ket tien phat */}
        <div>
          <h4 style={{ margin: '0 0 12px', fontSize: '13px', color: '#1e293b' }}>
            Tổng hợp tiền phạt & bồi hoàn
          </h4>

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#475467', marginBottom: '6px' }}>
            <span>Phí quá hạn phiếu này ({data.totalOverdueDays || 0} ngày):</span>
            <strong>{(data.totalOverdueFine || 0).toLocaleString('vi-VN')} đ</strong>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#475467', marginBottom: '6px' }}>
            <span>Phí sách hư hại / mất:</span>
            <strong>{(data.totalDamageFee || 0).toLocaleString('vi-VN')} đ</strong>
          </div>

          {(Number(data.accountFineAmount ?? data.unpaidPreviousFines ?? 0) > 0 || accountFineItems.length > 0) && (
            <div style={{ marginBottom: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#c2410c', marginBottom: '4px' }}>
                <span>Nợ phạt tài khoản đã chọn thu gộp:</span>
                <strong>{selectedAccountFineAmount.toLocaleString('vi-VN')} đ</strong>
              </div>
              {accountFineItems.length > 0 && (
                <div style={{ padding: '6px 8px', borderRadius: '6px', background: '#fff7ed', border: '1px solid #fed7aa', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                    <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#9a3412' }}>
                      Sách quá hạn / nợ phạt còn lại (tích chọn để thu gộp):
                    </span>
                    <button
                      type="button"
                      onClick={handleToggleAllAccountFines}
                      style={{
                        border: '1px solid #fdba74',
                        background: '#ffffff',
                        color: '#c2410c',
                        fontSize: '10px',
                        fontWeight: 700,
                        borderRadius: '4px',
                        padding: '1px 6px',
                        cursor: 'pointer'
                      }}
                    >
                      {selectedAccountFineKeys.length === accountFineItems.length ? 'Bỏ chọn' : 'Chọn tất cả'}
                    </button>
                  </div>
                  {accountFineItems.map((fineItem, idx) => {
                    const itemKey = getAccountFineItemKey(fineItem, idx)
                    const isChecked = selectedAccountFineKeys.includes(itemKey)
                    return (
                      <label
                        key={itemKey}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          fontSize: '11px',
                          color: '#9a3412',
                          padding: '4px 6px',
                          borderRadius: '4px',
                          background: isChecked ? '#ffedd5' : '#ffffff',
                          border: isChecked ? '1px solid #fb923c' : '1px solid #fed7aa',
                          cursor: 'pointer'
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleAccountFineSelection(itemKey)}
                            style={{ cursor: 'pointer', flexShrink: 0 }}
                          />
                          <span>{fineItem.label || fineItem.bookTitle || fineItem.note}</span>
                        </span>
                        <strong style={{ flexShrink: 0 }}>{Number(fineItem.amount || 0).toLocaleString('vi-VN')} đ</strong>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          <div
            style={{
              paddingTop: '8px',
              borderTop: '1px dashed #cbd5e1',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}
          >
            <strong style={{ fontSize: '14px', color: '#0f172a' }}>Tổng tiền phải nộp (thu 1 lần):</strong>
            <strong style={{ fontSize: '18px', color: effectiveTotalFineAmount > 0 ? '#dc2626' : '#16a34a' }}>
              {effectiveTotalFineAmount.toLocaleString('vi-VN')} VNĐ
            </strong>
          </div>

          {effectiveTotalFineAmount > 0 && (
            <div style={{ marginTop: '12px' }}>
              <div style={{ fontSize: '11px', color: '#64748b', marginBottom: '6px' }}>
                Phương thức thu tiền phạt:
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className={`button ${paymentMethod === 'CASH' ? 'button--primary' : 'button--secondary'}`}
                  style={{ flex: 1, fontSize: '11px', padding: '7px 10px' }}
                  onClick={() => {
                    setPaymentMethod('CASH')
                    setQrPaymentSession(null)
                  }}
                >
                  <Banknote size={14} /> Tiền mặt
                </button>
                <button
                  type="button"
                  className={`button ${paymentMethod === 'TRANSFER' ? 'button--primary' : 'button--secondary'}`}
                  style={{ flex: 1, fontSize: '11px', padding: '7px 10px' }}
                  onClick={() => setPaymentMethod('TRANSFER')}
                >
                  <CreditCard size={14} /> Chuyển khoản VietQR
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Phan ghi chu va nut xac nhan */}
        <div>
          <label htmlFor={noteInputId} style={{ display: 'block', margin: '0 0 6px', fontSize: '12px', color: '#1e293b', fontWeight: 600 }}>
            Ghi chú tổng kết của thủ thư:
          </label>
          <input
            id={noteInputId}
            type="text"
            className="date-input"
            style={{ width: '100%', marginBottom: '14px', boxSizing: 'border-box' }}
            value={librarianSummaryNote}
            onChange={(e) => setLibrarianSummaryNote(e.target.value)}
          />

          {errorMessage && (
            <div
              style={{
                padding: '8px 12px',
                background: '#fef2f2',
                color: '#dc2626',
                borderRadius: '6px',
                fontSize: '11px',
                marginBottom: '12px'
              }}
            >
              {errorMessage}
            </div>
          )}

          <div style={{ display: 'flex', gap: '10px' }}>
            {onCancel && (
              <button
                type="button"
                className="button button--secondary"
                style={{ flex: 1 }}
                onClick={onCancel}
                disabled={submitting}
              >
                Hủy bỏ
              </button>
            )}
            {effectiveTotalFineAmount > 0 && paymentMethod === 'TRANSFER' ? (
              !qrPaymentSession && (
                <button
                  type="button"
                  className="button button--primary"
                  style={{ flex: 2 }}
                  onClick={handleGenerateQrPayment}
                  disabled={qrLoading || isWrongCampus}
                >
                  <QrCode size={14} />
                  {qrLoading
                    ? 'Đang tạo mã QR...'
                    : isWrongCampus
                    ? `Sai cơ sở (Bắt buộc trả tại ${requiredReturnCampus})`
                    : 'Tạo mã QR Techcombank'}
                </button>
              )
            ) : (
              <button
                type="button"
                className="button button--primary"
                style={{
                  flex: 2,
                  background: isWrongCampus ? '#94a3b8' : '#16a34a',
                  borderColor: isWrongCampus ? '#94a3b8' : '#16a34a',
                  cursor: isWrongCampus ? 'not-allowed' : 'pointer'
                }}
                onClick={() => handleConfirmReturn()}
                disabled={submitting || isWrongCampus}
              >
                <Check size={14} />
                {submitting
                  ? 'Đang hoàn tất...'
                  : isWrongCampus
                  ? `Sai cơ sở (Bắt buộc trả tại ${requiredReturnCampus})`
                  : 'Xác nhận hoàn tất trả sách & Nhập kho'}
              </button>
            )}
          </div>
        </div>
      </div>

      {effectiveTotalFineAmount > 0 && paymentMethod === 'TRANSFER' && qrPaymentSession && (
        <VietQrPaymentBox
          session={qrPaymentSession}
          currentAmount={effectiveTotalFineAmount}
          disabled={isWrongCampus}
          submitting={submitting || qrLoading}
          onRefreshQr={handleGenerateQrPayment}
          onPaymentAutoConfirmed={handlePaymentAutoConfirmed}
          onManualConfirm={() => handleConfirmReturn('TRANSFER')}
        />
      )}
    </div>
  )
}
