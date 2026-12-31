import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  MapPin,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  ShoppingBag,
  Trash2,
  ArrowLeft,
  QrCode,
  AlertTriangle,
  X,
} from "lucide-react";
import borrowApi, { MAX_BOOKS_PER_STUDENT } from "../services/borrowApi";
import bookApi from "../services/bookApi";
import OverdueFineQrModal from "../components/common/OverdueFineQrModal";
import {
  UTH_CAMPUSES,
  PICKUP_TIME_SLOTS,
  getLocalIsoDate,
  getTimeSlotStatus,
  getFirstAvailableSlot,
  getBookCampusQty,
  getAvailableCampusesForBook,
  evaluateCartForCampus,
} from "../utils/campusStock";
import { APP_EVENTS } from '../utils/appEvents';
import { getBookCoverColor } from "../utils/bookCoverTheme";
import { useRealtimeSync } from "../services/realtimeSync";

/**
 * CheckoutSchedulePage - Màn hình Xác nhận Đơn mượn & Đặt lịch hẹn Pick & Go (TV3 - Desktop)
 * Tuân thủ đầy đủ các quy tắc nghiệp vụ BR01 - BR08 của Thư viện UTH:
 * - BR01: Quản lý hạn mức tối đa 20 cuốn / sinh viên. Chặn nếu có nợ phạt.
 * - BR02: Thời hạn mượn mặc định 45 ngày kể từ khi nhận sách tại quầy.
 * - BR03: Quy định gia hạn online tối đa 1 lần (+45 ngày/lần).
 * - BR04: Minh bạch tiền phạt 5.000 VNĐ / ngày / cuốn nếu trễ hạn.
 * - BR05: Cảnh báo thời gian giữ sách tối đa 48 giờ tại quầy trước khi tự động hủy.
 * - Bảng tóm tắt tài liệu, chọn 3 cơ sở đào tạo UTH, chọn ngày & khung giờ hẹn nhận, và xuất mã QR.
 */
export default function CheckoutSchedulePagePC({
  cartItems = [],
  activeBorrowCount: initialActiveBorrowCount = 0,
  onRemoveItem,
  onClearCart,
  onCheckoutSuccess,
  onBackToCatalog,
  onOpenQrModal,
  onShowToast,
}) {
  // 1. Chọn cơ sở nhận sách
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

  // 2. Chọn ngày nhận sách (Mặc định hôm nay)
  const [pickupDate, setPickupDate] = useState(() => getLocalIsoDate(0));

  // 3. Chọn khung giờ nhận sách
  const [pickupTimeSlot, setPickupTimeSlot] = useState(
    () =>
      getFirstAvailableSlot(PICKUP_TIME_SLOTS, getLocalIsoDate(0), "CS1")?.id ||
      "",
  );
  const [studentNote, setStudentNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [overdueBlock, setOverdueBlock] = useState({
    blocked: false,
    reason: "",
    overdueDetailIds: [],
    totalFine: 0,
  });
  const [isFineQrOpen, setIsFineQrOpen] = useState(false);

  const campuses = UTH_CAMPUSES;

  // Khung giờ hẹn lấy
  const timeSlots = PICKUP_TIME_SLOTS;

  const cartIdsKey = useMemo(
    () => (cartItems || []).map((b) => String(b.id ?? b.bookId)).join(","),
    [cartItems],
  );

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
      return [...kept, ...newlyAdded];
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
    const campusObj = campuses.find((c) => c.id === campusId) || campuses[0];
    const manualSet = recheckAllAvailable
      ? new Set()
      : new Set(manuallyUncheckedIds.map(String));
    if (recheckAllAvailable) {
      setManuallyUncheckedIds([]);
    }

    const nextSelectedIds = evaluation.availableBooks
      .map((b) => String(b.id ?? b.bookId))
      .filter((id) => !manualSet.has(id));
    setSelectedBookIds(nextSelectedIds);

    if (evaluation.unavailableBooks.length > 0 && notifyUser) {
      setCampusNotice({
        campusCode: campusId,
        campusName: campusObj.name,
        unavailableBooks: evaluation.unavailableBooks,
        message: `${campusObj.name} hiện không có tồn kho cho ${evaluation.unavailableBooks.length} cuốn:`,
      });
      if (onShowToast) {
        onShowToast(
          `${campusObj.name} không còn tồn kho ${evaluation.unavailableBooks.length} cuốn — đã tự động bỏ tích!`,
        );
      }
    } else if (evaluation.unavailableBooks.length === 0) {
      setCampusNotice(null);
    }
    return evaluation;
  };

  useEffect(() => {
    const matchedSlot = timeSlots.find((s) => s.id === pickupTimeSlot);
    const isCurrentInvalid =
      !matchedSlot ||
      getTimeSlotStatus(matchedSlot, pickupDate, selectedCampus).disabled;
    if (isCurrentInvalid) {
      const nextSlot = getFirstAvailableSlot(
        timeSlots,
        pickupDate,
        selectedCampus,
      );
      const nextId = nextSlot ? nextSlot.id : "";
      if (pickupTimeSlot !== nextId) {
        setPickupTimeSlot(nextId);
      }
    }
  }, [pickupDate, selectedCampus, pickupTimeSlot]); // eslint-disable-line react-hooks/exhaustive-deps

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
    { intervalMs: 10000, enabled: cartItems.length > 0 }
  );

  useEffect(() => {
    if (!cartItems || cartItems.length === 0) return undefined;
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
  }, [cartIdsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const campusAvailability = campuses.map((c) => {
    const res = evaluateCartForCampus(cartItems, c.id, liveStockMap);
    return {
      ...c,
      count: res.availableBooks.length,
      missingCount: res.unavailableBooks.length,
    };
  });
  const bestCampus = campusAvailability.reduce(
    (best, cur) => (cur.count > best.count ? cur : best),
    campusAvailability[0],
  );

  const selectedIdSet = new Set(selectedBookIds.map(String));
  const selectedBooks = cartItems.filter(
    (b) =>
      selectedIdSet.has(String(b.id ?? b.bookId)) &&
      getBookCampusQty(b, selectedCampus, liveStockMap) > 0,
  );
  const eligibleCountAtCampus = cartItems.filter(
    (b) => getBookCampusQty(b, selectedCampus, liveStockMap) > 0,
  ).length;
  const maxSlots = MAX_BOOKS_PER_STUDENT;
  const projectedTotal = activeBorrowCount + selectedBooks.length;
  const remainingQuota = Math.max(0, maxSlots - activeBorrowCount);
  const exceededBy = Math.max(0, projectedTotal - maxSlots);
  const isQuotaExceeded = projectedTotal > maxSlots;

  useEffect(() => {
    setActiveBorrowCount(Math.max(0, Number(initialActiveBorrowCount) || 0));
  }, [initialActiveBorrowCount]);

  useEffect(() => {
    let cancelled = false;
    const refreshActiveCount = () => {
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
    refreshActiveCount();
    window.addEventListener(APP_EVENTS.ORDERS_CHANGED, refreshActiveCount);
    return () => {
      cancelled = true;
      window.removeEventListener(APP_EVENTS.ORDERS_CHANGED, refreshActiveCount);
    };
  }, []);

  const prevExceededRef = useRef(false);
  useEffect(() => {
    if (isQuotaExceeded && !prevExceededRef.current && onShowToast) {
      onShowToast(
        remainingQuota > 0
          ? `Vượt hạn mức ${maxSlots} cuốn (đang mượn ${activeBorrowCount} + chuẩn bị mượn ${selectedBooks.length}). Vui lòng bỏ tích bớt ${exceededBy} cuốn!`
          : `Bạn đã đạt tối đa ${activeBorrowCount}/${maxSlots} cuốn đang mượn. Không thể mượn thêm khi chưa trả sách.`,
      );
    }
    prevExceededRef.current = isQuotaExceeded;
  }, [
    isQuotaExceeded,
    activeBorrowCount,
    selectedBooks.length,
    exceededBy,
    remainingQuota,
    maxSlots,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedCampusObj =
    campuses.find((c) => c.id === selectedCampus) || campuses[0];
  const selectedTimeSlotObj =
    timeSlots.find((t) => t.id === pickupTimeSlot) || timeSlots[0];
  const selectedTimeSlotStatus = getTimeSlotStatus(
    selectedTimeSlotObj,
    pickupDate,
    selectedCampus,
  );
  const firstAvailableSlotForDate = getFirstAvailableSlot(
    timeSlots,
    pickupDate,
    selectedCampus,
  );
  const noSlotAvailableForDate = !firstAvailableSlotForDate;
  const hasPassedSlotOnDate = timeSlots.some(
    (slot) =>
      getTimeSlotStatus(slot, pickupDate, selectedCampus).reason === "PASSED",
  );

  const handleSelectCampus = (campusId, options = {}) => {
    setSelectedCampus(campusId);
    setErrorMessage("");
    const matchedSlot = timeSlots.find((s) => s.id === pickupTimeSlot);
    if (
      !matchedSlot ||
      getTimeSlotStatus(matchedSlot, pickupDate, campusId).disabled
    ) {
      const nextSlot = getFirstAvailableSlot(timeSlots, pickupDate, campusId);
      setPickupTimeSlot(nextSlot ? nextSlot.id : "");
    }
    applyCampusValidation(campusId, liveStockMap, true, options);
  };

  const handleToggleBook = (book) => {
    const idKey = String(book.id ?? book.bookId);
    const campusQty = getBookCampusQty(book, selectedCampus, liveStockMap);
    if (campusQty <= 0) {
      const alts = getAvailableCampusesForBook(book, liveStockMap);
      const altText =
        alts.length > 0
          ? `Hiện còn tại: ${alts.map((a) => `${a.name} (${a.qty})`).join(", ")}`
          : "Hiện hết hàng trên cả 3 cơ sở";
      setCampusNotice({
        campusCode: selectedCampus,
        campusName: selectedCampusObj.name,
        unavailableBooks: [{ ...book, _alternativeCampuses: alts }],
        message: `Cuốn "${book.title}" không có tồn kho tại ${selectedCampusObj.name} (${altText}).`,
      });
      if (onShowToast)
        onShowToast(
          `${selectedCampusObj.name} không có tồn kho cho "${book.title}".`,
        );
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

  const handleToggleAllEligible = () => {
    const eligibleIds = cartItems
      .filter((b) => getBookCampusQty(b, selectedCampus, liveStockMap) > 0)
      .map((b) => String(b.id ?? b.bookId));
    if (eligibleIds.length === 0) return;
    const allSelected = eligibleIds.every((id) => selectedIdSet.has(id));
    if (allSelected) {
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

  // Tính toán ngày mượn hợp lệ (từ hôm nay đến 45 ngày tới)
  const [minDate] = useState(() => getLocalIsoDate(0));
  const [maxDate] = useState(() => getLocalIsoDate(7));

  // Xử lý xác nhận đặt mượn
  const handleConfirmOrder = async (e) => {
    e.preventDefault();
    if (cartItems.length === 0) return;
    if (overdueBlock.blocked) {
      setErrorMessage(
        overdueBlock.reason ||
          "Bạn đang có sách quá hạn chưa đóng phạt. Vui lòng thanh toán phạt qua mã QR trước khi tạo đơn mượn mới!",
      );
      return;
    }
    if (selectedBooks.length === 0) {
      setErrorMessage(
        "Vui lòng tích chọn ít nhất 1 cuốn sách có tồn kho tại cơ sở đã chọn để tạo đơn mượn!",
      );
      return;
    }
    if (isQuotaExceeded) {
      setErrorMessage(
        remainingQuota > 0
          ? `Vượt hạn mức mượn tối đa ${maxSlots} cuốn. Hiện bạn đang mượn/đặt ${activeBorrowCount} cuốn và chọn ${selectedBooks.length} cuốn (tổng ${projectedTotal}/${maxSlots}). Vui lòng bỏ tích hoặc xóa bớt ít nhất ${exceededBy} cuốn!`
          : `Bạn đã đạt hạn mức tối đa ${activeBorrowCount}/${maxSlots} cuốn đang mượn/đặt. Vui lòng hoàn trả bớt sách trước khi tạo đơn mượn mới.`,
      );
      return;
    }
    if (noSlotAvailableForDate) {
      setErrorMessage(
        `Đã hết ca tiếp nhận trong ngày tại ${selectedCampusObj.name}, vui lòng chọn ngày khác.`,
      );
      return;
    }
    if (selectedTimeSlotStatus.disabled) {
      setErrorMessage(
        "Khung giờ tiếp nhận đã qua giờ hoặc không khả dụng. Vui lòng chọn ca tiếp theo hoặc ngày khác!",
      );
      return;
    }

    setIsSubmitting(true);
    setErrorMessage("");

    try {
      // 1. Kiểm tra quy định BR01 (Chặn nếu có nợ phạt hoặc vượt hạn mức 20 cuốn)
      const eligibility = await borrowApi.checkStudentBorrowEligibility({
        addingCount: selectedBooks.length,
      });

      if (!eligibility.eligible && eligibility.reason) {
        setErrorMessage(eligibility.reason);
        setIsSubmitting(false);
        return;
      }

      // 2. Gửi yêu cầu đặt mượn lên Spring Boot (/api/borrows/create)
      const result = await borrowApi.createBorrowOrder({
        bookIds: selectedBooks.map((b) => Number(b.id || b.bookId)),
        pickupDate,
        pickupCampus: selectedCampus,
        pickupTimeSlot: selectedTimeSlotObj.id,
        note: `Cơ sở ${selectedCampusObj.code} - ${selectedTimeSlotObj.time}${studentNote ? " - " + studentNote : ""}`,
      });

      const orderCode =
        result.orderCode ||
        `OD-UTH-2026-${Math.floor(1000 + Math.random() * 9000)}`;
      const newOrder = {
        code: orderCode,
        orderCode,
        orderId: result.orderId || Math.floor(100 + Math.random() * 900),
        pickupDate: `${pickupDate} (${selectedTimeSlotObj.time})`,
        pickupCampus: selectedCampus,
        campus: `${selectedCampusObj.name} - ${selectedCampusObj.address}`,
        pickupAddress: selectedCampusObj.address,
        pickupCounter: selectedCampusObj.counter,
        dueDate: result.expectedDueDate
          ? `${String(result.expectedDueDate).split("-").reverse().join("/")} (45 ngày)`
          : "45 ngày kể từ khi ký nhận tại quầy",
        books: [...selectedBooks],
        totalBooks: selectedBooks.length,
        status: result.status || "NEW",
        studentNote: studentNote.trim(),
        createdAt: new Date().toLocaleDateString("vi-VN"),
        expireTime48h: "48 giờ sau khi đơn được soạn sẵn",
        qrCodeBase64: result.qrCodeBase64,
      };

      setIsSubmitting(false);

      if (onCheckoutSuccess) {
        onCheckoutSuccess(newOrder);
      }
      if (onOpenQrModal) {
        onOpenQrModal(newOrder);
      }
      if (onBackToCatalog) {
        onBackToCatalog();
      }
    } catch (error) {
      setIsSubmitting(false);
      refreshLiveStock(true);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("uth-orders-changed"));
      }
      setErrorMessage(
        error?.message ||
          "Không thể tạo đơn đặt mượn sách. Vui lòng kiểm tra lại!",
      );
    }
  };

  /* ==================== TRƯỜNG HỢP 2: GIỎ SÁCH ĐANG TRỐNG ==================== */
  if (cartItems.length === 0) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-6 select-none animate-in fade-in duration-200">
        <div className="w-20 h-20 rounded-3xl bg-teal-50 text-[#00666B] flex items-center justify-center mx-auto shadow-sm border border-teal-100">
          <ShoppingBag className="w-9 h-9 stroke-[1.8]" />
        </div>
        <div className="space-y-2">
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 font-heading">
            Giỏ Mượn Của Bạn Đang Trống
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
            Bạn chưa chọn cuốn sách nào vào giỏ mượn Pick &amp; Go. Hãy khám phá
            kho giáo trình UTH để chọn tối đa 20 đầu sách mượn về nhà.
          </p>
        </div>
        <button
          type="button"
          onClick={onBackToCatalog}
          className="inline-flex items-center gap-2 px-6 py-3.5 bg-[#00666B] hover:bg-[#005458] text-white text-xs font-bold rounded-2xl transition-all cursor-pointer shadow-md hover:shadow-lg active:scale-95"
        >
          <BookOpen className="w-4 h-4" />
          <span>Khám phá kho giáo trình UTH ngay</span>
        </button>
      </div>
    );
  }

  /* ==================== TRƯỜNG HỢP 3: MÀN HÌNH XÁC NHẬN ĐƠN VÀ LÊN LỊCH ==================== */
  return (
    <div className="space-y-8 select-none animate-in fade-in duration-200">
      {/* 1. Header Trang Đặt lịch hẹn */}
      <div className="bg-gradient-to-br from-[#002e32] via-[#00474b] to-[#002528] rounded-3xl p-6 sm:p-8 border border-teal-700/60 shadow-xl text-white relative overflow-hidden">
        <div className="absolute -top-16 -right-16 w-80 h-80 bg-teal-400/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-16 -left-16 w-80 h-80 bg-amber-400/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-teal-200/80">
              <button
                type="button"
                onClick={onBackToCatalog}
                className="hover:text-white transition-colors cursor-pointer flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kho giáo trình</span>
              </button>
              <span className="text-teal-400/60">/</span>
              <span className="text-teal-100 font-bold">Xác nhận đơn mượn</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-white font-heading tracking-tight drop-shadow-xs">
              Xác Nhận Đơn Mượn &amp; Lên Lịch Pick &amp; Go
            </h1>

            <p className="text-xs sm:text-sm text-teal-100/90 max-w-2xl leading-relaxed">
              Thủ thư sẽ gom sẵn tài liệu ra khay tiếp nhận riêng tại cơ sở đào
              tạo bạn chọn. Nhận sách bằng mã QR tại quầy trong dưới 30 giây.
            </p>
          </div>

          <div className="grid grid-cols-2 items-stretch gap-3 shrink-0">
            <div
              className={`px-4 py-2.5 backdrop-blur-md rounded-2xl border text-center flex flex-col items-center justify-center ${
                isQuotaExceeded
                  ? "bg-rose-500/20 border-rose-300/60"
                  : "bg-white/10 border-white/15"
              }`}
            >
              <span className="text-[10px] font-bold uppercase tracking-wider text-teal-200/80 block">
                Hạn mức mượn
              </span>
              <strong
                className={`text-sm font-black font-mono ${
                  isQuotaExceeded ? "text-rose-200" : "text-amber-300"
                }`}
              >
                {projectedTotal} / {maxSlots} cuốn
              </strong>
              <span className="text-[10px] text-teal-100/85 block mt-0.5">
                Đang mượn {activeBorrowCount} + chọn {selectedBooks.length}
              </span>
            </div>
            <div className="px-4 py-2.5 bg-white/10 backdrop-blur-md rounded-2xl border border-white/15 text-center flex flex-col items-center justify-center">
              <span className="text-[10px] font-bold uppercase tracking-wider text-teal-200/80 block">
                Thời Hạn Mượn
              </span>
              <strong className="text-sm font-black text-amber-300 font-mono">
                45 ngày
              </strong>
            </div>
          </div>
        </div>
      </div>

      {/* 2. BỐ CỤC 2 CỘT: CỘT BẢNG TÀI LIỆU (TRÁI) + CỘT CHỌN LỊCH HẸN & CƠ SỞ (PHẢI) */}
      <form
        onSubmit={handleConfirmOrder}
        className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start"
      >
        {/* ================= CỘT TRÁI (7 CỘT): BẢNG TÓM TẮT TÀI LIỆU ================= */}
        <div className="xl:col-span-7 space-y-6">
          <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-teal-50 text-[#00666B] flex items-center justify-center font-bold">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900 font-heading">
                    Danh Sách Giáo Trình Mượn (Đã tích {selectedBooks.length}/
                    {cartItems.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tích chọn các cuốn muốn mượn và kiểm tra tồn kho tại{" "}
                    {selectedCampusObj.name}
                  </p>
                </div>
              </div>

              {onClearCart && (
                <button
                  type="button"
                  onClick={onClearCart}
                  className="text-xs text-rose-600 hover:text-rose-700 font-bold hover:underline cursor-pointer"
                >
                  Xóa toàn bộ giỏ
                </button>
              )}
            </div>

            {/* Cảnh báo vượt hạn mức 20 cuốn BR01 */}
            {isQuotaExceeded && (
              <div
                role="alert"
                className="mx-5 mt-4 p-4 rounded-2xl bg-rose-50 border border-rose-300 text-xs text-rose-950 space-y-1"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <strong className="text-rose-900 block">
                      Vượt hạn mức mượn tối đa {maxSlots} cuốn — Đã tạm
                      chặn mượn sách!
                    </strong>
                    <p className="text-[11px] text-rose-800 leading-relaxed">
                      {remainingQuota > 0
                        ? `Bạn hiện đang mượn/đặt ${activeBorrowCount} cuốn và đang tích chọn ${selectedBooks.length} cuốn chuẩn bị mượn (tổng ${projectedTotal}/${maxSlots} cuốn, vượt ${exceededBy} cuốn). Vui lòng bỏ tích hoặc xóa bớt ít nhất ${exceededBy} cuốn chưa cần mượn để tiếp tục.`
                        : `Bạn đã đạt hạn mức tối đa ${activeBorrowCount}/${maxSlots} cuốn đang mượn/đặt. Vui lòng hoàn trả bớt sách trước khi tạo đơn mượn mới.`}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Thông báo tự động bỏ tích khi cơ sở không có tồn kho */}
            {campusNotice && (
              <div
                role="alert"
                className="mx-5 mt-4 p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-2 shadow-2xs"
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
                          {campusNotice.unavailableBooks.map((ub, i) => (
                            <li key={ub.id || i} className="text-amber-900">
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
                    aria-label="Đóng thông báo"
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
                      {cartItems.length} cuốn)
                    </button>
                  )}
              </div>
            )}

            {/* Bảng tóm tắt tài liệu */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200/70 text-slate-600 uppercase text-[10px] font-extrabold tracking-wider">
                    <th className="py-3 px-2.5 pl-4 text-center">
                      <input
                        type="checkbox"
                        checked={
                          eligibleCountAtCampus > 0 &&
                          selectedBooks.length === eligibleCountAtCampus
                        }
                        disabled={eligibleCountAtCampus === 0}
                        onChange={handleToggleAllEligible}
                        aria-label="Chọn tất cả sách khả dụng tại cơ sở"
                        className="rounded border-slate-300 text-[#00666B] focus:ring-[#00666B] cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-2.5">STT</th>
                    <th className="py-3 px-2.5">Tài liệu / Giáo trình</th>
                    <th className="py-3 px-2.5">Chuyên ngành</th>
                    <th className="py-3 px-2.5">Vị trí kệ</th>
                    <th className="py-3 px-2.5 text-center">
                      Kho tại {selectedCampus}
                    </th>
                    <th className="py-3 px-2.5 pr-4 text-center">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cartItems.map((book, idx) => {
                    const idKey = String(book.id ?? book.bookId ?? idx);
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
                      <tr
                        key={book.id || idx}
                        onClick={() => handleToggleBook(book)}
                        className={`transition-colors cursor-pointer ${
                          !isAvailableAtCampus
                            ? "bg-rose-50/60 opacity-85"
                            : isChecked
                              ? "bg-teal-50/30 hover:bg-teal-50/50"
                              : "hover:bg-slate-50/70"
                        }`}
                      >
                        <td
                          className="py-3.5 px-2.5 pl-4 text-center"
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
                        </td>
                        <td className="py-3.5 px-2.5 font-mono text-slate-400 font-bold">
                          {String(idx + 1).padStart(2, "0")}
                        </td>
                        <td className="py-3.5 px-2.5 min-w-[160px]">
                          <div className="flex items-start gap-2.5">
                            <div
                              style={{
                                backgroundColor: getBookCoverColor(book),
                              }}
                              className="w-9 h-12 rounded-md text-white p-1 flex flex-col justify-between shrink-0 shadow-xs"
                            >
                              <span className="text-[6px] font-bold text-center block">
                                UTH
                              </span>
                              <span className="text-[5px] font-black uppercase text-center line-clamp-1">
                                {book.title}
                              </span>
                              <span className="text-[5px] text-center opacity-80 block">
                                {book.publishYear || "2024"}
                              </span>
                            </div>
                            <div className="min-w-0 flex-1">
                              <h4 className="font-bold text-slate-900 line-clamp-2 leading-snug">
                                {book.title}
                              </h4>
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                Tác giả:{" "}
                                <span className="font-semibold text-slate-700">
                                  {book.author}
                                </span>
                              </p>
                              <span className="text-[10px] font-mono text-slate-400 block mt-0.5">
                                Mã: {book.code}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-2.5">
                          <span className="inline-block text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-teal-50 text-[#00666B] border border-teal-200/60">
                            {book.category}
                          </span>
                        </td>
                        <td className="py-3.5 px-2.5">
                          <div className="flex items-start gap-1 text-[11px] text-slate-600 font-medium">
                            <MapPin className="w-3 h-3 text-[#00666B] shrink-0 mt-0.5" />
                            <span>{book.location || "Khu CNTT · Kệ A2"}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-2.5 text-center">
                          {isAvailableAtCampus ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 whitespace-nowrap">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                              <span>Còn {campusQty} cuốn</span>
                            </span>
                          ) : (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200 whitespace-nowrap">
                                Hết tại {selectedCampus}
                              </span>
                              {altCampuses.length > 0 && (
                                <span className="block text-[10px] text-slate-500">
                                  Còn:{" "}
                                  {altCampuses
                                    .map((a) => `${a.code} (${a.qty})`)
                                    .join(", ")}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td
                          className="py-3.5 px-2.5 pr-4 text-center whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {onRemoveItem && (
                            <button
                              type="button"
                              onClick={() => onRemoveItem(book.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                              title="Xóa tài liệu khỏi đơn"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Thông tin chính sách mượn trả rõ ràng */}
            <div className="p-4 bg-slate-50/70 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Thời hạn mượn: <strong>45 ngày</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#00666B] shrink-0" />
                <span>
                  Gia hạn trực tuyến: <strong>+45 ngày</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  Phạt quá hạn: <strong>5.000đ/ngày</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Khối Ghi chú của sinh viên */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-xs space-y-3">
            <label
              htmlFor="student-note"
              className="block text-xs font-bold text-slate-900 uppercase tracking-wider"
            >
              Ghi chú cho thủ thư soạn sách (Tùy chọn)
            </label>
            <textarea
              id="student-note"
              value={studentNote}
              onChange={(e) => setStudentNote(e.target.value)}
              placeholder="Ví dụ: Em muốn lấy thêm đĩa CD kèm theo cuốn Lập trình Python, hoặc nhờ thủ thư kiểm tra năm xuất bản mới nhất..."
              rows={2}
              className="w-full text-xs p-3.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#00666B] focus:border-transparent placeholder:text-slate-400"
            />
          </div>
        </div>

        {/* ================= CỘT PHẢI (5 CỘT): CHỌN CƠ SỞ & LÊN LỊCH HẸN ================= */}
        <div className="xl:col-span-5 space-y-6">
          <div className="bg-white rounded-3xl border border-slate-200/90 p-6 shadow-md space-y-6 xl:sticky xl:top-24">
            <div className="border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#00666B]" />
                <h3 className="font-heading font-black text-lg text-slate-900">
                  Lên Lịch Hẹn Nhận Sách
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Chọn cơ sở, ngày và khung giờ bạn sẽ đến quét QR nhận tài liệu
              </p>
            </div>

            {/* 1. Chọn Cơ sở UTH */}
            <div className="space-y-3">
              <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center justify-between">
                <span>1. Chọn Cơ sở thư viện UTH</span>
                <span className="text-[10px] text-teal-700 font-mono font-bold">
                  3 Cơ sở
                </span>
              </label>

              <div className="space-y-2.5">
                {campusAvailability.map((campus) => {
                  const isSelected = selectedCampus === campus.id;
                  return (
                    <div
                      key={campus.id}
                      onClick={() => handleSelectCampus(campus.id)}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-start gap-3 ${
                        isSelected
                          ? "border-[#00666B] bg-teal-50/50 shadow-xs ring-2 ring-[#00666B]/20"
                          : "border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/60"
                      }`}
                    >
                      <input
                        type="radio"
                        name="campus"
                        checked={isSelected}
                        onChange={() => handleSelectCampus(campus.id)}
                        className="mt-1 text-[#00666B] focus:ring-[#00666B] cursor-pointer"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <strong className="text-xs font-bold text-slate-900">
                            {campus.name}
                          </strong>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              campus.count === cartItems.length
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : campus.count > 0
                                  ? "bg-amber-50 text-amber-800 border-amber-200"
                                  : "bg-rose-50 text-rose-700 border-rose-200"
                            }`}
                          >
                            Đủ {campus.count}/{cartItems.length} cuốn
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                          {campus.address}
                        </p>
                        <span className="text-[10px] font-mono text-[#00666B] block mt-1 font-semibold">
                          Giờ phục vụ: {campus.scheduleHours || campus.hours}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2. Chọn Ngày nhận sách */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <label
                htmlFor="pickup-date-input"
                className="block text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center justify-between"
              >
                <span>2. Ngày hẹn lấy sách</span>
                <span className="text-[10px] text-slate-400 font-medium">
                  Tối đa trong 45 ngày
                </span>
              </label>

              <div className="relative">
                <input
                  id="pickup-date-input"
                  type="date"
                  min={minDate}
                  max={maxDate}
                  value={pickupDate}
                  onChange={(e) => setPickupDate(e.target.value)}
                  className="w-full text-xs font-bold font-mono p-3 rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00666B] cursor-pointer"
                  required
                />
              </div>
            </div>

            {/* 3. Chọn Khung giờ nhận */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider">
                3. Khung giờ tiếp nhận Pick &amp; Go
              </label>

              <div className="space-y-2">
                {timeSlots.map((slot) => {
                  const isSelected = pickupTimeSlot === slot.id;
                  const slotStatus = getTimeSlotStatus(
                    slot,
                    pickupDate,
                    selectedCampus,
                  );
                  const isSlotDisabled = slotStatus.disabled;

                  return (
                    <div
                      key={slot.id}
                      onClick={() => {
                        if (!isSlotDisabled) setPickupTimeSlot(slot.id);
                      }}
                      className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                        isSlotDisabled
                          ? "opacity-55 cursor-not-allowed bg-slate-100 border-slate-200"
                          : isSelected
                            ? "border-[#00666B] bg-teal-50/60 shadow-xs cursor-pointer"
                            : "border-slate-200 hover:bg-slate-50 cursor-pointer"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="timeSlot"
                          checked={isSelected}
                          disabled={isSlotDisabled}
                          onChange={() => setPickupTimeSlot(slot.id)}
                          className="text-[#00666B] focus:ring-[#00666B] cursor-pointer disabled:cursor-not-allowed"
                        />
                        <div>
                          <strong
                            className={`text-xs font-bold block ${isSlotDisabled ? "text-slate-500 line-through" : "text-slate-900"}`}
                          >
                            {slot.label} ({slot.time})
                          </strong>
                          <span className="text-[11px] text-slate-500 block">
                            {slot.desc}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 ${
                          isSlotDisabled && slotStatus.reason === "PASSED"
                            ? "text-rose-700 bg-rose-50 border-rose-200"
                            : "text-slate-600 bg-white border-slate-200"
                        }`}
                      >
                        {isSlotDisabled && slotStatus.label
                          ? slotStatus.label
                          : slot.badge}
                      </span>
                    </div>
                  );
                })}
              </div>

              {noSlotAvailableForDate ? (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-center justify-between gap-2.5">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span className="text-[11px] font-semibold leading-snug">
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

            {/* 4. Cảnh báo cam kết giữ chỗ 48h (BR05) */}
            <div className="p-3.5 bg-amber-50 rounded-2xl border border-amber-200/90 text-xs text-amber-900 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Lưu ý quan trọng về đơn mượn</span>
              </div>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                Đơn hàng sẽ được tự động hủy và sách chuyển lại về kho chung nếu
                bạn không đến quét QR nhận sách trong vòng{" "}
                <strong>48 giờ</strong> kể từ thời điểm hẹn.
              </p>
            </div>

            {/* Cảnh báo khóa tạo đơn mới khi đang có sách quá hạn / nợ phạt */}
            {overdueBlock.blocked && (
              <div className="p-3.5 bg-rose-50 rounded-2xl border border-rose-300 text-xs text-rose-900 space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold text-rose-950">
                      Chức năng đặt mượn mới đang bị khóa
                    </p>
                    <p className="text-[11px] leading-relaxed">
                      {overdueBlock.reason}
                    </p>
                  </div>
                </div>
                {overdueBlock.overdueDetailIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsFineQrOpen(true)}
                    className="w-full py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>
                      Quét QR đóng phạt ngay (
                      {overdueBlock.totalFine.toLocaleString("vi-VN")}đ)
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Thông báo lỗi nghiệp vụ BR01 nếu có */}
            {errorMessage && (
              <div className="p-3.5 bg-rose-50 rounded-2xl border border-rose-200 text-xs text-rose-800 space-y-1 animate-in fade-in duration-200">
                <div className="flex items-center gap-2 font-bold text-rose-900">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>Không thể tạo đơn mượn</span>
                </div>
                <p className="text-[11px] text-rose-700 leading-relaxed font-medium">
                  {errorMessage}
                </p>
              </div>
            )}

            {/* 5. Nút Xác nhận tạo đơn */}
            <div className="space-y-2 pt-2">
              <button
                type="submit"
                disabled={
                  isSubmitting ||
                  overdueBlock.blocked ||
                  selectedBooks.length === 0 ||
                  isQuotaExceeded ||
                  noSlotAvailableForDate ||
                  selectedTimeSlotStatus.disabled
                }
                className={`w-full py-3.5 px-4 rounded-2xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${
                  isSubmitting
                    ? "bg-slate-400 text-white cursor-wait"
                    : "bg-[#00666B] hover:bg-[#005458] text-white hover:shadow-lg"
                }`}
              >
                {isSubmitting ? (
                  <>
                    <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                    <span>Đang tạo đơn &amp; mã QR...</span>
                  </>
                ) : (
                  <>
                    <QrCode className="w-4 h-4 stroke-[2.2]" />
                    <span>Xác nhận đặt mượn &amp; Xuất mã QR</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onBackToCatalog}
                className="w-full py-2.5 text-xs text-slate-600 hover:text-slate-900 font-bold hover:underline cursor-pointer"
              >
                Quay lại kho sách để chọn thêm
              </button>
            </div>
          </div>
        </div>
      </form>

      <OverdueFineQrModal
        isOpen={isFineQrOpen}
        borrowDetailIds={overdueBlock.overdueDetailIds}
        onClose={() => setIsFineQrOpen(false)}
        onShowToast={onShowToast}
      />
    </div>
  );
}
