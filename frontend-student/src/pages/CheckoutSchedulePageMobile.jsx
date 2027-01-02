import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  ArrowLeft,
  ArrowUp,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Expand,
  MapPin,
  BookOpen,
  Bot,
  AlertCircle,
  AlertTriangle,
  ChevronRight,
  Zap,
  ShieldCheck,
  Info,
  Lock,
  QrCode,
  X,
} from "lucide-react";
import { borrowApi, MAX_BOOKS_PER_STUDENT } from "../services/borrowApi";
import {
  computeConsolidatedReturnFinePreview,
  computeLoanOverdueForDate,
  LATE_FINE_PER_DAY,
  MAX_RENEWALS_ALLOWED,
  returnApi,
} from "../services/returnApi";
import bookApi from "../services/bookApi";
import { hasValidAuthToken, mapLoanFromApi } from "../utils/studentSession";
import ReturnQrModal from "../components/common/ReturnQrModal";
import OverdueFineQrModal from "../components/common/OverdueFineQrModal";
import { STORAGE_KEYS } from "../constants/libraryConfig";
import {
  UTH_CAMPUSES,
  PICKUP_TIME_SLOTS,
  getLocalIsoDate,
  getTimeSlotStatus,
  getFirstAvailableSlot,
  normalizeCampusCode,
  getCampusInfo,
  getBookCampusQty,
  getAvailableCampusesForBook,
  evaluateCartForCampus,
} from "../utils/campusStock";
import { emitAppEvent, APP_EVENTS } from '../utils/appEvents';
import { readStorageItem } from '../utils/storage';
import { useRealtimeSync } from "../services/realtimeSync";

/**
 * CheckoutSchedulePage – Trang lên lịch hẹn nhận / trả sách (TV2 · Mobile Web)
 * Mục đích: Sinh viên chọn ngày hẹn nhận sách (Pick & Go) hoặc hẹn trả sớm.
 * Phạm vi: 375px – 1023px · Không chỉnh sửa code Desktop TV3 / Admin TV6 / Backend TV4-5.
 * Quy tắc nghiệp vụ:
 *   BR01 – Tối đa 20 cuốn / lần mượn.
 *   BR02 – Thời hạn mượn 45 ngày kể từ khi nhận tại quầy.
 *   BR05 – Hệ thống tự động hủy đơn và phục hồi kho sau 48h không đến lấy.
 */

/* ─── Hằng số cơ sở ─────────────────────────────────────────── */
const CAMPUSES = UTH_CAMPUSES;

const TIME_SLOTS = PICKUP_TIME_SLOTS;

/* Lấy ngày hôm nay dạng yyyy-mm-dd */
function getToday() {
  return getLocalIsoDate(0);
}

/* Lấy ngày mặc định hợp lệ (ngày mai) dạng yyyy-mm-dd */
function getTomorrow() {
  return getLocalIsoDate(1);
}

/* Lấy ngày tối đa hợp lệ (+7 ngày, đồng bộ PC & BorrowService.java) */
function getMaxDate() {
  return getLocalIsoDate(7);
}

/* Định dạng ngày yyyy-mm-dd → dd/mm/yyyy */
function formatDate(iso) {
  if (!iso) return "";
  const [y, m, day] = iso.split("-");
  return `${day}/${m}/${y}`;
}

/* Tính tồn kho từng cơ sở UTH (đồng bộ campusStock) */
function localBookCampusQty(book, campusCode, liveStockMap) {
  return getBookCampusQty(book, campusCode, liveStockMap);
}

/* Chuyển đổi DD/MM/YYYY hoặc YYYY-MM-DD sang YYYY-MM-DD */
function parseDateToIso(dateStr) {
  if (!dateStr) return "";
  const str = String(dateStr).trim();
  const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const viMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!viMatch) return "";
  const [, dd, mm, yyyy] = viMatch;
  return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
}

/* Map khung giờ slotId sang giờ bắt đầu/kết thúc chuẩn cho tệp .ics */
const ICS_SLOT_TIME_MAP = {
  morning: { start: "080000", end: "113000" },
  afternoon: { start: "133000", end: "170000" },
  evening: { start: "173000", end: "200000" },
};

/* Tải tệp lịch hẹn (.ics) vào lịch điện thoại */
function downloadScheduleIcs({
  code,
  summary,
  description,
  location,
  isoDate,
  slotId,
}) {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const safeIso = parseDateToIso(isoDate) || getLocalIsoDate(0);
  const compactDate = safeIso.replace(/-/g, "");
  const slotRange = ICS_SLOT_TIME_MAP[slotId] || {
    start: "083000",
    end: "093000",
  };
  const nowStamp =
    new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const icsLines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//UTH Digital Library//TV2 Mobile//VI",
    "BEGIN:VEVENT",
    `UID:${code}@uth-library.edu.vn`,
    `DTSTAMP:${nowStamp}`,
    `DTSTART:${compactDate}T${slotRange.start}`,
    `DTEND:${compactDate}T${slotRange.end}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    `LOCATION:${location || "Thu vien Dai hoc GTVT TP.HCM (UTH)"}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const blob = new Blob([icsLines.join("\r\n")], {
    type: "text/calendar;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${code || "uth-schedule"}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const PREFERRED_CAMPUS_KEY = STORAGE_KEYS.PREFERRED_CAMPUS;

function readPreferredCampus() {
  try {
    const raw = readStorageItem(PREFERRED_CAMPUS_KEY);
    return ["CS1", "CS2", "CS3"].includes(raw) ? raw : "CS1";
  } catch {
    return "CS1";
  }
}

/* ─── Component chính ───────────────────────────────────────── */
export default function CheckoutSchedulePageMobile({
  cartItems = [],
  mode = "pickup", // 'pickup' | 'return'
  activeBorrowCount: initialActiveBorrowCount = 0,
  onBack,
  onConfirm,
  onShowToast,
  onOpenAi,
}) {
  const isReturn = mode === "return";

  /* ── Ràng buộc cơ sở bắt buộc khi trả sách (mượn ở đâu trả đúng ở đó) ── */
  const enforcedReturnCampus = useMemo(() => {
    if (!isReturn || !Array.isArray(cartItems) || cartItems.length === 0)
      return null;
    const first = cartItems[0];
    return (
      normalizeCampusCode(
        first?.campusCode || first?.pickupCampus || first?.campus,
      ) || "CS1"
    );
  }, [isReturn, cartItems]);

  const effectiveReturnItems = useMemo(() => {
    if (!isReturn) return cartItems;
    if (!enforcedReturnCampus) return cartItems;
    return (cartItems || []).filter(
      (b) =>
        (normalizeCampusCode(b?.campusCode || b?.pickupCampus || b?.campus) ||
          "CS1") === enforcedReturnCampus,
    );
  }, [isReturn, cartItems, enforcedReturnCampus]);

  const hasMixedReturnCampuses =
    isReturn &&
    Array.isArray(cartItems) &&
    effectiveReturnItems.length < cartItems.length;

  /* ── State lịch hẹn ── */
  const [todayIso] = useState(() => getToday());
  const [maxPickupIso] = useState(() => getMaxDate());
  const [overdueBlock, setOverdueBlock] = useState({
    blocked: false,
    reason: "",
    overdueDetailIds: [],
    totalFine: 0,
  });
  const [isFineQrOpen, setIsFineQrOpen] = useState(false);
  const initialCampus =
    mode === "return" && cartItems?.[0]
      ? normalizeCampusCode(
          cartItems[0]?.campusCode ||
            cartItems[0]?.pickupCampus ||
            cartItems[0]?.campus,
        ) || "CS1"
      : readPreferredCampus();
  const [campusChoice, setCampusChoice] = useState(initialCampus);
  const selectedCampus =
    isReturn && enforcedReturnCampus ? enforcedReturnCampus : campusChoice;
  const [liveStockMap, setLiveStockMap] = useState({});
  const [fetchedBorrowCount, setFetchedBorrowCount] = useState(null);
  const activeBorrowCount =
    fetchedBorrowCount !== null
      ? fetchedBorrowCount
      : Math.max(0, Number(initialActiveBorrowCount) || 0);
  const [manuallyUncheckedIds, setManuallyUncheckedIds] = useState([]);
  const [manuallyUncheckedReturnIds, setManuallyUncheckedReturnIds] = useState(
    [],
  );
  const [returnContextState, setReturnContextState] = useState({
    allActiveLoans: [],
    unpaidFines: [],
  });
  const [campusNotice, setCampusNotice] = useState(null);
  const [pickupDate, setPickupDate] = useState(() => {
    const today = getToday();
    if (getFirstAvailableSlot(TIME_SLOTS, today, initialCampus)) {
      return today;
    }
    return getTomorrow();
  });
  const [slotChoice, setSlotChoice] = useState(() => {
    const today = getToday();
    const initialDate = getFirstAvailableSlot(TIME_SLOTS, today, initialCampus)
      ? today
      : getTomorrow();
    return (
      getFirstAvailableSlot(TIME_SLOTS, initialDate, initialCampus)?.id || ""
    );
  });
  const [note, setNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [confirmedOrder, setConfirmedOrder] = useState(null);
  const [isQrExpanded, setIsQrExpanded] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const copyTimerRef = useRef(null);

  const cartIdsKey = useMemo(
    () => (cartItems || []).map((b) => String(b.id ?? b.bookId)).join(","),
    [cartItems],
  );

  const applyPickupCampusValidation = (
    campusId,
    stockMap = liveStockMap,
    notifyUser = true,
    options = {},
  ) => {
    if (isReturn) return null;
    const { recheckAllAvailable = false } = options;
    const evaluation = evaluateCartForCampus(cartItems, campusId, stockMap);
    const campusInfo = getCampusInfo(campusId);
    if (recheckAllAvailable) {
      setManuallyUncheckedIds([]);
    }

    if (evaluation.unavailableBooks.length > 0 && notifyUser) {
      setCampusNotice({
        campusCode: campusId,
        campusName: campusInfo.name,
        unavailableBooks: evaluation.unavailableBooks,
        message: `${campusInfo.name} hiện không có tồn kho cho ${evaluation.unavailableBooks.length} cuốn:`,
      });
      if (onShowToast) {
        onShowToast(
          `${campusInfo.name} hết tồn kho ${evaluation.unavailableBooks.length} cuốn — đã tự động bỏ tích!`,
        );
      }
    } else if (evaluation.unavailableBooks.length === 0) {
      setCampusNotice(null);
    }
    return evaluation;
  };

  const refreshLiveStock = (notifyUser = true) => {
    if (isReturn || !cartItems || cartItems.length === 0) return;
    const ids = cartItems
      .map((b) => Number(b.id ?? b.bookId))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (ids.length === 0) return;
    bookApi
      .getCampusAvailability(ids)
      .then((map) => {
        if (!map || Object.keys(map).length === 0) return;
        setLiveStockMap(map);
        applyPickupCampusValidation(selectedCampus, map, notifyUser);
      })
      .catch(() => {});
  };

  useRealtimeSync(
    () => {
      refreshLiveStock(false);
    },
    { intervalMs: 10000, enabled: !isReturn && cartItems.length > 0 }
  );

  useEffect(() => {
    if (isReturn || !cartItems || cartItems.length === 0) return undefined;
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
        applyPickupCampusValidation(selectedCampus, map, true);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isReturn, cartIdsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.scrollTo(0, 0);
    }
  }, [confirmedOrder]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const handleScroll = () => {
      setShowBackToTop(window.scrollY > 240);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const handleSelectCampus = (campusId, options = {}) => {
    if (isReturn) {
      if (
        enforcedReturnCampus &&
        campusId !== enforcedReturnCampus &&
        onShowToast
      ) {
        onShowToast(
          `Sách mượn tại ${getCampusInfo(enforcedReturnCampus).name} nên bắt buộc phải trả về đúng cơ sở này!`,
        );
      }
      return;
    }
    setCampusChoice(campusId);
    setErrorMessage("");
    const matchedSlot = TIME_SLOTS.find((s) => s.id === slotChoice);
    if (
      !matchedSlot ||
      getTimeSlotStatus(matchedSlot, pickupDate, campusId).disabled
    ) {
      const nextSlot = getFirstAvailableSlot(TIME_SLOTS, pickupDate, campusId);
      setSlotChoice(nextSlot ? nextSlot.id : "");
    }
    applyPickupCampusValidation(campusId, liveStockMap, true, options);
  };

  const handleTogglePickupBook = (book) => {
    if (isReturn) return;
    const idKey = String(book.id ?? book.bookId);
    const qty = localBookCampusQty(book, selectedCampus, liveStockMap);
    if (qty <= 0) {
      const alts = getAvailableCampusesForBook(book, liveStockMap);
      const campusInfo = getCampusInfo(selectedCampus);
      setCampusNotice({
        campusCode: selectedCampus,
        campusName: campusInfo.name,
        unavailableBooks: [{ ...book, _alternativeCampuses: alts }],
        message: `Cuốn "${book.title}" không có tồn kho tại ${campusInfo.name}.`,
      });
      if (onShowToast)
        onShowToast(`${campusInfo.name} không có tồn kho cho "${book.title}".`);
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

  const selectedReturnItems = useMemo(() => {
    if (!isReturn) return [];
    const uncheckedSet = new Set(manuallyUncheckedReturnIds.map(String));
    return effectiveReturnItems.filter(
      (b, idx) =>
        !uncheckedSet.has(String(b.borrowDetailId ?? b.id ?? b.bookId ?? idx)),
    );
  }, [isReturn, effectiveReturnItems, manuallyUncheckedReturnIds]);

  const handleToggleReturnBook = (book, idx = 0) => {
    if (!isReturn) return;
    const idKey = String(book.borrowDetailId ?? book.id ?? book.bookId ?? idx);
    const isCurrentlyChecked = !manuallyUncheckedReturnIds.some(
      (id) => String(id) === idKey,
    );
    if (isCurrentlyChecked && selectedReturnItems.length <= 1) {
      onShowToast?.("Phiếu hẹn trả cần giữ ít nhất 1 cuốn sách.");
      return;
    }
    setManuallyUncheckedReturnIds((prev) =>
      isCurrentlyChecked
        ? [...prev, idKey]
        : prev.filter((id) => String(id) !== idKey),
    );
  };

  const campusObj = useMemo(
    () => CAMPUSES.find((c) => c.id === selectedCampus) || CAMPUSES[0],
    [selectedCampus],
  );

  const pageTitle = isReturn
    ? "Đặt lịch hẹn trả sách"
    : "Lên lịch hẹn nhận sách";
  const ctaLabel = isReturn
    ? "XÁC NHẬN HẸN TRẢ & TẠO MÃ QR"
    : "XÁC NHẬN HẸN LẤY & TẠO MÃ QR";

  // BR06: Ngày hẹn trả không vượt quá hạn trả (nếu chưa quá hạn) hoặc tối đa +3 ngày kể từ hôm nay (nếu có sách quá hạn)
  const maxReturnDateInfo = useMemo(() => {
    if (!isReturn) return { iso: "", vi: "", hasOverdue: false };
    const pool =
      selectedReturnItems.length > 0
        ? selectedReturnItems
        : effectiveReturnItems;
    let earliestValidIso = "";
    let hasOverdue = false;
    pool.forEach((b) => {
      const iso = parseDateToIso(b.dueDateIso || b.dueDate);
      if (!iso) return;
      if (iso >= todayIso) {
        if (!earliestValidIso || iso < earliestValidIso) {
          earliestValidIso = iso;
        }
      } else {
        hasOverdue = true;
      }
    });
    const maxOverdueIso = hasOverdue ? getLocalIsoDate(3) : null;
    const candidates = [earliestValidIso, maxOverdueIso].filter(Boolean);
    if (candidates.length === 0) return { iso: "", vi: "", hasOverdue };
    const effectiveMaxIso = candidates.sort()[0];
    return {
      iso: effectiveMaxIso,
      vi: formatDate(effectiveMaxIso),
      hasOverdue,
    };
  }, [selectedReturnItems, effectiveReturnItems, isReturn, todayIso]);

  const clampedDateBase = pickupDate < todayIso ? todayIso : pickupDate;
  const effectivePickupDate = isReturn
    ? maxReturnDateInfo.iso && clampedDateBase > maxReturnDateInfo.iso
      ? maxReturnDateInfo.iso
      : clampedDateBase
    : clampedDateBase > maxPickupIso
      ? maxPickupIso
      : clampedDateBase;

  const matchedSlotForRender = TIME_SLOTS.find((s) => s.id === slotChoice);
  const selectedSlot =
    !matchedSlotForRender ||
    getTimeSlotStatus(matchedSlotForRender, effectivePickupDate, selectedCampus)
      .disabled
      ? getFirstAvailableSlot(TIME_SLOTS, effectivePickupDate, selectedCampus)
          ?.id || ""
      : slotChoice;
  const setSelectedSlot = setSlotChoice;
  const slotObj = useMemo(
    () => TIME_SLOTS.find((s) => s.id === selectedSlot) || TIME_SLOTS[0],
    [selectedSlot],
  );

  const uncheckedIdSet = new Set(manuallyUncheckedIds.map(String));
  const selectedPickupBooks = isReturn
    ? selectedReturnItems
    : (cartItems || []).filter(
        (b) =>
          !uncheckedIdSet.has(String(b.id ?? b.bookId)) &&
          localBookCampusQty(b, selectedCampus, liveStockMap) > 0,
      );
  const selectedIdSet = new Set(
    selectedPickupBooks.map((b) => String(b.id ?? b.bookId)),
  );

  const bookCount = isReturn
    ? selectedReturnItems.length
    : selectedPickupBooks.length;
  const maxSlots = MAX_BOOKS_PER_STUDENT;
  const projectedTotal = activeBorrowCount + bookCount;
  const remainingQuota = Math.max(0, maxSlots - activeBorrowCount);
  const exceededBy = Math.max(0, projectedTotal - maxSlots);
  const isQuotaExceeded = !isReturn && projectedTotal > maxSlots;

  useEffect(() => {
    if (!isReturn || !hasValidAuthToken()) return undefined;
    let cancelled = false;
    Promise.all([
      Promise.resolve(borrowApi.getMyLoans?.()).catch(() => []),
      Promise.resolve(borrowApi.getMyFines?.()).catch(() => []),
    ]).then(([rawLoans, rawFines]) => {
      if (cancelled) return;
      const mappedLoans = Array.isArray(rawLoans)
        ? rawLoans
            .map(mapLoanFromApi)
            .filter((l) => l && l.status !== "RETURNED" && l.status !== "LOST")
        : [];
      setReturnContextState({
        allActiveLoans: mappedLoans,
        unpaidFines: Array.isArray(rawFines) ? rawFines : [],
      });
    });
    return () => {
      cancelled = true;
    };
  }, [isReturn]);

  const returnFinePreview = useMemo(() => {
    if (!isReturn) {
      return {
        ticketLateFee: 0,
        selectedFineItems: [],
        accountFineAmount: 0,
        accountFineItems: [],
        totalPayableAmount: 0,
        extraDaysFromToday: 0,
      };
    }
    const pool =
      returnContextState.allActiveLoans.length > 0
        ? returnContextState.allActiveLoans
        : effectiveReturnItems;
    return computeConsolidatedReturnFinePreview({
      selectedLoans: selectedReturnItems,
      allActiveLoans: pool,
      unpaidFines: returnContextState.unpaidFines,
      scheduledReturnDate: effectivePickupDate,
    });
  }, [
    isReturn,
    returnContextState.allActiveLoans,
    returnContextState.unpaidFines,
    effectiveReturnItems,
    selectedReturnItems,
    effectivePickupDate,
  ]);

  useEffect(() => {
    if (isReturn) return undefined;
    let cancelled = false;
    const refreshActiveCount = () => {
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
    refreshActiveCount();
    window.addEventListener(APP_EVENTS.ORDERS_CHANGED, refreshActiveCount);
    return () => {
      cancelled = true;
      window.removeEventListener(APP_EVENTS.ORDERS_CHANGED, refreshActiveCount);
    };
  }, [isReturn]);

  const campusAvailability = useMemo(
    () =>
      CAMPUSES.map((c) => {
        const res = evaluateCartForCampus(cartItems, c.id, liveStockMap);
        return {
          id: c.id,
          code: c.code,
          count: res.availableBooks.length,
          missingCount: res.unavailableBooks.length,
        };
      }),
    [cartItems, liveStockMap],
  );

  const bestCampus = useMemo(
    () =>
      campusAvailability.reduce(
        (best, cur) => (cur.count > best.count ? cur : best),
        campusAvailability[0],
      ),
    [campusAvailability],
  );

  const selectedCampusAvail =
    campusAvailability.find((c) => c.id === selectedCampus) ||
    campusAvailability[0];
  const activeSlotStatus = getTimeSlotStatus(
    slotObj,
    effectivePickupDate,
    selectedCampus,
  );
  const firstAvailableSlotForDate = getFirstAvailableSlot(
    TIME_SLOTS,
    effectivePickupDate,
    selectedCampus,
  );
  const noSlotAvailableForDate = !firstAvailableSlotForDate;
  const hasPassedSlotOnDate = TIME_SLOTS.some(
    (slot) =>
      getTimeSlotStatus(slot, effectivePickupDate, selectedCampus).reason ===
      "PASSED",
  );
  const isValid =
    bookCount > 0 &&
    effectivePickupDate &&
    !noSlotAvailableForDate &&
    !activeSlotStatus.disabled &&
    (isReturn || (!isQuotaExceeded && !overdueBlock.blocked));

  const prevExceededRef = useRef(false);
  useEffect(() => {
    if (
      !isReturn &&
      isQuotaExceeded &&
      !prevExceededRef.current &&
      onShowToast
    ) {
      onShowToast(
        remainingQuota > 0
          ? `Vượt hạn mức ${maxSlots} cuốn (đang mượn ${activeBorrowCount} + chọn ${bookCount}). Vui lòng bỏ tích bớt ${exceededBy} cuốn!`
          : `Bạn đã đạt tối đa ${activeBorrowCount}/${maxSlots} cuốn đang mượn. Không thể mượn thêm khi chưa trả sách.`,
      );
    }
    prevExceededRef.current = !isReturn && isQuotaExceeded;
  }, [
    isReturn,
    isQuotaExceeded,
    activeBorrowCount,
    bookCount,
    exceededBy,
    remainingQuota,
    maxSlots,
    onShowToast,
  ]);

  /* ── Xử lý xác nhận ── */
  const handleConfirm = async () => {
    if (!isValid) {
      const msg =
        !isReturn && overdueBlock.blocked
          ? overdueBlock.reason ||
            "Bạn đang có sách quá hạn chưa đóng phạt. Vui lòng quét QR đóng phạt trước!"
          : isQuotaExceeded
            ? remainingQuota > 0
              ? `Vượt hạn mức tối đa ${maxSlots} cuốn: đang mượn ${activeBorrowCount} + chọn ${bookCount} = ${projectedTotal}/${maxSlots}. Vui lòng bỏ tích bớt ${exceededBy} cuốn!`
              : `Bạn đã đạt tối đa ${activeBorrowCount}/${maxSlots} cuốn đang mượn/đặt. Vui lòng hoàn trả bớt sách trước khi mượn mới.`
            : noSlotAvailableForDate
              ? `Đã hết ca tiếp nhận trong ngày tại ${campusObj.name}, vui lòng chọn ngày khác.`
              : activeSlotStatus.disabled
                ? "Khung giờ này đã qua giờ tiếp nhận. Vui lòng chọn ca tiếp theo hoặc ngày khác!"
                : !isReturn && selectedPickupBooks.length === 0
                  ? "Vui lòng tích chọn ít nhất 1 cuốn sách có tồn kho tại cơ sở đã chọn!"
                  : "Vui lòng chọn ngày và khung giờ hợp lệ!";
      setErrorMessage(msg);
      if (onShowToast) {
        onShowToast(msg);
      }
      return;
    }
    if (
      !isReturn &&
      (!effectivePickupDate ||
        effectivePickupDate < todayIso ||
        effectivePickupDate > maxPickupIso)
    ) {
      const msg = `Vui lòng chọn ngày hẹn trong khoảng từ ${formatDate(todayIso)} đến ${formatDate(maxPickupIso)}!`;
      setErrorMessage(msg);
      if (onShowToast) onShowToast(msg);
      return;
    }
    if (
      isReturn &&
      maxReturnDateInfo.iso &&
      effectivePickupDate > maxReturnDateInfo.iso
    ) {
      const msg = maxReturnDateInfo.hasOverdue
        ? `Có sách đã quá hạn — vui lòng đặt lịch trả trong vòng 3 ngày tới (tối đa ${maxReturnDateInfo.vi}) theo quy định thư viện!`
        : `Ngày hẹn trả không được vượt quá hạn trả (${maxReturnDateInfo.vi}) theo quy định thư viện!`;
      setErrorMessage(msg);
      if (onShowToast) onShowToast(msg);
      return;
    }
    setIsSubmitting(true);
    setErrorMessage("");

    let generatedCode = "";
    let qrCodeBase64 = null;
    let createdStatus = null;
    let expectedDueDate = null;
    let ticketFineExtras = {};
    const prefix = isReturn ? "PT" : "DH";
    const fallbackCode = `${prefix}-UTH-2026-${Math.floor(100 + Math.random() * 900)}`;
    const activeBooks = isReturn ? selectedReturnItems : selectedPickupBooks;

    try {
      if (isReturn) {
        const targetReturnCampus = enforcedReturnCampus || selectedCampus;
        const res = await returnApi.createReturnTicket({
          borrowDetailIds: activeBooks.map((b) =>
            Number(b.borrowDetailId || b.id || b.bookId || 1),
          ),
          scheduledReturnDate: effectivePickupDate,
          returnCampus: targetReturnCampus,
        });
        generatedCode = res?.ticketCode || res?.code || fallbackCode;
        qrCodeBase64 = res?.qrCodeBase64 || null;
        createdStatus = res?.status || "PENDING_RETURN";
        ticketFineExtras = {
          ticketLateFee: Number(
            res?.ticketLateFee ?? returnFinePreview.ticketLateFee ?? 0,
          ),
          accountFineAmount: Number(
            res?.accountFineAmount ?? returnFinePreview.accountFineAmount ?? 0,
          ),
          accountFineItems:
            Array.isArray(res?.accountFineItems) &&
            res.accountFineItems.length > 0
              ? res.accountFineItems
              : returnFinePreview.accountFineItems,
          totalPayableAmount: Number(
            res?.totalPayableAmount ??
              returnFinePreview.totalPayableAmount ??
              0,
          ),
        };
      } else {
        // Kiểm tra quy định BR01 (nợ phạt UNPAID hoặc vượt hạn mức 20 cuốn)
        const eligibility = await borrowApi.checkStudentBorrowEligibility({
          addingCount: activeBooks.length,
        });
        if (!eligibility.eligible && eligibility.reason) {
          setErrorMessage(eligibility.reason);
          setIsSubmitting(false);
          if (onShowToast) onShowToast(eligibility.reason);
          return;
        }

        const res = await borrowApi.createBorrowOrder({
          bookIds: activeBooks.map((b) => Number(b.id || b.bookId || 1)),
          pickupDate: effectivePickupDate,
          pickupCampus: selectedCampus,
          pickupTimeSlot: slotObj.id,
          note: `${campusObj.name} (${slotObj.time})${note.trim() ? " - " + note.trim() : ""}`,
        });
        generatedCode = res?.orderCode || res?.code || fallbackCode;
        qrCodeBase64 = res?.qrCodeBase64 || null;
        createdStatus = res?.status || "NEW";
        expectedDueDate = res?.expectedDueDate || null;
      }
    } catch (err) {
      const message =
        err?.message ||
        "Không thể tạo đơn mượn hoặc phiếu hẹn trả. Vui lòng thử lại.";
      setErrorMessage(message);
      setIsSubmitting(false);
      if (!isReturn) {
        refreshLiveStock(true);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("uth-orders-changed"));
      }
      if (onShowToast) onShowToast(message);
      return;
    }

    const finalCampusObj =
      isReturn && enforcedReturnCampus
        ? getCampusInfo(enforcedReturnCampus)
        : campusObj;
    const formattedDueDate = expectedDueDate
      ? `${String(expectedDueDate).slice(0, 10).split("-").reverse().join("/")} (45 ngày)`
      : "45 ngày kể từ khi nhận sách tại quầy";
    const order = {
      mode: isReturn ? "return" : "pickup",
      code: generatedCode || fallbackCode,
      orderCode: !isReturn ? generatedCode || fallbackCode : undefined,
      pickupCampus: !isReturn ? selectedCampus : undefined,
      returnCampus: isReturn
        ? enforcedReturnCampus || selectedCampus
        : undefined,
      campus: `${finalCampusObj.name} – ${finalCampusObj.address}`,
      isoDate: effectivePickupDate,
      slotId: slotObj.id,
      pickupDate: `${formatDate(effectivePickupDate)} (${slotObj.time})`,
      dueDate: isReturn ? "" : formattedDueDate,
      books: activeBooks,
      status: createdStatus || (isReturn ? "PENDING_RETURN" : "NEW"),
      qrCodeBase64,
      ...ticketFineExtras,
      note:
        note ||
        (isReturn
          ? "Quét mã tại quầy tiếp nhận để hoàn tất trả sách trong 30 giây."
          : "Xuất trình mã QR tại quầy Pick & Go để nhận sách."),
    };

    setIsSubmitting(false);
    setConfirmedOrder(order);
    if (typeof window !== "undefined") {
      emitAppEvent(APP_EVENTS.ORDERS_CHANGED);
    }
    if (onConfirm) onConfirm(order);
    if (onShowToast)
      onShowToast(
        `Đã tạo ${isReturn ? "phiếu hẹn trả" : "đơn mượn"}: ${order.code}`,
      );
  };

  /* ── Màn hình xác nhận thành công ── */
  if (confirmedOrder) {
    const handleCopyConfirmedCode = () => {
      navigator.clipboard?.writeText(confirmedOrder.code).catch(() => {});
      setCopiedCode(true);
      if (onShowToast) onShowToast(`Đã sao chép mã: ${confirmedOrder.code}`);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedCode(false), 2000);
    };

    return (
      <div className="min-h-screen bg-[#f4f8f7] flex flex-col select-none">
        {/* Header */}
        <header className="sticky top-0 z-30 bg-[#00666b] text-white px-4 py-3 flex items-center gap-3 shadow-md">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
            aria-label="Quay lại"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-sm font-bold leading-tight truncate">
              Đặt lịch thành công!
            </h1>
            <p className="text-[10px] text-teal-100/80">
              Thư viện UTH · Pick &amp; Go
            </p>
          </div>
          {onOpenAi && (
            <button
              type="button"
              onClick={onOpenAi}
              className="h-8 px-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs inline-flex items-center justify-center gap-1 shadow-sm active:scale-95 transition-all cursor-pointer shrink-0"
              title="Trợ lý ảo AI Thư viện UTH"
              aria-label="Mở Trợ lý AI"
            >
              <Bot className="w-4 h-4 shrink-0" />
              <span>AI</span>
            </button>
          )}
        </header>

        <main className="flex-1 flex flex-col items-center justify-center p-5 space-y-5">
          {/* Badge thành công */}
          <div className="w-16 h-16 rounded-3xl bg-emerald-100 border-2 border-emerald-300 flex items-center justify-center shadow-lg">
            <CheckCircle2 className="w-9 h-9 text-emerald-600" />
          </div>

          <div className="text-center space-y-1">
            <h2 className="text-lg font-black text-slate-900">
              {isReturn
                ? "Phiếu hẹn trả đã tạo!"
                : "Đơn mượn đã được xác nhận!"}
            </h2>
            <p className="text-xs text-slate-500">
              {isReturn
                ? "Mang theo mã QR khi đến trả sách tại quầy."
                : "Thủ thư sẽ gom sách trước giờ bạn đến. Xuất trình mã QR tại quầy."}
            </p>
          </div>

          {/* Card thông tin đơn & Mã QR quét trực tiếp tại quầy */}
          <div className="w-full max-w-sm bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            {/* Header card */}
            <div className="bg-gradient-to-r from-[#00383b] to-[#00666b] text-white px-4 py-3 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                <QrCode className="w-5 h-5 text-teal-200 shrink-0" />
                <div>
                  <p className="text-[10px] text-teal-100">
                    {isReturn ? "Mã phiếu trả" : "Mã đơn"}
                  </p>
                  <p className="text-sm font-black font-mono">
                    {confirmedOrder.code}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyConfirmedCode}
                className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                aria-label="Sao chép mã giao dịch"
              >
                {copiedCode ? (
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedCode ? "Đã chép" : "Sao chép"}</span>
              </button>
            </div>

            {/* Khung Mã QR chống lóa hiển thị sẵn */}
            <div className="bg-slate-50 px-4 py-4 border-b border-slate-100 flex flex-col items-center gap-2.5 text-center">
              <div
                aria-label={`Mã QR ${confirmedOrder.code}`}
                className="w-36 h-36 bg-white p-2 rounded-2xl border-2 border-slate-900 shadow-sm flex items-center justify-center relative"
              >
                {confirmedOrder.qrCodeBase64 ? (
                  <img
                    src={
                      confirmedOrder.qrCodeBase64.startsWith("data:")
                        ? confirmedOrder.qrCodeBase64
                        : `data:image/png;base64,${confirmedOrder.qrCodeBase64}`
                    }
                    alt={`Mã QR ${confirmedOrder.code}`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <svg
                    className="w-full h-full text-slate-900"
                    viewBox="0 0 100 100"
                    fill="currentColor"
                  >
                    <rect
                      x="5"
                      y="5"
                      width="28"
                      height="28"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="6"
                      rx="3"
                    />
                    <rect x="12" y="12" width="14" height="14" />
                    <rect
                      x="67"
                      y="5"
                      width="28"
                      height="28"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="6"
                      rx="3"
                    />
                    <rect x="74" y="12" width="14" height="14" />
                    <rect
                      x="5"
                      y="67"
                      width="28"
                      height="28"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="6"
                      rx="3"
                    />
                    <rect x="12" y="74" width="14" height="14" />
                    <rect
                      x="42"
                      y="42"
                      width="16"
                      height="16"
                      fill={isReturn ? "#1d4ed8" : "#00666B"}
                    />
                    <rect x="38" y="12" width="8" height="8" />
                    <rect x="65" y="40" width="8" height="8" />
                    <rect x="40" y="68" width="8" height="8" />
                    <rect x="70" y="66" width="10" height="8" />
                  </svg>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsQrExpanded(true)}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Expand className="w-3.5 h-3.5" />
                  <span>Phóng to mã QR quét quầy</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadScheduleIcs({
                      code: confirmedOrder.code,
                      summary: `${isReturn ? "Tra sach" : "Nhan sach"} Thu vien UTH (${confirmedOrder.code})`,
                      description: `Ma: ${confirmedOrder.code} - ${confirmedOrder.books.length} tai lieu`,
                      location: confirmedOrder.campus,
                      isoDate: confirmedOrder.isoDate,
                      slotId: confirmedOrder.slotId,
                    });
                    if (onShowToast)
                      onShowToast(
                        `Đã tải lịch hẹn ${confirmedOrder.code} (.ics)!`,
                      );
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-teal-50 text-[#00666b] border border-teal-200 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Lưu lịch (.ics)</span>
                </button>
              </div>
            </div>

            <div className="p-4 space-y-3 text-xs">
              {/* Điểm hẹn */}
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#00666b] shrink-0 mt-0.5" />
                <div>
                  <p className="text-[11px] text-slate-400">
                    {isReturn ? "Điểm trả sách" : "Điểm nhận sách"}
                  </p>
                  <p className="font-bold text-slate-800 leading-snug">
                    {confirmedOrder.campus}
                  </p>
                </div>
              </div>
              {/* Thời gian */}
              <div className="flex items-start gap-2.5 pt-2.5 border-t border-slate-100">
                <Clock className="w-4 h-4 text-[#00666b] shrink-0 mt-0.5" />
                <div>
                  <p className="text-[11px] text-slate-400">Thời gian hẹn</p>
                  <p className="font-bold text-slate-800">
                    {confirmedOrder.pickupDate}
                  </p>
                </div>
              </div>
              {/* Danh sách sách */}
              <div className="flex items-start gap-2.5 pt-2.5 border-t border-slate-100">
                <BookOpen className="w-4 h-4 text-[#00666b] shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] text-slate-400">
                    Tài liệu ({confirmedOrder.books.length})
                  </p>
                  <ul className="mt-1 space-y-0.5">
                    {confirmedOrder.books.map((b, idx) => (
                      <li
                        key={b.id || idx}
                        className="font-semibold text-slate-800 truncate"
                      >
                        • {b.title}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              {/* Lưu ý */}
              {confirmedOrder.note && (
                <div className="pt-2.5 border-t border-slate-100">
                  <p className="text-[11px] text-teal-800 bg-teal-50 border border-teal-100 rounded-xl px-3 py-2 leading-relaxed">
                    💡 {confirmedOrder.note}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Nút quay lại */}
          <button
            type="button"
            onClick={onBack}
            className="w-full max-w-sm py-3.5 rounded-2xl bg-[#00666b] hover:bg-[#005458] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-md"
          >
            <ArrowLeft className="w-4 h-4" />
            Quay lại danh sách
          </button>
        </main>

        <ReturnQrModal
          isOpen={isQrExpanded}
          onClose={() => setIsQrExpanded(false)}
          order={confirmedOrder}
        />
      </div>
    );
  }

  /* ── Màn hình nhập liệu chính ── */
  return (
    <div className="min-h-screen bg-[#f4f8f7] flex flex-col select-none">
      {/* Header sticky */}
      <header className="sticky top-0 z-30 bg-[#00666b] text-white px-4 py-3 flex items-center gap-3 shadow-md">
        <button
          type="button"
          onClick={onBack}
          className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          aria-label="Quay lại"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-sm font-bold leading-tight truncate">
            {pageTitle}
          </h1>
          <p className="text-[10px] text-teal-100/80">
            Thư viện UTH · Pick & Go
          </p>
        </div>
        {/* Badge BR05 & nút AI */}
        <div className="flex items-center gap-1.5 shrink-0">
          {!isReturn && (
            <span className="shrink-0 text-[10px] font-bold text-amber-900 bg-amber-300 px-2 py-0.5 rounded-full">
              Giữ 48h
            </span>
          )}
          {onOpenAi && (
            <button
              type="button"
              onClick={onOpenAi}
              className="h-8 px-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs inline-flex items-center justify-center gap-1 shadow-sm active:scale-95 transition-all cursor-pointer shrink-0"
              title="Trợ lý ảo AI Thư viện UTH"
              aria-label="Mở Trợ lý AI"
            >
              <Bot className="w-4 h-4 shrink-0" />
              <span>AI</span>
            </button>
          )}
        </div>
      </header>

      {/* Nội dung cuộn */}
      <main
        className={`flex-1 p-4 space-y-4 max-w-2xl mx-auto w-full ${
          overdueBlock.blocked ? "pb-56" : "pb-44"
        }`}
      >
        {/* ── 1. Giỏ sách / sách trả ── */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="bg-gradient-to-r from-[#003b3e] to-[#00666b] text-white px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-teal-200 shrink-0" />
              <h2 className="text-xs font-bold">
                {isReturn ? "Sách cần trả" : "Tài liệu trong đơn"}
              </h2>
            </div>
            {/* Thanh slot BR01 */}
            {!isReturn && (
              <span
                className={`text-[10px] font-mono font-bold ${
                  isQuotaExceeded ? "text-rose-200" : "text-amber-300"
                }`}
              >
                {projectedTotal} / {maxSlots} cuốn (Đang mượn{" "}
                {activeBorrowCount} + {bookCount})
              </span>
            )}
          </div>

          {cartItems.length === 0 ? (
            <div className="p-6 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-600">
                {isReturn
                  ? "Chưa chọn sách nào để trả."
                  : "Giỏ sách đang trống."}
              </p>
              <button
                type="button"
                onClick={onBack}
                className="text-xs font-bold text-[#00666b] underline cursor-pointer"
              >
                Quay lại để chọn sách
              </button>
            </div>
          ) : (
            <>
              {!isReturn && isQuotaExceeded && (
                <div
                  role="alert"
                  className="m-3 p-3 rounded-xl bg-rose-50 border border-rose-300 text-[11px] text-rose-950 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block text-rose-900">
                      Vượt hạn mức {maxSlots} cuốn — Đã chặn mượn sách!
                    </strong>
                    <p className="text-rose-800 leading-snug mt-0.5">
                      {remainingQuota > 0
                        ? `Bạn đang mượn ${activeBorrowCount} cuốn và chọn ${bookCount} cuốn chuẩn bị mượn (tổng ${projectedTotal}/${maxSlots}, vượt ${exceededBy} cuốn). Vui lòng bỏ tích bớt ít nhất ${exceededBy} cuốn để tiếp tục.`
                        : `Bạn đã đạt tối đa ${activeBorrowCount}/${maxSlots} cuốn đang mượn/đặt. Vui lòng hoàn trả bớt sách trước khi tạo đơn mới.`}
                    </p>
                  </div>
                </div>
              )}

              {!isReturn && campusNotice && (
                <div
                  role="alert"
                  className="m-3 p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-2 shadow-sm"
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
                        Chuyển sang {getCampusInfo(bestCampus.id).name} (Đủ {bestCampus.count}/
                        {cartItems.length} cuốn)
                      </button>
                    )}
                </div>
              )}

              {hasMixedReturnCampuses && (
                <div className="m-3 p-3 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-900 flex items-start gap-2">
                  <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Phiếu trả này chỉ giữ lại các sách mượn tại{" "}
                    <strong>{getCampusInfo(enforcedReturnCampus).name}</strong>.
                    Các sách mượn ở cơ sở khác phải tạo phiếu trả riêng.
                  </span>
                </div>
              )}

              <ul className="divide-y divide-slate-100">
                {(isReturn ? effectiveReturnItems : cartItems).map(
                  (book, idx) => {
                    const idKey = String(book.id ?? book.bookId ?? idx);
                    const returnKey = String(
                      book.borrowDetailId ?? book.id ?? book.bookId ?? idx,
                    );
                    const campusQty = isReturn
                      ? 1
                      : localBookCampusQty(book, selectedCampus, liveStockMap);
                    const isOk = isReturn || campusQty > 0;
                    const isChecked = isReturn
                      ? !manuallyUncheckedReturnIds.includes(returnKey)
                      : isOk && selectedIdSet.has(idKey);
                    const alts = !isOk
                      ? getAvailableCampusesForBook(book, liveStockMap)
                      : [];
                    const returnProjected = isReturn
                      ? computeLoanOverdueForDate(book, effectivePickupDate)
                      : null;
                    return (
                      <li
                        key={book.borrowDetailId || book.id || idx}
                        onClick={() =>
                          isReturn
                            ? handleToggleReturnBook(book, idx)
                            : handleTogglePickupBook(book)
                        }
                        className={`flex items-center gap-3 px-4 py-3 cursor-pointer ${
                          !isOk
                            ? "bg-rose-50/50 opacity-85"
                            : !isChecked
                              ? "opacity-65 bg-slate-50/60"
                              : ""
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={!isOk}
                          onChange={() =>
                            isReturn
                              ? handleToggleReturnBook(book, idx)
                              : handleTogglePickupBook(book)
                          }
                          onClick={(e) => e.stopPropagation()}
                          aria-label={
                            isReturn
                              ? `Chọn trả ${book.title}`
                              : `Chọn mượn ${book.title}`
                          }
                          className="w-4 h-4 rounded border-slate-300 text-[#00666b] shrink-0 cursor-pointer"
                        />
                        <div
                          className="w-10 h-12 rounded-lg flex items-center justify-center text-white text-[10px] font-black shrink-0 shadow-sm"
                          style={{
                            backgroundColor: book.coverTheme?.bg || "#0f4c81",
                          }}
                        >
                          {(book.code || "BK").split("-")[0]}
                        </div>
                        <div className="flex-1 min-w-0">
                          {isReturn ? (
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center justify-between gap-2 min-w-0">
                                <p
                                  className="flex-1 min-w-0 text-xs font-bold text-slate-800 truncate"
                                  title={book.title}
                                >
                                  {book.title}
                                </p>
                                <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-teal-50 text-[#00666b] border border-teal-200 shrink-0">
                                  {normalizeCampusCode(
                                    book.campusCode ||
                                      book.pickupCampus ||
                                      book.campus,
                                  ) ||
                                    enforcedReturnCampus ||
                                    "CS1"}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-1.5 text-[10px] text-slate-500 min-w-0">
                                <div className="flex items-center gap-1 min-w-0 flex-1">
                                  <span
                                    className="font-mono font-semibold text-slate-600 truncate"
                                    title={book.code || undefined}
                                  >
                                    {book.code || "—"}
                                  </span>
                                  <span
                                    className="text-slate-300 shrink-0"
                                    aria-hidden="true"
                                  >
                                    •
                                  </span>
                                  <span className="shrink-0 whitespace-nowrap">
                                    Gia hạn:{" "}
                                    {book.renewCount ?? book.renewalCount ?? 0}/
                                    {MAX_RENEWALS_ALLOWED}
                                  </span>
                                </div>
                                {book.dueDate && (
                                  <span className="font-mono font-semibold text-slate-700 shrink-0 whitespace-nowrap ml-auto">
                                    Hạn: {book.dueDate}
                                  </span>
                                )}
                              </div>
                              {returnProjected &&
                                returnProjected.overdueDays > 0 && (
                                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                                      Quá hạn {returnProjected.overdueDays} ngày
                                      (
                                      {returnProjected.fineAmount.toLocaleString(
                                        "vi-VN",
                                      )}
                                      đ)
                                    </span>
                                  </div>
                                )}
                            </div>
                          ) : (
                            <>
                              <p className="text-xs font-bold text-slate-800 leading-snug line-clamp-2">
                                {book.title}
                              </p>
                              <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                                {book.author} ·{" "}
                                <span className="font-mono">{book.code}</span>
                              </p>
                              <span
                                className={`inline-block mt-1 text-[10px] font-bold ${
                                  isOk ? "text-emerald-700" : "text-rose-700"
                                }`}
                              >
                                {isOk
                                  ? `Còn ${campusQty} cuốn tại ${selectedCampus}`
                                  : `Hết tại ${selectedCampus}${alts.length > 0 ? ` · Còn: ${alts.map((a) => `${a.code}(${a.qty})`).join(", ")}` : ""}`}
                              </span>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  },
                )}
              </ul>
            </>
          )}
        </section>

        {/* ── 2. Chọn cơ sở UTH ── */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#00666b]" />
              {isReturn ? "Cơ sở trả sách bắt buộc" : "Chọn điểm nhận sách"}
            </h2>
            {isReturn && enforcedReturnCampus && (
              <span className="text-[10px] font-bold text-[#00666b] bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                <Lock className="w-3 h-3" />
                Trả đúng nơi đã mượn
              </span>
            )}
          </div>

          <div className="space-y-2">
            {CAMPUSES.map((campus) => {
              const isSelected = selectedCampus === campus.id;
              const isReturnLockedOut =
                isReturn &&
                enforcedReturnCampus &&
                campus.id !== enforcedReturnCampus;
              const availInfo = campusAvailability.find(
                (a) => a.id === campus.id,
              );
              const isRecommended =
                !isReturn &&
                cartItems.length > 0 &&
                bestCampus.count > 0 &&
                campus.id === bestCampus.id;
              return (
                <button
                  key={campus.id}
                  type="button"
                  disabled={Boolean(isReturnLockedOut)}
                  onClick={() => handleSelectCampus(campus.id)}
                  className={`w-full text-left p-3.5 rounded-2xl border flex items-center gap-3 transition-all ${
                    isReturnLockedOut
                      ? "bg-slate-100 border-slate-200 opacity-50 cursor-not-allowed"
                      : isSelected
                        ? "bg-teal-50 border-[#00666b] ring-2 ring-[#00666b]/15 shadow-sm cursor-pointer"
                        : "bg-white border-slate-200 hover:border-slate-300 cursor-pointer"
                  }`}
                >
                  {/* Badge cơ sở */}
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-xs text-white shrink-0 ${
                      isSelected
                        ? campus.colorClass
                        : "bg-slate-200 text-slate-500"
                    }`}
                  >
                    {campus.code}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {campus.displayName || campus.name}
                      </span>
                      <span className="text-[9px] font-bold px-1.5 py-0.5 bg-teal-50 text-teal-800 border border-teal-200/60 rounded shrink-0">
                        {isReturnLockedOut ? "Khác cơ sở mượn" : campus.badge}
                      </span>
                      {!isReturn && cartItems.length > 0 && availInfo && (
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                            isRecommended
                              ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                              : availInfo.missingCount === 0
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : "bg-amber-50 text-amber-800 border-amber-200"
                          }`}
                        >
                          {isRecommended
                            ? `Khuyên dùng · Đủ ${availInfo.count}/${cartItems.length} cuốn`
                            : `Đủ ${availInfo.count}/${cartItems.length} cuốn`}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {campus.address}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-[#00666b]" />
                      {campus.hours}
                    </p>
                  </div>

                  {/* Radio indicator */}
                  <div
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                      isSelected
                        ? "border-[#00666b] bg-[#00666b]"
                        : "border-slate-300 bg-white"
                    }`}
                  >
                    {isSelected && (
                      <div className="w-2 h-2 rounded-full bg-white" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {!isReturn &&
            cartItems.length > 0 &&
            selectedCampusAvail?.missingCount > 0 && (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <span className="text-[11px] leading-snug">
                  Cơ sở đang chọn thiếu {selectedCampusAvail.missingCount} cuốn
                  (đã tự động bỏ tích).
                </span>
                {bestCampus.count > selectedCampusAvail.count && (
                  <button
                    type="button"
                    onClick={() =>
                      handleSelectCampus(bestCampus.id, {
                        recheckAllAvailable: true,
                      })
                    }
                    className="px-2.5 py-1 rounded-xl bg-amber-400 text-slate-950 font-bold text-[11px] shrink-0 cursor-pointer"
                  >
                    Đổi sang {bestCampus.code} ({bestCampus.count}/
                    {cartItems.length})
                  </button>
                )}
              </div>
            )}
        </section>

        {/* ── 3. Chọn ngày hẹn ── */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#00666b]" />
              Ngày hẹn {isReturn ? "trả" : "nhận"} sách
            </h2>
            {!isReturn ? (
              <span className="text-[10px] text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                Giữ đơn 48h
              </span>
            ) : maxReturnDateInfo.vi ? (
              <span className="text-[10px] text-rose-700 font-bold bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                Tối đa {maxReturnDateInfo.vi}
                {maxReturnDateInfo.hasOverdue ? " · +3 ngày" : ""}
              </span>
            ) : null}
          </div>

          {/* Datepicker ngày */}
          <div className="space-y-1.5">
            <label
              htmlFor="checkout-schedule-date"
              className="text-[11px] font-semibold text-slate-600 flex items-center gap-1.5"
            >
              <Calendar className="w-3.5 h-3.5 text-[#00666b]" />
              Ngày hẹn:
            </label>
            <div className="relative">
              <input
                id="checkout-schedule-date"
                type="date"
                value={effectivePickupDate}
                min={todayIso}
                max={isReturn ? maxReturnDateInfo.iso || undefined : maxPickupIso}
                onChange={(e) => setPickupDate(e.target.value)}
                required
                className="uth-date-input w-full min-h-[42px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#00666b] focus:ring-2 focus:ring-[#00666b]/20 rounded-xl px-3.5 pr-10 py-2.5 text-left text-sm text-slate-900 font-semibold cursor-pointer transition-all"
              />
              <Calendar className="w-4 h-4 text-slate-600 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
            </div>
            {!isReturn ? (
              <p className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                <Info className="w-3 h-3 shrink-0" />
                Đặt lịch trong vòng 7 ngày tới; đơn giữ quầy 48h kể từ giờ hẹn
.
              </p>
            ) : maxReturnDateInfo.vi ? (
              <p className="text-[11px] text-rose-600 font-medium flex items-center gap-1 mt-0.5">
                <Info className="w-3 h-3 shrink-0" />
                {maxReturnDateInfo.hasOverdue
                  ? `Có sách đã quá hạn — theo quy định thư viện, vui lòng đặt lịch mang trả trong vòng 3 ngày tới (tối đa ${maxReturnDateInfo.vi}).`
                  : `theo quy định thư viện, ngày hẹn trả sớm không được vượt quá hạn trả ${maxReturnDateInfo.vi}.`}
              </p>
            ) : null}
          </div>

          {/* Chọn khung giờ tiếp nhận */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#00666b]" />
              Khung giờ tiếp nhận tại quầy:
            </label>
            <div className="grid grid-cols-3 gap-2">
              {TIME_SLOTS.map((slot) => {
                const isActive = selectedSlot === slot.id;
                const slotStatus = getTimeSlotStatus(
                  slot,
                  effectivePickupDate,
                  selectedCampus,
                );
                const isDisabled = slotStatus.disabled;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => !isDisabled && setSelectedSlot(slot.id)}
                    className={`min-h-[64px] p-2.5 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-0.5 ${
                      isDisabled
                        ? "bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-75"
                        : isActive
                          ? "bg-[#00666b] text-white border-[#00666b] shadow-sm cursor-pointer"
                          : "bg-slate-50 hover:bg-teal-50 hover:border-teal-300 text-slate-700 border-slate-200 cursor-pointer"
                    }`}
                  >
                    <span className="text-[11px] font-bold leading-tight">
                      {slot.label}
                    </span>
                    <span
                      className={`text-[10px] font-mono mt-0.5 ${
                        isActive
                          ? "text-teal-100"
                          : isDisabled
                            ? "text-slate-400 line-through"
                            : "text-slate-500"
                      }`}
                    >
                      {slot.time}
                    </span>
                    {isDisabled && slotStatus.label && (
                      <span className="text-[9px] font-bold text-rose-500 mt-0.5">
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
                    Đã hết ca tiếp nhận trong ngày tại {campusObj.name}, vui
                    lòng chọn ngày khác.
                  </span>
                </div>
                {(!isReturn ||
                  !maxReturnDateInfo.iso ||
                  getTomorrow() <= maxReturnDateInfo.iso) && (
                  <button
                    type="button"
                    onClick={() => setPickupDate(getTomorrow())}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[10px] shrink-0 cursor-pointer"
                  >
                    Chọn ngày mai
                  </button>
                )}
              </div>
            ) : hasPassedSlotOnDate ? (
              <p className="text-[10px] text-amber-700 font-medium">
                Các ca đã qua giờ bắt đầu hôm nay đã bị khóa; chỉ mở các ca kế
                tiếp.
              </p>
            ) : null}
          </div>

          {isReturn && (
            <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-snug">
              <strong>Lưu ý hiệu lực phiếu trả:</strong> Phiếu chỉ có hiệu lực
              đến hết ngày <strong>{formatDate(effectivePickupDate)}</strong>.
              Nếu hết ngày hẹn vẫn chưa hoàn tất trả sách tại quầy, hệ thống sẽ{" "}
              <strong>tự động hủy phiếu</strong> và tiếp tục cộng dồn ngày quá
              hạn.
            </div>
          )}

          {isReturn && returnFinePreview.totalPayableAmount > 0 && (
            <div className="p-3 rounded-xl bg-rose-50/90 border border-rose-200 text-xs space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-rose-900">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {returnFinePreview.ticketLateFee === 0 &&
                  returnFinePreview.accountFineAmount > 0
                    ? "Tài khoản hiện còn sách quá hạn / nợ phạt khác"
                    : "Dự toán phí phạt phiếu trả & nợ tài khoản"}
                </span>
              </div>
              {returnFinePreview.extraDaysFromToday > 0 && (
                <div className="px-2.5 py-1.5 rounded-lg bg-amber-100/80 border border-amber-300 text-[11px] text-amber-950 font-medium">
                  Do bạn hẹn trả vào ngày{" "}
                  <strong>{formatDate(effectivePickupDate)}</strong> (trễ thêm{" "}
                  <strong>+{returnFinePreview.extraDaysFromToday} ngày</strong>{" "}
                  so với hôm nay), tiền phạt cộng thêm{" "}
                  <strong>
                    {(
                      returnFinePreview.extraDaysFromToday * LATE_FINE_PER_DAY
                    ).toLocaleString("vi-VN")}{" "}
                    đ
                  </strong>
                  /cuốn quá hạn.
                </div>
              )}
              <div className="space-y-1 text-[11px]">
                <div className="flex items-center justify-between text-slate-700">
                  <span>Phí trễ hạn sách trong phiếu:</span>
                  <strong className="text-slate-900">
                    {returnFinePreview.ticketLateFee.toLocaleString("vi-VN")} đ
                  </strong>
                </div>
                {returnFinePreview.accountFineAmount > 0 && (
                  <div className="flex items-center justify-between text-amber-800">
                    <span>Sách quá hạn / biên lai khác trên tài khoản:</span>
                    <strong>
                      {returnFinePreview.accountFineAmount.toLocaleString(
                        "vi-VN",
                      )}{" "}
                      đ
                    </strong>
                  </div>
                )}
                <div className="flex items-center justify-between pt-1 border-t border-rose-200 font-bold text-rose-800">
                  <span>Tổng dự kiến thu tại quầy:</span>
                  <span className="text-sm text-rose-700">
                    {returnFinePreview.totalPayableAmount.toLocaleString(
                      "vi-VN",
                    )}{" "}
                    đ
                  </span>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* ── 4. Ghi chú (tuỳ chọn) ── */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
          <label className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
            <Info className="w-4 h-4 text-[#00666b]" />
            Ghi chú {isReturn ? "tình trạng sách khi trả" : "(tuỳ chọn)"}
          </label>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              isReturn
                ? "Ví dụ: Sách nguyên vẹn, còn đủ phụ lục và bìa bọc..."
                : "Ví dụ: Sinh viên có thể đến muộn 15 phút, xin thủ thư chờ..."
            }
            className="w-full text-xs rounded-xl border border-slate-200 px-3.5 py-2.5 bg-slate-50 text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00666b] focus:bg-white transition-all resize-none"
          />
        </section>

        {/* ── 5. Cam kết UTH ── */}
        <section className="bg-gradient-to-r from-teal-50 to-emerald-50 rounded-2xl border border-teal-200 p-4 space-y-2 text-xs text-teal-900">
          <div className="flex items-center gap-1.5 font-bold text-[#00666b]">
            <ShieldCheck className="w-4 h-4" />
            Cam kết chuẩn vận hành Thư viện UTH
          </div>
          <ul className="space-y-1 text-[11px] text-teal-900/90 leading-relaxed">
            {!isReturn ? (
              <>
                <li>
                  • <strong>Bàn giao nhanh:</strong> Thủ thư gom sẵn tài liệu
                  vào khay chờ trước giờ bạn tới.
                </li>
                <li>
                  • <strong>Thời hạn mượn:</strong> 45 ngày kể từ khi
                  nhận tại quầy.
                </li>
                <li>
                  • <strong>Bảo lưu đơn:</strong> Hủy tự động & phục hồi
                  kho sau 48h không đến lấy.
                </li>
                <li>
                  • <strong>Gia hạn:</strong> Tối đa 1 lần (+45 ngày/lần)
                  trực tuyến hoặc tại quầy.
                </li>
              </>
            ) : (
              <>
                <li>
                  • <strong>Trả nhanh:</strong> Quét mã QR tại quầy, thủ thư xác
                  nhận trong dưới 30 giây.
                </li>
                <li>
                  • <strong>Phí trễ hạn:</strong> 5.000 VNĐ / ngày /
                  cuốn, tính tự động trên hệ thống.
                </li>
                <li>
                  • <strong>Hẹn trả:</strong> Ngày hẹn trả không vượt quá
                  hạn trả; phiếu có hiệu lực hết ngày hẹn.
                </li>
                <li>
                  • <strong>Phong tỏa:</strong> Tài khoản bị khóa mượn
                  mới nếu còn phí phạt chưa thanh toán.
                </li>
              </>
            )}
          </ul>
        </section>
      </main>

      {/* Nút Lên đầu trang (Back-to-Top) */}
      {showBackToTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className={`fixed right-4 z-30 w-10 h-10 rounded-full bg-[#00666b]/95 hover:bg-[#005155] text-white shadow-lg border border-white/30 flex items-center justify-center active:scale-95 transition-all cursor-pointer ${
            overdueBlock.blocked ? "bottom-56" : "bottom-36"
          }`}
          aria-label="Lên đầu trang"
          title="Lên đầu trang"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}

      {/* ── Sticky Bottom CTA ── */}
      <div
        className="fixed bottom-0 inset-x-0 z-20 bg-white border-t border-slate-200 shadow-[0_-6px_24px_rgba(0,0,0,0.08)] px-4 py-3 max-w-2xl mx-auto"
        style={{
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)",
        }}
      >
        {/* Tóm tắt nhanh */}
        {bookCount > 0 && (
          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2.5 px-0.5">
            <span>
              <strong className="text-slate-800">{campusObj.code}</strong> ·{" "}
              {formatDate(effectivePickupDate)} ·{" "}
              {noSlotAvailableForDate ? "Hết ca trong ngày" : slotObj.time}
            </span>
            <span>
              <strong className="text-[#00666b]">{bookCount}</strong> tài liệu
            </span>
          </div>
        )}

        {/* Cảnh báo khóa tạo đơn mới khi đang có sách quá hạn */}
        {!isReturn && overdueBlock.blocked && (
          <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-300 text-xs text-rose-900 mb-2 space-y-1.5">
            <p className="text-[11px] font-semibold leading-snug flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
              <span>{overdueBlock.reason}</span>
            </p>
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

        {/* Cảnh báo lỗi nghiệp vụ nếu có */}
        {errorMessage && (
          <p className="text-[11px] text-center text-rose-600 font-semibold mb-2 flex items-center justify-center gap-1">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{errorMessage}</span>
          </p>
        )}

        {/* Nút CTA chính */}
        <button
          type="button"
          disabled={!isValid || isSubmitting}
          onClick={handleConfirm}
          className={`w-full py-4 rounded-2xl font-black text-sm flex items-center justify-center gap-2.5 transition-all shadow-md cursor-pointer active:scale-[0.98] ${
            isValid && !isSubmitting
              ? "bg-gradient-to-r from-amber-400 via-amber-300 to-amber-400 hover:from-amber-300 hover:to-amber-200 text-slate-950 ring-2 ring-amber-400/30"
              : "bg-slate-200 text-slate-400 cursor-not-allowed"
          }`}
        >
          {isSubmitting ? (
            <span className="flex items-center gap-2">
              <span className="w-4 h-4 border-2 border-slate-500 border-t-transparent rounded-full animate-spin" />
              <span>Đang tạo lịch hẹn & mã QR...</span>
            </span>
          ) : (
            <>
              <div className="w-7 h-7 rounded-lg bg-slate-950 text-amber-400 flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4 fill-amber-400" />
              </div>
              <span className="tracking-tight">{ctaLabel}</span>
              <ChevronRight className="w-4 h-4" />
            </>
          )}
        </button>

        {/* Cảnh báo giỏ trống */}
        {bookCount === 0 && (
          <p className="text-[10px] text-center text-rose-500 mt-1.5 flex items-center justify-center gap-1">
            <AlertCircle className="w-3 h-3 shrink-0" />
            {isReturn
              ? "Chưa chọn sách nào để đặt lịch trả."
              : "Giỏ sách đang trống – quay lại chọn sách."}
          </p>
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
