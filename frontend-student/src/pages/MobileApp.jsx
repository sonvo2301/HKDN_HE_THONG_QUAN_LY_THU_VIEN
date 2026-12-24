import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowUp,
  Award,
  BookOpen,
  Bookmark,
  Menu,
  Plus,
  X,
  ShoppingBag,
  MapPin,
  Phone,
  Headphones,
  Home,
  Compass,
  BookMarked,
  History,
  QrCode,
  RefreshCw,
  ChevronRight,
  HelpCircle,
  Bell,
  LogOut,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Share2,
  WifiOff,
} from "lucide-react";
import BookDetailPageMobile from "./BookDetailPageMobile";
import HomePage from "./HomePage";
import BookListPageMobile from "./BookListPageMobile";
import LoansCardListMobile from "../components/responsive/LoansCardListMobile";
import LoanHistoryPage from "./LoanHistoryPage";
import CartDrawerMobile from "../components/responsive/CartDrawerMobile";
import BottomNavMobile from "../components/layout/BottomNavMobile";
import ReturnQrModal from "../components/common/ReturnQrModal";
import ChatBotWidget from "../components/common/ChatBotWidget";
import CheckoutSchedulePage from "./CheckoutSchedulePage";
import authApi from "../services/authApi";
import bookApi from "../services/bookApi";
import {
  borrowApi,
  extractActiveBorrowedBookIds,
  MAX_BOOKS_PER_STUDENT,
} from "../services/borrowApi";
import paymentApi from "../services/paymentApi";
import { normalizeCampusCode, getCampusInfo } from "../utils/campusStock";
import {
  loadCartItems,
  saveCartItems,
  getStoredStudentProfile,
  hasValidAuthToken,
  clearAuthSession,
  mapLoanFromApi,
} from "../utils/studentSession";
import mockBooks from "../mockPCBooks.json";

function formatIsoDateVi(dateStr) {
  if (!dateStr) return "";
  const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(dateStr);
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function resolveMobileTabFromPath(pathname = "/") {
  if (
    pathname === "/books" ||
    pathname === "/catalog" ||
    pathname.startsWith("/books/")
  ) {
    return "search";
  }
  if (pathname === "/loans") return "loans";
  if (pathname === "/history") return "history";
  return "home";
}

function extractBookIdFromPath(pathname = "") {
  const match = pathname.match(/^\/books\/([^/]+)\/?$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

const DEFAULT_MOBILE_NOTIFICATIONS = [
  {
    id: "default-due",
    type: "warning",
    title: "Sách sắp đến hạn trả hôm nay!",
    message: 'Cuốn "Lập trình Python" đến hạn trả. Bấm để gia hạn trực tuyến.',
    time: "10 phút trước",
    tab: "loans",
  },
  {
    id: "default-ready",
    type: "info",
    title: "Đơn mượn sẵn sàng tại quầy",
    message:
      "Thủ thư đã gom xong tài liệu. Nhận tại quầy tiếp nhận trước 17:30.",
    time: "1 giờ trước",
    tab: "loans",
  },
];

const BOOKMARKS_KEY = "uth_mobile_bookmarks";
const RECENTLY_VIEWED_KEY = "uth_mobile_recently_viewed";
const EMAIL_REMINDER_KEY = "uth_mobile_email_reminder";
const PREFERRED_CAMPUS_KEY = "uth_mobile_preferred_campus";
const CAMPUS_OPTIONS = [
  { id: "CS1", label: "Cơ sở 1" },
  { id: "CS2", label: "Cơ sở 2" },
  { id: "CS3", label: "Cơ sở 3" },
];

function readEmailReminderEnabled() {
  try {
    const raw = localStorage.getItem(EMAIL_REMINDER_KEY);
    return raw === null ? true : raw === "true";
  } catch {
    return true;
  }
}

function readPreferredCampus() {
  try {
    const raw = localStorage.getItem(PREFERRED_CAMPUS_KEY);
    return ["CS1", "CS2", "CS3"].includes(raw) ? raw : "CS1";
  } catch {
    return "CS1";
  }
}

function readMobileBookmarks() {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readRecentlyViewed() {
  try {
    const raw = localStorage.getItem(RECENTLY_VIEWED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];
  }
}

function saveRecentlyViewed(ids) {
  try {
    localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(ids.slice(0, 5)));
  } catch {
    // Bỏ qua lỗi bộ nhớ trình duyệt
  }
}

export default function MobileApp({ onLogout } = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [studentProfile, setStudentProfile] = useState(() =>
    getStoredStudentProfile(),
  );
  const [showStudentQr, setShowStudentQr] = useState(false);
  const [studentQrData, setStudentQrData] = useState(null);
  const [studentQrLoading, setStudentQrLoading] = useState(false);
  const [studentQrError, setStudentQrError] = useState("");
  const [books, setBooks] = useState(mockBooks);
  const [isLoadingBooks, setIsLoadingBooks] = useState(true);
  const [booksError, setBooksError] = useState("");
  const [booksReloadTick, setBooksReloadTick] = useState(0);
  const activeTab = resolveMobileTabFromPath(location.pathname);
  const routeBookId = extractBookIdFromPath(location.pathname);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isMenuSheetOpen, setIsMenuSheetOpen] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isCatalogFilterOpen, setIsCatalogFilterOpen] = useState(false);
  const [isSubModalOpen, setIsSubModalOpen] = useState(false);
  const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
  const [emailReminderEnabled, setEmailReminderEnabled] = useState(() =>
    readEmailReminderEnabled(),
  );
  const [preferredCampus, setPreferredCampus] = useState(() =>
    readPreferredCampus(),
  );
  const [notificationsRead, setNotificationsRead] = useState(false);
  const [notifications, setNotifications] = useState(
    DEFAULT_MOBILE_NOTIFICATIONS,
  );
  const prevNotifSigRef = useRef(
    DEFAULT_MOBILE_NOTIFICATIONS.map((n) => n.id).join("|"),
  );
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [bookmarkedIds, setBookmarkedIds] = useState(() =>
    readMobileBookmarks(),
  );
  const [recentlyViewedIds, setRecentlyViewedIds] = useState(() =>
    readRecentlyViewed(),
  );
  const [activeLoansCount, setActiveLoansCount] = useState(0);
  const [borrowedBookIds, setBorrowedBookIds] = useState([]);
  const borrowedBookIdSet = useMemo(
    () => new Set(borrowedBookIds.map(String)),
    [borrowedBookIds],
  );
  const [overdueCount, setOverdueCount] = useState(0);
  const [unpaidFinesTotal, setUnpaidFinesTotal] = useState(0);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [selectedType, setSelectedType] = useState("ALL");
  const [selectedCampus, setSelectedCampus] = useState("ALL");
  const [sortBy, setSortBy] = useState("default");

  const resetMobileFilters = () => {
    setSearchQuery("");
    setSelectedCategory("ALL");
    setOnlyAvailable(false);
    setSelectedType("ALL");
    setSelectedCampus("ALL");
    setSortBy("default");
  };

  const [prevActiveTab, setPrevActiveTab] = useState(activeTab);
  if (prevActiveTab !== activeTab) {
    setPrevActiveTab(activeTab);
    if (activeTab !== "search") {
      resetMobileFilters();
    }
  }
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [cartItems, setCartItems] = useState(() =>
    loadCartItems(hasValidAuthToken() ? [] : [mockBooks[0], mockBooks[1]]),
  );
  const [toastMessage, setToastMessage] = useState("");
  const toastTimerRef = useRef(null);
  const [fetchedRouteBook, setFetchedRouteBook] = useState(null);
  const [mobileQrOrder, setMobileQrOrder] = useState(null);
  const [pendingOrders, setPendingOrders] = useState([]);
  const latestPendingOrder = pendingOrders[0] || null;
  const [scheduleData, setScheduleData] = useState(null); // { mode: 'pickup' | 'return', items: [] }

  // Đồng bộ URL khi chuyển tab trên Mobile <-> Desktop (xóa bộ lọc khi rời Kho sách)
  const setActiveTab = (tab) => {
    const normalized = tab === "catalog" ? "search" : tab;
    if (normalized !== "search") {
      resetMobileFilters();
    }
    const targetPath =
      normalized === "search"
        ? "/books"
        : normalized === "loans"
          ? "/loans"
          : normalized === "history"
            ? "/history"
            : "/";
    if (location.pathname !== targetPath) {
      navigate(targetPath);
    }
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  };

  // Tự động cuộn lên đầu trang khi đổi route hoặc tab trên Mobile (nhấn Xem tất cả / nhóm chuyên ngành...)
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [location.pathname, activeTab]);

  // Tải chi tiết sách bất đồng bộ nếu deep-link /books/:id chưa có trong danh sách local
  useEffect(() => {
    if (!routeBookId) return undefined;
    const localMatch = books.find((b) => String(b.id) === String(routeBookId));
    if (localMatch) return undefined;

    let cancelled = false;
    bookApi
      .getBookById(routeBookId)
      .then((found) => {
        if (!cancelled && found) {
          setFetchedRouteBook({ id: String(routeBookId), book: found });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [routeBookId, books]);

  const mobileDetailBook = routeBookId
    ? books.find((b) => String(b.id) === String(routeBookId)) ||
      (fetchedRouteBook?.id === String(routeBookId)
        ? fetchedRouteBook.book
        : null)
    : null;

  const effectiveScheduleData =
    scheduleData ||
    (location.pathname === "/checkout" && cartItems.length > 0
      ? { mode: "pickup", items: cartItems }
      : null);
  const hasEffectiveSchedule = Boolean(effectiveScheduleData);

  // Chuẩn hóa URL trên Mobile khớp với Desktop (<Routes> trong App.jsx)
  useEffect(() => {
    const path = location.pathname;
    if (path === "/home") {
      navigate("/", { replace: true });
      return;
    }
    if (path === "/catalog") {
      navigate("/books", { replace: true });
      return;
    }
    if (path === "/checkout" && !hasEffectiveSchedule) {
      navigate("/books", { replace: true });
      return;
    }
    const isKnownRoute =
      [
        "/",
        "/books",
        "/loans",
        "/history",
        "/checkout",
        "/login",
        "/register",
      ].includes(path) || Boolean(extractBookIdFromPath(path));
    if (!isKnownRoute) {
      navigate("/", { replace: true });
    }
  }, [location.pathname, hasEffectiveSchedule, navigate]);

  const handleOpenMobileDetail = (book) => {
    if (!book?.id) return;
    setRecentlyViewedIds((prev) => {
      const next = [
        book.id,
        ...prev.filter((id) => String(id) !== String(book.id)),
      ].slice(0, 5);
      saveRecentlyViewed(next);
      return next;
    });
    if (location.pathname !== `/books/${book.id}`) {
      navigate(`/books/${book.id}`);
    }
  };

  const recentlyViewedBooks = recentlyViewedIds
    .map((id) => books.find((b) => String(b.id) === String(id)))
    .filter(Boolean);

  // Đồng bộ giỏ mượn vào localStorage dùng chung với Desktop
  useEffect(() => {
    saveCartItems(cartItems);
  }, [cartItems]);

  // Tải danh sách sách động (fallback mockBooks khi Backend offline)
  useEffect(() => {
    let cancelled = false;
    bookApi
      .getBooks({ size: 50 })
      .then((res) => {
        if (cancelled) return;
        const isFallback = Boolean(res?.isFallback || res?.isOfflineFallback);
        const list = Array.isArray(res?.content) ? res.content : [];
        setBooks(list.length > 0 ? list : isFallback ? mockBooks : []);
        setBooksError("");
        setIsLoadingBooks(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setBooksError(err?.message || "Không thể tải danh sách tài liệu.");
        setBooks(mockBooks);
        setIsLoadingBooks(false);
      });
    return () => {
      cancelled = true;
    };
  }, [booksReloadTick]);

  const handleRetryBooks = () => {
    setIsLoadingBooks(true);
    setBooksError("");
    setBooksReloadTick((prev) => prev + 1);
  };

  // Nạp mã QR thẻ sinh viên thật từ backend khi bật thẻ QR (gọi từ event handler)
  const fetchStudentCardQr = (force = false) => {
    if (!hasValidAuthToken()) {
      setStudentQrData(null);
      setStudentQrError("Chế độ ngoại tuyến — Quét mã MSSV tại quầy");
      return;
    }
    if (!force && studentQrData?.dataUri) return;
    setStudentQrLoading(true);
    setStudentQrError("");
    paymentApi
      .getMyStudentCardQr()
      .then((res) => {
        setStudentQrData(res || null);
        if (!res?.dataUri) {
          setStudentQrError("Chưa nhận được ảnh QR từ máy chủ.");
        }
      })
      .catch(() => {
        setStudentQrData(null);
        setStudentQrError(
          "Không thể tải mã QR trực tuyến — dùng mã MSSV dự phòng.",
        );
      })
      .finally(() => {
        setStudentQrLoading(false);
      });
  };

  // Nạp thông báo nhắc hạn trả sách động khi đã đăng nhập + lắng nghe sự kiện đồng bộ đơn & tài khoản
  useEffect(() => {
    let cancelled = false;

    const loadStudentSummary = () => {
      if (!hasValidAuthToken()) {
        setNotifications(DEFAULT_MOBILE_NOTIFICATIONS);
        setActiveLoansCount(0);
        setOverdueCount(0);
        setUnpaidFinesTotal(0);
        setPendingOrders([]);
        setBorrowedBookIds([]);
        return;
      }

      Promise.all([
        borrowApi.getMyLoans(),
        borrowApi.getMyFines(),
        borrowApi.getMyOrders(),
      ])
        .then(([list, finesList, ordersList]) => {
          if (cancelled) return;
          const mapped = Array.isArray(list)
            ? list.map(mapLoanFromApi).filter(Boolean)
            : [];
          const activeLoans = mapped.filter(
            (l) => l.status !== "RETURNED" && l.status !== "LOST",
          );
          const loanAlerts = activeLoans
            .filter(
              (l) =>
                l.status === "OVERDUE" ||
                l.status === "WARNING" ||
                l.status === "GRACE_24H",
            )
            .map((l) => ({
              id: `loan-${l.id}`,
              type: "warning",
              title:
                l.status === "OVERDUE"
                  ? `Quá hạn trả ${Math.abs(l.daysLeft ?? l.daysRemaining ?? 0)} ngày`
                  : l.status === "GRACE_24H"
                    ? "Đang trong thời gian ân hạn 24h"
                    : "Sách sắp đến hạn trả!",
              message:
                l.status === "GRACE_24H"
                  ? `Cuốn "${l.title || l.bookTitle}" — vui lòng trả sách hoặc gia hạn trước khi hết ân hạn.`
                  : `Cuốn "${l.title || l.bookTitle}" — bấm để xem chi tiết hoặc gia hạn trực tuyến.`,
              time: `Hạn: ${l.dueDate || "Đang cập nhật"}`,
              tab: "loans",
            }));

          const unpaidFines = Array.isArray(finesList)
            ? finesList.filter((f) => f.status === "UNPAID")
            : [];
          const totalUnpaid = unpaidFines.reduce(
            (sum, f) => sum + (Number(f.totalAmount ?? f.amount ?? 0) || 0),
            0,
          );
          setUnpaidFinesTotal(totalUnpaid);
          setOverdueCount(
            activeLoans.filter((l) => l.status === "OVERDUE").length,
          );

          // Ưu tiên cảnh báo nợ phạt BR01 lên đầu trước khi cắt tối đa 4 thông báo
          const dynamicAlerts = [];
          if (unpaidFines.length > 0) {
            dynamicAlerts.push({
              id: "unpaid-fines",
              type: "warning",
              title: `Có ${unpaidFines.length} khoản phạt chưa nộp (${totalUnpaid.toLocaleString("vi-VN")} đ)`,
              message:
                "Vui lòng kiểm tra mục Phiếu mượn hoặc thanh toán để mở khóa quyền mượn (BR01).",
              time: "Cần xử lý",
              tab: "loans",
            });
          }
          dynamicAlerts.push(...loanAlerts);
          const finalAlerts = dynamicAlerts.slice(0, 4);
          const nextSig = finalAlerts.map((n) => n.id).join("|");
          if (nextSig !== prevNotifSigRef.current) {
            prevNotifSigRef.current = nextSig;
            setNotificationsRead(false);
          }

          setNotifications(finalAlerts);

          const pendingList = Array.isArray(ordersList)
            ? ordersList.filter((o) =>
                ["NEW", "PROCESSING", "PREPARING", "READY_FOR_PICKUP"].includes(
                  o?.status,
                ),
              )
            : [];
          setActiveLoansCount(activeLoans.length);
          const activeBorrowedIds = extractActiveBorrowedBookIds(list);
          setBorrowedBookIds(activeBorrowedIds);
          if (activeBorrowedIds.length > 0) {
            const activeBorrowedSet = new Set(activeBorrowedIds.map(String));
            setCartItems((prev) => {
              const filtered = prev.filter(
                (item) =>
                  !activeBorrowedSet.has(String(item.id ?? item.bookId)),
              );
              return filtered.length === prev.length ? prev : filtered;
            });
          }
          const normalizedPending = pendingList.map((order) => {
            const details = Array.isArray(order.borrowDetails)
              ? order.borrowDetails
              : [];
            const orderBooks = Array.isArray(order.books)
              ? order.books
              : details.map((d) => ({
                  title: d.book?.title || d.title || "Giáo trình UTH",
                  code: d.book?.documentCode || d.book?.code || "UTH",
                }));
            const code = order.orderCode || order.code || `DH-UTH-${order.id}`;
            const campusCode =
              normalizeCampusCode(
                order.pickupCampus || order.campus || order.note,
              ) || "CS1";
            const campusInfo = getCampusInfo(campusCode);
            const rawPickupDate = order.pickupDate
              ? String(order.pickupDate).slice(0, 10)
              : "";
            return {
              mode: "pickup",
              orderId: order.id,
              orderCode: code,
              code,
              pickupCampus: campusCode,
              pickupCampusLabel: campusInfo.fullName,
              campus: campusInfo.fullName,
              pickupDate: rawPickupDate
                ? formatIsoDateVi(rawPickupDate)
                : "Trong vòng 48h (BR05)",
              books: orderBooks,
              status: order.status,
              qrCodeBase64: order.qrCodeBase64 || null,
            };
          });
          setPendingOrders(normalizedPending);
        })
        .catch(() => {
          if (cancelled) return;
          setNotifications([
            {
              id: "student-data-unavailable",
              type: "warning",
              title: "Không thể cập nhật dữ liệu tài khoản",
              message:
                "Hồ sơ mượn, đơn đặt và tiền phạt chưa xác minh được. Vui lòng thử lại sau.",
              time: "Dữ liệu chưa khả dụng",
              tab: "loans",
            },
          ]);
        });
    };

    const syncAuthAndSummary = () => {
      setStudentProfile(getStoredStudentProfile());
      setStudentQrData(null);
      loadStudentSummary();
    };

    loadStudentSummary();
    window.addEventListener("uth-orders-changed", loadStudentSummary);
    window.addEventListener("uth-auth-changed", syncAuthAndSummary);

    return () => {
      cancelled = true;
      window.removeEventListener("uth-orders-changed", loadStudentSummary);
      window.removeEventListener("uth-auth-changed", syncAuthAndSummary);
    };
  }, []);

  // Khóa cuộn nền & đóng nhanh các Sheet / Ngăn kéo / Modal bằng phím Escape
  useEffect(() => {
    const hasOverlay =
      isMenuSheetOpen || isDrawerOpen || isNotifOpen || isRulesModalOpen;
    if (!hasOverlay) return undefined;

    const prevOverflow =
      typeof document !== "undefined" ? document.body.style.overflow : "";
    if (typeof document !== "undefined") {
      document.body.style.overflow = "hidden";
    }

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setIsMenuSheetOpen(false);
        setIsDrawerOpen(false);
        setIsNotifOpen(false);
        setIsRulesModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      if (typeof document !== "undefined") {
        document.body.style.overflow = prevOverflow;
      }
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMenuSheetOpen, isDrawerOpen, isNotifOpen, isRulesModalOpen]);

  // Đồng bộ hồ sơ sinh viên thật qua authApi.getMe() nếu có JWT hợp lệ
  useEffect(() => {
    if (!hasValidAuthToken()) return undefined;

    let cancelled = false;
    authApi
      .getMe()
      .then(() => {
        if (!cancelled) {
          setStudentProfile(getStoredStudentProfile());
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showMobileToast = (msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(""), 2500);
  };

  // Theo dõi trạng thái mạng (Offline / Online) trên thiết bị di động
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOffline = () => setIsOnline(false);
    const handleOnline = () => {
      setIsOnline(true);
      setToastMessage("Đã khôi phục kết nối mạng!");
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setToastMessage(""), 2500);
    };
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  // Hiện nút Lên đầu trang (Back-to-Top) khi cuộn xuống > 280px
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleScroll = () => {
      setShowBackToTop(window.scrollY > 280);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const handleRemoveBookmark = (bookId) => {
    const next = bookmarkedIds.filter((id) => String(id) !== String(bookId));
    setBookmarkedIds(next);
    try {
      localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next));
    } catch {
      // Bỏ qua nếu bộ nhớ trình duyệt bị khóa
    }
    showMobileToast("Đã bỏ lưu tài liệu khỏi danh mục quan tâm.");
  };

  const bookmarkedIdSet = new Set(bookmarkedIds.map(String));
  const savedBooks = books.filter((b) => bookmarkedIdSet.has(String(b.id)));

  const handleShareSavedBooks = async () => {
    if (savedBooks.length === 0) return;
    const summaryText =
      `Danh sách giáo trình UTH quan tâm (${savedBooks.length} cuốn):\n` +
      savedBooks
        .map(
          (b, idx) => `${idx + 1}. ${b.title}${b.code ? ` [${b.code}]` : ""}`,
        )
        .join("\n");

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function"
    ) {
      try {
        await navigator.share({
          title: "Danh sách sách quan tâm - Thư viện UTH",
          text: summaryText,
        });
        return;
      } catch {
        // Fallback sang clipboard nếu người dùng đóng bảng chia sẻ
      }
    }
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(summaryText).catch(() => {});
    }
    showMobileToast(
      `Đã sao chép danh sách ${savedBooks.length} sách quan tâm!`,
    );
  };

  const handleAddToCart = (book) => {
    if (!book) return;
    const rawId = book.bookId ?? book.id;
    const numericIdStr =
      rawId !== undefined && rawId !== null && /^\d+$/.test(String(rawId))
        ? String(rawId)
        : "";
    const bookDocCode = book.documentCode || book.code || "";
    const normalizedTitle = book.title
      ? String(book.title).trim().toLowerCase()
      : "";

    const catalogMatch = books.find(
      (b) =>
        (numericIdStr && String(b.id) === numericIdStr) ||
        (bookDocCode &&
          (b.documentCode === bookDocCode || b.code === bookDocCode)) ||
        (normalizedTitle &&
          String(b.title || "")
            .trim()
            .toLowerCase() === normalizedTitle),
    );

    if (!catalogMatch && !numericIdStr) {
      setSearchQuery(book.title || "");
      setActiveTab("search");
      showMobileToast(
        `Đang tìm "${book.title || "tài liệu"}" trong kho sách UTH...`,
      );
      return;
    }

    const normalizedBook = catalogMatch || book;
    const bookIdKey = String(normalizedBook.id ?? normalizedBook.bookId ?? "");

    if (bookIdKey && borrowedBookIdSet.has(bookIdKey)) {
      showMobileToast(
        `Bạn hiện đang mượn hoặc đã đặt giữ cuốn "${normalizedBook.title}" — không thể thêm vào giỏ!`,
      );
      return;
    }

    if (
      normalizedBook.availableQuantity !== undefined &&
      Number(normalizedBook.availableQuantity) <= 0
    ) {
      showMobileToast(
        "Tài liệu này hiện đã tạm hết bản sao tại các cơ sở UTH.",
      );
      return;
    }

    if (
      cartItems.some(
        (item) =>
          String(item.id ?? item.bookId ?? "") === bookIdKey ||
          (normalizedBook.code && item.code === normalizedBook.code),
      )
    ) {
      showMobileToast(`"${normalizedBook.title}" đã có sẵn trong giỏ sách!`);
      return;
    }
    if (cartItems.length >= MAX_BOOKS_PER_STUDENT) {
      showMobileToast(
        `Giỏ mượn đã đạt tối đa ${MAX_BOOKS_PER_STUDENT} cuốn theo quy định UTH (BR01).`,
      );
      return;
    }
    const nextCartLength = cartItems.length + 1;
    setCartItems((prev) => [...prev, normalizedBook]);
    if (activeLoansCount + nextCartLength > MAX_BOOKS_PER_STUDENT) {
      showMobileToast(
        `Đã thêm "${normalizedBook.title}". Lưu ý: đang mượn ${activeLoansCount} + giỏ ${nextCartLength} vượt hạn mức ${MAX_BOOKS_PER_STUDENT} cuốn — mở giỏ để chọn bớt sách!`,
      );
    } else {
      showMobileToast(`Đã thêm "${normalizedBook.title}" vào giỏ sách!`);
    }
  };

  const handleAddBatchToCart = (batchBooks = [], comboTitle = "") => {
    if (!Array.isArray(batchBooks) || batchBooks.length === 0) return;
    const remainingSlots = Math.max(
      0,
      MAX_BOOKS_PER_STUDENT - activeLoansCount - cartItems.length,
    );
    if (remainingSlots === 0) {
      showMobileToast(
        activeLoansCount > 0
          ? `Đã đạt giới hạn 20 cuốn (đang mượn ${activeLoansCount} + giỏ ${cartItems.length}) theo quy định UTH (BR01).`
          : "Giỏ mượn đã đạt tối đa 20 cuốn theo quy định UTH (BR01).",
      );
      return;
    }
    const newItems = batchBooks
      .map(
        (b) =>
          books.find(
            (item) =>
              String(item.id) === String(b.id) ||
              (b.code && item.code === b.code),
          ) || b,
      )
      .filter(
        (b) =>
          b &&
          (b.availableQuantity === undefined ||
            Number(b.availableQuantity) > 0) &&
          !borrowedBookIdSet.has(String(b.id ?? b.bookId)) &&
          !cartItems.some(
            (item) =>
              String(item.id) === String(b.id) ||
              (b.code && item.code === b.code),
          ),
      );
    if (newItems.length === 0) {
      showMobileToast(
        `Các sách trong ${comboTitle || "combo"} đều đang mượn, hết sách hoặc đã có sẵn trong giỏ!`,
      );
      return;
    }
    const added = newItems.slice(0, remainingSlots);
    setCartItems((prev) => [...prev, ...added]);
    const cappedNote =
      newItems.length > remainingSlots ? " (đạt trần 20 cuốn BR01)" : "";
    showMobileToast(
      `Đã thêm ${added.length} cuốn từ ${comboTitle || "combo học phần"} vào giỏ mượn${cappedNote}!`,
    );
  };

  const handleRemoveCartItem = (id) => {
    setCartItems((prev) =>
      prev.filter((item) => String(item.id) !== String(id)),
    );
  };

  const handleRemoveFromCartWithToast = (bookOrId) => {
    if (!bookOrId) return;
    const targetId = typeof bookOrId === "object" ? bookOrId.id : bookOrId;
    const targetCode = typeof bookOrId === "object" ? bookOrId.code : null;
    const matched = cartItems.find(
      (item) =>
        String(item.id) === String(targetId) ||
        (targetCode && item.code === targetCode),
    );
    setCartItems((prev) =>
      prev.filter(
        (item) =>
          String(item.id) !== String(targetId) &&
          (!targetCode || item.code !== targetCode),
      ),
    );
    if (matched) {
      showMobileToast(`Đã hủy chọn "${matched.title}" khỏi giỏ mượn.`);
    }
  };

  const handleClearCart = () => {
    setCartItems([]);
    showMobileToast("Đã làm trống giỏ mượn giáo trình.");
  };

  const handleMobileCheckoutSuccess = (newOrder) => {
    const borrowedIds = Array.isArray(newOrder?.books)
      ? new Set(newOrder.books.map((b) => String(b.id ?? b.bookId)))
      : null;
    if (borrowedIds && borrowedIds.size > 0) {
      setCartItems((prev) =>
        prev.filter((item) => !borrowedIds.has(String(item.id))),
      );
    } else {
      setCartItems([]);
    }
    setIsCartOpen(false);
    setMobileQrOrder(newOrder);
    if (newOrder) {
      setPendingOrders((prev) => [{ mode: "pickup", ...newOrder }, ...prev]);
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("uth-orders-changed"));
    }
    const orderCodeText = newOrder?.code || newOrder?.orderCode || "";
    showMobileToast(
      orderCodeText
        ? `Đặt mượn thành công! Mã đơn: ${orderCodeText}`
        : "Đặt mượn thành công!",
    );
  };

  const isErrorToast =
    /(lỗi|không thể|chặn|khóa|vui lòng|vượt|bắt buộc|sai|hết|quá hạn|đã có sẵn)/i.test(
      toastMessage,
    );
  const toastNode = toastMessage ? (
    <div
      role={isErrorToast ? "alert" : "status"}
      aria-live="polite"
      className={`fixed bottom-20 left-4 right-4 z-[110] bg-slate-900/95 text-white px-4 py-2.5 rounded-xl shadow-xl flex items-center gap-2 text-xs font-semibold max-w-sm mx-auto ${
        isErrorToast ? "border border-rose-500/50" : ""
      }`}
    >
      {isErrorToast ? (
        <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
      ) : (
        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
      )}
      <span>{toastMessage}</span>
    </div>
  ) : null;

  // Ưu tiên màn hình đặt lịch (kể cả khi mở từ CartDrawerMobile bên trong /books/:id)
  if (effectiveScheduleData) {
    return (
      <div className="min-h-screen bg-[#f4f8f7]">
        <CheckoutSchedulePage
          cartItems={effectiveScheduleData.items}
          mode={effectiveScheduleData.mode}
          activeBorrowCount={activeLoansCount}
          onBack={() => {
            setScheduleData(null);
            if (location.pathname === "/checkout") {
              navigate("/books");
            }
          }}
          onConfirm={(order) => {
            if (effectiveScheduleData.mode === "pickup") {
              const borrowedIds = Array.isArray(order?.books)
                ? new Set(order.books.map((b) => String(b.id ?? b.bookId)))
                : null;
              if (borrowedIds && borrowedIds.size > 0) {
                setCartItems((prev) =>
                  prev.filter((item) => !borrowedIds.has(String(item.id))),
                );
              } else {
                setCartItems([]);
              }
              if (order) {
                setPendingOrders((prev) => [
                  { mode: "pickup", ...order },
                  ...prev,
                ]);
              }
            }
            if (typeof window !== "undefined") {
              window.dispatchEvent(new Event("uth-orders-changed"));
            }
            const codeText = order?.code || order?.orderCode || "";
            showMobileToast(
              codeText
                ? `Đặt lịch thành công! Mã: ${codeText}`
                : "Đặt lịch thành công!",
            );
            // Giữ nguyên màn hình xác nhận (confirmedOrder kèm QR & nút .ics)
            // cho tới khi người dùng bấm Quay lại danh sách (onBack).
          }}
          onShowToast={showMobileToast}
        />
        {toastNode}
      </div>
    );
  }

  if (mobileDetailBook) {
    return (
      <div className="min-h-screen bg-[#f4f8f7]">
        <BookDetailPageMobile
          book={mobileDetailBook}
          onBack={() => {
            navigate("/books");
          }}
          onGoHome={() => {
            setIsCartOpen(false);
            setActiveTab("home");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          onAddToCart={handleAddToCart}
          onRemoveFromCart={handleRemoveFromCartWithToast}
          isInCart={cartItems.some(
            (item) => String(item.id) === String(mobileDetailBook.id),
          )}
          isAlreadyBorrowed={borrowedBookIdSet.has(
            String(mobileDetailBook.id ?? mobileDetailBook.bookId),
          )}
          borrowedBookIds={borrowedBookIds}
          onOpenCart={() => setIsCartOpen(true)}
          allBooks={books}
          cartItems={cartItems}
          onSelectBook={handleOpenMobileDetail}
          cartCount={cartItems.length}
          hideFloatingActions={isCartOpen || Boolean(mobileQrOrder)}
          onShowToast={showMobileToast}
          activeLoansCount={activeLoansCount}
        />
        <CartDrawerMobile
          isOpen={isCartOpen}
          onClose={() => setIsCartOpen(false)}
          cartItems={cartItems}
          activeBorrowCount={activeLoansCount}
          borrowedBookIds={borrowedBookIds}
          onRemoveItem={handleRemoveCartItem}
          onAddItem={handleAddToCart}
          onClearCart={handleClearCart}
          allBooks={books}
          onSelectBook={handleOpenMobileDetail}
          onBrowseCatalog={() => {
            setActiveTab("search");
          }}
          onCheckoutSuccess={handleMobileCheckoutSuccess}
          onShowToast={showMobileToast}
          onOpenSchedulePage={(items) => {
            setIsCartOpen(false);
            setScheduleData({ mode: "pickup", items });
          }}
        />
        <ReturnQrModal
          isOpen={Boolean(mobileQrOrder)}
          onClose={() => setMobileQrOrder(null)}
          order={mobileQrOrder}
        />
        {toastNode}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f4f8f7] flex flex-col justify-between text-slate-800">
      <header className="sticky top-0 z-30 h-14 bg-[#00666b] text-white px-4 sm:px-6 md:px-8 flex items-center justify-between shadow-md">
        {/* Vùng logo góc trái: bấm để quay về Trang chủ từ bất kỳ tab nào */}
        <button
          type="button"
          onClick={() => {
            setActiveTab("home");
            setIsMenuSheetOpen(false);
            setIsDrawerOpen(false);
            setIsCartOpen(false);
            setIsNotifOpen(false);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          className="flex items-center gap-2.5 text-left cursor-pointer rounded-xl -m-1 p-1 hover:bg-white/10 active:scale-95 transition-all"
          aria-label="Về trang chủ"
          title="Về trang chủ"
        >
          <div className="w-8 h-8 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center text-lg shadow-inner">
            <BookOpen className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-bold leading-tight flex items-center gap-1.5">
              Thư viện{" "}
              <span className="text-[10px] text-teal-200 px-1 py-0.5 bg-white/15 rounded">
                UTH
              </span>
            </h1>
            <p className="text-[10px] text-teal-100/80">
              Cổng Sinh Viên (Mobile &amp; Tablet)
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5">
          {/* Nút Chuông Thông Báo (Đồng bộ NavbarPC TV3) */}
          <button
            type="button"
            onClick={() => {
              setIsNotifOpen((prev) => !prev);
              setIsMenuSheetOpen(false);
              setIsDrawerOpen(false);
              setIsCartOpen(false);
            }}
            className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-200 cursor-pointer border ${
              isNotifOpen
                ? "bg-white text-[#00666b] border-white shadow-md scale-95"
                : "bg-white/10 hover:bg-white/20 text-white border-white/20"
            }`}
            aria-label="Thông báo thư viện"
            title="Thông báo nhắc hạn & đơn mượn"
          >
            <Bell className="w-4 h-4" />
            {!notificationsRead && notifications.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 bg-rose-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center shadow">
                {notifications.length}
              </span>
            )}
          </button>

          {/* VỊ TRÍ 3 TỪ PHẢI: Nút Menu ☰ – Mở thanh điều hướng */}
          <button
            type="button"
            onClick={() => {
              setIsMenuSheetOpen((prev) => !prev);
              setIsDrawerOpen(false);
              setIsNotifOpen(false);
            }}
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-200 cursor-pointer border ${
              isMenuSheetOpen
                ? "bg-white text-[#00666b] border-white shadow-md scale-95"
                : "bg-white/10 hover:bg-white/20 text-white border-white/20"
            }`}
            aria-label="Thanh điều hướng"
            title="Thanh điều hướng"
          >
            {isMenuSheetOpen ? (
              <X className="w-[18px] h-[18px]" />
            ) : (
              <Menu className="w-[18px] h-[18px]" />
            )}
          </button>

          {/* VỊ TRÍ 2 TỪ PHẢI: Nút giỏ sách mượn */}
          <button
            type="button"
            onClick={() => {
              setIsCartOpen(true);
              setIsMenuSheetOpen(false);
              setIsDrawerOpen(false);
              setIsNotifOpen(false);
            }}
            className="relative p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            aria-label="Giỏ mượn sách"
            title="Giỏ mượn sách"
          >
            <ShoppingBag className="w-4 h-4 text-white stroke-[2]" />
            {cartItems.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] bg-amber-400 text-slate-900 text-[9px] font-bold rounded-full flex items-center justify-center shadow">
                {cartItems.length}
              </span>
            )}
          </button>

          {/* VỊ TRÍ 1 TỪ PHẢI (ngoài cùng): Avatar User – Mở thông tin tài khoản & đăng xuất */}
          <button
            type="button"
            onClick={() => {
              setBookmarkedIds(readMobileBookmarks());
              setIsDrawerOpen((prev) => !prev);
              setIsMenuSheetOpen(false);
              setIsNotifOpen(false);
            }}
            className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold transition-all cursor-pointer border ${
              isDrawerOpen
                ? "bg-white text-[#00666b] border-white ring-2 ring-white/50 shadow-md"
                : "bg-teal-800 border-teal-300/40 text-teal-100 hover:ring-2 hover:ring-white shadow-sm"
            }`}
            title="Tài khoản sinh viên & Đăng xuất"
            aria-label="Tài khoản sinh viên"
          >
            {studentProfile.initials}
          </button>
        </div>
      </header>

      {/* Thanh cảnh báo chế độ Ngoại tuyến (Offline) trên thiết bị di động */}
      {!isOnline && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center justify-center gap-2 text-[11px] font-semibold text-amber-800">
          <WifiOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>
            Đang ở chế độ ngoại tuyến — Dữ liệu hiển thị từ bộ nhớ dự phòng an
            toàn.
          </span>
        </div>
      )}

      {/* TAB TRANG CHỦ: SỬ DỤNG HOMEPAGE CHUẨN RESPONSIVE ĐỒNG BỘ TV3 PC */}
      {activeTab === "home" && (
        <HomePage
          onAddToCart={handleAddToCart}
          onRemoveFromCart={handleRemoveFromCartWithToast}
          onAddBatchToCart={handleAddBatchToCart}
          onViewDetail={handleOpenMobileDetail}
          cartItems={cartItems}
          borrowedBookIds={borrowedBookIds}
          onClearCart={handleClearCart}
          onOpenCart={() => setIsCartOpen(true)}
          recentlyViewedBooks={recentlyViewedBooks}
          onNavigateTab={setActiveTab}
          onQuickSearch={(kw) => {
            setSearchQuery(kw);
            setActiveTab("search");
          }}
          onSelectCategory={(catId) => {
            setSelectedCategory(catId);
            setActiveTab("search");
          }}
          onSelectCampus={(campusCode) => {
            setSelectedCampus(campusCode);
            setActiveTab("search");
          }}
          preloadedBooks={books}
          isLoadingBooks={isLoadingBooks}
          booksError={booksError}
          onRetryBooks={handleRetryBooks}
          onShowToast={showMobileToast}
          studentInfo={studentProfile}
        />
      )}

      {/* CÁC TAB KHÁC: GIAO DIỆN CO GIÃN TỰ ĐỘNG THEO TABLET VÀ MOBILE */}
      {activeTab !== "home" && (
        <main className="flex-1 p-3.5 sm:p-6 max-w-md sm:max-w-2xl md:max-w-4xl mx-auto w-full pb-24 space-y-3.5">
          {activeTab === "search" && (
            <BookListPageMobile
              preloadedBooks={books}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
              onlyAvailable={onlyAvailable}
              onToggleOnlyAvailable={setOnlyAvailable}
              selectedType={selectedType}
              onSelectType={setSelectedType}
              selectedCampus={selectedCampus}
              onSelectCampus={setSelectedCampus}
              sortBy={sortBy}
              onChangeSortBy={setSortBy}
              onAddToCart={handleAddToCart}
              onRemoveFromCart={handleRemoveFromCartWithToast}
              onClearCart={handleClearCart}
              onOpenCart={() => setIsCartOpen(true)}
              onViewDetail={handleOpenMobileDetail}
              cartItems={cartItems}
              borrowedBookIds={borrowedBookIds}
              onNavigateTab={setActiveTab}
              onFilterOpenChange={setIsCatalogFilterOpen}
              isLoadingBooks={isLoadingBooks}
              booksError={booksError}
              onRetryBooks={handleRetryBooks}
              onShowToast={showMobileToast}
            />
          )}

          {activeTab === "loans" && (
            <LoansCardListMobile
              onOpenQrModal={(order) => setMobileQrOrder(order)}
              onShowToast={showMobileToast}
              onOpenScheduleReturn={(books) =>
                setScheduleData({ mode: "return", items: books })
              }
              onModalOpenChange={setIsSubModalOpen}
            />
          )}

          {activeTab === "history" && (
            <LoanHistoryPage
              onBorrowAgain={handleAddToCart}
              onShowToast={showMobileToast}
              onModalOpenChange={setIsSubModalOpen}
              onNavigateLoans={() => {
                setActiveTab("loans");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          )}
        </main>
      )}

      {/* ============================================================
          FOOTER – THÔNG TIN LIÊN HỆ & BẢN QUYỀN THƯ VIỆN UTH
      ============================================================ */}
      {activeTab === "home" && (
        <footer className="bg-[#00444a] text-white mt-2 pb-24">
          {/* Dải màu phân cách */}
          <div className="h-1 bg-gradient-to-r from-teal-400 via-emerald-400 to-teal-500" />

          <div className="max-w-lg mx-auto px-4 pt-6 space-y-5">
            {/* Logo + Mô tả */}
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5 text-teal-300" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white leading-tight">
                  Thư viện Đại học Giao thông Vận tải TP.HCM
                </h3>
                <p className="text-teal-300/80 text-[11px] mt-0.5 leading-relaxed">
                  Hệ thống mượn trả sách trực tuyến · Pick &amp; Go nhận sách
                  &lt; 30 giây
                </p>
              </div>
            </div>

            {/* Lưới liên kết + liên hệ */}
            <div className="grid grid-cols-2 gap-4">
              {/* Cột: Điều hướng */}
              <div>
                <p className="text-[10px] font-bold text-teal-400 uppercase tracking-wider mb-2">
                  Điều hướng
                </p>
                <ul className="space-y-1.5">
                  {[
                    { label: "Trang chủ", tab: "home" },
                    { label: "Kho sách", tab: "search" },
                    { label: "Phiếu mượn", tab: "loans" },
                    { label: "Lịch sử mượn", tab: "history" },
                  ].map((link) => (
                    <li key={link.tab}>
                      <button
                        type="button"
                        onClick={() => setActiveTab(link.tab)}
                        className="text-[12px] text-teal-100/70 hover:text-white transition-colors cursor-pointer text-left"
                      >
                        {link.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Cột: Liên hệ */}
              <div>
                <p className="text-[10px] font-bold text-teal-400 uppercase tracking-wider mb-2">
                  Liên hệ
                </p>
                <ul className="space-y-2">
                  <li className="flex items-start gap-1.5">
                    <MapPin className="w-3 h-3 text-teal-400 mt-0.5 shrink-0" />
                    <span className="text-[11px] text-teal-100/70 leading-tight">
                      Số 2, Võ Oanh, Bình Thạnh, TP.HCM
                    </span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <Phone className="w-3 h-3 text-teal-400 shrink-0" />
                    <span className="text-[11px] text-teal-100/70">
                      (028) 3899 2862
                    </span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <Headphones className="w-3 h-3 text-teal-400 shrink-0" />
                    <span className="text-[11px] text-teal-100/70">
                      thuvien@ut.edu.vn
                    </span>
                  </li>
                </ul>
              </div>
            </div>

            {/* Quy tắc nhanh */}
            <div className="bg-white/5 border border-white/10 rounded-2xl p-3 space-y-1.5">
              <p className="text-[10px] font-bold text-teal-400 uppercase tracking-wider">
                Quy định nhanh
              </p>
              <div className="grid grid-cols-2 gap-1.5 text-[11px] text-teal-100/70">
                <span>
                  📚 Tối đa <strong className="text-white">20 cuốn</strong>/lần
                </span>
                <span>
                  ⏱ Mượn tối đa <strong className="text-white">45 ngày</strong>
                </span>
                <span>
                  🔄 Gia hạn <strong className="text-white">1 lần</strong> (+45
                  ngày)
                </span>
                <span>
                  💰 Phạt <strong className="text-white">5.000đ</strong>
                  /ngày/cuốn
                </span>
              </div>
            </div>

            {/* Phân cách + Bản quyền */}
            <div className="border-t border-white/10 pt-4 flex items-center justify-between">
              <span className="text-[10px] text-teal-100/40">
                © 2026 Thư viện UTH · v1.0.0
              </span>
              <span className="text-[10px] text-teal-100/40">
                Đồ án HKDN · Nhóm 6 TV
              </span>
            </div>
          </div>
        </footer>
      )}

      {/* BACKDROP mờ khi sheet mở */}
      <div
        onClick={() => setIsMenuSheetOpen(false)}
        className={`fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-sm transition-opacity duration-300 ${
          isMenuSheetOpen
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none"
        }`}
        aria-hidden
      />

      {/* BOTTOM SHEET – trượt lên từ dưới */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Thanh điều hướng hệ thống"
        aria-hidden={!isMenuSheetOpen}
        className={`fixed inset-x-0 bottom-0 z-50 max-w-lg mx-auto bg-white rounded-t-3xl shadow-2xl border-t border-slate-100 transform transition-transform duration-300 ease-out ${
          isMenuSheetOpen
            ? "translate-y-0 visible pointer-events-auto"
            : "translate-y-full invisible pointer-events-none"
        }`}
        style={{
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 1rem)",
        }}
      >
        {/* Handle kéo */}
        <div
          className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 mb-1 cursor-pointer"
          onClick={() => setIsMenuSheetOpen(false)}
        />

        {/* Tiêu đề Thanh Điều Hướng */}
        <div className="px-5 pb-3 flex items-center justify-between border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#00666b]" />
            <h2 className="text-base font-bold text-slate-800">
              Thanh điều hướng hệ thống
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setIsMenuSheetOpen(false)}
            className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center text-xs font-bold transition-all cursor-pointer"
            aria-label="Đóng"
          >
            ✕
          </button>
        </div>

        {/* Lưới 4 nút điều hướng chính */}
        <div className="px-4 pt-3.5 pb-2">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
            Các chuyên mục chính
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            {[
              {
                id: "home",
                icon: Home,
                label: "Trang chủ",
                desc: "Kho sách, sách mới & nổi bật",
                color: "bg-teal-50 text-teal-700 border-teal-200/60",
                activeBg: "bg-[#00666b] text-white border-[#00666b]",
              },
              {
                id: "search",
                icon: Compass,
                label: "Kho sách",
                desc: "Tìm kiếm, lọc môn học UTH",
                color: "bg-blue-50 text-blue-700 border-blue-200/60",
                activeBg: "bg-blue-600 text-white border-blue-600",
              },
              {
                id: "loans",
                icon: BookMarked,
                label: "Phiếu mượn",
                desc:
                  activeLoansCount > 0
                    ? `${activeLoansCount} phiếu đang theo dõi`
                    : "Xem hạn trả & gia hạn",
                color: "bg-amber-50 text-amber-700 border-amber-200/60",
                activeBg: "bg-amber-600 text-white border-amber-600",
                badge: activeLoansCount,
              },
              {
                id: "history",
                icon: History,
                label: "Lịch sử & Phạt",
                desc: "Nhật ký mượn & đối soát phạt",
                color: "bg-purple-50 text-purple-700 border-purple-200/60",
                activeBg: "bg-purple-600 text-white border-purple-600",
              },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setIsMenuSheetOpen(false);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className={`relative p-3.5 rounded-2xl border text-left transition-all active:scale-95 cursor-pointer flex flex-col justify-between ${
                    isActive ? item.activeBg + " shadow-md" : item.color
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span
                      className={`w-9 h-9 rounded-xl flex items-center justify-center ${isActive ? "bg-white/20 text-white" : "bg-white shadow-sm"}`}
                    >
                      <Icon className="w-5 h-5" />
                    </span>
                    {item.badge > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                        {item.badge > 9 ? "9+" : item.badge}
                      </span>
                    )}
                  </div>
                  <div>
                    <div className="text-xs font-bold leading-tight">
                      {item.label}
                    </div>
                    <div
                      className={`text-[10px] mt-0.5 line-clamp-1 ${isActive ? "text-teal-100" : "text-slate-500"}`}
                    >
                      {item.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Lối tắt tiện ích nhanh */}
        <div className="px-4 pt-1 pb-2 space-y-2">
          <button
            type="button"
            onClick={() => {
              setIsMenuSheetOpen(false);
              if (!latestPendingOrder && hasValidAuthToken()) {
                setActiveTab("loans");
                showMobileToast(
                  "Hiện chưa có đơn chờ nhận tại quầy — xem mục Phiếu mượn.",
                );
                return;
              }
              setMobileQrOrder(
                latestPendingOrder || {
                  code: "DH-UTH-2026-089",
                  campus: "Cơ sở 1 - Võ Oanh (Bình Thạnh)",
                  pickupDate: "Hôm nay (07:30 - 20:30)",
                  books: [
                    {
                      title: "Nhập môn Trí tuệ nhân tạo & Học máy",
                      code: "CNTT-AI-005",
                    },
                    {
                      title: "Khai phá dữ liệu lớn với Spark",
                      code: "CNTT-BD-006",
                    },
                  ],
                  status: "READY_FOR_PICKUP",
                },
              );
            }}
            className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm active:scale-95 transition-all cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center text-white shrink-0">
                <QrCode className="w-5 h-5" />
              </span>
              <div className="text-left min-w-0">
                <div className="text-xs font-bold leading-tight flex items-center gap-1.5 flex-wrap">
                  <span>Mã QR đơn mượn Pick &amp; Go</span>
                  <span className="text-[9px] bg-amber-400 text-slate-900 font-extrabold px-1.5 py-0.5 rounded-full">
                    &lt; 30s
                  </span>
                  {pendingOrders.length > 1 && (
                    <span className="text-[9px] bg-white/25 text-white font-bold px-1.5 py-0.5 rounded-full">
                      {pendingOrders.length} đơn
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-teal-100 mt-0.5 truncate">
                  {latestPendingOrder
                    ? `${latestPendingOrder.orderCode || latestPendingOrder.code} · ${latestPendingOrder.pickupDate}`
                    : "Mở sẵn mã QR để quét nhận sách tại quầy"}
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-white/80 shrink-0" />
          </button>

          {pendingOrders.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              {pendingOrders.slice(0, 4).map((ord) => (
                <button
                  key={ord.orderCode || ord.code}
                  type="button"
                  onClick={() => {
                    setIsMenuSheetOpen(false);
                    setMobileQrOrder({ mode: "pickup", ...ord });
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-[#00666b] border border-teal-200 text-[10px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  QR {ord.orderCode || ord.code}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ============================================================
          2. THÔNG TIN SINH VIÊN & ĐĂNG XUẤT (Khi ấn Avatar User "NL")
      ============================================================ */}
      {/* Backdrop mờ cho User Drawer */}
      <div
        onClick={() => setIsDrawerOpen(false)}
        className={`fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-sm transition-opacity duration-300 ${
          isDrawerOpen
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none"
        }`}
        aria-hidden
      />

      {/* Sheet Thông Tin Sinh Viên */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Thông tin tài khoản"
        aria-hidden={!isDrawerOpen}
        className={`fixed inset-x-0 bottom-0 z-50 max-w-lg mx-auto bg-white rounded-t-3xl shadow-2xl border-t border-slate-100 transform transition-transform duration-300 ease-out max-h-[85vh] flex flex-col ${
          isDrawerOpen
            ? "translate-y-0 visible pointer-events-auto"
            : "translate-y-full invisible pointer-events-none"
        }`}
        style={{
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 1.25rem)",
        }}
      >
        {/* Handle kéo */}
        <div
          className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 mb-2 cursor-pointer"
          onClick={() => setIsDrawerOpen(false)}
        />

        {/* Tiêu đề Drawer */}
        <div className="px-5 pb-3 flex items-center justify-between border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-teal-600" />
            <h2 className="text-base font-bold text-slate-800">
              Thông tin tài khoản
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setIsDrawerOpen(false)}
            className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center text-xs font-bold transition-all cursor-pointer"
            aria-label="Đóng"
          >
            ✕
          </button>
        </div>

        {/* Thân Drawer cuộn được */}
        <div className="overflow-y-auto px-4 py-3.5 space-y-3.5">
          {/* Card Thẻ Sinh Viên UTH */}
          <div className="p-4 bg-gradient-to-br from-[#00666b] via-teal-700 to-teal-800 text-white rounded-2xl shadow-sm relative overflow-hidden">
            <div className="absolute -right-6 -bottom-6 w-24 h-24 rounded-full bg-white/5 pointer-events-none" />
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-white/20 border-2 border-white/30 text-white flex items-center justify-center font-bold text-lg shadow-inner shrink-0">
                {studentProfile.initials}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold truncate">
                    {studentProfile.fullName}
                  </h3>
                  <span className="px-2 py-0.5 text-[9px] font-extrabold bg-emerald-400 text-slate-900 rounded-full shrink-0">
                    {studentProfile.cardStatus}
                  </span>
                </div>
                <p className="text-teal-200 text-xs mt-0.5">
                  MSSV:{" "}
                  <span className="font-semibold text-white">
                    {studentProfile.studentId}
                  </span>
                </p>
                <p className="text-teal-100/80 text-[11px] truncate">
                  {studentProfile.email} • {studentProfile.major}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !showStudentQr;
                  setShowStudentQr(next);
                  if (next) {
                    fetchStudentCardQr(false);
                  }
                }}
                className="shrink-0 px-2.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[10px] font-bold flex flex-col items-center gap-0.5 cursor-pointer transition-colors"
                title="Mở thẻ thư viện số QR"
              >
                <QrCode className="w-4 h-4" />
                <span>{showStudentQr ? "Ẩn QR" : "Thẻ QR"}</span>
              </button>
            </div>

            {showStudentQr && (
              <div className="mt-3 p-3 rounded-xl bg-white text-slate-900 flex items-center justify-between gap-3 shadow-sm">
                <div className="flex items-center gap-3 min-w-0">
                  {studentQrLoading ? (
                    <div className="w-16 h-16 rounded-xl bg-[#f4f8f7] border border-teal-200 flex items-center justify-center shrink-0">
                      <Loader2 className="w-6 h-6 text-[#00666b] animate-spin" />
                    </div>
                  ) : studentQrData?.dataUri ? (
                    <img
                      src={studentQrData.dataUri}
                      alt={`Mã QR thẻ sinh viên ${studentProfile.studentId}`}
                      className="w-16 h-16 rounded-xl border border-teal-200 bg-white p-1 object-contain shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-xl bg-[#f4f8f7] border border-teal-200 flex items-center justify-center shrink-0">
                      <QrCode className="w-9 h-9 text-[#00666b]" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#00666b] block">
                      Thẻ Thư Viện Số UTH
                    </span>
                    <strong className="font-mono text-sm font-black text-slate-900 block truncate tabular-nums">
                      {studentQrData?.studentId || studentProfile.studentId}
                    </strong>
                    <span className="text-[10px] text-slate-500 block truncate">
                      {studentQrLoading
                        ? "Đang tạo mã QR thẻ sinh viên..."
                        : studentQrError ||
                          "Quét tại cổng thư viện & quầy Pick & Go"}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {hasValidAuthToken() && (
                    <button
                      type="button"
                      onClick={() => fetchStudentCardQr(true)}
                      disabled={studentQrLoading}
                      aria-label="Làm mới mã QR thẻ sinh viên"
                      title="Làm mới mã QR"
                      className="p-2 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-4 h-4 ${studentQrLoading ? "animate-spin" : ""}`}
                      />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard
                        ?.writeText(studentProfile.studentId)
                        .catch(() => {});
                      showMobileToast(
                        `Đã sao chép MSSV: ${studentProfile.studentId}`,
                      );
                    }}
                    aria-label="Sao chép MSSV"
                    className="p-2 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#00666b] border border-teal-200 shrink-0 cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {latestPendingOrder && (
              <button
                type="button"
                onClick={() => {
                  setIsDrawerOpen(false);
                  setMobileQrOrder({ mode: "pickup", ...latestPendingOrder });
                }}
                className="mt-3 w-full px-3 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold flex items-center justify-between gap-2 shadow-sm active:scale-[0.99] transition-all cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <QrCode className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    Mở QR đơn chờ nhận (
                    {latestPendingOrder.orderCode || latestPendingOrder.code})
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            )}

            {/* Chỉ số theo quy tắc nghiệp vụ BR01 & BR04 */}
            <div className="grid grid-cols-3 gap-2 mt-3.5 pt-3 border-t border-white/15 text-center">
              <div className="bg-white/10 rounded-xl py-1.5 px-1">
                <div className="text-[10px] text-teal-200">Giỏ mượn</div>
                <div className="text-xs font-bold text-white mt-0.5">
                  {cartItems.length} / 20 cuốn
                </div>
              </div>
              <div className="bg-white/10 rounded-xl py-1.5 px-1">
                <div className="text-[10px] text-teal-200">Tiền phạt</div>
                <div
                  className={`text-xs font-bold mt-0.5 ${
                    unpaidFinesTotal > 0 ? "text-rose-300" : "text-emerald-300"
                  }`}
                >
                  {unpaidFinesTotal > 0
                    ? `${unpaidFinesTotal.toLocaleString("vi-VN")} đ`
                    : "0 VNĐ"}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const idx = CAMPUS_OPTIONS.findIndex(
                    (c) => c.id === preferredCampus,
                  );
                  const next =
                    CAMPUS_OPTIONS[(idx + 1) % CAMPUS_OPTIONS.length];
                  setPreferredCampus(next.id);
                  try {
                    localStorage.setItem(PREFERRED_CAMPUS_KEY, next.id);
                  } catch {
                    // Bỏ qua lỗi bộ nhớ trình duyệt
                  }
                  showMobileToast(
                    `Đã đặt cơ sở mặc định: ${next.label} (${next.id})`,
                  );
                }}
                className="bg-white/10 hover:bg-white/20 rounded-xl py-1.5 px-1 transition-colors cursor-pointer"
                title="Chạm để đổi cơ sở chính mặc định"
                aria-label="Đổi cơ sở chính mặc định"
              >
                <div className="text-[10px] text-teal-200">Cơ sở chính</div>
                <div className="text-xs font-bold text-white mt-0.5">
                  {CAMPUS_OPTIONS.find((c) => c.id === preferredCampus)
                    ?.label || "Cơ sở 1"}
                </div>
              </button>
            </div>

            {/* Huy hiệu Bạn đọc UTH */}
            <div
              className={`mt-2.5 px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-[11px] ${
                overdueCount === 0 && unpaidFinesTotal === 0
                  ? "bg-emerald-400/15 border-emerald-300/30 text-emerald-100"
                  : "bg-amber-400/15 border-amber-300/30 text-amber-100"
              }`}
            >
              <span className="flex items-center gap-1.5 font-bold min-w-0">
                <Award className="w-4 h-4 text-amber-300 shrink-0" />
                <span className="truncate">
                  {overdueCount === 0 && unpaidFinesTotal === 0
                    ? "Huy hiệu Bạn đọc gương mẫu UTH"
                    : "Cần chú ý hạn trả / phí phạt"}
                </span>
              </span>
              <span className="text-[10px] font-mono font-extrabold bg-white/15 px-2 py-0.5 rounded-full shrink-0">
                {overdueCount === 0 && unpaidFinesTotal === 0
                  ? "Đúng hạn 100%"
                  : `${overdueCount} quá hạn`}
              </span>
            </div>
          </div>

          {/* Sách quan tâm đã lưu (Bookmark từ BookDetailPage) */}
          <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Bookmark className="w-3.5 h-3.5 text-[#00666b]" />
                <span className="text-xs font-bold text-slate-800">
                  Sách quan tâm đã lưu ({savedBooks.length})
                </span>
              </div>
              {savedBooks.length > 0 && (
                <button
                  type="button"
                  onClick={handleShareSavedBooks}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#00666b] border border-teal-200 text-[10px] font-bold cursor-pointer"
                  aria-label="Chia sẻ danh sách sách quan tâm"
                >
                  <Share2 className="w-3 h-3" />
                  <span>Chia sẻ</span>
                </button>
              )}
            </div>
            {savedBooks.length === 0 ? (
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Chưa có sách nào được lưu. Bấm biểu tượng đánh dấu trong trang
                chi tiết sách để lưu lại.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                {savedBooks.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 bg-white rounded-xl p-2 border border-slate-100 shadow-sm"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setIsDrawerOpen(false);
                        handleOpenMobileDetail(item);
                      }}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <p className="text-xs font-bold text-slate-800 truncate hover:text-[#00666b]">
                        {item.title}
                      </p>
                      <p className="text-[10px] text-slate-500 truncate">
                        {item.author}
                      </p>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleAddToCart(item)}
                        className="w-7 h-7 rounded-lg bg-teal-50 text-[#00666b] hover:bg-[#00666b] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                        title="Thêm vào giỏ mượn"
                        aria-label={`Thêm ${item.title} vào giỏ mượn`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveBookmark(item.id)}
                        className="w-7 h-7 rounded-lg bg-slate-100 text-slate-400 hover:bg-rose-50 hover:text-rose-500 flex items-center justify-center transition-colors cursor-pointer"
                        title="Bỏ lưu"
                        aria-label={`Bỏ lưu ${item.title}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Tiện ích tài khoản & Quy định */}
          <div className="space-y-1 bg-slate-50 rounded-2xl p-2 border border-slate-100">
            <button
              type="button"
              onClick={() => {
                setIsDrawerOpen(false);
                setIsRulesModalOpen(true);
              }}
              className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-white active:bg-slate-100 transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-orange-100 text-orange-600 flex items-center justify-center shrink-0">
                  <HelpCircle className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    Nội quy &amp; Hướng dẫn mượn trả
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Quy định hạn mức sách &amp; đối soát phạt
                  </div>
                </div>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={emailReminderEnabled}
              onClick={() => {
                const next = !emailReminderEnabled;
                setEmailReminderEnabled(next);
                try {
                  localStorage.setItem(EMAIL_REMINDER_KEY, String(next));
                } catch {
                  // Bỏ qua lỗi bộ nhớ trình duyệt
                }
                showMobileToast(
                  next
                    ? `Đã bật nhắc hạn trả sách qua email ${studentProfile.email} (trước 2 ngày).`
                    : "Đã tắt thông báo nhắc hạn qua email.",
                );
              }}
              className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-white active:bg-slate-100 transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    Thông báo nhắc hạn qua Email
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {emailReminderEnabled
                      ? "Đang bật (Nhắc trước hạn 2 ngày)"
                      : "Đang tắt"}
                  </div>
                </div>
              </div>
              <span
                className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                  emailReminderEnabled
                    ? "bg-[#00666b] justify-end"
                    : "bg-slate-300 justify-start"
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white shadow-sm block" />
              </span>
            </button>
          </div>

          {/* Cụm nút Đổi tài khoản / Đăng ký & Đăng xuất */}
          <div className="pt-1 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setIsDrawerOpen(false);
                navigate("/register");
              }}
              className="py-3 px-3 rounded-xl border border-teal-200 bg-teal-50/70 hover:bg-teal-100 text-[#00666b] text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm active:scale-95"
            >
              <Plus className="w-4 h-4 text-[#00666b] shrink-0" />
              <span>Đăng ký mới</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsDrawerOpen(false);
                if (hasValidAuthToken()) {
                  clearAuthSession();
                  onLogout?.();
                }
                navigate("/login");
              }}
              className="py-3 px-3 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-600 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm active:scale-95"
            >
              <LogOut className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{hasValidAuthToken() ? "Đăng xuất" : "Đăng nhập"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Ngăn kéo Thông Báo Nhắc Hạn Trả Sách & Đơn Pick & Go */}
      {isNotifOpen && (
        <div
          onClick={() => setIsNotifOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-sm"
          aria-hidden
        />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Thông báo thư viện"
        aria-hidden={!isNotifOpen}
        className={`fixed inset-x-0 bottom-0 z-50 max-w-lg mx-auto bg-white rounded-t-3xl shadow-2xl border-t border-slate-100 transform transition-transform duration-300 ease-out max-h-[80vh] flex flex-col ${
          isNotifOpen
            ? "translate-y-0 visible pointer-events-auto"
            : "translate-y-full invisible pointer-events-none"
        }`}
        style={{
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 1rem)",
        }}
      >
        <div
          className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 mb-2 cursor-pointer"
          onClick={() => setIsNotifOpen(false)}
        />
        <div className="px-5 pb-3 flex items-center justify-between border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#00666b]" />
            <h2 className="text-sm font-bold text-slate-800">
              Thông báo thư viện
            </h2>
            <span className="px-1.5 py-0.5 text-[10px] font-bold bg-teal-50 text-[#00666b] rounded-full">
              {notificationsRead ? 0 : notifications.length} mới
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setNotificationsRead(true);
              setIsNotifOpen(false);
            }}
            className="text-xs font-semibold text-[#00666b] hover:underline cursor-pointer"
          >
            Đánh dấu đã đọc
          </button>
        </div>

        <div className="overflow-y-auto divide-y divide-slate-100 px-2 py-2">
          {notifications.length === 0 ? (
            <div className="py-8 px-4 text-center space-y-1.5">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="text-xs font-bold text-slate-800">
                Không có thông báo mới
              </p>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Hiện không có thông báo nhắc hạn hay khoản phạt nào. Các phiếu
                mượn của bạn đều đang đúng hạn!
              </p>
            </div>
          ) : (
            notifications.map((notif) => (
              <button
                key={notif.id}
                type="button"
                onClick={() => {
                  setNotificationsRead(true);
                  setIsNotifOpen(false);
                  setActiveTab(notif.tab || "loans");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="w-full p-3 rounded-xl hover:bg-slate-50 active:bg-slate-100 transition-colors flex items-start gap-3 text-left cursor-pointer"
              >
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                    notif.type === "warning"
                      ? "bg-amber-100 text-amber-700"
                      : "bg-teal-50 text-[#00666b]"
                  }`}
                >
                  {notif.type === "warning" ? (
                    <AlertCircle className="w-4 h-4" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {notif.title}
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    {notif.message}
                  </p>
                  <span className="text-[10px] text-slate-400 mt-1 inline-block">
                    {notif.time}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Ngăn kéo Giỏ Mượn Sách 2 Bước & Đặt Lịch Hẹn Lấy Pick & Go trên Mobile */}
      <CartDrawerMobile
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        cartItems={cartItems}
        activeBorrowCount={activeLoansCount}
        borrowedBookIds={borrowedBookIds}
        onRemoveItem={handleRemoveCartItem}
        onAddItem={handleAddToCart}
        onClearCart={handleClearCart}
        allBooks={books}
        onSelectBook={handleOpenMobileDetail}
        onBrowseCatalog={() => {
          setActiveTab("search");
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
        onCheckoutSuccess={handleMobileCheckoutSuccess}
        onShowToast={showMobileToast}
        onOpenSchedulePage={(items) => {
          setIsCartOpen(false);
          setScheduleData({ mode: "pickup", items });
        }}
      />

      {/* Modal Mã QR Đơn Mượn / Phiếu Hẹn Trả trên Mobile */}
      <ReturnQrModal
        isOpen={Boolean(mobileQrOrder)}
        onClose={() => setMobileQrOrder(null)}
        order={mobileQrOrder}
      />

      {/* Modal Nội quy & Hướng dẫn mượn trả UTH (BR01 - BR06) */}
      {isRulesModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-rules-title"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => setIsRulesModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="bg-gradient-to-r from-[#00383b] to-[#00666b] text-white px-5 py-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <HelpCircle className="w-4 h-4 text-amber-300" />
                </span>
                <div className="min-w-0">
                  <h3
                    id="mobile-rules-title"
                    className="text-sm font-bold truncate"
                  >
                    Nội quy &amp; Quy trình Pick &amp; Go UTH
                  </h3>
                  <p className="text-[10px] text-teal-100/90">
                    Áp dụng trên cả 3 cơ sở Thư viện UTH
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsRulesModalOpen(false)}
                aria-label="Đóng nội quy"
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-2.5 text-xs text-slate-700">
              <div className="p-3 rounded-2xl bg-[#f4f8f7] border border-teal-100 space-y-1">
                <strong className="text-[#00666b] block">
                  Quy tắc nghiệp vụ UTH (BR01 – BR06)
                </strong>
                <ul className="space-y-1 text-[11px] leading-relaxed">
                  <li>
                    • <strong>BR01 (Hạn mức):</strong> Mượn tối đa{" "}
                    <strong>20 cuốn</strong> cùng lúc; tạm khóa nếu còn nợ phạt
                    chưa thanh toán.
                  </li>
                  <li>
                    • <strong>BR02 (Thời hạn):</strong> <strong>45 ngày</strong>{" "}
                    kể từ ngày nhận sách tại quầy.
                  </li>
                  <li>
                    • <strong>BR03 (Gia hạn):</strong> Tối đa{" "}
                    <strong>1 lần</strong> online (+45 ngày/lần) khi sách chưa
                    quá hạn.
                  </li>
                  <li>
                    • <strong>BR04 (Phí trễ hạn):</strong>{" "}
                    <strong>5.000 VNĐ/ngày/cuốn</strong> quá hạn.
                  </li>
                  <li>
                    • <strong>BR05 (Giữ đơn):</strong> Thủ thư giữ đơn tại quầy
                    trong <strong>48 giờ</strong>; quá 48h hệ thống tự hủy hoàn
                    kho.
                  </li>
                  <li>
                    • <strong>BR06 (Hẹn trả):</strong> Ngày hẹn trả sách trong
                    hạn không vượt quá hạn trả hiện tại.
                  </li>
                </ul>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <strong className="text-slate-900 block">
                  3 bước nhận sách Pick &amp; Go (&lt; 30 giây)
                </strong>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  1. Thêm sách vào Giỏ mượn → 2. Chọn cơ sở, ngày &amp; ca nhận
                  → 3. Quét mã QR đơn tại quầy Thủ thư để đối soát và nhận ngay.
                </p>
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setIsRulesModalOpen(false)}
                className="w-full py-2.5 rounded-xl bg-[#00666b] hover:bg-[#005458] text-white text-xs font-bold cursor-pointer"
              >
                Đã hiểu quy định
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Nút cuộn nhanh lên đầu trang (Back-to-Top) trên Mobile */}
      {showBackToTop &&
        !isDrawerOpen &&
        !isMenuSheetOpen &&
        !isNotifOpen &&
        !isCartOpen &&
        !isCatalogFilterOpen &&
        !isSubModalOpen &&
        !isRulesModalOpen && (
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="fixed bottom-24 right-4 z-30 w-10 h-10 rounded-full bg-[#00666b]/95 hover:bg-[#005155] text-white shadow-lg border border-white/30 flex items-center justify-center active:scale-95 transition-all cursor-pointer"
            aria-label="Lên đầu trang"
            title="Lên đầu trang"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        )}

      {/* Trợ lý ảo Chatbot AI trên Mobile – Tự động ẩn khi đang mở Giỏ sách hoặc Bottom Sheet tránh che nút CTA */}
      {!isCartOpen &&
        !isDrawerOpen &&
        !isMenuSheetOpen &&
        !isNotifOpen &&
        !mobileQrOrder &&
        !isCatalogFilterOpen &&
        !isSubModalOpen &&
        !isRulesModalOpen && (
          <ChatBotWidget
            onNavigateToBook={(bookId) => {
              const book = books.find((b) => String(b.id) === String(bookId));
              if (book) {
                handleOpenMobileDetail(book);
              } else {
                navigate(`/books/${bookId}`);
              }
            }}
            onNavigateToTab={(tab) => {
              if (tab === "checkout") {
                if (cartItems.length > 0) {
                  setScheduleData({ mode: "pickup", items: cartItems });
                } else {
                  setIsCartOpen(true);
                }
                window.scrollTo({ top: 0, behavior: "smooth" });
                return;
              }
              setActiveTab(
                tab === "catalog" ? "search" : tab === "home" ? "home" : tab,
              );
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        )}

      {/* Thanh điều hướng cố định đáy màn hình đồng bộ TV2 */}
      <BottomNavMobile
        activeTab={activeTab}
        onTabChange={(tab) => {
          setIsMenuSheetOpen(false);
          setIsDrawerOpen(false);
          setIsNotifOpen(false);
          setActiveTab(tab);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
        activeLoanCount={activeLoansCount}
        hasOverdueWarning={overdueCount > 0}
        isDrawerOpen={isDrawerOpen}
        onDrawerOpen={() => {
          setBookmarkedIds(readMobileBookmarks());
          setIsDrawerOpen(true);
          setIsMenuSheetOpen(false);
          setIsNotifOpen(false);
        }}
        onDrawerClose={() => setIsDrawerOpen(false)}
        onOpenRules={() => {
          setIsDrawerOpen(false);
          setIsRulesModalOpen(true);
        }}
        user={studentProfile}
        onLogout={() => {
          clearAuthSession();
          onLogout?.();
        }}
        useExternalAccountDrawer
        hideNav={
          isSubModalOpen ||
          isCatalogFilterOpen ||
          isCartOpen ||
          Boolean(mobileQrOrder)
        }
      />

      {/* Toast thông báo */}
      {toastNode}
    </div>
  );
}
