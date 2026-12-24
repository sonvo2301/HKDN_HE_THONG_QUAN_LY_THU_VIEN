import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import {
  X,
  Trash2,
  Calendar,
  Clock,
  MapPin,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Zap,
  ShoppingBag,
  Check,
  Plus,
  RotateCcw,
  ChevronDown,
  Loader2,
  Compass,
} from "lucide-react";
import borrowApi, { MAX_BOOKS_PER_STUDENT } from "../../services/borrowApi";
import bookApi from "../../services/bookApi";
import OverdueFineQrModal from "../common/OverdueFineQrModal";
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

const CAMPUSES = UTH_CAMPUSES;

const TIME_SLOTS = PICKUP_TIME_SLOTS;

const COVER_BG_CLASSES = [
  "bg-[#00595e]",
  "bg-[#0f4c81]",
  "bg-[#065f46]",
  "bg-[#1e3a8a]",
  "bg-[#4c1d95]",
  "bg-[#7c2d12]",
];

const WEEKDAY_SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

function buildQuickDates() {
  const list = [];
  const base = new Date();
  for (let offset = 0; offset < 5; offset += 1) {
    const d = new Date(base);
    d.setDate(base.getDate() + offset);
    const iso = getLocalIsoDate(offset, base);
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    let dayLabel = WEEKDAY_SHORT[d.getDay()];
    if (offset === 0) dayLabel = "Hôm nay";
    if (offset === 1) dayLabel = "Ngày mai";
    list.push({
      iso,
      dayLabel,
      dateLabel: `${dd}/${mm}`,
    });
  }
  return list;
}

function formatShortViDate(isoStr) {
  if (!isoStr) return "";
  const parts = String(isoStr).split("-");
  if (parts.length !== 3) return isoStr;
  return `${parts[2]}/${parts[1]}`;
}

const PREFERRED_CAMPUS_KEY = "uth_mobile_preferred_campus";

function readPreferredCampus() {
  try {
    const raw = localStorage.getItem(PREFERRED_CAMPUS_KEY);
    return ["CS1", "CS2", "CS3"].includes(raw) ? raw : "CS1";
  } catch {
    return "CS1";
  }
}
/**
 * CartDrawerMobile - Giỏ mượn giáo trình dạng Bottom Sheet 2 bước chuyên biệt cho Điện thoại (TV2)
 * - Giải phóng diện tích màn hình nhỏ: Bước 1 (Quản lý sách + Hoàn tác xóa + Gợi ý mượn kèm) & Bước 2 (Chọn Cơ sở + Chip ngày nhanh + Ca nhận)
 * - 100% Tailwind v3.4 thuần, không dùng inline style, không đụng chạm CartDrawer.jsx của Desktop (TV3)
 */
export default function CartDrawerMobile({
  isOpen = false,
  onClose,
  cartItems = [],
  activeBorrowCount: initialActiveBorrowCount = 0,
  borrowedBookIds = [],
  onRemoveItem,
  onAddItem,
  onClearCart,
  onCheckoutSuccess,
  onOpenSchedulePage,
  onBrowseCatalog,
  onSelectBook,
  onShowToast,
  allBooks = [],
}) {
  const [activeStep, setActiveStep] = useState("books"); // 'books' | 'schedule'
  const [selectedCampus, setSelectedCampus] = useState(() =>
    readPreferredCampus(),
  );
  const [liveStockMap, setLiveStockMap] = useState({});
  const [fetchedBorrowCount, setFetchedBorrowCount] = useState(null);
  const [manuallyUncheckedIds, setManuallyUncheckedIds] = useState([]);
  const [campusNotice, setCampusNotice] = useState(null);
  const [quickDates] = useState(() => buildQuickDates());
  const [pickupDate, setPickupDate] = useState(() =>
    getFirstAvailableSlot(TIME_SLOTS, getLocalIsoDate(0), readPreferredCampus())
      ? getLocalIsoDate(0)
      : getLocalIsoDate(1),
  );
  const [pickupTimeChoice, setPickupTimeChoice] = useState(() => {
    const campus = readPreferredCampus();
    const initialDate = getFirstAvailableSlot(
      TIME_SLOTS,
      getLocalIsoDate(0),
      campus,
    )
      ? getLocalIsoDate(0)
      : getLocalIsoDate(1);
    return (
      getFirstAvailableSlot(PICKUP_TIME_SLOTS, initialDate, campus)?.time || ""
    );
  });
  const activeBorrowCount =
    fetchedBorrowCount !== null
      ? fetchedBorrowCount
      : Math.max(0, Number(initialActiveBorrowCount) || 0);
  const matchedCartSlot = TIME_SLOTS.find((s) => s.time === pickupTimeChoice);
  const pickupTime =
    !matchedCartSlot ||
    getTimeSlotStatus(matchedCartSlot, pickupDate, selectedCampus).disabled
      ? getFirstAvailableSlot(TIME_SLOTS, pickupDate, selectedCampus)?.time ||
        ""
      : pickupTimeChoice;
  const setPickupTime = setPickupTimeChoice;
  const [showRules, setShowRules] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [lastRemovedBook, setLastRemovedBook] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [swipeOffset, setSwipeOffset] = useState({ id: null, x: 0 });
  const [overdueBlock, setOverdueBlock] = useState({
    blocked: false,
    reason: "",
    overdueDetailIds: [],
    totalFine: 0,
  });
  const [isFineQrOpen, setIsFineQrOpen] = useState(false);

  const undoTimerRef = useRef(null);
  const orderSeqRef = useRef(101);
  const touchStartRef = useRef({ id: null, x: 0, y: 0 });

  const [minDate] = useState(() => getLocalIsoDate(0));
  const [maxDate] = useState(() => getLocalIsoDate(7));

  const handleSafeClose = useCallback(() => {
    setErrorMsg("");
    setConfirmClear(false);
    setActiveStep("books");
    if (onClose) onClose();
  }, [onClose]);

  // Khóa cuộn nền & hỗ trợ phím Escape khi mở Bottom Sheet trên điện thoại
  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        handleSafeClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, handleSafeClose]);

  useEffect(() => {
    if (!confirmClear) return undefined;
    const timer = setTimeout(() => setConfirmClear(false), 4000);
    return () => clearTimeout(timer);
  }, [confirmClear]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const cartIdsKey = useMemo(
    () => (cartItems || []).map((b) => String(b.id ?? b.bookId)).join(","),
    [cartItems],
  );

  const applyCampusValidation = (
    campusId,
    stockMap = liveStockMap,
    notifyUser = true,
    options = {},
  ) => {
    const { recheckAllAvailable = false } = options;
    const evaluation = evaluateCartForCampus(cartItems, campusId, stockMap);
    const campusObj = CAMPUSES.find((c) => c.id === campusId) || CAMPUSES[0];
    if (recheckAllAvailable) {
      setManuallyUncheckedIds([]);
    }

    if (evaluation.unavailableBooks.length > 0 && notifyUser) {
      const names = evaluation.unavailableBooks
        .map((b) => `"${b.title}"`)
        .join(", ");
      setCampusNotice({
        campusCode: campusId,
        campusName: campusObj.displayName || campusObj.name,
        unavailableBooks: evaluation.unavailableBooks,
        message: `${campusObj.name} hiện không có tồn kho cho ${evaluation.unavailableBooks.length} cuốn: ${names}. Hệ thống đã tự động bỏ tích các cuốn không phù hợp.`,
      });
      if (onShowToast) {
        onShowToast(
          `${campusObj.name} hết tồn kho ${evaluation.unavailableBooks.length} cuốn — đã tự động bỏ tích!`,
        );
      }
    } else if (evaluation.unavailableBooks.length === 0) {
      setCampusNotice(null);
    }
    return evaluation;
  };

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

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    setActiveStep("books");
    setErrorMsg("");
    setConfirmClear(false);
    if (isOpen) {
      setSelectedCampus(readPreferredCampus());
    }
  }

  useEffect(() => {
    let cancelled = false;
    const refreshActiveBorrowCount = () => {
      Promise.resolve(borrowApi.getActiveBorrowCount?.())
        .then((count) => {
          if (!cancelled && Number.isFinite(count)) {
            setFetchedBorrowCount(count);
          }
        })
        .catch(() => {});
      Promise.resolve(
        borrowApi.checkStudentBorrowEligibility?.({ addingCount: 0 }),
      )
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
    window.addEventListener("uth-orders-changed", refreshActiveBorrowCount);
    return () => {
      cancelled = true;
      window.removeEventListener(
        "uth-orders-changed",
        refreshActiveBorrowCount,
      );
    };
  }, [isOpen]);

  const maxSlots = MAX_BOOKS_PER_STUDENT;
  const currentCount = cartItems.length;
  const uncheckedIdSet = new Set(manuallyUncheckedIds.map(String));
  const selectedBooks = cartItems.filter(
    (b) =>
      !uncheckedIdSet.has(String(b.id ?? b.bookId)) &&
      getBookCampusQty(b, selectedCampus, liveStockMap) > 0,
  );
  const selectedIdSet = new Set(
    selectedBooks.map((b) => String(b.id ?? b.bookId)),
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
  const remainingSlots = remainingAfterSelected;

  const prevExceededRef = useRef(false);
  useEffect(() => {
    if (isOpen && isQuotaExceeded && !prevExceededRef.current && onShowToast) {
      onShowToast(
        remainingQuota > 0
          ? `Vượt hạn mức ${maxSlots} cuốn (đang mượn ${activeBorrowCount} + chọn ${selectedCount}). Vui lòng bỏ tích bớt ${exceededBy} cuốn!`
          : `Bạn đã đạt tối đa ${activeBorrowCount}/${maxSlots} cuốn đang mượn. Không thể mượn thêm khi chưa trả sách.`,
      );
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
    onShowToast,
  ]);

  if (!isOpen) return null;

  // Khi giỏ trống luôn hiển thị khung Bước 1 (trạng thái giỏ rỗng + gợi ý sách)
  const effectiveStep = currentCount === 0 ? "books" : activeStep;

  const selectedCampusObj =
    CAMPUSES.find((c) => c.id === selectedCampus) || CAMPUSES[0];

  const campusAvailability = CAMPUSES.map((c) => {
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
  const selectedCampusAvail =
    campusAvailability.find((c) => c.id === selectedCampus) ||
    campusAvailability[0];

  const handleCardTouchStart = (bookId, e) => {
    const touch = e.touches?.[0];
    if (!touch) return;
    touchStartRef.current = { id: bookId, x: touch.clientX, y: touch.clientY };
  };

  const handleCardTouchMove = (bookId, e) => {
    if (touchStartRef.current.id !== bookId) return;
    const touch = e.touches?.[0];
    if (!touch) return;
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;
    if (dx < -8 && Math.abs(dx) > Math.abs(dy)) {
      const clamped = Math.max(-110, Math.min(0, dx));
      setSwipeOffset({ id: bookId, x: clamped });
    }
  };

  const handleCardTouchEnd = (book) => {
    if (swipeOffset.id === book.id && swipeOffset.x <= -72) {
      setSwipeOffset({ id: null, x: 0 });
      touchStartRef.current = { id: null, x: 0, y: 0 };
      handleRemoveWithUndo(book);
      return;
    }
    setSwipeOffset({ id: null, x: 0 });
    touchStartRef.current = { id: null, x: 0, y: 0 };
  };

  // Lọc 3 cuốn giáo trình còn sẵn chưa nằm trong giỏ và chưa đang mượn/đặt để gợi ý mượn kèm nhanh
  const suggestedBooks = Array.isArray(allBooks)
    ? allBooks
        .filter(
          (b) =>
            b &&
            Number(b.availableQuantity ?? 0) > 0 &&
            !borrowedBookIds.some((id) => String(id) === String(b.id)) &&
            !cartItems.some((item) => String(item.id) === String(b.id)),
        )
        .slice(0, 3)
    : [];

  const activeTimeSlotObj =
    TIME_SLOTS.find((s) => s.time === pickupTime) || TIME_SLOTS[0];
  const activeTimeSlotStatus = getTimeSlotStatus(
    activeTimeSlotObj,
    pickupDate,
    selectedCampus,
  );
  const firstAvailableSlotToday = getFirstAvailableSlot(
    TIME_SLOTS,
    pickupDate,
    selectedCampus,
  );
  const noSlotAvailableForDate = !firstAvailableSlotToday;
  const hasPassedSlotOnDate = TIME_SLOTS.some(
    (slot) =>
      getTimeSlotStatus(slot, pickupDate, selectedCampus).reason === "PASSED",
  );

  const handleSelectCampus = (campusId, options = {}) => {
    setSelectedCampus(campusId);
    setErrorMsg("");
    const matchedSlot = TIME_SLOTS.find((s) => s.time === pickupTime);
    if (
      !matchedSlot ||
      getTimeSlotStatus(matchedSlot, pickupDate, campusId).disabled
    ) {
      const nextSlot = getFirstAvailableSlot(TIME_SLOTS, pickupDate, campusId);
      setPickupTime(nextSlot ? nextSlot.time : "");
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
          : "Hiện hết sách ở cả 3 cơ sở";
      setCampusNotice({
        campusCode: selectedCampus,
        campusName: selectedCampusObj.displayName || selectedCampusObj.name,
        unavailableBooks: [{ ...book, _alternativeCampuses: alts }],
        message: `Cuốn "${book.title}" không có tồn kho tại ${selectedCampusObj.name} (${altText}).`,
      });
      if (onShowToast) {
        onShowToast(
          `${selectedCampusObj.name} không có tồn kho cho "${book.title}".`,
        );
      }
      return;
    }

    const wasSelected = selectedIdSet.has(idKey);
    if (wasSelected) {
      setManuallyUncheckedIds((prev) =>
        prev.includes(idKey) ? prev : [...prev, idKey],
      );
    } else {
      setManuallyUncheckedIds((prev) =>
        prev.filter((id) => String(id) !== idKey),
      );
    }
  };

  const handleToggleAllEligible = () => {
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
    } else {
      const eligibleSet = new Set(eligibleIds);
      setManuallyUncheckedIds((prev) =>
        prev.filter((id) => !eligibleSet.has(String(id))),
      );
    }
  };

  const handleRemoveWithUndo = (book) => {
    if (!book || !onRemoveItem) return;
    onRemoveItem(book.id);
    setLastRemovedBook(book);
    setConfirmClear(false);
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
    }
    undoTimerRef.current = setTimeout(() => {
      setLastRemovedBook(null);
    }, 4500);
  };

  const handleUndoRemove = () => {
    if (lastRemovedBook && onAddItem && currentCount < maxSlots) {
      onAddItem(lastRemovedBook);
      setLastRemovedBook(null);
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
      }
    }
  };

  const handleClearAll = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    if (onClearCart) {
      onClearCart();
    } else if (onRemoveItem) {
      cartItems.forEach((b) => onRemoveItem(b.id));
    }
    setConfirmClear(false);
    setLastRemovedBook(null);
    setActiveStep("books");
  };

  const handleCheckout = async (e) => {
    e.preventDefault();
    if (currentCount === 0) return;
    if (overdueBlock.blocked) {
      setErrorMsg(
        overdueBlock.reason ||
          "Bạn đang có sách quá hạn chưa đóng phạt. Vui lòng quét QR đóng phạt trước khi tạo đơn mượn mới!",
      );
      return;
    }
    if (selectedBooks.length === 0) {
      setErrorMsg(
        "Vui lòng tích chọn ít nhất 1 cuốn sách có tồn kho tại cơ sở đã chọn!",
      );
      return;
    }
    if (isQuotaExceeded) {
      setErrorMsg(
        remainingQuota > 0
          ? `Vượt hạn mức tối đa ${maxSlots} cuốn (BR01): đang mượn ${activeBorrowCount} + chuẩn bị mượn ${selectedCount} = ${projectedTotal}/${maxSlots}. Vui lòng bỏ tích bớt ${exceededBy} cuốn!`
          : `Bạn đã đạt tối đa ${activeBorrowCount}/${maxSlots} cuốn đang mượn/đặt. Không thể tạo thêm đơn mượn.`,
      );
      return;
    }
    if (!pickupDate || pickupDate < minDate || pickupDate > maxDate) {
      setErrorMsg(
        `Vui lòng chọn ngày hẹn trong khoảng từ ${minDate} đến ${maxDate}!`,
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

      const res = await borrowApi.createBorrowOrder({
        bookIds: selectedBooks.map((b) => Number(b.id || b.bookId)),
        pickupDate,
        pickupCampus: selectedCampus,
        pickupTimeSlot: activeTimeSlotObj.id,
        note: `${selectedCampusObj.displayName || selectedCampusObj.name} (${pickupTime})`,
      });

      orderSeqRef.current += 1;
      const orderCode = res?.orderCode || `DH-UTH-2026-${orderSeqRef.current}`;
      const formattedDueDate = res?.expectedDueDate
        ? `${String(res.expectedDueDate).slice(0, 10).split("-").reverse().join("/")} (45 ngày - BR02)`
        : "45 ngày kể từ khi nhận sách tại quầy (BR02)";
      const newOrder = {
        code: orderCode,
        orderCode,
        orderId: res?.orderId,
        pickupDate: `${pickupDate} (${pickupTime})`,
        dueDate: formattedDueDate,
        campus: `${selectedCampusObj.name} - ${selectedCampusObj.address}`,
        pickupCampus: selectedCampus,
        books: selectedBooks,
        status: res?.status || "NEW",
        qrCodeBase64: res?.qrCodeBase64 || null,
        createdAt: new Date().toLocaleDateString("vi-VN"),
      };

      setIsSubmitting(false);
      setActiveStep("books");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("uth-orders-changed"));
      }
      if (onCheckoutSuccess) {
        onCheckoutSuccess(newOrder);
      }
      handleSafeClose();
    } catch (err) {
      setIsSubmitting(false);
      setErrorMsg(
        err?.message || "Không thể tạo đơn mượn sách. Vui lòng thử lại!",
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Giỏ mượn giáo trình di động"
      className="fixed inset-0 z-50 flex flex-col justify-end select-none"
    >
      {/* Lớp nền mờ toàn màn hình */}
      <div
        className="fixed inset-0 bg-slate-950/65 backdrop-blur-sm transition-opacity"
        onClick={handleSafeClose}
      />

      {/* KHUNG BOTTOM SHEET TỐI ƯU NGÓN CÁI TRÊN ĐIỆN THOẠI */}
      <div className="relative z-10 w-full max-w-lg mx-auto bg-white rounded-t-3xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden border-t border-teal-500/30">
        {/* ================= 1. HEADER GỌN GÀNG UTH TEAL ================= */}
        <div className="bg-gradient-to-r from-[#00383b] via-[#005559] to-[#00666b] text-white px-4 pt-2.5 pb-3.5 shrink-0 relative overflow-hidden">
          {/* Thanh nắm kéo đặc trưng Mobile Sheet */}
          <button
            type="button"
            onClick={handleSafeClose}
            aria-label="Thu gọn giỏ mượn"
            className="w-10 h-1 rounded-full bg-white/30 hover:bg-white/50 mx-auto mb-2.5 block cursor-pointer"
          />

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shadow-sm shrink-0">
                <ShoppingBag className="w-[18px] h-[18px] stroke-[2.4]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-black font-heading tracking-tight text-white truncate">
                    Giỏ Mượn Giáo Trình
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-extrabold tabular-nums shrink-0 ${
                      isQuotaExceeded
                        ? "bg-rose-500/30 border-rose-300/60 text-rose-200"
                        : "bg-white/15 border-white/20 text-amber-300"
                    }`}
                  >
                    {projectedTotal}/{maxSlots}
                  </span>
                </div>
                <p
                  className={`text-[11px] truncate ${
                    isQuotaExceeded
                      ? "text-rose-200 font-semibold"
                      : "text-teal-100/90"
                  }`}
                >
                  {isQuotaExceeded
                    ? `Vượt ${exceededBy} cuốn! Đang mượn ${activeBorrowCount} + chọn ${selectedCount} = ${projectedTotal}/${maxSlots}`
                    : currentCount === 0
                      ? activeBorrowCount > 0
                        ? `Đang mượn ${activeBorrowCount}/${maxSlots} cuốn · Còn thêm được ${remainingSlots} cuốn`
                        : `Tối đa ${maxSlots} cuốn/đợt · Miễn phí cho sinh viên UTH`
                      : remainingSlots > 0
                        ? `Đang mượn ${activeBorrowCount} + chọn ${selectedCount} · Còn ${remainingSlots} cuốn`
                        : `Đã đạt hạn mức tối đa ${maxSlots} cuốn (Quy định BR01)`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {currentCount > 0 && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
                    confirmClear
                      ? "bg-rose-500 text-white border-rose-400 shadow-sm"
                      : "bg-white/10 hover:bg-white/20 text-teal-100 border-white/15"
                  }`}
                >
                  {confirmClear ? "Xác nhận xóa?" : "Xóa hết"}
                </button>
              )}

              <button
                type="button"
                onClick={handleSafeClose}
                aria-label="Đóng giỏ sách"
                className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer border border-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Thanh đo hạn mức 20 cuốn BR01 siêu gọn */}
          <div className="h-1.5 w-full rounded-full bg-white/20 overflow-hidden mt-3 flex">
            {activeBorrowCount > 0 && (
              <div
                className={`h-full transition-all duration-300 ${
                  isQuotaExceeded ? "bg-rose-400" : "bg-teal-300"
                }`}
                style={{
                  width: `${Math.min(100, (activeBorrowCount / maxSlots) * 100)}%`,
                }}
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
                      100 - Math.min(100, (activeBorrowCount / maxSlots) * 100),
                    ),
                    (selectedCount / maxSlots) * 100,
                  )}%`,
                }}
              />
            )}
          </div>
        </div>

        {/* ================= 2. THANH CHUYỂN BƯỚC (STEPPER TABS) ================= */}
        {currentCount > 0 && (
          <div className="px-4 py-2 bg-[#f4f8f7] border-b border-slate-200/80 shrink-0">
            <div className="grid grid-cols-2 p-1 rounded-xl bg-white border border-slate-200/80 shadow-sm">
              <button
                type="button"
                onClick={() => {
                  setActiveStep("books");
                  setErrorMsg("");
                }}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  effectiveStep === "books"
                    ? "bg-[#00666b] text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-extrabold flex items-center justify-center tabular-nums ${
                    effectiveStep === "books"
                      ? "bg-white text-[#00666b]"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  1
                </span>
                <span>
                  Chọn sách ({selectedCount}/{currentCount})
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveStep("schedule");
                  setConfirmClear(false);
                  setErrorMsg("");
                }}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  effectiveStep === "schedule"
                    ? "bg-[#00666b] text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-extrabold flex items-center justify-center tabular-nums ${
                    effectiveStep === "schedule"
                      ? "bg-white text-[#00666b]"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  2
                </span>
                <span>Hẹn nhận ({selectedCampus})</span>
              </button>
            </div>
          </div>
        )}

        {/* ================= 3. VÙNG CUỘN NỘI DUNG RỘNG RÃI ================= */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5 bg-[#f8faf9]">
          {/* Thanh hoàn tác nhanh nếu lỡ tay bấm xóa trên điện thoại */}
          {lastRemovedBook && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs shadow-md">
              <span className="truncate text-slate-200">
                Đã xóa{" "}
                <strong className="text-white">{lastRemovedBook.title}</strong>
              </span>
              {currentCount < maxSlots && onAddItem && (
                <button
                  type="button"
                  onClick={handleUndoRemove}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-extrabold text-[11px] shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Hoàn tác</span>
                </button>
              )}
            </div>
          )}

          {/* TRẠNG THÁI GIỎ TRỐNG */}
          {currentCount === 0 ? (
            <div className="space-y-4 py-3">
              <div className="p-6 text-center bg-white rounded-2xl border border-dashed border-slate-300 space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-teal-50 border border-teal-100 text-[#00666b] flex items-center justify-center mx-auto">
                  <ShoppingBag className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-slate-900">
                    Giỏ mượn đang trống
                  </h3>
                  <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                    Chọn tối đa 20 cuốn giáo trình để đặt lịch nhận nhanh Pick
                    &amp; Go tại quầy thư viện UTH.
                  </p>
                </div>
                {onBrowseCatalog && (
                  <button
                    type="button"
                    onClick={() => {
                      if (onClose) onClose();
                      onBrowseCatalog();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#00666b] hover:bg-[#005458] text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
                  >
                    <Compass className="w-4 h-4" />
                    <span>Khám phá kho giáo trình</span>
                  </button>
                )}
              </div>

              {/* Gợi ý thêm nhanh ngay khi giỏ trống */}
              {suggestedBooks.length > 0 && onAddItem && (
                <div className="space-y-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 block px-0.5">
                    Giáo trình phổ biến sẵn có tại quầy
                  </span>
                  <div className="space-y-2">
                    {suggestedBooks.map((book) => (
                      <div
                        key={book.id}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-2xl bg-white border border-slate-200/90 shadow-sm"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {book.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {book.author} · Còn {book.availableQuantity ?? 4}{" "}
                            bản
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onAddItem(book)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-[#00666b] text-[#00666b] hover:text-white border border-teal-200 text-xs font-bold transition-colors shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Thêm</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : effectiveStep === "books" ? (
            /* ================= BƯỚC 1: DANH SÁCH SÁCH TRONG GIỎ (CÓ TÍCH CHỌN) ================= */
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-[11px] font-extrabold text-slate-700">
                  Tích chọn sách muốn mượn ({selectedCount}/{currentCount})
                </span>
                <button
                  type="button"
                  onClick={handleToggleAllEligible}
                  disabled={eligibleCountAtCampus === 0}
                  className="text-[11px] font-bold text-[#00666b] hover:underline disabled:opacity-40 cursor-pointer"
                >
                  {eligibleCountAtCampus > 0 &&
                  selectedCount === eligibleCountAtCampus
                    ? "Bỏ tích hết"
                    : `Chọn hết (${selectedCampus})`}
                </button>
              </div>

              {isQuotaExceeded && (
                <div
                  role="alert"
                  className="p-3 rounded-2xl bg-rose-50 border border-rose-300 text-[11px] text-rose-950 space-y-1"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <strong className="block text-rose-900">
                        Vượt hạn mức {maxSlots} cuốn (BR01) — Đã chặn mượn sách!
                      </strong>
                      <p className="text-rose-800 leading-snug mt-0.5">
                        {remainingQuota > 0
                          ? `Bạn đang mượn ${activeBorrowCount} cuốn và tích chọn ${selectedCount} cuốn (tổng ${projectedTotal}/${maxSlots}, vượt ${exceededBy} cuốn). Vui lòng bỏ tích hoặc xóa bớt ít nhất ${exceededBy} cuốn để tiếp tục.`
                          : `Bạn đã đạt tối đa ${activeBorrowCount}/${maxSlots} cuốn đang mượn/đặt. Vui lòng hoàn trả bớt sách trước khi tạo đơn mới.`}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {campusNotice && (
                <div
                  role="alert"
                  className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-[11px] text-amber-950 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <strong className="block text-amber-900">
                          Đã tự động bỏ tích sách hết kho tại{" "}
                          {campusNotice.campusName}
                        </strong>
                        <p className="text-amber-800 leading-snug mt-0.5">
                          {campusNotice.message}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCampusNotice(null)}
                      className="text-amber-600 hover:text-amber-900 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                {cartItems.map((book, index) => {
                  const coverClass =
                    COVER_BG_CLASSES[
                      Number(book.id || index) % COVER_BG_CLASSES.length
                    ];
                  const activeX =
                    swipeOffset.id === book.id ? swipeOffset.x : 0;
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
                      className="relative overflow-hidden rounded-2xl"
                    >
                      {/* Nền cảnh báo hiện ra khi vuốt trái bỏ sách */}
                      <div className="absolute inset-0 bg-rose-600 text-white flex items-center justify-end px-4 text-xs font-bold gap-1.5">
                        <Trash2 className="w-4 h-4" />
                        <span>Bỏ khỏi giỏ</span>
                      </div>

                      <div
                        onClick={() => handleToggleBook(book)}
                        onTouchStart={(e) => handleCardTouchStart(book.id, e)}
                        onTouchMove={(e) => handleCardTouchMove(book.id, e)}
                        onTouchEnd={() => handleCardTouchEnd(book)}
                        onTouchCancel={() => {
                          setSwipeOffset({ id: null, x: 0 });
                          touchStartRef.current = { id: null, x: 0, y: 0 };
                        }}
                        style={
                          activeX < 0
                            ? { transform: `translateX(${activeX}px)` }
                            : undefined
                        }
                        className={`relative p-3 rounded-2xl border shadow-sm flex items-center gap-2.5 transition-transform duration-150 cursor-pointer ${
                          !isAvailableAtCampus
                            ? "bg-rose-50/70 border-rose-200 opacity-85"
                            : isChecked
                              ? "bg-white border-[#00666b]/60 ring-1 ring-[#00666b]/15"
                              : "bg-slate-50 border-slate-200/90"
                        }`}
                      >
                        <div
                          className="shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            disabled={!isAvailableAtCampus}
                            onChange={() => handleToggleBook(book)}
                            aria-label={`Chọn mượn ${book.title}`}
                            className="w-4 h-4 rounded border-slate-300 text-[#00666b] focus:ring-[#00666b] cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                          />
                        </div>

                        {/* Bìa thu nhỏ gọn đẹp không dùng inline style */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onSelectBook) {
                              if (onClose) onClose();
                              onSelectBook(book);
                            }
                          }}
                          className={`w-12 h-16 rounded-lg ${coverClass} text-white p-1.5 flex flex-col justify-between shrink-0 shadow-sm relative overflow-hidden text-left cursor-pointer`}
                          title="Xem chi tiết sách"
                        >
                          <div className="absolute inset-y-0 left-0 w-1 bg-black/25" />
                          <span className="text-[7px] font-extrabold uppercase tracking-wider text-white/80 pl-1">
                            UTH
                          </span>
                          <span className="text-[8px] font-bold leading-tight line-clamp-2 pl-1">
                            {book.title}
                          </span>
                        </button>

                        {/* Thông tin sách */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <span className="text-[9px] font-extrabold text-[#00666b] bg-teal-50 border border-teal-100 px-1.5 py-0.5 rounded uppercase truncate max-w-[120px]">
                              {book.category || "Giáo trình"}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400 truncate">
                              {book.code || `UTH-${book.id}`}
                            </span>
                          </div>

                          <h4 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                            {book.title}
                          </h4>

                          <div className="flex items-center gap-1.5 mt-1 text-[11px] flex-wrap">
                            <span className="truncate max-w-[110px] text-slate-500">
                              {book.author}
                            </span>
                            <span className="text-slate-300">·</span>
                            {isAvailableAtCampus ? (
                              <span className="text-emerald-700 font-semibold shrink-0 inline-flex items-center gap-0.5">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>
                                  Còn {campusQty} tại {selectedCampus}
                                </span>
                              </span>
                            ) : (
                              <span className="text-rose-700 font-bold inline-flex items-center gap-0.5">
                                <AlertCircle className="w-3 h-3 text-rose-600 shrink-0" />
                                <span>
                                  Hết tại {selectedCampus}
                                  {altCampuses.length > 0
                                    ? ` (Còn ${altCampuses.map((a) => a.code).join(", ")})`
                                    : ""}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Nút xóa vùng chạm 36x36px chuẩn ngón tay */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveWithUndo(book);
                          }}
                          aria-label={`Xóa ${book.title} khỏi giỏ`}
                          className="w-9 h-9 rounded-xl bg-slate-50 hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200/70 hover:border-rose-200 flex items-center justify-center transition-colors shrink-0 cursor-pointer active:scale-95"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                <p className="text-[10px] text-center text-slate-400 pt-0.5">
                  Mẹo: Tích chọn sách muốn mượn hoặc vuốt trái để xóa khỏi giỏ
                </p>
              </div>

              {/* Nút chọn thêm tài liệu khi chưa chạm trần 20 cuốn */}
              {remainingSlots > 0 && onBrowseCatalog && (
                <button
                  type="button"
                  onClick={() => {
                    if (onClose) onClose();
                    onBrowseCatalog();
                  }}
                  className="w-full py-2.5 px-3 rounded-xl border border-dashed border-teal-300 bg-teal-50/40 hover:bg-teal-50 text-[#00666b] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    Chọn thêm sách khác (còn {remainingSlots} suất mượn)
                  </span>
                </button>
              )}

              {/* Dải gợi ý mượn kèm ngang 1 chạm */}
              {remainingSlots > 0 && suggestedBooks.length > 0 && onAddItem && (
                <div className="pt-1 space-y-2">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      Gợi ý mượn kèm nhanh
                    </span>
                    <span className="text-[10px] text-slate-400">
                      Vuốt ngang
                    </span>
                  </div>
                  <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
                    {suggestedBooks.map((book) => (
                      <div
                        key={book.id}
                        className="min-w-[210px] max-w-[220px] p-2.5 rounded-2xl bg-white border border-slate-200/90 shadow-sm flex flex-col justify-between gap-2 shrink-0"
                      >
                        <div>
                          <p className="text-xs font-bold text-slate-800 line-clamp-1">
                            {book.title}
                          </p>
                          <p className="text-[10px] text-slate-500 truncate mt-0.5">
                            {book.author}
                          </p>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                          <span className="text-[10px] font-semibold text-emerald-700">
                            Còn {book.availableQuantity ?? 4} bản
                          </span>
                          <button
                            type="button"
                            onClick={() => onAddItem(book)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-[#00666b] text-[#00666b] hover:text-white text-[11px] font-bold transition-colors cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Thêm</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* ================= BƯỚC 2: CHỌN ĐIỂM & GIỜ HẸN NHẬN PICK & GO ================= */
            <div className="space-y-3.5">
              {isQuotaExceeded && (
                <div
                  role="alert"
                  className="p-3 rounded-2xl bg-rose-50 border border-rose-300 text-[11px] text-rose-950 flex items-start justify-between gap-2"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <strong className="block text-rose-900">
                        Vượt hạn mức {maxSlots} cuốn ({activeBorrowCount} +{" "}
                        {selectedCount} = {projectedTotal}/{maxSlots})
                      </strong>
                      <p className="text-rose-800 leading-snug mt-0.5">
                        {remainingQuota > 0
                          ? `Vui lòng quay lại bỏ tích bớt ít nhất ${exceededBy} cuốn trước khi xác nhận mượn.`
                          : `Bạn đã hết hạn mức ${maxSlots} cuốn đang mượn.`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveStep("books")}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] shrink-0 cursor-pointer"
                  >
                    Chỉnh sửa sách
                  </button>
                </div>
              )}

              {/* 2.1. Chọn Cơ sở dạng 3 Tab ngang gọn + 1 thẻ địa chỉ chi tiết */}
              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/90 shadow-sm space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#00666b]" />
                    <span>Cơ sở nhận tài liệu</span>
                  </span>
                  <span className="text-[10px] font-semibold text-teal-700 bg-teal-50 px-2 py-0.5 rounded-full">
                    Liên thông 3 cơ sở
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {campusAvailability.map((c) => {
                    const isSelected = selectedCampus === c.id;
                    const isRecommended =
                      c.id === bestCampus.id &&
                      currentCount > 0 &&
                      bestCampus.count > 0;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleSelectCampus(c.id)}
                        className={`relative py-2 px-2 rounded-xl border text-center transition-all cursor-pointer ${
                          isSelected
                            ? "bg-[#00666b] text-white border-[#00666b] shadow-sm"
                            : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                        }`}
                      >
                        {isRecommended && (
                          <span className="block text-[9px] font-extrabold text-amber-300 bg-slate-900/90 px-1.5 py-0.5 rounded-full mb-1 mx-auto w-fit">
                            Khuyên dùng
                          </span>
                        )}
                        <span className="block text-xs font-black font-mono">
                          {c.code}
                        </span>
                        <span
                          className={`block text-[10px] truncate mt-0.5 ${
                            isSelected
                              ? "text-teal-100 font-medium"
                              : "text-slate-500"
                          }`}
                        >
                          {c.shortName}
                        </span>
                        <span
                          className={`block text-[10px] font-mono font-bold mt-0.5 ${
                            isSelected
                              ? "text-emerald-200"
                              : c.missingCount === 0
                                ? "text-emerald-700"
                                : "text-amber-700"
                          }`}
                        >
                          Đủ {c.count}/{currentCount}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {selectedCampusAvail.missingCount > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-950 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <strong className="block text-amber-900">
                            {selectedCampusObj.code} không đủ tồn kho (
                            {selectedCampusAvail.missingCount} cuốn đã tự động
                            bỏ tích):
                          </strong>
                          <p className="text-amber-800 leading-snug mt-0.5">
                            {campusNotice?.message ||
                              `${selectedCampusObj.displayName || selectedCampusObj.name} hiện thiếu ${selectedCampusAvail.missingCount} cuốn trong giỏ.`}
                          </p>
                        </div>
                      </div>
                    </div>
                    {bestCampus.count > selectedCampusAvail.count && (
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectCampus(bestCampus.id, {
                            recheckAllAvailable: true,
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-bold text-[10px] cursor-pointer"
                      >
                        Đổi sang {bestCampus.code} ({bestCampus.count}/
                        {currentCount})
                      </button>
                    )}
                  </div>
                )}

                {/* Tóm tắt danh sách sách tích chọn ở Bước 2 */}
                <div className="pt-1 space-y-1.5 border-t border-slate-100">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-700">
                      Sách sẽ mượn tại {selectedCampusObj.code} ({selectedCount}
                      /{currentCount})
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveStep("books")}
                      className="font-bold text-[#00666b] hover:underline cursor-pointer"
                    >
                      Chỉnh tích chọn
                    </button>
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {cartItems.map((book, i) => {
                      const idKey = String(book.id ?? book.bookId ?? i);
                      const qty = getBookCampusQty(
                        book,
                        selectedCampus,
                        liveStockMap,
                      );
                      const ok = qty > 0;
                      const checked = ok && selectedIdSet.has(idKey);
                      return (
                        <label
                          key={book.id || i}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] ${
                            !ok
                              ? "bg-rose-50/70 border-rose-200 text-rose-700 opacity-80"
                              : checked
                                ? "bg-teal-50/60 border-teal-200 text-slate-800"
                                : "bg-slate-50 border-slate-200 text-slate-500"
                          }`}
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!ok}
                              onChange={() => handleToggleBook(book)}
                              className="rounded text-[#00666b] shrink-0"
                            />
                            <span className="truncate font-semibold">
                              {book.title}
                            </span>
                          </span>
                          <span className="text-[10px] font-mono shrink-0">
                            {ok ? `Còn ${qty}` : "Hết"}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#f4f8f7] border border-teal-100 text-[11px]">
                  <span className="text-slate-700 font-medium truncate">
                    {selectedCampusObj.address}
                  </span>
                  <span className="font-mono font-bold text-[#00666b] shrink-0">
                    {selectedCampusObj.hours}
                  </span>
                </div>
              </div>

              {/* 2.2. Chọn Ngày nhận sách bằng Chip 1 chạm + Lịch tùy chọn */}
              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/90 shadow-sm space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#00666b]" />
                    <span>Ngày hẹn đến quầy</span>
                  </span>
                  <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                    Giữ đơn 48h (BR05)
                  </span>
                </div>

                {/* Dải 5 ngày tiếp theo bấm chọn 1 chạm */}
                <div className="grid grid-cols-5 gap-1.5">
                  {quickDates.map((d) => {
                    const isSelected = pickupDate === d.iso;
                    return (
                      <button
                        key={d.iso}
                        type="button"
                        onClick={() => setPickupDate(d.iso)}
                        className={`py-2 px-1 rounded-xl border text-center transition-all cursor-pointer ${
                          isSelected
                            ? "bg-[#00666b] text-white border-[#00666b] shadow-sm"
                            : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                        }`}
                      >
                        <span
                          className={`block text-[10px] font-bold truncate ${
                            isSelected ? "text-teal-100" : "text-slate-500"
                          }`}
                        >
                          {d.dayLabel}
                        </span>
                        <span className="block text-xs font-black font-mono mt-0.5 tabular-nums">
                          {d.dateLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Ô chọn ngày cụ thể nếu muốn đổi ngoài 5 chip */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <label
                    htmlFor="mobileCartPickupDate"
                    className="text-[11px] font-semibold text-slate-500"
                  >
                    Hoặc chọn ngày khác:
                  </label>
                  <div className="relative">
                    <input
                      id="mobileCartPickupDate"
                      type="date"
                      min={minDate}
                      max={maxDate}
                      value={pickupDate}
                      onChange={(e) => setPickupDate(e.target.value)}
                      className="uth-date-input bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#00666b] rounded-lg px-2.5 pr-8 py-1.5 text-left text-xs font-mono font-bold text-slate-800 cursor-pointer focus:outline-none"
                    />
                    <Calendar className="w-3.5 h-3.5 text-slate-600 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>

              {/* 2.3. Chọn Khung giờ tiếp nhận */}
              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/90 shadow-sm space-y-2.5">
                <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#00666b]" />
                  <span>Khung giờ nhận sách</span>
                </span>

                <div className="grid grid-cols-3 gap-2">
                  {TIME_SLOTS.map((slot) => {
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
                        className={`py-2 px-2 rounded-xl border text-center transition-all ${
                          isDisabled
                            ? "bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed opacity-75"
                            : isSelected
                              ? "bg-[#00666b] text-white border-[#00666b] shadow-sm cursor-pointer"
                              : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200 cursor-pointer"
                        }`}
                      >
                        <span className="block text-[11px] font-bold">
                          {slot.short}
                        </span>
                        <span
                          className={`block text-[10px] font-mono mt-0.5 tabular-nums ${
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
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-950 flex items-center justify-between gap-2">
                    <div className="flex items-start gap-1.5 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span className="font-semibold leading-snug">
                        Đã hết ca tiếp nhận trong ngày tại{" "}
                        {selectedCampusObj.name}, vui lòng chọn ngày khác.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPickupDate(getLocalIsoDate(1))}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[10px] shrink-0 cursor-pointer"
                    >
                      Chọn ngày mai
                    </button>
                  </div>
                ) : hasPassedSlotOnDate ? (
                  <p className="text-[10px] text-amber-700 font-medium">
                    Các ca đã qua giờ bắt đầu hôm nay đã bị khóa; chỉ mở các ca
                    kế tiếp.
                  </p>
                ) : null}
              </div>

              {/* 2.4. Quy định tóm tắt dạng Accordion thu gọn (không chiếm chỗ cố định) */}
              <div className="rounded-2xl bg-teal-50/70 border border-teal-200/70 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowRules((prev) => !prev)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs font-bold text-[#00666b] cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 fill-amber-400 text-amber-500 shrink-0" />
                    <span>
                      Quyền lợi Pick &amp; Go: Mượn 45 ngày · Gia hạn 1 lần
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform ${
                      showRules ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {showRules && (
                  <div className="px-3.5 pb-3 pt-1 text-[11px] text-teal-950/90 space-y-1 border-t border-teal-200/50">
                    <p>
                      • Thủ thư soạn sẵn sách vào khay chờ trước khung giờ hẹn.
                    </p>
                    <p>
                      • Thời hạn mượn tiêu chuẩn 45 ngày, gia hạn tối đa 1 lần
                      (+45 ngày/lần).
                    </p>
                    <p>
                      • Đơn tự động hủy để hoàn kho nếu quá 48h không đến nhận
                      (BR05).
                    </p>
                  </div>
                )}
              </div>

              {/* Tùy chọn mở trang đặt lịch đầy đủ nếu sinh viên cần ghi chú chi tiết */}
              {onOpenSchedulePage && (
                <button
                  type="button"
                  onClick={() => {
                    const targetItems =
                      selectedBooks.length > 0 ? selectedBooks : cartItems;
                    handleSafeClose();
                    onOpenSchedulePage(targetItems);
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-white hover:bg-teal-50 border border-slate-200 text-slate-600 hover:text-[#00666b] text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5 text-[#00666b]" />
                  <span>Mở biểu mẫu đặt lịch &amp; ghi chú toàn màn hình</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* ================= 4. STICKY FOOTER GỌN TRONG TẦM NGÓN CÁI ================= */}
        {currentCount > 0 && (
          <div
            className="px-4 pt-3 bg-white border-t border-slate-200 shadow-lg shrink-0 space-y-2.5"
            style={{
              paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 1rem)",
            }}
          >
            {overdueBlock.blocked && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-300 text-xs text-rose-900 space-y-1.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <p className="text-[11px] font-semibold leading-snug">
                    {overdueBlock.reason}
                  </p>
                </div>
                {overdueBlock.overdueDetailIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsFineQrOpen(true)}
                    className="w-full py-1.5 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] cursor-pointer"
                  >
                    Quét QR đóng phạt (
                    {overdueBlock.totalFine.toLocaleString("vi-VN")}đ)
                  </button>
                )}
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="flex-1 font-medium leading-snug">
                  {errorMsg}
                </span>
                <button
                  type="button"
                  onClick={() => setErrorMsg("")}
                  aria-label="Đóng lỗi"
                  className="text-rose-400 hover:text-rose-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {effectiveStep === "books" ? (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span
                    className={`block text-[11px] font-medium ${
                      isQuotaExceeded
                        ? "text-rose-600 font-bold"
                        : "text-slate-500"
                    }`}
                  >
                    {isQuotaExceeded
                      ? `Vượt ${exceededBy} cuốn (${activeBorrowCount} + ${selectedCount} = ${projectedTotal}/${maxSlots})`
                      : `Đang mượn ${activeBorrowCount} · Chọn ${selectedCount}/${currentCount} cuốn`}
                  </span>
                  <span className="block text-xs font-extrabold text-slate-900 truncate">
                    {isQuotaExceeded ? (
                      <span className="text-rose-600">
                        Bỏ tích bớt {exceededBy} cuốn để tiếp tục
                      </span>
                    ) : (
                      <>
                        Mượn 45 ngày ·{" "}
                        <span className="text-emerald-600">Miễn phí</span>
                      </>
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={selectedCount === 0 || isQuotaExceeded}
                  onClick={() => setActiveStep("schedule")}
                  className="px-5 h-11 rounded-xl bg-[#00666b] hover:bg-[#005458] disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer shrink-0"
                >
                  <span>Chọn điểm &amp; giờ nhận</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {/* Tóm tắt 1 dòng cực gọn trước khi chốt */}
                <div className="flex items-center justify-between text-[11px] text-slate-600 px-0.5">
                  <span className="font-semibold text-slate-800 truncate">
                    {selectedCampusObj.displayName || selectedCampusObj.name} ·{" "}
                    {formatShortViDate(pickupDate)}{" "}
                    {pickupTime ? `(${pickupTime})` : "(Hết ca trong ngày)"}
                  </span>
                  <strong className="text-[#00666b] font-extrabold shrink-0 tabular-nums">
                    {selectedCount} cuốn
                  </strong>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveStep("books")}
                    className="h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-all"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Sách</span>
                  </button>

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
                    className="flex-1 h-11 px-4 rounded-xl bg-gradient-to-r from-amber-400 via-amber-300 to-amber-400 hover:from-amber-300 hover:to-amber-200 text-slate-950 font-black text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Đang tạo mã QR...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4 stroke-[2.8]" />
                        <span>Xác nhận &amp; Tạo mã QR</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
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
