import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Info,
  Loader2,
  QrCode,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import paymentApi from "../../services/paymentApi";

const ONLINE_RENEWAL_FEE_PER_BOOK = 10000;
const MAX_RENEWAL_COUNT = 1;

function formatCurrency(amount) {
  return `${Number(amount || 0).toLocaleString("vi-VN")} đ`;
}

/**
 * RenewBooksModal - Modal Gia hạn sách gồm 2 tab:
 * 1. Gia hạn Online (+45 ngày, tối đa 1 lần, phí 10.000đ/cuốn/lần qua VietQR MB Bank + SePay)
 * 2. Gia hạn trực tiếp tại quầy (hướng dẫn tạo phiếu hẹn trả & mang sách lên thư viện gia hạn miễn phí)
 */
export default function RenewBooksModal({
  isOpen = false,
  renewableLoans = [],
  hasBlockingOverdue = false,
  onClose,
  onOpenReturnSchedule,
  onOpenOverdueFineQr,
  onRenewalSuccess,
  onShowToast,
}) {
  const [activeTab, setActiveTab] = useState("online"); // 'online' | 'desk'
  const [selectedIds, setSelectedIds] = useState([]);
  const [loadingQr, setLoadingQr] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [session, setSession] = useState(null);
  const [paidResult, setPaidResult] = useState(null);
  const [copiedField, setCopiedField] = useState("");
  const [studentQr, setStudentQr] = useState(null);
  const [loadingStudentQr, setLoadingStudentQr] = useState(false);
  const confirmedRef = useRef(false);
  const successCbRef = useRef(onRenewalSuccess);
  successCbRef.current = onRenewalSuccess;

  const eligibleLoans = useMemo(() => {
    return (Array.isArray(renewableLoans) ? renewableLoans : []).filter(
      (loan) => (loan.renewCount ?? loan.renewalCount ?? 0) < MAX_RENEWAL_COUNT,
    );
  }, [renewableLoans]);

  useEffect(() => {
    if (!isOpen) {
      setActiveTab("online");
      setSelectedIds([]);
      setSession(null);
      setPaidResult(null);
      setStudentQr(null);
      setErrorMsg("");
      confirmedRef.current = false;
      return;
    }
    setSelectedIds([]);
    setSession(null);
    setPaidResult(null);
    setErrorMsg("");
    confirmedRef.current = false;
  }, [isOpen]);

  // Tự động tải mã QR sinh viên (STU|MSSV) khi mở tab Gia hạn trực tiếp tại quầy
  useEffect(() => {
    if (!isOpen || activeTab !== "desk" || studentQr) return undefined;
    let cancelled = false;
    setLoadingStudentQr(true);
    paymentApi
      .getMyStudentCardQr()
      .then((data) => {
        if (!cancelled) setStudentQr(data);
      })
      .catch(() => {
        /* Giữ fallback hiển thị MSSV nếu không tải được ảnh QR */
      })
      .finally(() => {
        if (!cancelled) setLoadingStudentQr(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, studentQr]);

  // Tự động kiểm tra webhook SePay mỗi 2.5 giây khi đang hiển thị mã QR
  useEffect(() => {
    if (!isOpen || !session?.sessionId || paidResult) return undefined;

    let cancelled = false;
    const timer = setInterval(async () => {
      if (cancelled || confirmedRef.current) return;
      try {
        const res = await paymentApi.getOnlineRenewalStatus(session.sessionId);
        if (!cancelled && res?.status === "PAID" && !confirmedRef.current) {
          confirmedRef.current = true;
          setPaidResult(res);
          window.dispatchEvent(new Event("uth-orders-changed"));
          if (onShowToast) {
            onShowToast(
              "Thanh toán thành công! Đã gia hạn sách (+45 ngày cộng dồn từ hạn trả cũ).",
            );
          }
          successCbRef.current?.(res);
        } else if (!cancelled && res?.status === "EXPIRED") {
          setErrorMsg(
            "Phiên mã QR đã hết hạn (30 phút). Vui lòng tạo lại mã QR.",
          );
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời
      }
    }, 2500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isOpen, session?.sessionId, paidResult]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleSelect = (detailId) => {
    setErrorMsg("");
    setSelectedIds((prev) =>
      prev.includes(detailId)
        ? prev.filter((id) => id !== detailId)
        : [...prev, detailId],
    );
  };

  const allEligibleSelected =
    eligibleLoans.length > 0 &&
    eligibleLoans.every((loan) =>
      selectedIds.includes(loan.borrowDetailId ?? loan.id),
    );

  const toggleSelectAll = () => {
    setErrorMsg("");
    if (allEligibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(
        eligibleLoans.map((loan) => loan.borrowDetailId ?? loan.id),
      );
    }
  };

  const totalFee = selectedIds.length * ONLINE_RENEWAL_FEE_PER_BOOK;

  const handleCreateRenewalQr = async () => {
    if (selectedIds.length === 0) {
      setErrorMsg("Vui lòng tích chọn ít nhất 1 cuốn sách cần gia hạn online.");
      return;
    }
    setLoadingQr(true);
    setErrorMsg("");
    setPaidResult(null);
    confirmedRef.current = false;
    try {
      const data = await paymentApi.createOnlineRenewalQr(selectedIds);
      setSession(data);
    } catch (err) {
      setErrorMsg(err?.message || "Không thể khởi tạo mã QR gia hạn online.");
    } finally {
      setLoadingQr(false);
    }
  };

  const handleManualConfirm = async () => {
    if (!session?.sessionId || confirming || paidResult) return;
    setConfirming(true);
    setErrorMsg("");
    try {
      const res = await paymentApi.confirmOnlineRenewal(session.sessionId);
      confirmedRef.current = true;
      setPaidResult(res);
      window.dispatchEvent(new Event("uth-orders-changed"));
      if (onShowToast) {
        onShowToast("Gia hạn sách online (+45 ngày) thành công!");
      }
      successCbRef.current?.(res);
    } catch (err) {
      setErrorMsg(err?.message || "Không thể xác nhận thanh toán gia hạn.");
    } finally {
      setConfirming(false);
    }
  };

  const handleCopy = (field, value) => {
    if (!navigator?.clipboard) return;
    navigator.clipboard.writeText(String(value || ""));
    setCopiedField(field);
    setTimeout(() => setCopiedField(""), 1800);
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
        <div className="px-5 py-4 bg-gradient-to-r from-[#00383b] via-[#005559] to-[#00282b] text-white flex items-center justify-between gap-3 rounded-t-3xl">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-400 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-teal-200 block">
                Gia hạn tài liệu · Tối đa 1 lần · +45 ngày / lần
              </span>
              <h3 className="text-base sm:text-lg font-black font-heading truncate">
                Chọn hình thức gia hạn sách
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

        {/* 2 Tabs chọn phương thức gia hạn */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-100 rounded-2xl border border-slate-200/80">
            <button
              type="button"
              onClick={() => {
                setActiveTab("online");
                setErrorMsg("");
              }}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-[13px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === "online"
                  ? "bg-[#00666B] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/70"
              }`}
            >
              <QrCode className="w-4 h-4 shrink-0" />
              <span>Gia hạn Online (10.000đ/cuốn)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("desk");
                setErrorMsg("");
              }}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-[13px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === "desk"
                  ? "bg-[#00666B] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/70"
              }`}
            >
              <Building2 className="w-4 h-4 shrink-0" />
              <span>Gia hạn trực tiếp tại quầy</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {activeTab === "desk" ? (
            /* TAB 2: GIA HẠN TRỰC TIẾP TẠI QUẦY */
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-teal-50/80 border border-teal-200 text-teal-950 space-y-3.5">
                <div className="flex items-start gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#00666B] text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-extrabold text-[#004f53]">
                      Gia hạn trực tiếp tại quầy thư viện
                    </h4>
                    <p className="text-xs text-teal-900/90 mt-1 leading-relaxed">
                      Bạn cần
                      cầm trực tiếp các cuốn sách cần gia hạn đến đúng cơ sở thư
                      viện đã mượn và đưa mã QR sinh viên bên dưới (hoặc đọc
                      MSSV) cho thủ thư.
                    </p>
                  </div>
                </div>

                {/* Mã QR thẻ sinh viên để thủ thư quét nhanh tại quầy */}
                <div className="rounded-xl bg-white border border-teal-200/80 p-3.5 flex flex-col sm:flex-row items-center gap-4">
                  <div className="w-36 h-36 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0 overflow-hidden">
                    {loadingStudentQr ? (
                      <Loader2 className="w-6 h-6 text-[#00666B] animate-spin" />
                    ) : studentQr?.dataUri ? (
                      <img
                        src={studentQr.dataUri}
                        alt="Mã QR thẻ sinh viên"
                        className="w-full h-full object-contain p-1.5"
                      />
                    ) : (
                      <QrCode className="w-10 h-10 text-slate-300" />
                    )}
                  </div>
                  <div className="flex-1 text-center sm:text-left space-y-1.5 min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#00666B]">
                      Mã QR sinh viên
                    </div>
                    {studentQr?.fullName && (
                      <div className="text-sm font-extrabold text-slate-900 truncate">
                        {studentQr.fullName}
                      </div>
                    )}
                    {studentQr?.studentCode && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 font-mono text-xs font-bold text-[#004f53]">
                        MSSV: {studentQr.studentCode}
                      </div>
                    )}
                    <p className="text-[11.5px] text-slate-600 leading-relaxed">
                      Thủ thư sẽ quét mã QR trên từng cuốn sách bạn mang lên để
                      xác nhận đúng bản đã mượn và thực hiện gia hạn (+45 ngày
                      cộng dồn từ hạn trả cũ, tối đa 1 lần). Nếu sách đã quá
                      hạn, bạn chỉ cần thanh toán phí trễ hạn tại quầy.
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl bg-[#00666B] hover:bg-[#005458] text-white text-xs font-bold cursor-pointer shadow-xs"
                >
                  Đã hiểu · Đóng
                </button>
              </div>
            </div>
          ) : paidResult ? (
            /* TAB 1 - HOÀN TẤT THANH TOÁN & GIA HẠN ONLINE */
            <div className="space-y-4">
              <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-2.5">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500 text-white flex items-center justify-center shadow-sm">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <h4 className="text-base font-black text-emerald-900">
                  Thanh toán &amp; Gia hạn online (+45 ngày) thành công!
                </h4>
                <p className="text-xs text-emerald-800">
                  Đã nhận thanh toán{" "}
                  <strong>
                    {formatCurrency(paidResult.amount || session?.amount)}
                  </strong>{" "}
                  và cộng dồn +45 ngày vào hạn trả mới (giữ nguyên ngày mượn ban
                  đầu) cho{" "}
                  <strong>
                    {paidResult.renewedItems?.length || selectedIds.length} cuốn
                    sách
                  </strong>
                  .
                </p>
              </div>

              {Array.isArray(paidResult.renewedItems) &&
                paidResult.renewedItems.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden bg-white">
                    {paidResult.renewedItems.map((item) => (
                      <div
                        key={item.borrowDetailId}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Lượt gia hạn:{" "}
                            <strong>
                              {item.renewalCount}/{MAX_RENEWAL_COUNT}
                            </strong>
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[11px] text-slate-500">
                            Hạn trả mới:
                          </div>
                          <strong className="font-mono text-emerald-700">
                            {item.newDueDate}
                          </strong>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl bg-[#00666B] hover:bg-[#005458] text-white text-xs font-bold cursor-pointer"
                >
                  Hoàn tất &amp; Đóng
                </button>
              </div>
            </div>
          ) : session ? (
            /* TAB 1 - HIỂN THỊ MÃ VIETQR MB BANK + SEPAY POLLING */
            <div className="space-y-4">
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
                      {session.bankName || "MB Bank"} · VietQR
                    </strong>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 text-[11px] font-bold">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Chờ SePay xác nhận...
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-white border border-slate-200 grid grid-cols-[95px_1fr] gap-y-2 gap-x-2 items-center">
                    <span className="text-slate-500">Ngân hàng:</span>
                    <strong className="text-slate-900">
                      {session.bankName || "MB Bank"}
                    </strong>

                    <span className="text-slate-500">Số tài khoản:</span>
                    <div className="flex items-center gap-2">
                      <strong className="font-mono text-slate-900 text-[13px]">
                        {session.accountNo}
                      </strong>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy("accountNo", session.accountNo)
                        }
                        className="px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === "accountNo" ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        {copiedField === "accountNo" ? "Đã chép" : "Chép"}
                      </button>
                    </div>

                    <span className="text-slate-500">Chủ TK:</span>
                    <strong className="text-slate-900">
                      {session.accountName}
                    </strong>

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
                        onClick={() =>
                          handleCopy("content", session.transferContent)
                        }
                        className="px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === "content" ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        {copiedField === "content" ? "Đã chép" : "Chép"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="font-semibold">{errorMsg}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSession(null);
                    setErrorMsg("");
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold cursor-pointer"
                >
                  ← Chọn lại sách
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCreateRenewalQr}
                    disabled={loadingQr}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Tạo lại QR</span>
                  </button>
                  {session.allowManualConfirm && (
                    <button
                      type="button"
                      disabled={confirming}
                      onClick={handleManualConfirm}
                      className="px-4 py-2 rounded-xl bg-[#00666B] hover:bg-[#005458] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {confirming
                          ? "Đang xác nhận..."
                          : "Xác nhận đã chuyển khoản"}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* TAB 1 - CHỌN SÁCH GIA HẠN ONLINE */
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 text-xs text-teal-900 flex items-start gap-2">
                <Info className="w-4 h-4 text-[#00666B] shrink-0 mt-0.5" />
                <span>
                  Gia hạn online áp dụng tối đa <strong>1 lần / cuốn</strong>,
                  mỗi lần cộng thêm <strong>+45 ngày</strong>. Phí dịch vụ gia
                  hạn online: <strong>10.000đ / cuốn / lần</strong> (thanh toán
                  qua mã VietQR, hệ thống tự động gia hạn ngay khi nhận tiền).
                </span>
              </div>

              {hasBlockingOverdue ? (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 space-y-2.5 text-xs">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">
                        Bạn đang có sách quá hạn chưa thanh toán phạt
                      </p>
                      <p className="mt-0.5 leading-relaxed">
                        Vui lòng đóng phạt quá hạn trước để mở khóa tính năng
                        gia hạn online, hoặc chuyển sang tab{" "}
                        <strong>Gia hạn trực tiếp tại quầy</strong>.
                      </p>
                    </div>
                  </div>
                  {onOpenOverdueFineQr && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose?.();
                        onOpenOverdueFineQr();
                      }}
                      className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Đóng phạt quá hạn qua QR</span>
                    </button>
                  )}
                </div>
              ) : eligibleLoans.length === 0 ? (
                <div className="p-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-center text-xs text-slate-600 space-y-1.5">
                  <p className="font-bold text-slate-800">
                    Hiện chưa có sách nào đủ điều kiện gia hạn online
                  </p>
                  <p>
                    (Sách cần đang ở trạng thái Đang mượn, chưa đạt quá 1 lần
                    gia hạn và không nằm trong phiếu hẹn trả đang chờ quét.)
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700">
                      Chọn sách muốn gia hạn ({selectedIds.length}/
                      {eligibleLoans.length} cuốn)
                    </span>
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      className="text-[#00666B] hover:underline font-bold cursor-pointer"
                    >
                      {allEligibleSelected ? "Bỏ chọn tất cả" : "Chọn tất cả"}
                    </button>
                  </div>

                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {eligibleLoans.map((loan) => {
                      const detailId = loan.borrowDetailId ?? loan.id;
                      const isChecked = selectedIds.includes(detailId);
                      const count = loan.renewCount ?? loan.renewalCount ?? 0;
                      return (
                        <label
                          key={detailId}
                          className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition-all cursor-pointer text-xs ${
                            isChecked
                              ? "bg-teal-50/70 border-[#00666B] ring-1 ring-[#00666B]/20"
                              : "bg-white border-slate-200 hover:border-slate-300"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSelect(detailId)}
                              className="w-4 h-4 rounded accent-[#00666B] cursor-pointer shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 truncate">
                                {loan.title}
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                Hạn hiện tại:{" "}
                                <strong className="font-mono text-slate-700">
                                  {loan.dueDate}
                                </strong>{" "}
                                · Đã gia hạn{" "}
                                <strong>
                                  {count}/{MAX_RENEWAL_COUNT}
                                </strong>{" "}
                                lần
                              </p>
                            </div>
                          </div>
                          <span className="font-mono font-bold text-[#00666B] shrink-0">
                            +10.000đ
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                    <div>
                      <span className="text-slate-600">
                        Tổng phí gia hạn online ({selectedIds.length} cuốn ×
                        10.000đ):
                      </span>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Mỗi cuốn được cộng thêm <strong>+45 ngày</strong> kể từ
                        hạn hiện tại
                      </div>
                    </div>
                    <strong className="text-base font-black text-rose-600 tabular-nums">
                      {formatCurrency(totalFee)}
                    </strong>
                  </div>
                </>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="font-semibold">{errorMsg}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold cursor-pointer"
                >
                  Đóng
                </button>
                {!hasBlockingOverdue && eligibleLoans.length > 0 && (
                  <button
                    type="button"
                    disabled={selectedIds.length === 0 || loadingQr}
                    onClick={handleCreateRenewalQr}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all ${
                      selectedIds.length === 0 || loadingQr
                        ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                        : "bg-[#00666B] hover:bg-[#005458] text-white shadow-xs cursor-pointer"
                    }`}
                  >
                    {loadingQr ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Đang tạo mã QR...</span>
                      </>
                    ) : (
                      <>
                        <QrCode className="w-4 h-4" />
                        <span>
                          Tạo mã QR thanh toán ({formatCurrency(totalFee)})
                        </span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}
