import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, CheckCircle2, Copy, Loader2, RefreshCw } from 'lucide-react'
import paymentApi from '../services/paymentApi'

function formatCurrency(amount) {
  return `${Number(amount || 0).toLocaleString('vi-VN')} đ`
}

/*
  Hien thi ma VietQR Techcombank tu dien so tien + noi dung chuyen khoan,
  tu dong polling trang thai SePay webhook va ho tro nut xac nhan tai quay.
*/
export default function VietQrPaymentBox({
  session,
  currentAmount,
  disabled = false,
  submitting = false,
  onRefreshQr,
  onPaymentAutoConfirmed,
  onManualConfirm
}) {
  const [copiedField, setCopiedField] = useState(null)
  const confirmedRef = useRef(false)
  const autoConfirmRef = useRef(onPaymentAutoConfirmed)
  autoConfirmRef.current = onPaymentAutoConfirmed

  const amountChanged =
    session && Number(currentAmount || 0) !== Number(session.amount || 0)

  useEffect(() => {
    confirmedRef.current = false
  }, [session?.sessionId])

  useEffect(() => {
    if (!session?.ticketId || amountChanged) return undefined

    let cancelled = false
    const timer = setInterval(async () => {
      if (cancelled || confirmedRef.current) return
      try {
        const res = await paymentApi.getReturnTicketPaymentStatus(session.ticketId)
        if (!cancelled && res?.status === 'PAID' && !confirmedRef.current) {
          confirmedRef.current = true
          autoConfirmRef.current?.(res)
        }
      } catch {
        /* Bo qua loi polling tam thoi */
      }
    }, 2500)

    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [session?.ticketId, session?.sessionId, amountChanged])

  if (!session) return null

  function handleCopy(field, text) {
    if (!navigator?.clipboard) return
    navigator.clipboard.writeText(String(text || ''))
    setCopiedField(field)
    setTimeout(() => setCopiedField(null), 1800)
  }

  return (
    <div
      style={{
        marginTop: '12px',
        padding: '14px',
        background: '#ffffff',
        borderRadius: '10px',
        border: '1px solid #bfdbfe',
        display: 'grid',
        gridTemplateColumns: '175px minmax(0, 1fr)',
        gap: '16px',
        alignItems: 'center'
      }}
    >
      <div
        style={{
          padding: '8px',
          background: '#f8fafc',
          borderRadius: '10px',
          border: '1px solid #e2e8f0',
          textAlign: 'center'
        }}
      >
        <img
          src={session.qrUrl}
          alt={`QR thanh toán ${session.ticketCode}`}
          style={{
            width: '100%',
            height: 'auto',
            display: 'block',
            borderRadius: '6px'
          }}
        />
        <div style={{ marginTop: '6px', fontSize: '10px', color: '#475569', fontWeight: 600 }}>
          Quét bằng app Ngân hàng
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <strong style={{ fontSize: '13px', color: '#1e3a8a' }}>
            Chuyển khoản {session.bankName || 'MB Bank'} (VietQR)
          </strong>
          {!amountChanged && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '3px 8px',
                borderRadius: '999px',
                background: '#eff6ff',
                color: '#1d4ed8',
                fontSize: '10.5px',
                fontWeight: 600
              }}
            >
              <Loader2 size={12} /> Chờ biến động số dư...
            </span>
          )}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '110px 1fr',
            gap: '6px 10px',
            background: '#f8fafc',
            padding: '10px 12px',
            borderRadius: '8px',
            border: '1px solid #e2e8f0'
          }}
        >
          <span style={{ color: '#64748b' }}>Ngân hàng:</span>
          <strong style={{ color: '#0f172a' }}>{session.bankName || 'MB Bank'}</strong>

          <span style={{ color: '#64748b' }}>Số tài khoản:</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <strong style={{ color: '#0f172a', fontFamily: 'monospace', fontSize: '12.5px' }}>
              {session.accountNo}
            </strong>
            <button
              type="button"
              onClick={() => handleCopy('accountNo', session.accountNo)}
              style={{
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                borderRadius: '4px',
                padding: '1px 6px',
                fontSize: '10px',
                color: '#475569',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px'
              }}
            >
              {copiedField === 'accountNo' ? <Check size={10} color="#16a34a" /> : <Copy size={10} />}
              {copiedField === 'accountNo' ? 'Đã chép' : 'Chép'}
            </button>
          </div>

          <span style={{ color: '#64748b' }}>Chủ tài khoản:</span>
          <strong style={{ color: '#0f172a' }}>{session.accountName}</strong>

          <span style={{ color: '#64748b' }}>Số tiền:</span>
          <strong style={{ color: '#dc2626', fontSize: '13px' }}>{formatCurrency(session.amount)}</strong>

          <span style={{ color: '#64748b' }}>Nội dung CK:</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <strong style={{ color: '#1d4ed8', fontFamily: 'monospace' }}>
              {session.transferContent}
            </strong>
            <button
              type="button"
              onClick={() => handleCopy('content', session.transferContent)}
              style={{
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                borderRadius: '4px',
                padding: '1px 6px',
                fontSize: '10px',
                color: '#475569',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px'
              }}
            >
              {copiedField === 'content' ? <Check size={10} color="#16a34a" /> : <Copy size={10} />}
              {copiedField === 'content' ? 'Đã chép' : 'Chép'}
            </button>
          </div>
        </div>

        {amountChanged ? (
          <div
            style={{
              padding: '8px 10px',
              borderRadius: '6px',
              background: '#fef3c7',
              border: '1px solid #fcd34d',
              color: '#92400e',
              fontSize: '11.5px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              flexWrap: 'wrap'
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <AlertTriangle size={14} /> Tổng tiền phạt đã thay đổi ({formatCurrency(currentAmount)}). Vui lòng tạo lại mã QR.
            </span>
            {onRefreshQr && (
              <button
                type="button"
                className="button button--primary"
                style={{ padding: '4px 10px', fontSize: '11px' }}
                disabled={submitting || disabled}
                onClick={onRefreshQr}
              >
                <RefreshCw size={12} /> Cập nhật mã QR
              </button>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '11px', color: '#64748b' }}>
              Hệ thống tự xác nhận khi SePay báo tiền vào hoặc bấm xác nhận thủ công khi kiểm tra điện thoại:
            </span>
            {onManualConfirm && (
              <button
                type="button"
                className="button button--primary"
                style={{ background: '#16a34a', borderColor: '#16a34a', whiteSpace: 'nowrap' }}
                disabled={disabled || submitting}
                onClick={onManualConfirm}
              >
                <CheckCircle2 size={14} />
                {submitting
                  ? 'Đang xử lý...'
                  : session?.actionType === 'RENEW'
                  ? 'Đã nhận chuyển khoản & Gia hạn (+45d)'
                  : 'Đã nhận chuyển khoản & Hoàn tất trả'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
