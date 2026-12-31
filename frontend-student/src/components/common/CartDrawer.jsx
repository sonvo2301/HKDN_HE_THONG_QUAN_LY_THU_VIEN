import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Trash2,
  Calendar,
  Clock,
  MapPin,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  BookOpen,
  ArrowRight,
  Zap,
  ShoppingBag,
  Check,
} from "lucide-react";
import borrowApi, { MAX_BOOKS_PER_STUDENT } from "../../services/borrowApi";
import bookApi from "../../services/bookApi";
import OverdueFineQrModal from "./OverdueFineQrModal";
import {
  UTH_CAMPUSES,
  PICKUP_TIME_SLOTS,
  getLocalIsoDate,
  getTimeSlotStatus,
  getFirstAvailableSlot,
  getBookCampusQty,
  getAvailableCampusesForBook,
  evaluateCartForCampus,
} from "../../utils/campusStock";
import { APP_EVENTS } from '../../utils/appEvents';
import { getBookCoverColor } from "../../utils/bookCoverTheme";
import { useRealtimeSync } from "../../services/realtimeSync";

/**
 * CartDrawer - Ngăn kéo giỏ mượn sách & Lên lịch hẹn nhận tài liệu Pick & Go
 * Thiết kế chuẩn Impeccable Bolder: Nổi khối xúc giác, đồng bộ nhận diện UTH Academic Teal,
 * trực quan hóa hạn mức 20 cuốn (BR01), cam kết quầy nhanh chóng và bộ chọn cơ sở tương tác cao.
 */
export default function CartDrawer({
  isOpen = false,
  onClose,
  cartItems = [],
  activeBorrowCount: initialActiveBorrowCount = 0,
  onRemoveItem,
  onCheckoutSuccess,
  onOpenSchedulePage,
  onOpenFullCheckout,
  onShowToast,
}) {
  const [selectedCampus, setSelectedCampus] = useState("CS1");
  const [liveStockMap, setLiveStockMap] = useState({});
  const [activeBorrowCount, setActiveBorrowCount] = useState(() =>
    Math.max(0, Number(initialActiveBorrowCount) || 0),
  );
  const [selectedBookIds, setSelectedBookIds] = useState(() =>
    (cartItems || []).map((b) => String(b.id ?? b.bookId)),
  );
  const [manuallyUncheckedIds, setManuallyUncheckedIds] = useState([]);
  const [campusNotice, setCampusNotice] = useState(null);
  const [pickupDate, setPickupDate] = useState(() => getLocalIsoDate(0));
  const [pickupTime, setPickupTime] = useState(
    () =>
      getFirstAvailableSlot(PICKUP_TIME_SLOTS, getLocalIsoDate(0), "CS1")
        ?.time || "",
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [overdueBlock, setOverdueBlock] = useState({
    blocked: false,
    reason: "",
    overdueDetailIds: [],
    totalFine: 0,
  });
  const [isFineQrOpen, setIsFineQrOpen] = useState(false);

  const [minDate] = useState(() => getLocalIsoDate(0));
  const [maxDate] = useState(() => getLocalIsoDate(7));

  const cartIdsKey = useMemo(
    () => (cartItems || []).map((b) => String(b.id ?? b.bookId)).join(","),
    [cartItems],
  );

  // Đồng bộ danh sách tích chọn khi thêm/xóa sách trong giỏ
  useEffect(() => {
    const allIds = (cartItems || []).map((b) => String(b.id ?? b.bookId));
    const allIdSet = new Set(allIds);
    setSelectedBookIds((prev) => {
      const prevSet = new Set(prev.map(String));
      const kept = prev.filter((id) => allIdSet.has(String(id)));
      const newlyAdded = (cartItems || [])
        .filter((b) => !prevSet.has(String(b.id ?? b.bookId)))
        .filter((b) => getBookCampusQty(b, selectedCampus, liveStockMap) > 0)
        .map((b) => String(b.id ?? b.bookId));
      const next = [...kept, ...newlyAdded];
      if (
        next.length === 0 &&
        kept.length === 0 &&
        prev.length === 0 &&
        allIds.length > 0
      ) {
        return (cartItems || [])
          .filter((b) => getBookCampusQty(b, selectedCampus, liveStockMap) > 0)
          .map((b) => String(b.id ?? b.bookId));
      }
      return next;
    });
  }, [cartIdsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyCampusValidation = (
    campusId,
    stockMap = liveStockMap,
    notifyUser = true,
    options = {},
  ) => {
    const { recheckAllAvailable = false } = options;
    const evaluation = evaluateCartForCampus(cartItems, campusId, stockMap);
    const campusObj =
      UTH_CAMPUSES.find((c) => c.id === campusId) || UTH_CAMPUSES[0];
    const manualSet = recheckAllAvailable
      ? new Set()
      : new Set(manuallyUncheckedIds.map(String));
    if (recheckAllAvailable) {
      setManuallyUncheckedIds([]);
    }

    // Tự động tích lại mọi cuốn khả dụng tại cơ sở mới chọn (trừ cuốn sinh viên chủ động bỏ tích tay)
    const nextSelectedIds = evaluation.availableBooks
      .map((b) => String(b.id ?? b.bookId))
      .filter((id) => !manualSet.has(id));
    setSelectedBookIds(nextSelectedIds);

    if (evaluation.unavailableBooks.length > 0) {
      if (notifyUser) {
        const names = evaluation.unavailableBooks
          .map((b) => `"${b.title}"`)
          .join(", ");
        const msg = `${campusObj.name} hiện không có tồn kho cho ${evaluation.unavailableBooks.length} cuốn:`;
        setCampusNotice({
          campusCode: campusId,
          campusName: campusObj.name,
          unavailableBooks: evaluation.unavailableBooks,
          message: msg,
        });
        if (onShowToast) {
          onShowToast(
            `${campusObj.name} hết tồn kho ${evaluation.unavailableBooks.length} cuốn — đã tự động bỏ tích!`,
          );
        }
      }
    } else {
      setCampusNotice(null);
    }
    return evaluation;
  };

  // Tự động chuyển sang khung giờ hợp lệ tiếp theo nếu đổi ngày về hôm nay hoặc đổi cơ sở làm khung giờ đang chọn bị khóa
  useEffect(() => {
    const matchedSlot = PICKUP_TIME_SLOTS.find((s) => s.time === pickupTime);
    const isCurrentInvalid =
      !matchedSlot ||
      getTimeSlotStatus(matchedSlot, pickupDate, selectedCampus).disabled;
    if (isCurrentInvalid) {
      const nextSlot = getFirstAvailableSlot(
        PICKUP_TIME_SLOTS,
        pickupDate,
        selectedCampus,
      );
      const nextTime = nextSlot ? nextSlot.time : "";
      if (pickupTime !== nextTime) {
        setPickupTime(nextTime);
      }
    }
  }, [pickupDate, selectedCampus, pickupTime]);

  const refreshLiveStock = (notifyUser = true) => {
    if (!cartItems || cartItems.length === 0) return;
    const ids = cartItems
      .map((b) => Number(b.id ?? b.bookId))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (ids.length === 0) return;
    bookApi
      .getCampusAvailability(ids)
      .then((map) => {
        if (!map || Object.keys(map).length === 0) return;
        setLiveStockMap(map);
        applyCampusValidation(selectedCampus, map, notifyUser);
      })
      .catch(() => {});
  };

  useRealtimeSync(
    () => {
      refreshLiveStock(true);
      borrowApi
        .getActiveBorrowCount()
        .then((count) => {
          if (Number.isFinite(count)) setActiveBorrowCount(count);
        })
        .catch(() => {});
    },
    { intervalMs: 10000, enabled: isOpen && cartItems.length > 0 }
  );

  // Tải tồn kho thực tế theo 3 cơ sở khi mở giỏ
  useEffect(() => {
    if (!isOpen || !cartItems || cartItems.length === 0) return undefined;
    let cancelled = false;
    const ids = cartItems
      .map((b) => Number(b.id ?? b.bookId))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (ids.length === 0) return undefined;

    bookApi
      .getCampusAvailability(ids)
      .then((map) => {
        if (cancelled || !map || Object.keys(map).length === 0) return;
        setLiveStockMap(map);
        applyCampusValidation(selectedCampus, map, true);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isOpen, cartIdsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Đồng bộ số sách đang mượn / đặt giữ theo BR01 từ prop & Backend
  useEffect(() => {
    setActiveBorrowCount(Math.max(0, Number(initialActiveBorrowCount) || 0));
  }, [initialActiveBorrowCount]);

  useEffect(() => {
    let cancelled = false;
    const refreshActiveBorrowCount = () => {
      borrowApi
        .getActiveBorrowCount()
        .then((count) => {
          if (!cancelled && Number.isFinite(count)) {
            setActiveBorrowCount(count);
          }
        })
        .catch(() => {});
      borrowApi
        .checkStudentBorrowEligibility({ addingCount: 0 })
        .then((elig) => {
          if (cancelled || !elig) return;
          if (elig.blockedByOverdue) {
            setOverdueBlock({
              blocked: true,
              reason: elig.reason || "",
              overdueDetailIds: (elig.overdueLoans || [])
                .map((l) => l.borrowDetailId || l.id)
                .filter(Boolean),
              totalFine: Number(elig.totalOverdueFine || 0),
            });
          } else {
            setOverdueBlock({
              blocked: false,
              reason: "",
              overdueDetailIds: [],
              totalFine: 0,
            });
          }
        })
        .catch(() => {});
    };
    if (isOpen) {
      refreshActiveBorrowCount();
    }
    window.addEventListener(APP_EVENTS.ORDERS_CHANGED, refreshActiveBorrowCount);
    return () => {
      cancelled = true;
      window.removeEventListener(APP_EVENTS.ORDERS_CHANGED,
        refreshActiveBorrowCount,
      );
    };
  }, [isOpen]);

  const maxSlots = MAX_BOOKS_PER_STUDENT;
  const currentCount = cartItems.length;
  const selectedIdSet = new Set(selectedBookIds.map(String));
  const selectedBooks = cartItems.filter(
    (b) =>
      selectedIdSet.has(String(b.id ?? b.bookId)) &&
      getBookCampusQty(b, selectedCampus, liveStockMap) > 0,
  );
  const selectedCount = selectedBooks.length;
  const eligibleCountAtCampus = cartItems.filter(
    (b) => getBookCampusQty(b, selectedCampus, liveStockMap) > 0,
  ).length;
  const projectedTotal = activeBorrowCount + selectedCount;
  const remainingQuota = Math.max(0, maxSlots - activeBorrowCount);
  const remainingAfterSelected = Math.max(0, maxSlots - projectedTotal);
  const exceededBy = Math.max(0, projectedTotal - maxSlots);
  const isQuotaExceeded = projectedTotal > maxSlots;
  const isFull = projectedTotal >= maxSlots;

  const prevExceededRef = useRef(false);
  useEffect(() => {
    if (isOpen && isQuotaExceeded && !prevExceededRef.current && onShowToast) {
      const toastMsg =
        remainingQuota > 0
          ? `Vượt hạn mức ${maxSlots} cuốn (đang mượn ${activeBorrowCount} + chuẩn bị mượn ${selectedCount}). Vui lòng bỏ tích bớt ${exceededBy} cuốn!`
          : `Bạn đã đạt tối đa ${activeBorrowCount}/${maxSlots} cuốn đang mượn. Không thể mượn thêm khi chưa trả sách.`;
      onShowToast(toastMsg);
    }
    prevExceededRef.current = isOpen && isQuotaExceeded;
  }, [
    isOpen,
    isQuotaExceeded,
    activeBorrowCount,
    selectedCount,
    exceededBy,
    remainingQuota,
    maxSlots,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isOpen) return null;

  const campuses = UTH_CAMPUSES;

  const timeSlots = PICKUP_TIME_SLOTS;
  const activeTimeSlotObj =
    timeSlots.find((s) => s.time === pickupTime) || timeSlots[0];
  const activeTimeSlotStatus = getTimeSlotStatus(
    activeTimeSlotObj,
    pickupDate,
    selectedCampus,
  );
  const firstAvailableSlotToday = getFirstAvailableSlot(
    timeSlots,
    pickupDate,
    selectedCampus,
  );
  const noSlotAvailableForDate = !firstAvailableSlotToday;
  const hasPassedSlotOnDate = timeSlots.some(
    (slot) =>
      getTimeSlotStatus(slot, pickupDate, selectedCampus).reason === "PASSED",
  );

  const campusAvailability = campuses.map((c) => {
    const evalRes = evaluateCartForCampus(cartItems, c.id, liveStockMap);
    return {
      ...c,
      count: evalRes.availableBooks.length,
      missingCount: evalRes.unavailableBooks.length,
    };
  });
  const bestCampus = campusAvailability.reduce(
    (best, cur) => (cur.count > best.count ? cur : best),
    campusAvailability[0],
  );

  const handleSelectCampus = (campusId, options = {}) => {
    setSelectedCampus(campusId);
    setErrorMsg("");
    const matchedSlot = timeSlots.find((s) => s.time === pickupTime);
    if (
      !matchedSlot ||
      getTimeSlotStatus(matchedSlot, pickupDate, campusId).disabled
    ) {
      const nextSlot = getFirstAvailableSlot(timeSlots, pickupDate, campusId);
      setPickupTime(nextSlot ? nextSlot.time : "");
    }
    applyCampusValidation(campusId, liveStockMap, true, options);
  };

  const handleToggleBook = (book) => {
    const idKey = String(book.id ?? book.bookId);
    const campusQty = getBookCampusQty(book, selectedCampus, liveStockMap);
    const campusObj =
      campuses.find((c) => c.id === selectedCampus) || campuses[0];

    if (campusQty <= 0) {
      const alts = getAvailableCampusesForBook(book, liveStockMap);
      const altText =
        alts.length > 0
          ? `Hiện còn tại: ${alts.map((a) => `${a.name} (${a.qty})`).join(", ")}`
          : "Hiện hết sách ở cả 3 cơ sở";
      const msg = `Cuốn "${book.title}" không có tồn kho tại ${campusObj.name} (${altText}). Vui lòng chọn cơ sở khác hoặc bỏ qua cuốn này.`;
      setCampusNotice({
        campusCode: selectedCampus,
        campusName: campusObj.name,
        unavailableBooks: [{ ...book, _alternativeCampuses: alts }],
        message: msg,
      });
      if (onShowToast)
        onShowToast(`${campusObj.name} không có tồn kho cho "${book.title}".`);
      return;
    }

    const wasSelected = selectedIdSet.has(idKey);
    if (wasSelected) {
      setManuallyUncheckedIds((prev) =>
        prev.includes(idKey) ? prev : [...prev, idKey],
      );
      setSelectedBookIds((prev) => prev.filter((id) => String(id) !== idKey));
    } else {
      setManuallyUncheckedIds((prev) =>
        prev.filter((id) => String(id) !== idKey),
      );
      setSelectedBookIds((prev) =>
        prev.some((id) => String(id) === idKey) ? prev : [...prev, idKey],
      );
    }
  };

  const handleToggleSelectAllEligible = () => {
    const eligibleIds = cartItems
      .filter((b) => getBookCampusQty(b, selectedCampus, liveStockMap) > 0)
      .map((b) => String(b.id ?? b.bookId));
    if (eligibleIds.length === 0) return;
    const allEligibleSelected = eligibleIds.every((id) =>
      selectedIdSet.has(id),
    );
    if (allEligibleSelected) {
      setManuallyUncheckedIds((prev) =>
        Array.from(new Set([...prev.map(String), ...eligibleIds])),
      );
      setSelectedBookIds([]);
    } else {
      const eligibleSet = new Set(eligibleIds);
      setManuallyUncheckedIds((prev) =>
        prev.filter((id) => !eligibleSet.has(String(id))),
      );
      setSelectedBookIds(eligibleIds);
    }
  };

  const handleCheckout = async (e) => {
    e.preventDefault();
    if (cartItems.length === 0) return;
    if (overdueBlock.blocked) {
      setErrorMsg(
        overdueBlock.reason ||
          "Bạn đang có sách quá hạn chưa đóng phạt. Vui lòng thanh toán phạt qua mã QR trước khi tạo đơn mượn mới!",
      );
      return;
    }
    if (selectedBooks.length === 0) {
      setErrorMsg(
        "Vui lòng tích chọn ít nhất 1 cuốn sách có tồn kho tại cơ sở đã chọn để tạo đơn mượn!",
      );
      return;
    }
    if (isQuotaExceeded) {
      setErrorMsg(
        remainingQuota > 0
          ? `Vượt hạn mức mượn tối đa ${maxSlots} cuốn. Hiện bạn đang mượn/đặt ${activeBorrowCount} cuốn và chọn ${selectedCount} cuốn (tổng ${projectedTotal}/${maxSlots}). Vui lòng bỏ tích hoặc xóa bớt ít nhất ${exceededBy} cuốn!`
          : `Bạn đã đạt hạn mức tối đa ${activeBorrowCount}/${maxSlots} cuốn đang mượn/đặt. Vui lòng hoàn trả bớt sách trước khi tạo đơn mượn mới.`,
      );
      return;
    }
    if (noSlotAvailableForDate) {
      setErrorMsg(
        `Đã hết ca tiếp nhận trong ngày tại ${selectedCampusObj.name}, vui lòng chọn ngày khác.`,
      );
      return;
    }
    if (activeTimeSlotStatus.disabled) {
      setErrorMsg(
        "Khung giờ tiếp nhận đã qua giờ hoặc không khả dụng. Vui lòng chọn ca tiếp theo hoặc ngày khác!",
      );
      return;
    }

    setIsSubmitting(true);
    setErrorMsg("");

    try {
      const eligibility = await borrowApi.checkStudentBorrowEligibility({
        addingCount: selectedBooks.length,
      });
      if (!eligibility.eligible && eligibility.reason) {
        setErrorMsg(eligibility.reason);
        setIsSubmitting(false);
        return;
      }

      const campusObj = campuses.find((c) => c.id === selectedCampus);
      const res = await borrowApi.createBorrowOrder({
        bookIds: selectedBooks.map((b) => Number(b.id || b.bookId)),
        pickupDate,
        pickupCampus: selectedCampus,
        pickupTimeSlot: activeTimeSlotObj.id,
        note: `${campusObj?.name || selectedCampus} (${pickupTime})`,
      });

      const orderCode =
        res?.orderCode ||
        `DH-UTH-2026-${Math.floor(100 + Math.random() * 900)}`;
      const newOrder = {
        code: orderCode,
        orderCode,
        orderId: res?.orderId,
        pickupDate: `${pickupDate} (${pickupTime})`,
        dueDate: res?.expectedDueDate
          ? `${String(res.expectedDueDate).split("-").reverse().join("/")} (45 ngày)`
          : "45 ngày kể từ khi nhận sách tại quầy",
        campus: `${campusObj?.name} - ${campusObj?.address}`,
        pickupCampus: selectedCampus,
        books: selectedBooks,
        status: res?.status || "NEW",
        qrCodeBase64: res?.qrCodeBase64 || null,
        createdAt: new Date().toLocaleDateString("vi-VN"),
      };

      setIsSubmitting(false);
      if (onCheckoutSuccess) {
        onCheckoutSuccess(newOrder);
      }
      if (onClose) {
        onClose();
      }
    } catch (err) {
      setIsSubmitting(false);
      refreshLiveStock(true);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("uth-orders-changed"));
      }
      setErrorMsg(
        err?.message || "Không thể tạo đơn mượn sách. Vui lòng thử lại!",
      );
    }
  };

  const selectedCampusObj =
    campuses.find((c) => c.id === selectedCampus) || campuses[0];

  return (
    <div className="fixed inset-0 z-50 flex justify-end select-none">
      {/* Lớp mờ nền (Backdrop) */}
      <div
        className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm transition-opacity duration-300 animate-in fade-in"
        onClick={onClose}
      />

      {/* Khung Drawer chính */}
      <div className="relative w-full max-w-xl bg-white h-full shadow-[0_0_50px_rgba(0,40,45,0.35)] flex flex-col z-10 animate-in slide-in-from-right duration-300 border-l border-teal-900/30">
        {/* ================= HEADER ĐẲNG CẤP VỚI UTH DEEP TEAL ================= */}
        <div className="bg-gradient-to-br from-[#002b2e] via-[#00474b] to-[#00383b] text-white px-4 py-3 sm:px-5 sm:py-3.5 relative overflow-hidden shadow-md border-b border-teal-600/40 shrink-0">
          {/* Họa tiết quầng sáng học thuật */}
          <div className="absolute -top-16 -right-16 w-48 h-48 bg-teal-400/20 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-16 -left-16 w-48 h-48 bg-amber-400/15 rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-amber-500 text-slate-950 flex items-center justify-center shadow-sm font-black shrink-0 ring-2 ring-white/15">
                <ShoppingBag className="w-[18px] h-[18px] stroke-[2.4]" />
              </div>
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <h2 className="text-base font-black font-heading tracking-tight text-white truncate">
                  Giỏ Mượn Giáo Trình
                </h2>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-teal-200 bg-white/15 px-2 py-0.5 rounded-full border border-white/10 shrink-0">
                  Pick &amp; Go
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-all cursor-pointer border border-white/10 shrink-0"
              title="Đóng giỏ sách"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* THANH ĐO HẠN MỨC 20 CUỐN (SLOT ALLOCATION METER - BR01) */}
          <div className="mt-2.5 pt-2.5 border-t border-white/15 relative z-10">
            <div className="flex items-center justify-between text-[11px] font-bold mb-1.5">
              <span className="text-teal-100 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-amber-300" />
                <span>Hạn mức mượn đồng thời:</span>
              </span>
              <span className="font-mono text-[11px]">
                <strong
                  className={`text-xs ${isQuotaExceeded ? "text-rose-300" : "text-amber-300"}`}
                >
                  {projectedTotal}
                </strong>
                <span className="text-teal-200/80"> / {maxSlots} cuốn</span>
              </span>
            </div>

            <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden border border-white/10 flex">
              {activeBorrowCount > 0 && (
                <div
                  className={`h-full transition-all duration-300 ${
                    isQuotaExceeded ? "bg-rose-400" : "bg-teal-300"
                  }`}
                  style={{
                    width: `${Math.min(100, (activeBorrowCount / maxSlots) * 100)}%`,
                  }}
                  title={`Đang mượn/đặt: ${activeBorrowCount} cuốn`}
                />
              )}
              {selectedCount > 0 && (
                <div
                  className={`h-full transition-all duration-300 ${
                    isQuotaExceeded ? "bg-rose-500" : "bg-amber-400"
                  }`}
                  style={{
                    width: `${Math.min(
                      Math.max(
                        0,
                        100 -
                          Math.min(100, (activeBorrowCount / maxSlots) * 100),
                      ),
                      (selectedCount / maxSlots) * 100,
                    )}%`,
                  }}
                  title={`Chuẩn bị mượn: ${selectedCount} cuốn`}
                />
              )}
            </div>

            {isQuotaExceeded ? (
              <p className="text-[11px] text-rose-200 font-semibold mt-1 flex items-start gap-1.5 leading-snug">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-300" />
                <span>
                  Vượt hạn mức{" "}
                  <strong className="text-white">{exceededBy} cuốn</strong>!
                  Đang mượn{" "}
                  <strong className="text-white">{activeBorrowCount}</strong> +
                  chuẩn bị mượn{" "}
                  <strong className="text-white">{selectedCount}</strong> ={" "}
                  <strong className="text-white">
                    {projectedTotal}/{maxSlots}
                  </strong>{" "}
                  cuốn.
                </span>
              </p>
            ) : isFull ? (
              <p className="text-[11px] text-amber-200 font-semibold mt-1 flex items-center gap-1.5 leading-snug">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Đã đạt tối đa {maxSlots}/{maxSlots} cuốn (đang mượn{" "}
                  {activeBorrowCount} + chuẩn bị mượn {selectedCount} cuốn).
                </span>
              </p>
            ) : (
              <p className="text-[11px] text-teal-100/85 mt-1 leading-snug">
                {activeBorrowCount > 0 && (
                  <>
                    Đang mượn{" "}
                    <strong className="text-teal-200">
                      {activeBorrowCount} cuốn
                    </strong>
                    {selectedCount > 0 ? " + " : " · "}
                  </>
                )}
                {selectedCount > 0 && (
                  <>
                    chuẩn bị mượn{" "}
                    <strong className="text-amber-300">
                      {selectedCount} cuốn
                    </strong>{" "}
                    ·{" "}
                  </>
                )}
                Còn có thể mượn thêm{" "}
                <strong className="text-white">
                  {remainingAfterSelected} cuốn
                </strong>
                {activeBorrowCount === 0 && selectedCount === 0
                  ? " trong đợt mượn này."
                  : "."}
              </p>
            )}
          </div>
        </div>

        {/* ================= THÂN DRAWER: CUỘN NỘI DUNG ================= */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-slate-50/60">
          {/* 1. DANH SÁCH TÀI LIỆU TRONG GIỎ (CÓ TÍCH CHỌN SÁCH MUỐN MƯỢN) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#00666B]" />
                <span>
                  Chọn sách muốn mượn ({selectedCount}/{currentCount})
                </span>
              </h3>
              {currentCount > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleSelectAllEligible}
                    disabled={eligibleCountAtCampus === 0}
                    className="text-[11px] font-bold text-[#00666B] hover:underline disabled:opacity-40 cursor-pointer"
                  >
                    {eligibleCountAtCampus > 0 &&
                    selectedCount === eligibleCountAtCampus
                      ? "Bỏ tích tất cả"
                      : `Chọn hết tại ${selectedCampus}`}
                  </button>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                      eligibleCountAtCampus === currentCount
                        ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                        : "text-amber-700 bg-amber-50 border-amber-200"
                    }`}
                  >
                    Đủ {eligibleCountAtCampus}/{currentCount} tại{" "}
                    {selectedCampus}
                  </span>
                </div>
              )}
            </div>

            {isQuotaExceeded && (
              <div
                role="alert"
                className="p-3.5 rounded-2xl bg-rose-50 border border-rose-300 text-xs text-rose-950 space-y-1 shadow-2xs"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold text-rose-900 leading-snug">
                      Vượt hạn mức mượn tối đa {maxSlots} cuốn — Đã tạm
                      chặn mượn sách!
                    </p>
                    <p className="text-[11px] text-rose-800 leading-relaxed">
                      {remainingQuota > 0
                        ? `Bạn hiện đang mượn/đặt ${activeBorrowCount} cuốn và đang tích chọn ${selectedCount} cuốn chuẩn bị mượn (tổng ${projectedTotal}/${maxSlots} cuốn, vượt ${exceededBy} cuốn). Vui lòng bỏ tích hoặc xóa bớt ít nhất ${exceededBy} cuốn bạn chưa cần mượn để tiếp tục.`
                        : `Bạn đã đạt hạn mức tối đa ${activeBorrowCount}/${maxSlots} cuốn đang mượn/đặt. Vui lòng hoàn trả bớt sách trước khi tạo đơn mượn mới.`}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {campusNotice && (
              <div
                role="alert"
                className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-2 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-bold text-amber-900 leading-snug">
                        {campusNotice.message}
                      </p>
                      {Array.isArray(campusNotice.unavailableBooks) && (
                        <ul className="space-y-0.5 pt-0.5 text-[11px]">
                          {campusNotice.unavailableBooks.map((ub, idx) => (
                            <li key={ub.id || idx} className="text-amber-900">
                              • <strong>{ub.title}</strong>:{" "}
                              {ub._alternativeCampuses?.length > 0
                                ? `Còn tại ${ub._alternativeCampuses.map((a) => `${a.name} (${a.qty})`).join(", ")}`
                                : "Hết hàng trên cả 3 cơ sở"}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCampusNotice(null)}
                    className="p-1 text-amber-600 hover:text-amber-900 cursor-pointer shrink-0"
                    aria-label="Đóng cảnh báo"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {bestCampus &&
                  bestCampus.id !== selectedCampus &&
                  bestCampus.count > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        handleSelectCampus(bestCampus.id, {
                          recheckAllAvailable: true,
                        })
                      }
                      className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px] cursor-pointer transition-colors"
                    >
                      Chuyển sang {bestCampus.name} (Đủ {bestCampus.count}/
                      {currentCount} cuốn)
                    </button>
                  )}
              </div>
            )}

            {currentCount === 0 ? (
              <div className="p-10 text-center bg-white rounded-3xl border border-dashed border-slate-300 shadow-2xs space-y-3">
                <div className="w-16 h-16 rounded-2xl bg-teal-50 border border-teal-100 text-[#00666B] flex items-center justify-center mx-auto shadow-xs">
                  <ShoppingBag className="w-8 h-8 stroke-[1.8]" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Giỏ mượn đang trống
                  </h4>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto leading-relaxed">
                    Khám phá kho giáo trình UTH và thêm tài liệu vào giỏ để hẹn
                    lấy nhanh tại quầy.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {cartItems.map((book, index) => {
                  const idKey = String(book.id ?? book.bookId ?? index);
                  const campusQty = getBookCampusQty(
                    book,
                    selectedCampus,
                    liveStockMap,
                  );
                  const isAvailableAtCampus = campusQty > 0;
                  const isChecked =
                    isAvailableAtCampus && selectedIdSet.has(idKey);
                  const altCampuses = !isAvailableAtCampus
                    ? getAvailableCampusesForBook(book, liveStockMap)
                    : [];

                  return (
                    <div
                      key={book.id || index}
                      onClick={() => handleToggleBook(book)}
                      className={`p-4 rounded-2xl border shadow-xs transition-all flex items-start gap-3 group relative cursor-pointer ${
                        !isAvailableAtCampus
                          ? "bg-rose-50/50 border-rose-200 opacity-85"
                          : isChecked
                            ? "bg-white border-[#00666B]/60 ring-1 ring-[#00666B]/15 hover:shadow-md"
                            : "bg-slate-50/70 border-slate-200/90 hover:border-slate-300"
                      }`}
                    >
                      {/* Checkbox chọn sách muốn mượn */}
                      <div
                        className="pt-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={!isAvailableAtCampus}
                          onChange={() => handleToggleBook(book)}
                          aria-label={`Chọn mượn ${book.title}`}
                          className="w-4 h-4 rounded border-slate-300 text-[#00666B] focus:ring-[#00666B] cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                        />
                      </div>

                      {/* Bìa sách 3D mô phỏng vật lý chân thực */}
                      <div
                        style={{
                          backgroundColor: getBookCoverColor(book),
                        }}
                        className="w-14 h-20 rounded-r-lg rounded-l-xs shadow-md flex flex-col justify-between p-1.5 text-white shrink-0 relative overflow-hidden group-hover:scale-102 transition-transform"
                      >
                        <div className="absolute inset-y-0 left-0 w-1.5 bg-black/25 rounded-l-xs border-r border-white/10" />
                        <div className="text-center pl-1.5 pr-0.5">
                          <span className="text-[7px] font-black tracking-widest text-white/80 block">
                            UTH
                          </span>
                        </div>
                        <div className="text-center px-1 my-auto">
                          <h5 className="text-[8px] font-black uppercase tracking-tight leading-tight line-clamp-3 text-white drop-shadow-xs">
                            {book.title}
                          </h5>
                        </div>
                        <div className="text-center pt-0.5 border-t border-white/20 pl-1.5">
                          <span className="text-[6px] font-mono text-white/80 block">
                            {book.publishYear || "2024"}
                          </span>
                        </div>
                      </div>

                      {/* Thông tin tài liệu */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <span className="text-[9px] font-bold text-teal-800 bg-[#e0eff0] px-2 py-0.5 rounded uppercase tracking-wider">
                            {book.category}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">
                            {book.code || `UTH-BK-${book.id}`}
                          </span>
                        </div>

                        <h4 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                          {book.title}
                        </h4>

                        <p className="text-xs text-slate-600 mt-0.5">
                          Tác giả:{" "}
                          <strong className="text-slate-800 font-semibold">
                            {book.author}
                          </strong>
                        </p>

                        <div className="flex items-center gap-2 mt-2.5 pt-2 border-t border-slate-100 text-[11px] flex-wrap">
                          {isAvailableAtCampus ? (
                            <span className="text-emerald-700 font-semibold flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>
                                Còn {campusQty} cuốn tại {selectedCampus}
                              </span>
                            </span>
                          ) : (
                            <span className="text-rose-700 font-bold flex items-center gap-1">
                              <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                              <span>
                                Hết tại {selectedCampus}
                                {altCampuses.length > 0
                                  ? ` · Còn: ${altCampuses.map((a) => `${a.code} (${a.qty})`).join(", ")}`
                                  : ""}
                              </span>
                            </span>
                          )}
                          <span className="text-slate-300">•</span>
                          <span className="text-slate-500 font-medium">
                            Mượn:{" "}
                            <strong className="text-slate-700">45 ngày</strong>
                          </span>
                        </div>
                      </div>

                      {/* Nút xóa khỏi giỏ */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onRemoveItem) onRemoveItem(book.id);
                        }}
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all cursor-pointer shrink-0 border border-transparent hover:border-rose-200"
                        title="Xóa tài liệu khỏi giỏ mượn"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. CHỌN CƠ SỞ NHẬN SÁCH (3 CARD TƯƠNG TÁC XÚC GIÁC) */}
          {currentCount > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#00666B]" />
                  <span>Chọn Cơ Sở Nhận Tài Liệu</span>
                </h3>
                <span className="text-[11px] text-teal-800 font-semibold">
                  Liên thông 3 cơ sở
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                {campusAvailability.map((campus) => {
                  const isSelected = selectedCampus === campus.id;
                  return (
                    <div
                      key={campus.id}
                      onClick={() => handleSelectCampus(campus.id)}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        isSelected
                          ? "bg-gradient-to-r from-[#e6f4f1] to-white border-[#00666B] ring-2 ring-[#00666B]/20 shadow-xs"
                          : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/80"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-xs font-mono shrink-0 transition-colors ${
                            isSelected
                              ? "bg-[#00666B] text-white shadow-xs"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {campus.code}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="text-xs font-bold text-slate-900 truncate">
                              {campus.name}
                            </h4>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${
                                campus.count === currentCount
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : campus.count > 0
                                    ? "bg-amber-50 text-amber-800 border-amber-200"
                                    : "bg-rose-50 text-rose-700 border-rose-200"
                              }`}
                            >
                              Có sẵn {campus.count}/{currentCount}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {campus.address}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-[10px] font-mono text-slate-500 block">
                          {campus.hours}
                        </span>
                        <div className="flex justify-end mt-1">
                          <div
                            className={`w-4 h-4 rounded-full border flex items-center justify-center transition-all ${
                              isSelected
                                ? "border-[#00666B] bg-[#00666B] text-white"
                                : "border-slate-300 bg-white"
                            }`}
                          >
                            {isSelected && (
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. LÊN LỊCH HẸN NHẬN SÁCH & KHUNG GIỜ PICK & GO */}
          {currentCount > 0 && (
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#00666B]" />
                  <span>Thời Gian Hẹn Lấy Sách Tại Quầy</span>
                </h3>
                <span className="text-[11px] text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                  Giữ tối đa 48h
                </span>
              </div>

              {/* Ngày hẹn lấy */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#00666B]" />
                  <span>Ngày hẹn nhận sách:</span>
                </label>
                <input
                  type="date"
                  min={minDate}
                  max={maxDate}
                  value={pickupDate}
                  onChange={(e) => setPickupDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#00666B] focus:ring-2 focus:ring-[#00666B]/20 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 font-semibold cursor-pointer transition-all"
                />
              </div>

              {/* Chọn Ca / Khung giờ tiếp nhận */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#00666B]" />
                  <span>Khung giờ tiếp nhận tại quầy:</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {timeSlots.map((slot) => {
                    const isSelected = pickupTime === slot.time;
                    const slotStatus = getTimeSlotStatus(
                      slot,
                      pickupDate,
                      selectedCampus,
                    );
                    const isDisabled = slotStatus.disabled;
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => !isDisabled && setPickupTime(slot.time)}
                        className={`p-2.5 rounded-xl border text-center transition-all ${
                          isDisabled
                            ? "bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed opacity-75"
                            : isSelected
                              ? "bg-[#00666B] text-white border-[#00666B] shadow-xs cursor-pointer"
                              : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200 cursor-pointer"
                        }`}
                      >
                        <span className="block text-[11px] font-bold">
                          {slot.label}
                        </span>
                        <span
                          className={`block text-[10px] font-mono mt-0.5 ${
                            isDisabled
                              ? "text-slate-400 line-through"
                              : isSelected
                                ? "text-teal-100"
                                : "text-slate-500"
                          }`}
                        >
                          {slot.time}
                        </span>
                        {isDisabled && slotStatus.label && (
                          <span className="block text-[9px] font-bold text-rose-500 mt-0.5">
                            {slotStatus.label}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {noSlotAvailableForDate ? (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-center justify-between gap-2.5">
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span className="font-semibold leading-snug">
                        Đã hết ca tiếp nhận trong ngày tại{" "}
                        {selectedCampusObj.name}, vui lòng chọn ngày khác.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPickupDate(getLocalIsoDate(1))}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px] shrink-0 cursor-pointer"
                    >
                      Chọn ngày mai
                    </button>
                  </div>
                ) : hasPassedSlotOnDate ? (
                  <p className="text-[11px] text-amber-700 font-medium">
                    • Các ca đã qua giờ bắt đầu hôm nay đã bị khóa; chỉ cho phép
                    đặt các ca kế tiếp.
                  </p>
                ) : null}
              </div>

              {/* Cam kết tiêu chuẩn chất lượng Pick & Go UTH */}
              <div className="p-3.5 bg-gradient-to-r from-teal-50 to-emerald-50/60 rounded-xl border border-teal-200/80 text-xs text-teal-950 space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-[#00666B]">
                  <Zap className="w-4 h-4 fill-amber-400 text-amber-500" />
                  <span>Cam kết chuẩn vận hành Thư viện UTH</span>
                </div>
                <p className="text-[11px] text-teal-900/90 leading-relaxed">
                  • <strong>Bàn giao nhanh chóng:</strong> Thủ thư gom sẵn tài
                  liệu vào khay chờ trước giờ bạn tới.
                </p>
                <p className="text-[11px] text-teal-900/90 leading-relaxed">
                  • <strong>Thời hạn mượn:</strong> 45 ngày (gia hạn trực tuyến
                  tối đa 1 lần, mỗi lần +45 ngày).
                </p>
                <p className="text-[11px] text-teal-900/90 leading-relaxed">
                  • <strong>Bảo lưu đơn:</strong> Hệ thống tự động hủy và phục
                  hồi kho nếu sau 48h không đến lấy.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* ================= FOOTER DRAWER: CTA HÀNH ĐỘNG MẠNH MẼ ================= */}
        {currentCount > 0 && (
          <div className="px-4 py-3 sm:px-5 sm:py-3 bg-white border-t border-slate-200 shadow-[0_-6px_20px_rgba(0,0,0,0.05)] space-y-2 shrink-0">
            {/* Tóm tắt nhanh thông số */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-slate-500 font-medium shrink-0">
                  Điểm nhận:
                </span>
                <strong className="text-slate-900 font-bold truncate">
                  {selectedCampusObj.name}
                </strong>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-slate-500 font-medium">Đã tích:</span>
                <span className="text-sm font-black text-[#00666B] font-mono">
                  {selectedCount}{" "}
                  <span className="text-[11px] font-bold text-slate-500">
                    / {currentCount} cuốn
                  </span>
                </span>
              </div>
            </div>

            {/* Cảnh báo khóa tạo đơn mới khi đang có sách quá hạn / nợ phạt */}
            {overdueBlock.blocked && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-xs text-rose-900 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold text-rose-950">
                      Tạm khóa tạo đơn mượn mới
                    </p>
                    <p className="text-[11px] leading-snug">
                      {overdueBlock.reason}
                    </p>
                  </div>
                </div>
                {overdueBlock.overdueDetailIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsFineQrOpen(true)}
                    className="w-full py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>
                      Quét QR đóng phạt ngay (
                      {overdueBlock.totalFine.toLocaleString("vi-VN")}đ)
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Thông báo lỗi nghiệp vụ BR01 nếu có */}
            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="font-medium leading-snug">{errorMsg}</span>
              </div>
            )}

            {/* Nút bấm Bolder hành động quyết định */}
            {onOpenSchedulePage && (
              <button
                type="button"
                onClick={() => {
                  if (onClose) onClose();
                  onOpenSchedulePage(
                    selectedBooks.length > 0 ? selectedBooks : cartItems,
                  );
                }}
                className="w-full py-2 px-3 rounded-xl border border-teal-600/30 bg-teal-50/70 hover:bg-teal-100/70 text-[#00666B] font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Calendar className="w-3.5 h-3.5 text-[#00666B]" />
                <span>Mở trang chọn lịch hẹn Pick &amp; Go chi tiết</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              disabled={
                isSubmitting ||
                overdueBlock.blocked ||
                selectedCount === 0 ||
                isQuotaExceeded ||
                noSlotAvailableForDate ||
                activeTimeSlotStatus.disabled
              }
              onClick={handleCheckout}
              className="w-full py-2.5 px-4 bg-gradient-to-r from-amber-400 via-amber-300 to-amber-400 hover:from-amber-300 hover:to-amber-200 text-slate-950 font-black text-xs sm:text-[13px] rounded-xl shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed ring-1 ring-amber-400/40 group"
            >
              {isSubmitting ? (
                <span className="flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                  <span>Đang khởi tạo đơn mượn & mã QR...</span>
                </span>
              ) : (
                <>
                  <div className="w-6 h-6 rounded-lg bg-slate-950 text-amber-400 flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                    <Zap className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  </div>
                  <span className="tracking-tight">
                    XÁC NHẬN HẸN LẤY & TẠO MÃ QR NHẬN SÁCH
                  </span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </>
              )}
            </button>

            {/* Tùy chọn chuyển sang trang toàn màn hình CheckoutSchedulePage */}
            {onOpenFullCheckout && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFullCheckout();
                }}
                className="w-full py-1.5 px-3 bg-teal-50 hover:bg-teal-100/80 text-[#00666B] text-[11px] font-bold rounded-xl border border-teal-200 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Mở trang đối soát &amp; lên lịch chi tiết</span>
              </button>
            )}
          </div>
        )}
      </div>

      <OverdueFineQrModal
        isOpen={isFineQrOpen}
        borrowDetailIds={overdueBlock.overdueDetailIds}
        onClose={() => setIsFineQrOpen(false)}
        onShowToast={onShowToast}
      />
    </div>
  );
}
