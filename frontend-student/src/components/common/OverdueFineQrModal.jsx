import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import paymentApi from '../../services/paymentApi';
import { emitAppEvent, APP_EVENTS } from '../../utils/appEvents';

function formatCurrency(amount) {
  return `${Number(amount || 0).toLocaleString('vi-VN')} đ`;
}

function formatDateTimeVi(value) {
  if (!value) return '';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value).replace('T', ' ').slice(0, 16);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

/**
 * OverdueFineQrModal - Modal hiển thị mã VietQR Techcombank để sinh viên chủ động đóng phạt sách quá hạn online.
 * - Tự động polling trạng thái từ SePay Webhook (mỗi 2.5 giây)
 * - Hỗ trợ nút xác nhận thủ công khi môi trường demo chưa gắn SEPAY_API_KEY
 * - Nhắc rõ cửa sổ 24 giờ sau khi đóng phạt để gia hạn hoặc trả sách trước khi bị khóa & tính phạt lại
 */
export default function OverdueFineQrModal({
  isOpen = false,
  borrowDetailIds = [],
  onClose,
  onPaymentSuccess,
  onShowToast,
}) {
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [session, setSession] = useState(null);
  const [paidResult, setPaidResult] = useState(null);
  const [copiedField, setCopiedField] = useState('');
  const confirmedRef = useRef(false);
  const successCbRef = useRef(onPaymentSuccess);
  successCbRef.current = onPaymentSuccess;

  const idsKey = (borrowDetailIds || []).map(String).join(',');

  const loadQrSession = async () => {
    setLoading(true);
    setErrorMsg('');
    setPaidResult(null);
    confirmedRef.current = false;
    try {
      const data = await paymentApi.createOverdueFineQr(borrowDetailIds);
      setSession(data);
    } catch (err) {
      setSession(null);
      setErrorMsg(
        err?.message || 'Không thể khởi tạo mã QR thanh toán phạt. Vui lòng thử lại sau!'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setSession(null);
      setPaidResult(null);
      setErrorMsg('');
      confirmedRef.current = false;
      return undefined;
    }
    loadQrSession();
  }, [isOpen, idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tự động kiểm tra webhook SePay mỗi 2.5 giây
  useEffect(() => {
    if (!isOpen || !session?.sessionId || paidResult) return undefined;

    let cancelled = false;
    const timer = setInterval(async () => {
      if (cancelled || confirmedRef.current) return;
      try {
        const res = await paymentApi.getOverdueFinePaymentStatus(session.sessionId);
        if (!cancelled && res?.status === 'PAID' && !confirmedRef.current) {
          confirmedRef.current = true;
          setPaidResult(res);
          emitAppEvent(APP_EVENTS.ORDERS_CHANGED);
          if (onShowToast) {
            onShowToast(
              'Thanh toán phạt thành công! Bạn có 24 giờ để gia hạn hoặc hoàn trả sách.'
            );
          }
          successCbRef.current?.(res);
        } else if (!cancelled && res?.status === 'EXPIRED') {
          setErrorMsg('Phiên mã QR đã hết hạn (30 phút). Vui lòng bấm Tạo lại mã QR.');
        }
      } catch {
        // Bỏ qua lỗi polling tạm thời
      }
    }, 2500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isOpen, session?.sessionId, paidResult]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleManualConfirm = async () => {
    if (!session?.sessionId || confirming || paidResult) return;
    setConfirming(true);
    setErrorMsg('');
    try {
      const res = await paymentApi.confirmOverdueFinePayment(session.sessionId);
      confirmedRef.current = true;
      setPaidResult(res);
      emitAppEvent(APP_EVENTS.ORDERS_CHANGED);
      if (onShowToast) {
        onShowToast(
          'Đã ghi nhận đóng phạt! Bạn có 24 giờ để gia hạn hoặc tạo lịch hẹn trả sách.'
        );
      }
      successCbRef.current?.(res);
    } catch (err) {
      setErrorMsg(err?.message || 'Không thể xác nhận thanh toán. Vui lòng thử lại!');
    } finally {
      setConfirming(false);
    }
  };

  const handleCopy = (field, value) => {
    if (!navigator?.clipboard) return;
    navigator.clipboard.writeText(String(value || ''));
    setCopiedField(field);
    setTimeout(() => setCopiedField(''), 1800);
  };

  if (!isOpen) return null;

  const modalNode = (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5 select-none">
      <div
        className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm animate-in fade-in"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white rounded-3xl shadow-2xl border border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#00383b] via-[#004e53] to-[#00282b] text-white flex items-center justify-between gap-3 rounded-t-3xl">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-teal-200 block">
                Thanh toán phạt quá hạn trực tuyến · VietQR
              </span>
              <h3 className="text-base sm:text-lg font-black font-heading truncate">
                {paidResult
                  ? 'Đã hoàn tất đóng phạt quá hạn'
                  : 'Quét mã QR để đóng phạt & mở khóa'}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer shrink-0"
            title="Đóng cửa sổ"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-500 gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-[#00666B]" />
              <span className="text-xs font-bold">Đang khởi tạo mã VietQR MB Bank...</span>
            </div>
          ) : errorMsg && !session ? (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 space-y-3">
              <div className="flex items-start gap-2.5 text-xs">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-sm">Không thể tạo phiên thanh toán</p>
                  <p className="mt-1 leading-relaxed">{errorMsg}</p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={loadQrSession}
                  className="px-3.5 py-2 rounded-xl bg-[#00666B] text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Thử lại
                </button>
              </div>
            </div>
          ) : paidResult ? (
            <div className="space-y-4">
              <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 flex flex-col items-center text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500 text-white flex items-center justify-center shadow-sm">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <h4 className="text-base font-black text-emerald-900">
                  Thanh toán phạt {formatCurrency(paidResult.amount || session?.amount)} thành công!
                </h4>
                <p className="text-xs text-emerald-800 max-w-md leading-relaxed">
                  Tài khoản của bạn đã tạm thời được mở khóa. Vui lòng{' '}
                  <strong>gia hạn sách</strong> hoặc{' '}
                  <strong>tạo lịch hẹn trả sách</strong> trong vòng{' '}
                  <strong>24 giờ</strong> kể từ bây giờ.
                </p>
                {paidResult.graceUntil && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-emerald-300 text-xs font-bold text-emerald-800">
                    <Clock className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Hạn xử lý (24h): {formatDateTimeVi(paidResult.graceUntil)}</span>
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  <strong>Lưu ý quan trọng:</strong> Nếu quá mốc 24 giờ mà bạn vẫn chưa gia hạn
                  hoặc mang sách đi trả, hệ thống sẽ tiếp tục báo quá hạn, cộng thêm phí phạt mới
                  và khóa lại chức năng mượn/gia hạn.
                </p>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl bg-[#00666B] hover:bg-[#005458] text-white text-xs font-bold cursor-pointer shadow-xs"
                >
                  Đóng &amp; Tiếp tục xử lý sách
                </button>
              </div>
            </div>
          ) : session ? (
            <>
              {/* Danh sách sách quá hạn sẽ đóng phạt */}
              <div className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50/70">
                <div className="px-3.5 py-2.5 bg-slate-100/80 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-700">
                  <span className="flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-rose-600" />
                    Chi tiết khoản phạt quá hạn ({session.items?.length || 0} cuốn)
                  </span>
                  <span className="text-rose-700 font-black">
                    Tổng: {formatCurrency(session.amount)}
                  </span>
                </div>
                <div className="divide-y divide-slate-200/80 max-h-36 overflow-y-auto bg-white">
                  {(session.items || []).map((item) => (
                    <div
                      key={item.borrowDetailId}
                      className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{item.title}</p>
                        <p className="text-[11px] text-slate-500">
                          Đơn {item.orderCode} · Quá hạn{' '}
                          <strong className="text-rose-600">{item.overdueDays} ngày</strong>
                        </p>
                      </div>
                      <span className="font-mono font-bold text-rose-700 shrink-0">
                        {formatCurrency(item.fineAmount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* QR & Thông tin chuyển khoản */}
              <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-4 items-center p-4 rounded-2xl border border-blue-200 bg-blue-50/30">
                <div className="p-2.5 bg-white rounded-2xl border border-slate-200 text-center shadow-2xs">
                  <img
                    src={session.qrUrl}
                    alt={`VietQR ${session.transferContent}`}
                    className="w-full max-w-[180px] mx-auto rounded-lg block"
                  />
                  <span className="block mt-2 text-[11px] font-bold text-slate-600">
                    Quét bằng app Ngân hàng
                  </span>
                </div>

                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <strong className="text-sm text-slate-900">
                      {session.bankName || 'MB Bank'} · VietQR
                    </strong>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 text-[11px] font-bold">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Chờ xác nhận giao dịch...
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-white border border-slate-200 grid grid-cols-[95px_1fr] gap-y-2 gap-x-2 items-center">
                    <span className="text-slate-500">Ngân hàng:</span>
                    <strong className="text-slate-900">{session.bankName || 'MB Bank'}</strong>

                    <span className="text-slate-500">Số tài khoản:</span>
                    <div className="flex items-center gap-2">
                      <strong className="font-mono text-slate-900 text-[13px]">
                        {session.accountNo}
                      </strong>
                      <button
                        type="button"
                        onClick={() => handleCopy('accountNo', session.accountNo)}
                        className="px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === 'accountNo' ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        {copiedField === 'accountNo' ? 'Đã chép' : 'Chép'}
                      </button>
                    </div>

                    <span className="text-slate-500">Chủ TK:</span>
                    <strong className="text-slate-900">{session.accountName}</strong>

                    <span className="text-slate-500">Số tiền:</span>
                    <strong className="text-rose-600 font-black text-sm">
                      {formatCurrency(session.amount)}
                    </strong>

                    <span className="text-slate-500">Nội dung CK:</span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <strong className="font-mono text-blue-700 text-[13px]">
                        {session.transferContent}
                      </strong>
                      <button
                        type="button"
                        onClick={() => handleCopy('content', session.transferContent)}
                        className="px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === 'content' ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        {copiedField === 'content' ? 'Đã chép' : 'Chép'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Nhắc quy định 24 giờ sau đóng phạt */}
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  Sau khi thanh toán thành công, bạn có <strong>24 giờ</strong> để chủ động{' '}
                  <strong>gia hạn trực tuyến</strong> (nếu còn lượt) hoặc{' '}
                  <strong>tạo phiếu hẹn trả sách</strong>. Quá 24 giờ chưa xử lý sẽ tiếp tục báo quá
                  hạn, phát sinh phí phạt mới và khóa lại quyền mượn/gia hạn.
                </p>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="font-semibold">{errorMsg}</span>
                </div>
              )}

              {/* Footer buttons */}
              <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                <button
                  type="button"
                  onClick={loadQrSession}
                  disabled={loading || confirming}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Tạo lại mã QR
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold cursor-pointer"
                  >
                    Đóng
                  </button>
                  {session.allowManualConfirm && (
                    <button
                      type="button"
                      disabled={confirming}
                      onClick={handleManualConfirm}
                      className="px-4 py-2 rounded-xl bg-[#00666B] hover:bg-[#005458] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shadow-xs"
                    >
                      {confirming ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Đang xác nhận...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Tôi đã chuyển khoản · Xác nhận ngay
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}
