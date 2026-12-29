import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Anchor,
  ArrowRight,
  BookOpen,
  Boxes,
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  Clock,
  Code2,
  Compass,
  Cpu,
  FlaskConical,
  GraduationCap,
  Languages,
  Laptop,
  Layers,
  Leaf,
  LineChart,
  Mail,
  MapPin,
  Navigation,
  Phone,
  Plus,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { MobileBookCard } from "./BookListPageMobile";
import BookCardSkeleton from "../components/common/BookCardSkeleton";
import DataLoadError from "../components/common/DataLoadError";
import RecommendationControls from "../components/common/RecommendationControls";
import AcademicServicesSection from "../components/pages/sections/AcademicServicesSection";
import { bookApi } from "../services/bookApi";
import { useRecommendations } from "../hooks/useRecommendations";
import { UTH_CAMPUSES } from "../utils/campusStock";
import campusesData from "../data/campusesData";
import mockPCBooks from "../mockPCBooks.json";

/**
 * HomePage - Trang chủ Cổng Dịch Vụ Sinh Viên Thư Viện UTH (Mobile & Tablet < 1024px - TV2)
 * Đồng bộ dữ liệu sách, 12 chuyên ngành chuẩn UTH, 3 cơ sở UTH và quy trình Pick & Go từ Backend & TV3 PC.
 */
const CARD_THEMES = {
  teal: {
    cardClass:
      "bg-gradient-to-br from-[#e8f7f3] via-[#f0faf7] to-white border border-teal-200/90 hover:border-[#00666B]",
    iconBoxClass: "bg-teal-100/80 border-teal-200 text-[#00666B]",
    badgeClass: "text-teal-800 border-teal-200/60",
    titleHoverClass: "group-hover:text-[#00666B]",
    footerClass: "border-teal-100 text-[#00666B]",
  },
  amber: {
    cardClass:
      "bg-gradient-to-br from-[#fdf4ed] via-[#fef7f2] to-white border border-amber-200/90 hover:border-amber-600",
    iconBoxClass: "bg-amber-100/80 border-amber-200 text-amber-800",
    badgeClass: "text-amber-800 border-amber-200/60",
    titleHoverClass: "group-hover:text-amber-800",
    footerClass: "border-amber-100 text-amber-800",
  },
  cyan: {
    cardClass:
      "bg-gradient-to-br from-[#eaf4f6] via-[#f2f8fa] to-white border border-cyan-200/90 hover:border-cyan-600",
    iconBoxClass: "bg-cyan-100/80 border-cyan-200 text-cyan-800",
    badgeClass: "text-cyan-800 border-cyan-200/60",
    titleHoverClass: "group-hover:text-cyan-800",
    footerClass: "border-cyan-100 text-cyan-800",
  },
  blue: {
    cardClass:
      "bg-gradient-to-br from-[#eef4fb] via-[#f5f8fc] to-white border border-blue-200/90 hover:border-blue-600",
    iconBoxClass: "bg-blue-100/80 border-blue-200 text-blue-800",
    badgeClass: "text-blue-800 border-blue-200/60",
    titleHoverClass: "group-hover:text-blue-800",
    footerClass: "border-blue-100 text-blue-800",
  },
  emerald: {
    cardClass:
      "bg-gradient-to-br from-[#ecf9f1] via-[#f4fbf7] to-white border border-emerald-200/90 hover:border-emerald-600",
    iconBoxClass: "bg-emerald-100/80 border-emerald-200 text-emerald-800",
    badgeClass: "text-emerald-800 border-emerald-200/60",
    titleHoverClass: "group-hover:text-emerald-800",
    footerClass: "border-emerald-100 text-emerald-800",
  },
};

const DEPARTMENT_CATALOG = [
  { category: "Công nghệ thông tin", shelf: "A1", Icon: Code2, theme: CARD_THEMES.teal },
  { category: "Kỹ thuật điện, Điện tử & Tự động hóa", shelf: "A2", Icon: Cpu, theme: CARD_THEMES.amber },
  { category: "Kỹ thuật cơ khí & Ô tô - Tàu thủy", shelf: "A3", Icon: Wrench, theme: CARD_THEMES.cyan },
  { category: "Logistics & Quản lý chuỗi cung ứng", shelf: "B1", Icon: Boxes, theme: CARD_THEMES.blue },
  { category: "Kinh tế vận tải & Khai thác vận tải", shelf: "B2", Icon: LineChart, theme: CARD_THEMES.amber },
  { category: "Hàng hải & Khoa học hàng hải", shelf: "B3", Icon: Anchor, theme: CARD_THEMES.cyan },
  { category: "Công trình giao thông & Xây dựng", shelf: "C1", Icon: Building2, theme: CARD_THEMES.teal },
  { category: "Kinh tế xây dựng & Quản lý dự án", shelf: "C2", Icon: Briefcase, theme: CARD_THEMES.blue },
  { category: "Kỹ thuật & Quản lý môi trường", shelf: "C3", Icon: Leaf, theme: CARD_THEMES.emerald },
  { category: "Khoa học cơ bản & Tài liệu khác", shelf: "D1", Icon: FlaskConical, theme: CARD_THEMES.teal },
  { category: "Ngoại ngữ & Kỹ năng xã hội", shelf: "D2", Icon: Languages, theme: CARD_THEMES.blue },
  { category: "Lý luận chính trị & Pháp luật", shelf: "D3", Icon: Scale, theme: CARD_THEMES.amber },
];

const DEPARTMENT_META = Object.fromEntries(
  DEPARTMENT_CATALOG.map((item, idx) => [item.category, { ...item, order: idx }]),
);
const FALLBACK_THEMES = Object.values(CARD_THEMES);

const QUICK_KEYWORDS = [
  "Lập trình",
  "Kinh tế vi mô",
  "Kỹ thuật điện",
  "Hàng hải",
  "Xây dựng cầu đường",
];

function matchCategoryGroup(bookCat = "", groupKey = "ALL") {
  if (!groupKey || groupKey === "ALL") return true;
  const cat = String(bookCat || "").toLowerCase();
  const key = String(groupKey || "").toLowerCase();
  if (cat === key || cat.includes(key) || key.includes(cat)) return true;
  if (key.includes("công nghệ thông tin") || key === "cntt") {
    return cat.includes("công nghệ thông tin") || cat.includes("cntt");
  }
  if (key.includes("điện") || key.includes("tự động")) {
    return cat.includes("điện") || cat.includes("tự động");
  }
  if (key.includes("kinh tế")) {
    return cat.includes("kinh tế");
  }
  if (
    key.includes("logistics") ||
    key.includes("vận tải") ||
    key.includes("hàng hải")
  ) {
    return (
      cat.includes("logistics") ||
      cat.includes("vận tải") ||
      cat.includes("hàng hải")
    );
  }
  if (key.includes("ngoại ngữ")) {
    return cat.includes("ngoại ngữ");
  }
  return false;
}

export default function HomePage({
  onAddToCart,
  onRemoveFromCart: _onRemoveFromCart,
  onAddBatchToCart: _onAddBatchToCart,
  onViewDetail,
  cartItems = [],
  borrowedBookIds = [],
  onClearCart: _onClearCart,
  onOpenCart: _onOpenCart,
  recentlyViewedBooks = [],
  onNavigateTab,
  onQuickSearch,
  onSelectCategory,
  onSelectCampus,
  preloadedBooks,
  isLoadingBooks,
  booksError,
  onRetryBooks,
  onShowToast,
  studentInfo: _studentInfo,
}) {
  const hasPreloadedBooks = Array.isArray(preloadedBooks);
  const [internalBooks, setInternalBooks] = useState(mockPCBooks);
  const [categoryStats, setCategoryStats] = useState(null);
  const [catalogStats, setCatalogStats] = useState(() => {
    const base = Array.isArray(preloadedBooks) && preloadedBooks.length > 0 ? preloadedBooks : mockPCBooks;
    return {
      totalTitles: base.length,
      totalCopies: base.reduce(
        (sum, b) => sum + (Number(b.totalQuantity ?? b.quantity ?? 1) || 0),
        0,
      ),
    };
  });
  const [internalLoading, setInternalLoading] = useState(!hasPreloadedBooks);
  const [internalError, setInternalError] = useState("");
  const [retryTick, setRetryTick] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [heroCampus, setHeroCampus] = useState(1);
  const [toastMessage, setToastMessage] = useState("");
  const toastTimerRef = useRef(null);

  const books = hasPreloadedBooks ? preloadedBooks : internalBooks;
  const isLoading =
    isLoadingBooks !== undefined ? isLoadingBooks : internalLoading;
  const activeError = booksError || internalError;

  const campuses = useMemo(
    () =>
      UTH_CAMPUSES.map((c, idx) => {
        const extra =
          campusesData.find((d) => d.code === c.code) ||
          campusesData[idx] ||
          {};
        return {
          ...extra,
          ...c,
          id: extra.id ?? idx + 1,
          image: extra.image || `/assets/campus-co-so-${idx + 1}.jpg`,
          schedule: c.scheduleHours || extra.schedule || "",
        };
      }),
    [],
  );

  const notifyMessage = (msg) => {
    if (onShowToast) {
      onShowToast(msg);
      return;
    }
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(""), 2500);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Kết nối API thống kê chuyên ngành UTH (ưu tiên getFilterStats(), fallback getCategoryStats())
  useEffect(() => {
    const statsPromise =
      typeof bookApi?.getFilterStats === "function"
        ? bookApi.getFilterStats().then((res) => ({
            items: Array.isArray(res?.categories) ? res.categories : [],
            totalBooks: res?.totalBooks,
          }))
        : typeof bookApi?.getCategoryStats === "function"
          ? bookApi.getCategoryStats()
          : null;
    if (!statsPromise) return undefined;
    let cancelled = false;
    statsPromise
      .then((res) => {
        if (cancelled || !res) return;
        if (Array.isArray(res.items) && res.items.length > 0) {
          setCategoryStats(res);
        }
        if (Number.isFinite(Number(res.totalBooks)) && Number(res.totalBooks) > 0) {
          setCatalogStats((prev) => ({
            ...prev,
            totalTitles: Number(res.totalBooks),
          }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Đồng bộ tổng số đầu sách & số bản sách giống bản PC
  useEffect(() => {
    const sumCopies = (list) =>
      list.reduce(
        (sum, b) => sum + (Number(b.totalQuantity ?? b.quantity ?? 1) || 0),
        0,
      );

    let cancelled = false;
    const req = bookApi.getBooks({ size: 50 });
    Promise.resolve(req)
      .then((res) => {
        if (cancelled) return;
        const isFallback = Boolean(res?.isFallback || res?.isOfflineFallback);
        const list = Array.isArray(res?.content) ? res.content : [];
        if (!hasPreloadedBooks) {
          setInternalBooks(
            list.length > 0 ? list : isFallback ? mockPCBooks : [],
          );
          setInternalError("");
          setInternalLoading(false);
        }

        if (list.length > 0 && !isFallback) {
          const totalTitles = Number(res.totalElements ?? list.length) || list.length;
          if (totalTitles <= list.length) {
            setCatalogStats({
              totalTitles,
              totalCopies: sumCopies(list),
            });
          } else {
            setCatalogStats((prev) => ({ ...prev, totalTitles }));
            const allReq = bookApi.getBooks({ size: totalTitles });
            if (allReq && typeof allReq.then === "function") {
              allReq
                .then((allRes) => {
                  if (
                    !cancelled &&
                    Array.isArray(allRes?.content) &&
                    !allRes?.isFallback &&
                    !allRes?.isOfflineFallback
                  ) {
                    setCatalogStats({
                      totalTitles:
                        Number(allRes.totalElements ?? allRes.content.length) ||
                        totalTitles,
                      totalCopies: sumCopies(allRes.content),
                    });
                  }
                })
                .catch(() => {});
            }
          }
        }
      })
      .catch((err) => {
        if (!cancelled && !hasPreloadedBooks) {
          setInternalError(err?.message || "Không thể tải danh sách tài liệu.");
          setInternalBooks(mockPCBooks);
          setInternalLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [hasPreloadedBooks, retryTick]);

  const effectiveCatalogStats = catalogStats;

  const categoryStatNames = useMemo(
    () =>
      Array.isArray(categoryStats?.items)
        ? categoryStats.items.map((item) => item.category).filter(Boolean)
        : [],
    [categoryStats],
  );

  const {
    isAuthenticated,
    userMajor,
    allMajors,
    otherMajors,
    guestCategory,
    setGuestCategory,
    selectedTopic,
    setSelectedTopic,
    recommendedBooks,
    recommendReason,
    recommendLoading,
    savingMajor,
    handleSaveMajor,
    guestTabs,
  } = useRecommendations(categoryStatNames);

  const handleSaveStudentMajor = async (newMajor) => {
    const res = await handleSaveMajor(newMajor);
    if (res.ok) {
      notifyMessage(`Đã cập nhật chuyên ngành: ${res.major}`);
    } else if (res.message) {
      notifyMessage(res.message);
    }
  };

  useEffect(() => {
    const timer = setInterval(() => {
      setHeroCampus((prev) => (prev === 3 ? 1 : prev + 1));
    }, 3000);
    return () => clearInterval(timer);
  }, []);

  const departments = useMemo(() => {
    const rawItems =
      Array.isArray(categoryStats?.items) && categoryStats.items.length > 0
        ? [...categoryStats.items].sort((a, b) => {
            const orderA = DEPARTMENT_META[a.category]?.order ?? 999;
            const orderB = DEPARTMENT_META[b.category]?.order ?? 999;
            return orderA !== orderB
              ? orderA - orderB
              : String(a.category).localeCompare(String(b.category), "vi");
          })
        : DEPARTMENT_CATALOG.map((item) => ({
            category: item.category,
            count: undefined,
          }));

    return rawItems
      .filter((item) => item && item.category)
      .map((item, idx) => {
        const meta = DEPARTMENT_META[item.category];
        return {
          category: item.category,
          shelf: meta?.shelf || "UTH",
          Icon: meta?.Icon || BookOpen,
          theme: meta?.theme || FALLBACK_THEMES[idx % FALLBACK_THEMES.length],
          count: item.count,
        };
      });
  }, [categoryStats]);

  const newBooks = useMemo(
    () =>
      books
        .filter((b) => b.isNew || (b.publishYear && b.publishYear >= 2023))
        .sort((a, b) => (b.publishYear || 0) - (a.publishYear || 0))
        .slice(0, 4),
    [books],
  );

  const featuredBook = newBooks[0];
  const otherNewBooks = newBooks.slice(1, 4);

  const effectiveRecommendCategory =
    isAuthenticated && userMajor ? selectedTopic || userMajor : guestCategory;

  const displayRecommendedBooks = useMemo(() => {
    if (recommendedBooks.length > 0) return recommendedBooks;
    const matched = books
      .filter((b) => matchCategoryGroup(b.category, effectiveRecommendCategory))
      .sort((a, b) => (b.borrowCount || 0) - (a.borrowCount || 0))
      .slice(0, 4);
    if (matched.length > 0) return matched;
    return books
      .slice()
      .sort((a, b) => (b.borrowCount || 0) - (a.borrowCount || 0))
      .slice(0, 4);
  }, [recommendedBooks, books, effectiveRecommendCategory]);

  const currentCampus =
    campuses.find((c) => c.id === heroCampus) || campuses[0];

  const handleAdd = (book) => {
    if (!book) return;
    if (
      book.availableQuantity !== undefined &&
      Number(book.availableQuantity) <= 0
    ) {
      notifyMessage("Sách hiện tạm hết bản khả dụng tại tất cả cơ sở.");
      return;
    }
    if (onAddToCart) {
      onAddToCart(book);
    } else {
      notifyMessage(`Đã thêm "${book.title}" vào giỏ sách!`);
    }
  };

  const handleDetail = (book) => {
    if (onViewDetail) onViewDetail(book);
  };

  const triggerCatalogSearch = (keyword) => {
    if (onQuickSearch) {
      onQuickSearch(keyword);
    } else if (onNavigateTab) {
      onNavigateTab("search");
    }
  };

  const triggerCategoryOpen = (categoryId) => {
    if (onSelectCategory) {
      onSelectCategory(categoryId);
    } else if (onNavigateTab) {
      onNavigateTab("search");
    }
  };

  const triggerCampusOpen = (campusCode) => {
    if (onSelectCampus) {
      onSelectCampus(campusCode);
    } else if (onNavigateTab) {
      onNavigateTab("search");
    }
  };

  const handleHeroSubmit = (e) => {
    e.preventDefault();
    triggerCatalogSearch(searchQuery);
  };

  return (
    <div className="w-full bg-[#f4f8f7] text-slate-800 pb-10 select-none overflow-x-hidden">
      {/* KHỐI 1: HERO BANNER - Đồng bộ thông điệp & ảnh 3 cơ sở UTH từ TV3 PC */}
      <section
        className="bg-gradient-to-br from-[#00383b] via-[#00474b] to-[#002629] text-white px-4 pt-5 pb-7 sm:px-6 md:px-8 md:pt-8 md:pb-9 rounded-b-3xl shadow-xl relative overflow-hidden"
        aria-label="Giới thiệu Thư viện UTH"
      >
        <div className="absolute -top-20 -left-20 w-72 h-72 bg-teal-400/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-20 right-1/4 w-72 h-72 bg-emerald-400/10 rounded-full blur-3xl pointer-events-none" />
        <div
          className="absolute inset-0 opacity-[0.04] pointer-events-none bg-[radial-gradient(#fff_1px,transparent_1px)] [background-size:24px_24px]"
          aria-hidden="true"
        />

        <div className="max-w-4xl mx-auto relative z-10 grid grid-cols-1 md:grid-cols-12 gap-5 md:gap-6 items-stretch">
          {/* Cột trái: Thông điệp, tìm kiếm & cam kết */}
          <div className="md:col-span-7 flex flex-col justify-center">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-teal-200 text-[11px] font-bold mb-3 w-fit max-w-full backdrop-blur-md">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="truncate">
                Đại học Giao thông Vận tải TP.HCM · Cổng Thư Viện Số
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black font-heading tracking-tight leading-[1.2] sm:leading-[1.2] text-white">
              Mở trang sách mới,
              <br className="hidden sm:inline" /> dẫn lối tương lai học thuật.
            </h1>
            <p className="mt-2.5 text-xs sm:text-sm text-teal-100/90 leading-relaxed max-w-xl font-medium">
              Tra cứu giáo trình chính quy UTH, chọn tài liệu vào Giỏ mượn trực
              tuyến và đến quầy nhận sách nhanh chóng với mã QR.
            </p>

            {/* Form tìm kiếm nhanh trên Hero */}
            <form
              onSubmit={handleHeroSubmit}
              className="mt-4 flex items-center bg-white rounded-2xl shadow-xl overflow-hidden border-2 border-white/20 focus-within:border-teal-300 focus-within:ring-2 focus-within:ring-teal-400/40 p-1"
            >
              <Search className="w-4 h-4 sm:w-5 sm:h-5 text-[#00666B] ml-2.5 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm sách, tác giả hay giáo trình..."
                className="flex-1 min-w-0 px-2.5 py-2 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none bg-transparent font-medium"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded cursor-pointer shrink-0"
                  aria-label="Xóa từ khóa"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                className="bg-[#00666B] hover:bg-[#005256] text-white text-xs font-bold px-3.5 sm:px-4 py-2 rounded-xl transition-all shadow-sm cursor-pointer whitespace-nowrap shrink-0"
              >
                Tìm kiếm
              </button>
            </form>

            {/* Từ khóa tìm nhanh của TV3 PC */}
            <div className="mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 md:flex-wrap">
              <span className="text-[11px] font-semibold text-teal-200 shrink-0">
                Tìm nhanh:
              </span>
              {QUICK_KEYWORDS.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => triggerCatalogSearch(kw)}
                  className="text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-teal-100 px-2.5 py-1 rounded-lg border border-white/15 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  {kw}
                </button>
              ))}
            </div>

            {/* 3 Cam kết tốc độ Pick & Go */}
            <div className="mt-4 grid grid-cols-3 gap-1.5 sm:gap-2">
              <div className="flex flex-col sm:flex-row items-center text-center sm:text-left gap-1.5 sm:gap-2.5 bg-white/10 backdrop-blur-md px-2 py-2.5 sm:px-3 sm:py-2 rounded-xl border border-white/15">
                <div className="w-7 h-7 rounded-lg bg-emerald-400/20 text-emerald-300 flex items-center justify-center shrink-0">
                  <Zap className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <strong className="block text-[10.5px] sm:text-[11px] font-bold text-white leading-tight">
                    Nhận sách tại quầy
                  </strong>
                  <span className="text-[9.5px] sm:text-[10px] text-teal-200/80 block mt-0.5 leading-tight">
                    Quy trình Pick &amp; Go
                  </span>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row items-center text-center sm:text-left gap-1.5 sm:gap-2.5 bg-white/10 backdrop-blur-md px-2 py-2.5 sm:px-3 sm:py-2 rounded-xl border border-white/15">
                <div className="w-7 h-7 rounded-lg bg-teal-400/20 text-teal-200 flex items-center justify-center shrink-0">
                  <Clock className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <strong className="block text-[10.5px] sm:text-[11px] font-bold text-white leading-tight">
                    Thủ thư gom trước
                  </strong>
                  <span className="text-[9.5px] sm:text-[10px] text-teal-200/80 block mt-0.5 leading-tight">
                    Sắp sẵn ra khay chờ
                  </span>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row items-center text-center sm:text-left gap-1.5 sm:gap-2.5 bg-white/10 backdrop-blur-md px-2 py-2.5 sm:px-3 sm:py-2 rounded-xl border border-white/15">
                <div className="w-7 h-7 rounded-lg bg-cyan-400/20 text-cyan-200 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <strong className="block text-[10.5px] sm:text-[11px] font-bold text-white leading-tight">
                    Minh bạch hạn trả
                  </strong>
                  <span className="text-[9.5px] sm:text-[10px] text-teal-200/80 block mt-0.5 leading-tight">
                    Gia hạn online 24/7
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Cột phải: Ảnh 3 Cơ sở UTH tự động chuyển đổi */}
          <div className="md:col-span-5 relative rounded-2xl overflow-hidden min-h-[210px] sm:min-h-[250px] md:min-h-full border border-white/15 shadow-lg">
            {campuses.map((campus) => {
              const isActive = heroCampus === campus.id;
              return (
                <img
                  key={campus.id}
                  src={campus.image}
                  alt={campus.name}
                  loading="lazy"
                  decoding="async"
                  className={`absolute inset-0 w-full h-full object-cover object-center transition-all duration-700 ${
                    isActive
                      ? "opacity-100 scale-100"
                      : "opacity-0 scale-105 pointer-events-none"
                  }`}
                />
              );
            })}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-black/25 to-black/10 pointer-events-none" />

            <div className="absolute top-3 right-3 z-10 flex items-center gap-1 bg-slate-900/80 backdrop-blur-md p-1 rounded-xl border border-white/20">
              {campuses.map((campus) => {
                const isActive = heroCampus === campus.id;
                return (
                  <button
                    key={campus.id}
                    type="button"
                    onClick={() => setHeroCampus(campus.id)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                      isActive
                        ? "bg-[#00666B] text-white"
                        : "text-slate-300 hover:text-white hover:bg-white/10"
                    }`}
                  >
                    {isActive && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    )}
                    <span>{campus.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="absolute bottom-3 left-3 right-3 bg-slate-900/85 backdrop-blur-md border border-white/20 rounded-xl p-3 text-white flex items-center justify-between gap-2 z-10">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#00666B] flex items-center justify-center shrink-0">
                  <BookOpen className="w-4 h-4 text-white" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold block truncate">
                    {currentCampus.name}
                  </span>
                  <span className="text-[10px] text-teal-200/90 block truncate">
                    {currentCampus.address}
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-mono font-bold bg-[#00666B] px-2 py-0.5 rounded border border-white/20 shrink-0">
                {currentCampus.code}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* NỘI DUNG CHÍNH */}
      <main className="w-full max-w-4xl mx-auto px-3.5 sm:px-6 mt-4 sm:mt-6 space-y-6">
        {activeError && books.length === 0 && (
          <div className="space-y-2">
            <DataLoadError message={activeError} />
            <button
              type="button"
              onClick={() => {
                if (onRetryBooks) {
                  onRetryBooks();
                } else {
                  setInternalLoading(true);
                  setInternalError("");
                  setRetryTick((prev) => prev + 1);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-bold hover:bg-amber-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Thử tải lại dữ liệu</span>
            </button>
          </div>
        )}

        {/* DẢI TRẠNG THÁI & CHỈ SỐ THƯ VIỆN */}
        <section className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:px-5 shadow-sm space-y-2.5 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
            </span>
            <span className="font-bold text-slate-900">
              Thư viện đang mở cửa:
            </span>
            <span className="text-slate-600">
              07:30 – 20:30 (Thứ 2 – Thứ 7)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
            <div className="flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-[#00666B] shrink-0" />
              <span>
                Số đầu sách:{" "}
                <strong className="text-slate-900 tabular-nums">
                  {effectiveCatalogStats.totalTitles.toLocaleString("vi-VN")}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Laptop className="w-3.5 h-3.5 text-[#00666B] shrink-0" />
              <span>
                Số bản sách:{" "}
                <strong className="text-slate-900 tabular-nums">
                  {effectiveCatalogStats.totalCopies.toLocaleString("vi-VN")}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#00666B] shrink-0" />
              <span>
                Mạng lưới phục vụ:{" "}
                <strong className="text-slate-900">3 Cơ sở UTH</strong>
              </span>
            </div>
          </div>
        </section>

        {/* KHÁM PHÁ THEO CHUYÊN NGÀNH (12 chuyên ngành chuẩn UTH) */}
        <section
          aria-label="Khám phá theo chuyên ngành"
          className="space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-900 font-heading flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-[#00666b]" />
                <span>Khám phá theo chuyên ngành</span>
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Nguồn tài liệu thiết thực theo chương trình đào tạo UTH.
              </p>
            </div>
            <button
              type="button"
              onClick={() => triggerCategoryOpen("ALL")}
              className="text-xs font-bold text-[#00666B] flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <span>Xem tất cả</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 items-stretch">
            {departments.map((dept) => {
              const DeptIcon = dept.Icon;
              return (
                <button
                  key={dept.category}
                  type="button"
                  onClick={() => triggerCategoryOpen(dept.category)}
                  className={`${dept.theme.cardClass} rounded-xl p-2.5 sm:p-3 flex items-center gap-2.5 text-left w-full h-full transition-all shadow-sm active:scale-[0.98] cursor-pointer group`}
                >
                  <div
                    className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg border ${dept.theme.iconBoxClass} flex items-center justify-center shrink-0`}
                  >
                    <DeptIcon className="w-4 h-4 stroke-[2.2]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span
                      className={`block text-[11.5px] sm:text-xs font-bold text-slate-900 leading-snug line-clamp-2 ${dept.theme.titleHoverClass}`}
                    >
                      {dept.category}
                    </span>
                    <span className="block text-[10px] font-semibold text-slate-500 mt-0.5 tabular-nums">
                      {dept.count !== undefined
                        ? `${dept.count.toLocaleString("vi-VN")} đầu sách`
                        : `Kệ ${dept.shelf}`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* SÁCH VỪA XEM GẦN ĐÂY (RECENTLY VIEWED) */}
        {recentlyViewedBooks.length > 0 && (
          <section
            aria-label="Sách vừa xem gần đây"
            className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#00666B]" />
                <h2 className="text-xs sm:text-sm font-black text-slate-900 font-heading">
                  Sách vừa xem gần đây
                </h2>
              </div>
              <span className="text-[10px] font-bold text-slate-400">
                {recentlyViewedBooks.length} cuốn
              </span>
            </div>

            <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-0.5">
              {recentlyViewedBooks.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleDetail(item)}
                  className="w-44 shrink-0 text-left p-2.5 rounded-xl bg-slate-50 hover:bg-teal-50/70 border border-slate-200/80 hover:border-[#00666B]/40 transition-all flex items-center gap-2.5 cursor-pointer"
                >
                  <div
                    style={{
                      backgroundColor: item.coverTheme?.bg || "#00666B",
                    }}
                    className="w-9 h-12 rounded-md text-white text-[8px] font-black p-1 flex items-center justify-center text-center leading-tight shrink-0 shadow-sm"
                  >
                    {(item.code || "UTH").split("-")[0]}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold text-slate-900 line-clamp-2 leading-tight">
                      {item.title}
                    </p>
                    <p className="text-[10px] text-slate-500 truncate mt-0.5">
                      {item.author}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* TIÊU ĐIỂM & SÁCH MỚI CẬP NHẬT */}
        <section
          aria-label="Tiêu điểm và sách mới cập nhật"
          className="bg-white border border-slate-200/90 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm space-y-4"
        >
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[#e0eff0] text-[#00666B] flex items-center justify-center shrink-0 mt-0.5">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-black text-slate-900 font-heading">
                  Tiêu Điểm &amp; Sách Mới Cập Nhật
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Tài liệu và giáo trình vừa bổ sung vào kho thư viện UTH
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => triggerCategoryOpen("ALL")}
              className="text-xs font-bold text-[#00666B] flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <span>Tất cả ({newBooks.length})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Spotlight sách tiêu điểm */}
          {featuredBook && (
            <article
              tabIndex={0}
              onClick={() => handleDetail(featuredBook)}
              onKeyDown={(e) => {
                if (
                  e.target === e.currentTarget &&
                  (e.key === "Enter" || e.key === " ")
                ) {
                  e.preventDefault();
                  handleDetail(featuredBook);
                }
              }}
              className="bg-gradient-to-br from-[#00363a] via-[#00474b] to-[#002b2e] rounded-2xl p-4 sm:p-5 text-white space-y-3 shadow-md cursor-pointer transition-colors hover:brightness-105 focus:outline-none focus:ring-2 focus:ring-teal-300"
              title="Nhấn để xem chi tiết tài liệu"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider bg-white/15 text-teal-200 px-2.5 py-1 rounded-full inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-amber-300" />
                  <span>Ấn bản tiêu điểm</span>
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
                <div
                  style={{
                    backgroundColor: featuredBook.coverTheme?.bg || "#0f4c81",
                  }}
                  className="w-24 h-32 sm:w-28 sm:h-36 rounded-r-md rounded-l-sm text-white p-2.5 flex flex-col justify-between shadow-xl relative shrink-0"
                >
                  <div className="absolute inset-y-0 left-0 w-2 bg-black/25 rounded-l-sm border-r border-white/10" />
                  <p className="text-[8px] text-center text-white/90 truncate pl-1.5">
                    {featuredBook.coverTheme?.author || featuredBook.author}
                  </p>
                  <h4 className="text-[9px] font-black uppercase text-center leading-snug whitespace-pre-line my-auto pl-1">
                    {featuredBook.coverTheme?.title || featuredBook.title}
                  </h4>
                  <span className="text-[7px] text-center text-white/80 uppercase font-bold border-t border-white/20 pt-1 pl-1">
                    {featuredBook.coverTheme?.series || "TỦ SÁCH ĐẠI HỌC"}
                  </span>
                </div>

                <div className="flex-1 min-w-0 text-center sm:text-left space-y-1.5">
                  <span className="text-[10px] font-bold text-teal-300 uppercase tracking-wide block">
                    {featuredBook.category}
                  </span>
                  <h3 className="text-sm sm:text-base font-bold font-heading text-white hover:text-teal-200">
                    {featuredBook.title}
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    Tác giả:{" "}
                    <strong className="text-white">
                      {featuredBook.author}
                    </strong>{" "}
                    · Năm {featuredBook.publishYear}
                  </p>
                  <p className="text-[11px] text-teal-100/80 line-clamp-2">
                    {featuredBook.description}
                  </p>
                  <div
                    className="pt-2 flex items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {(() => {
                      const isFeaturedBorrowed = borrowedBookIds.some(
                        (id) => String(id) === String(featuredBook.id),
                      );
                      const isFeaturedOutOfStock =
                        featuredBook.availableQuantity !== undefined &&
                        Number(featuredBook.availableQuantity) <= 0;
                      const isFeaturedSelected = cartItems.some(
                        (i) => String(i.id) === String(featuredBook.id),
                      );
                      return (
                        <button
                          type="button"
                          disabled={
                            isFeaturedBorrowed ||
                            isFeaturedOutOfStock ||
                            isFeaturedSelected
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            if (
                              isFeaturedBorrowed ||
                              isFeaturedOutOfStock ||
                              isFeaturedSelected
                            ) {
                              return;
                            }
                            handleAdd(featuredBook);
                          }}
                          className={`w-full sm:w-auto sm:min-w-[160px] text-xs font-bold py-2 px-4 rounded-xl flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                            isFeaturedBorrowed
                              ? "bg-amber-200/90 text-amber-950 cursor-not-allowed opacity-90"
                              : isFeaturedOutOfStock
                                ? "bg-slate-300 text-slate-600 cursor-not-allowed"
                                : isFeaturedSelected
                                  ? "bg-emerald-100 text-emerald-900 border border-emerald-300 cursor-not-allowed"
                                  : "bg-amber-400 hover:bg-amber-300 text-slate-900 cursor-pointer"
                          }`}
                        >
                          {isFeaturedBorrowed ? (
                            <BookOpen className="w-3.5 h-3.5 shrink-0" />
                          ) : isFeaturedSelected ? (
                            <Check className="w-3.5 h-3.5 shrink-0" />
                          ) : !isFeaturedOutOfStock ? (
                            <Plus className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />
                          ) : null}
                          <span className="truncate">
                            {isFeaturedBorrowed
                              ? "Đang mượn / Đã đặt"
                              : isFeaturedOutOfStock
                                ? "Tạm hết sách"
                                : isFeaturedSelected
                                  ? "Đã trong giỏ"
                                  : "Thêm vào giỏ"}
                          </span>
                        </button>
                      );
                    })()}
                  </div>
                </div>
              </div>
            </article>
          )}

          {/* 3 cuốn sách mới đi kèm - đồng nhất chiều cao trên lưới 2 cột */}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4 items-stretch">
            {isLoading
              ? [1, 2, 3].map((i) => <BookCardSkeleton key={i} />)
              : otherNewBooks.map((book) => {
                  const isSelected = cartItems.some(
                    (c) => String(c.id) === String(book.id),
                  );
                  return (
                    <div
                      key={book.id}
                      className="flex flex-col h-full [&>*]:h-full"
                    >
                      <MobileBookCard
                        book={book}
                        onAddToCart={handleAdd}
                        onViewDetail={(item) => handleDetail(item || book)}
                        isInCart={isSelected}
                        isAlreadyBorrowed={borrowedBookIds.some(
                          (id) => String(id) === String(book.id),
                        )}
                      />
                    </div>
                  );
                })}
          </div>
        </section>

        {/* ĐỀ XUẤT CHO BẠN */}
        <section
          aria-label="Đề xuất cho bạn"
          className="bg-white border border-slate-200/90 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm space-y-4"
        >
          <div className="space-y-3 pb-3 border-b border-slate-100">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-black text-slate-900 font-heading">
                  Đề Xuất Cho Bạn
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {recommendReason}
                </p>
              </div>
            </div>

            {isAuthenticated && userMajor ? (
              <div className="flex flex-col gap-2 w-full py-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedTopic("")}
                  title={`Ngành của bạn: ${userMajor}`}
                  className={`relative w-full h-10 pl-9 pr-4 rounded-xl text-xs font-semibold flex items-center text-left transition-all cursor-pointer ${
                    !selectedTopic
                      ? "bg-[#00666B] text-white shadow-sm border border-[#00666B]"
                      : "bg-white text-slate-700 hover:text-slate-900 border border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <GraduationCap className="w-4 h-4 shrink-0 absolute left-3" />
                  <span className="truncate">Ngành của bạn: {userMajor}</span>
                </button>

                <div className="relative w-full">
                  <Compass
                    className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                      selectedTopic ? "text-[#00666B]" : "text-slate-500"
                    }`}
                  />
                  <select
                    aria-label="Chọn chủ đề khác"
                    value={selectedTopic}
                    onChange={(e) => setSelectedTopic(e.target.value)}
                    className={`w-full h-10 pl-9 pr-9 rounded-xl text-xs font-semibold appearance-none truncate transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#00666B]/25 ${
                      selectedTopic
                        ? "bg-[#e6f4f4] text-[#005559] border border-[#00666B]/40"
                        : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <option value="">Chọn chủ đề khác...</option>
                    {otherMajors.map((major) => (
                      <option key={major} value={major}>
                        {major}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className={`w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                      selectedTopic ? "text-[#00666B]" : "text-slate-400"
                    }`}
                  />
                </div>
              </div>
            ) : (
              <RecommendationControls
                compact
                isAuthenticated={isAuthenticated}
                userMajor={userMajor}
                allMajors={allMajors}
                otherMajors={otherMajors}
                guestTabs={guestTabs}
                guestCategory={guestCategory}
                onSelectGuestCategory={setGuestCategory}
                selectedTopic={selectedTopic}
                onSelectTopic={setSelectedTopic}
                savingMajor={savingMajor}
                onSaveMajor={handleSaveStudentMajor}
              />
            )}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 lg:gap-5 items-stretch">
            {recommendLoading || (isLoading && recommendedBooks.length === 0)
              ? [1, 2, 3, 4].map((i) => <BookCardSkeleton key={i} />)
              : displayRecommendedBooks.map((book) => {
                  const isSelected = cartItems.some(
                    (c) => String(c.id) === String(book.id),
                  );
                  return (
                    <div
                      key={book.id}
                      className="flex flex-col h-full [&>*]:h-full"
                    >
                      <MobileBookCard
                        book={book}
                        onAddToCart={handleAdd}
                        onViewDetail={(item) => handleDetail(item || book)}
                        isInCart={isSelected}
                        isAlreadyBorrowed={borrowedBookIds.some(
                          (id) => String(id) === String(book.id),
                        )}
                      />
                    </div>
                  );
                })}
          </div>
        </section>

        {/* HỆ THỐNG 3 CƠ SỞ THƯ VIỆN UTH */}
        <section
          aria-label="Hệ thống 3 cơ sở thư viện UTH"
          className="bg-white border border-slate-200/90 rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-sm space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-900 font-heading flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#00666B]" />
                <span>Hệ Thống 3 Cơ Sở Thư Viện UTH</span>
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Tra cứu tồn kho, xem chỉ đường và gọi trực tiếp quầy phục vụ gần
                bạn.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {campuses.map((campus) => (
              <div
                key={campus.code}
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs sm:text-sm font-black text-slate-900">
                      {campus.name}
                    </h3>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#00666B]/10 text-[#00666B] border border-[#00666B]/20">
                      {campus.code}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    {campus.address}
                  </p>
                  <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-500 pt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3 text-[#00666B]" />
                      {campus.hours} ({campus.schedule})
                    </span>
                    <span className="font-semibold text-teal-800">
                      {campus.seats}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => triggerCampusOpen(campus.code)}
                    className="flex-1 py-2 px-2.5 rounded-xl bg-[#00666B] hover:bg-[#005256] text-white text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span>Xem sách tại {campus.code}</span>
                  </button>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${campus.lat},${campus.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:border-[#00666B] hover:text-[#00666B] transition-colors flex items-center justify-center"
                    aria-label={`Chỉ đường tới ${campus.name}`}
                    title="Chỉ đường Google Maps"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                  </a>
                  <a
                    href={`tel:${String(campus.phone || "")
                      .split(/[-–]|nhánh/i)[0]
                      .replace(/[^\d+]/g, "")}`}
                    className="p-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:border-[#00666B] hover:text-[#00666B] transition-colors flex items-center justify-center"
                    aria-label={`Gọi quầy ${campus.name}`}
                    title={campus.phone}
                  >
                    <Phone className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
              <Mail className="w-3.5 h-3.5 text-[#00666B] shrink-0" />
              <span>Hộp thư hỗ trợ:</span>
            </span>
            <a
              href="mailto:thuvienuth@gmail.com"
              className="font-bold text-[#00666B] hover:underline truncate"
            >
              thuvienuth@gmail.com
            </a>
          </div>
        </section>

        {/* HỆ SINH THÁI DỊCH VỤ HỌC THUẬT UTH */}
        <AcademicServicesSection />
      </main>

      {toastMessage && (
        <aside
          role="status"
          aria-live="polite"
          className="fixed top-20 inset-x-4 sm:inset-x-auto sm:right-6 z-[10050] sm:max-w-sm bg-slate-900/95 text-white p-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2.5 text-xs font-bold select-none"
        >
          <div className="w-6 h-6 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
          </div>
          <span className="flex-1">{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage("")}
            className="text-slate-400 hover:text-white p-1"
            aria-label="Đóng thông báo"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </aside>
      )}
    </div>
  );
}
