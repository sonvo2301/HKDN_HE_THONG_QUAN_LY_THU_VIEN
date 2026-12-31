import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Filter,
  LayoutGrid,
  List,
  RotateCcw,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  X,
} from 'lucide-react';
import BookCard from '../common/BookCard';
import FilterSidebarPC from '../responsive/FilterSidebarPC';
import defaultMockBooks from '../../mockPCBooks.json';
import bookApi from '../../services/bookApi';
import { matchBookSmart, expandQueryWithAI, normalizeUthCategory } from '../../services/aiSearchService';
import { logWarn } from '../../utils/logger';
import { useRealtimeSync } from '../../services/realtimeSync';

/**
 * Component Skeleton Loader hiển thị khung xương khi tải dữ liệu từ API (Session 18 - TV3)
 */
function BookCardSkeleton({ viewMode = 'grid' }) {
  if (viewMode === 'compact') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center justify-between gap-4 animate-pulse">
        <div className="flex items-center gap-4 flex-1">
          <div className="w-16 h-[88px] rounded-r-md rounded-l-xs bg-slate-200 shrink-0" />
          <div className="space-y-2 flex-1">
            <div className="h-4 bg-slate-200 rounded-full w-24" />
            <div className="h-5 bg-slate-200 rounded-md w-3/4" />
            <div className="h-3 bg-slate-200 rounded w-1/2" />
          </div>
        </div>
        <div className="w-24 h-9 bg-slate-200 rounded-xl shrink-0" />
      </div>
    );
  }

  return (
    <div className="bg-white rounded-3xl border border-slate-200/80 p-4 sm:p-5 flex flex-col justify-between space-y-4 shadow-xs animate-pulse">
      <div className="h-44 sm:h-48 rounded-2xl bg-slate-200 relative overflow-hidden" />
      <div className="space-y-2 pt-1">
        <div className="flex justify-between items-center">
          <div className="h-4 bg-slate-200 rounded-full w-20" />
          <div className="h-3 bg-slate-200 rounded w-14" />
        </div>
        <div className="h-5 bg-slate-200 rounded-md w-full" />
        <div className="h-5 bg-slate-200 rounded-md w-2/3" />
        <div className="h-3 bg-slate-200 rounded w-1/2 pt-1" />
      </div>
      <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
        <div className="h-5 bg-slate-200 rounded-lg w-28" />
        <div className="w-8 h-8 bg-slate-200 rounded-xl" />
      </div>
    </div>
  );
}

/**
 * BookListPage - Trang danh mục & tra cứu giáo trình học thuật chuẩn Desktop (TV3)
 * Đáp ứng đầy đủ quy chuẩn Impeccable:
 * - Hệ thống lọc đa chiều (Khoa/Viện, Loại hình in/số, Cơ sở UTH, Tình trạng kho)
 * - Chế độ hiển thị Lưới 3D & Danh sách gọn
 * - Thanh phân trang Pagination chuyên nghiệp cho Desktop
 * - Breadcrumb, bộ từ khóa tìm nhanh và tóm tắt kết quả theo thời gian thực
 */
export default function BookListPage({
  books = defaultMockBooks,
  cartItems = [],
  borrowedBookIds = [],
  onAddToCart,
  onViewDetail,
  searchQuery: externalSearchQuery,
  setSearchQuery: externalSetSearchQuery,
  selectedCategory: externalSelectedCategory,
  setSelectedCategory: externalSetSelectedCategory,
  onlyAvailable: externalOnlyAvailable,
  setOnlyAvailable: externalSetOnlyAvailable,
  selectedType: externalSelectedType,
  setSelectedType: externalSetSelectedType,
  selectedCampus: externalSelectedCampus,
  setSelectedCampus: externalSetSelectedCampus,
  sortBy: externalSortBy,
  setSortBy: externalSetSortBy,
  onNavigateHome,
}) {
  // Quản lý state tìm kiếm & bộ lọc (hỗ trợ cả mode controlled từ ngoài và uncontrolled)
  const [internalSearchQuery, setInternalSearchQuery] = useState('');
  const [internalCategory, setInternalCategory] = useState('ALL');
  const [internalOnlyAvailable, setInternalOnlyAvailable] = useState(false);
  const [internalSelectedType, setInternalSelectedType] = useState('ALL');
  const [internalCampus, setInternalCampus] = useState('ALL');
  const [internalSortBy, setInternalSortBy] = useState('relevant');
  const [isTabletFilterOpen, setIsTabletFilterOpen] = useState(false);

  const searchQuery = externalSearchQuery !== undefined ? externalSearchQuery : internalSearchQuery;
  const setSearchQuery = externalSetSearchQuery || setInternalSearchQuery;

  const selectedCategory = externalSelectedCategory !== undefined ? externalSelectedCategory : internalCategory;
  const setSelectedCategory = externalSetSelectedCategory || setInternalCategory;

  const onlyAvailable = externalOnlyAvailable !== undefined ? externalOnlyAvailable : internalOnlyAvailable;
  const setOnlyAvailable = externalSetOnlyAvailable || setInternalOnlyAvailable;

  const selectedType = externalSelectedType !== undefined ? externalSelectedType : internalSelectedType;
  const setSelectedType = externalSetSelectedType || setInternalSelectedType;

  const selectedCampus = externalSelectedCampus !== undefined ? externalSelectedCampus : internalCampus;
  const setSelectedCampus = externalSetSelectedCampus || setInternalCampus;

  // Chế độ xem & Sắp xếp
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'compact'
  const sortBy = externalSortBy !== undefined ? externalSortBy : internalSortBy;
  const setSortBy = externalSetSortBy || setInternalSortBy;

  // State hỗ trợ tìm kiếm thông minh AI (Gemini Semantic Expansion & Typo Hint)
  const [aiSuggestion, setAiSuggestion] = useState(null);

  // Kích hoạt AI phân tích câu truy vấn tự nhiên hoặc sửa lỗi chính tả
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed || trimmed.length < 3) {
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await expandQueryWithAI(trimmed);
        if (res && res.success) {
          const isCorrected = res.correctedQuery.toLowerCase() !== trimmed.toLowerCase();
          const hasExpansion = res.keywords && res.keywords.length > 1;
          if (isCorrected || hasExpansion) {
            setAiSuggestion({ ...res, originalQuery: trimmed });
          } else {
            setAiSuggestion(null);
          }
        } else {
          setAiSuggestion(null);
        }
      } catch {
        setAiSuggestion(null);
      }
    }, 600);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Phân trang Pagination (Desktop)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(12); // 8, 12, 16, 24 cuốn / trang

  // Reset trang về 1 ngay khi điều kiện lọc thay đổi (tránh setState đồng bộ trong useEffect)
  const filterKey = `${searchQuery}|${selectedCategory}|${onlyAvailable}|${selectedType}|${selectedCampus}|${sortBy}|${pageSize}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    setCurrentPage(1);
  }

  // Trạng thái dữ liệu thời gian thực từ Spring Boot REST API (/api/books)
  const [liveBooks, setLiveBooks] = useState(null);
  const [liveTotalElements, setLiveTotalElements] = useState(null);
  const [isLoadingApi, setIsLoadingApi] = useState(false);
  const [categoryStats, setCategoryStats] = useState(null);

  useEffect(() => {
    let active = true;
    const loader =
      typeof bookApi?.getFilterStats === 'function'
        ? bookApi.getFilterStats()
        : typeof bookApi?.getCategoryStats === 'function'
          ? bookApi.getCategoryStats().then((res) =>
              res
                ? {
                    totalBooks: res.totalCount,
                    categories: res.items,
                    hasCategoryCounts: res.hasCounts,
                  }
                : null
            )
          : null;
    if (!loader) return;

    loader
      .then((res) => {
        if (active && res && Array.isArray(res.categories) && res.categories.length > 0) {
          setCategoryStats({
            items: res.categories,
            totalCount: res.totalBooks,
            hasCounts: res.hasCategoryCounts,
            documentTypes: res.documentTypes,
            campuses: res.campuses,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loaderTimer = setTimeout(() => {
      if (active) setIsLoadingApi(true);
    }, 120);

    bookApi
      .getBooks({
        search: searchQuery,
        category: selectedCategory,
        documentType: selectedType,
        campus: selectedCampus,
        onlyAvailable,
        page: currentPage - 1,
        size: pageSize,
        sortBy:
          sortBy === 'newest'
            ? 'publishYear'
            : sortBy === 'available'
              ? 'availableQuantity'
              : sortBy === 'title'
                ? 'title'
                : 'id',
        sortDir: sortBy === 'newest' || sortBy === 'available' ? 'desc' : 'asc',
      })
      .then((res) => {
        if (active && res && Array.isArray(res.content) && !res.isFallback) {
          setLiveBooks(res.content);
          setLiveTotalElements(res.totalElements);
        } else if (active) {
          setLiveBooks(null);
          setLiveTotalElements(null);
        }
      })
      .catch((err) => {
        logWarn('[BookListPage] API connection notice, using local books:', err.message);
        if (active) {
          setLiveBooks(null);
          setLiveTotalElements(null);
        }
      })
      .finally(() => {
        clearTimeout(loaderTimer);
        if (active) setIsLoadingApi(false);
      });

    return () => {
      active = false;
      clearTimeout(loaderTimer);
    };
  }, [searchQuery, selectedCategory, selectedType, selectedCampus, onlyAvailable, currentPage, pageSize, sortBy]);

  useRealtimeSync(
    () => {
      bookApi
        .getBooks({
          search: searchQuery,
          category: selectedCategory,
          documentType: selectedType,
          campus: selectedCampus,
          onlyAvailable,
          page: currentPage - 1,
          size: pageSize,
          sortBy:
            sortBy === 'newest'
              ? 'publishYear'
              : sortBy === 'available'
                ? 'availableQuantity'
                : sortBy === 'title'
                  ? 'title'
                  : 'id',
          sortDir: sortBy === 'newest' || sortBy === 'available' ? 'desc' : 'asc',
        })
        .then((res) => {
          if (res && Array.isArray(res.content) && !res.isFallback) {
            setLiveBooks(res.content);
            setLiveTotalElements(res.totalElements);
          }
        })
        .catch(() => {});
    },
    { intervalMs: 15000, listenOrdersChanged: true }
  );

  // Danh mục thống kê toàn bộ chuyên ngành từ Backend (fallback sang books prop khi offline/test)
  const categories = useMemo(() => {
    if (categoryStats?.items?.length > 0) {
      return [
        {
          id: 'ALL',
          key: 'ALL',
          label: 'Tất cả chuyên ngành',
          ...(categoryStats.hasCounts ? { count: categoryStats.totalCount } : {}),
        },
        ...categoryStats.items.map((item) => ({
          id: item.category,
          key: item.category,
          label: item.category,
          ...(item.count !== undefined ? { count: item.count } : {}),
        })),
      ];
    }

    const rawCategories = Array.from(new Set(books.map((b) => b.category).filter(Boolean)));
    return [
      { id: 'ALL', key: 'ALL', label: 'Tất cả chuyên ngành', count: books.length },
      ...rawCategories.map((cat) => ({
        id: cat,
        key: cat,
        label: cat,
        count: books.filter((b) => b.category === cat).length,
      })),
    ];
  }, [categoryStats, books]);

  const documentTypeOptions = useMemo(() => {
    const items = Array.isArray(categoryStats?.documentTypes) && categoryStats.documentTypes.length > 0
      ? categoryStats.documentTypes
      : [
          { key: 'Giáo trình chính', label: 'Giáo trình chính' },
          { key: 'Sách tham khảo', label: 'Sách tham khảo' },
          { key: 'Sách chuyên ngành', label: 'Sách chuyên ngành' },
        ];
    return [{ key: 'ALL', label: 'Tất cả loại hình' }, ...items];
  }, [categoryStats]);

  const campusOptions = useMemo(() => {
    const items = Array.isArray(categoryStats?.campuses) && categoryStats.campuses.length > 0
      ? categoryStats.campuses
      : [
          { key: 'CS1', label: 'Cơ sở 1 (Bình Thạnh)' },
          { key: 'CS2', label: 'Cơ sở 2 (Thủ Đức)' },
          { key: 'CS3', label: 'Cơ sở 3 (Quận 12)' },
        ];
    return [{ key: 'ALL', label: 'Tất cả cơ sở UTH' }, ...items];
  }, [categoryStats]);

  // Bộ lọc danh mục sách kết hợp AI & Fuzzy Matching (Phương án 1)
  const filteredBooks = useMemo(() => {
    const rawQuery = searchQuery.trim();

    return books
      .map((book) => {
        const smartMatch = matchBookSmart(book, rawQuery);
        return {
          ...book,
          _searchScore: smartMatch.score,
          _isMatched: smartMatch.matched,
        };
      })
      .filter((book) => {
        const normalizedSel = normalizeUthCategory(selectedCategory);
        const matchCategory =
          selectedCategory === 'ALL' ||
          String(book.category || '').toLowerCase() === String(selectedCategory || '').toLowerCase() ||
          (normalizedSel !== 'ALL' && normalizeUthCategory(book.category) === normalizedSel);
        const matchType =
          selectedType === 'ALL' || (book.documentType || book.type) === selectedType;
        const matchAvailable = !onlyAvailable || (book.availableQuantity || 0) > 0;
        const matchCampus =
          selectedCampus === 'ALL' ||
          (book.campusStock
            ? (book.campusStock[selectedCampus] || 0) > 0
            : (book.campusCode || book.campus || 'CS1') === selectedCampus);

        const matchQuery = !rawQuery || book._isMatched;

        return matchCategory && matchType && matchAvailable && matchCampus && matchQuery;
      })
      .sort((a, b) => {
        // Nếu có tìm kiếm và ở chế độ Phù hợp nhất, xếp sách có điểm AI khớp cao lên đầu
        if (rawQuery && sortBy === 'relevant') {
          if (b._searchScore !== a._searchScore) {
            return b._searchScore - a._searchScore;
          }
        }
        if (sortBy === 'newest') return (b.publishYear || 0) - (a.publishYear || 0);
        if (sortBy === 'available') return (b.availableQuantity || 0) - (a.availableQuantity || 0);
        if (sortBy === 'borrowCount') return (b.borrowCount || 0) - (a.borrowCount || 0);
        if (sortBy === 'title') return a.title.localeCompare(b.title, 'vi');
        return a.id - b.id;
      });
  }, [books, selectedCategory, selectedType, onlyAvailable, selectedCampus, searchQuery, sortBy]);

  const visibleAiSuggestion =
    aiSuggestion &&
    searchQuery.trim().length >= 3 &&
    aiSuggestion.originalQuery === searchQuery.trim()
      ? aiSuggestion
      : null;

  // Khi Backend trả về dữ liệu thật (liveBooks !== null), toàn bộ điều kiện lọc & phân trang do server xử lý
  const totalResults =
    liveBooks !== null
      ? (liveTotalElements ?? liveBooks.length)
      : filteredBooks.length;
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalResults);
  const currentBooks = useMemo(() => {
    if (liveBooks !== null) {
      return liveBooks;
    }
    return filteredBooks.slice(startIndex, endIndex);
  }, [liveBooks, filteredBooks, startIndex, endIndex]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    selectedCategory !== 'ALL' ||
    onlyAvailable ||
    selectedType !== 'ALL' ||
    selectedCampus !== 'ALL';

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('ALL');
    setOnlyAvailable(false);
    setSelectedType('ALL');
    setSelectedCampus('ALL');
    setSortBy('relevant');
    setCurrentPage(1);
  };

  const handlePageChange = (page) => {
    if (page < 1 || page > totalPages || page === safeCurrentPage) return;
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Tạo mảng số trang hiển thị thông minh (có dấu ...)
  const getPageNumbers = () => {
    const pages = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      if (safeCurrentPage <= 4) {
        pages.push(1, 2, 3, 4, 5, '...', totalPages);
      } else if (safeCurrentPage >= totalPages - 3) {
        pages.push(1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
      } else {
        pages.push(1, '...', safeCurrentPage - 1, safeCurrentPage, safeCurrentPage + 1, '...', totalPages);
      }
    }
    return pages;
  };

  const quickKeywords = [
    'Lập trình',
    'Kinh tế vi mô',
    'Kỹ thuật điện',
    'Hàng hải',
    'Xây dựng cầu đường',
    'Kế toán',
  ];

  return (
    <div className="space-y-6 select-none animate-in fade-in duration-200">
      {/* 1. HEADER KHO SÁCH HỌC THUẬT UTH */}
      <section
        className="bg-gradient-to-br from-[#002e32] via-[#00474b] to-[#002528] rounded-3xl p-5 sm:p-6 border border-teal-700/60 shadow-xl relative overflow-hidden text-white space-y-4"
        aria-label="Kho sách và tài liệu chính quy UTH"
      >
        <div className="absolute -top-16 -right-16 w-80 h-80 bg-teal-400/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-16 -left-16 w-80 h-80 bg-amber-400/10 rounded-full blur-3xl pointer-events-none" />
        <div
          className="absolute inset-0 opacity-[0.035] pointer-events-none bg-[radial-gradient(#fff_1px,transparent_1px)] [background-size:24px_24px]"
          aria-hidden="true"
        />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 relative z-10">
          <div className="space-y-2">
            <nav className="flex items-center gap-2 text-xs font-semibold text-teal-200/80" aria-label="Đường dẫn">
              <button
                type="button"
                onClick={onNavigateHome}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Trang chủ
              </button>
              <span className="text-teal-400/60">/</span>
              <span className="text-teal-100 font-bold">Kho giáo trình &amp; Tài liệu</span>
              {selectedCategory !== 'ALL' && (
                <>
                  <span className="text-teal-400/60">/</span>
                  <span className="text-amber-300 font-bold">{selectedCategory}</span>
                </>
              )}
            </nav>

            <h1 className="text-2xl sm:text-3xl font-black text-white font-heading tracking-tight drop-shadow-xs">
              Kho Sách &amp; Giáo Trình Chính Quy UTH
            </h1>

            <p className="text-xs sm:text-sm text-teal-100/90 max-w-2xl leading-relaxed font-medium">
              Tra cứu nguồn tài liệu phục vụ giảng dạy và nghiên cứu, liên thông dữ liệu sách giữa 3 cơ sở đào tạo Thư viện Trường Đại học Giao thông Vận tải TP.HCM.
            </p>
          </div>

          {/* Chỉ số năng lực kho sách */}
          <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap relative z-10">
            <div className="px-4 py-2.5 bg-white/10 backdrop-blur-md rounded-2xl border border-white/15 shadow-xs text-center min-w-[100px]">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-teal-200/80">Tài liệu</span>
              <span className="text-sm font-black text-white font-mono">
                {(categoryStats?.totalCount ?? (!hasActiveFilters && liveTotalElements ? liveTotalElements : books.length)).toLocaleString('vi-VN')} đầu sách
              </span>
            </div>
            <div className="px-4 py-2.5 bg-white/10 backdrop-blur-md rounded-2xl border border-white/15 shadow-xs text-center min-w-[100px]">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-teal-200/80">Mạng lưới</span>
              <span className="text-sm font-black text-teal-100 font-mono">3 Cơ sở UTH</span>
            </div>
            <div className="px-4 py-2.5 bg-white/10 backdrop-blur-md rounded-2xl border border-white/15 shadow-xs text-center min-w-[100px]">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-300">Hạn mức mượn</span>
              <span className="text-sm font-black text-amber-300 font-mono">20 cuốn / SV</span>
            </div>
          </div>
        </div>

        {/* Dải gợi ý từ khóa tìm nhanh */}
        <div className="pt-4 border-t border-white/15 flex items-center gap-2 flex-wrap relative z-10">
          <span className="text-xs font-bold text-teal-200 flex items-center gap-1.5 shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>Tìm nhanh:</span>
          </span>
          {quickKeywords.map((kw) => (
            <button
              key={kw}
              type="button"
              onClick={() => setSearchQuery(kw)}
              className={`text-xs px-3.5 py-1.5 rounded-xl border transition-all cursor-pointer font-medium backdrop-blur-xs ${
                searchQuery === kw
                  ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-xs font-black'
                  : 'bg-white/10 hover:bg-white/20 text-teal-100 border-white/15'
              }`}
            >
              {kw}
            </button>
          ))}
        </div>
      </section>

      {/* 2. BỐ CỤC 2 CỘT CHÍNH: BỘ LỌC BÊN TRÁI + NỘI DUNG KHO SÁCH */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-start gap-5 lg:gap-8">
        {/* Cột trái: Bộ lọc Desktop cố định (>= 1024px) */}
        <FilterSidebarPC
          className="hidden lg:block"
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={(cat) => setSelectedCategory(cat)}
          onlyAvailable={onlyAvailable}
          onToggleOnlyAvailable={(val) => setOnlyAvailable(val)}
          documentTypes={documentTypeOptions}
          selectedType={selectedType}
          onSelectType={(type) => setSelectedType(type)}
          campuses={campusOptions}
          selectedCampus={selectedCampus}
          onSelectCampus={(camp) => setSelectedCampus(camp)}
          onResetFilters={handleResetFilters}
          hasActiveFilters={hasActiveFilters}
          totalResults={totalResults}
        />

        {/* Bộ lọc xổ xuống cho Tablet (< 1024px) */}
        {isTabletFilterOpen && (
          <div className="lg:hidden">
            <FilterSidebarPC
              className="!w-full !static !max-h-none"
              categories={categories}
              selectedCategory={selectedCategory}
              onSelectCategory={(cat) => setSelectedCategory(cat)}
              onlyAvailable={onlyAvailable}
              onToggleOnlyAvailable={(val) => setOnlyAvailable(val)}
              documentTypes={documentTypeOptions}
              selectedType={selectedType}
              onSelectType={(type) => setSelectedType(type)}
              campuses={campusOptions}
              selectedCampus={selectedCampus}
              onSelectCampus={(camp) => setSelectedCampus(camp)}
              onResetFilters={handleResetFilters}
              hasActiveFilters={hasActiveFilters}
              totalResults={totalResults}
            />
          </div>
        )}

        {/* Cột phải: Thanh công cụ, Grid sách & Thanh phân trang */}
        <div className="flex-1 space-y-5 min-w-0">
          {/* Thanh các thẻ tag đang lọc */}
          {hasActiveFilters && (
            <div className="flex flex-wrap items-center gap-2 p-3 bg-teal-50/70 rounded-2xl border border-teal-100 text-xs">
              <span className="font-bold text-[#00666B] text-[11px] uppercase tracking-wider">
                Đang lọc:
              </span>

              {searchQuery && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-white rounded-lg border border-teal-200 text-slate-800 font-medium shadow-2xs">
                  <span>Từ khóa: <strong>"{searchQuery}"</strong></span>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-slate-400 hover:text-rose-600 ml-1 cursor-pointer"
                    title="Xóa từ khóa tìm kiếm"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {selectedCategory !== 'ALL' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-white rounded-lg border border-teal-200 text-slate-800 font-medium shadow-2xs">
                  <span>Ngành: <strong>{selectedCategory}</strong></span>
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('ALL')}
                    className="text-slate-400 hover:text-rose-600 ml-1 cursor-pointer"
                    title="Xóa chuyên ngành"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {onlyAvailable && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-white rounded-lg border border-teal-200 text-emerald-800 font-medium shadow-2xs">
                  <span>Chỉ sách còn sẵn</span>
                  <button
                    type="button"
                    onClick={() => setOnlyAvailable(false)}
                    className="text-slate-400 hover:text-rose-600 ml-1 cursor-pointer"
                    title="Bỏ lọc còn sẵn"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {selectedType !== 'ALL' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-white rounded-lg border border-teal-200 text-slate-800 font-medium shadow-2xs">
                  <span>Loại: <strong>{selectedType === 'PRINT' ? 'Sách in tại quầy' : selectedType === 'EBOOK' ? 'E-Book / Số' : selectedType}</strong></span>
                  <button
                    type="button"
                    onClick={() => setSelectedType('ALL')}
                    className="text-slate-400 hover:text-rose-600 ml-1 cursor-pointer"
                    title="Xóa loại hình"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {selectedCampus !== 'ALL' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-white rounded-lg border border-teal-200 text-slate-800 font-medium shadow-2xs">
                  <span>Cơ sở: <strong>{selectedCampus}</strong></span>
                  <button
                    type="button"
                    onClick={() => setSelectedCampus('ALL')}
                    className="text-slate-400 hover:text-rose-600 ml-1 cursor-pointer"
                    title="Xóa cơ sở"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              <button
                type="button"
                onClick={handleResetFilters}
                className="ml-auto text-[11px] font-bold text-rose-600 hover:text-rose-700 underline cursor-pointer"
              >
                Xóa tất cả bộ lọc
              </button>
            </div>
          )}

          {/* AI Search Assistance Banner (Gợi ý chính tả & Mở rộng ngữ nghĩa tự nhiên) */}
          {visibleAiSuggestion && (
            <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-[#003336] via-[#00474b] to-[#002f32] text-white border border-teal-500/40 shadow-sm animate-in fade-in slide-in-from-top-2 duration-300">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start sm:items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center font-black shrink-0 shadow-xs">
                    <Sparkles className="w-4 h-4 fill-slate-950" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-black uppercase tracking-wider text-amber-300 bg-amber-400/20 px-2 py-0.5 rounded-full border border-amber-400/30">
                        ✨ AI Gợi ý tìm kiếm
                      </span>
                      {visibleAiSuggestion.category && visibleAiSuggestion.category !== 'ALL' && (
                        <span className="text-[10px] font-bold text-teal-200 bg-white/10 px-2 py-0.5 rounded-full">
                          Ngành: {visibleAiSuggestion.category}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-teal-100 font-medium mt-1">
                      {visibleAiSuggestion.explanation || `Có phải bạn muốn tìm: "${visibleAiSuggestion.correctedQuery}"?`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {visibleAiSuggestion.correctedQuery && visibleAiSuggestion.correctedQuery.toLowerCase() !== searchQuery.toLowerCase() && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery(visibleAiSuggestion.correctedQuery);
                        if (visibleAiSuggestion.category && visibleAiSuggestion.category !== 'ALL') {
                          setSelectedCategory(visibleAiSuggestion.category);
                        }
                      }}
                      className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold rounded-xl transition-all cursor-pointer shadow-xs active:scale-95"
                    >
                      Áp dụng "{visibleAiSuggestion.correctedQuery}"
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAiSuggestion(null)}
                    className="p-1.5 text-teal-200 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                    title="Đóng gợi ý AI"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Các từ khóa mở rộng */}
              {visibleAiSuggestion.keywords && visibleAiSuggestion.keywords.length > 1 && (
                <div className="flex items-center gap-1.5 mt-2.5 pt-2.5 border-t border-white/10 flex-wrap text-xs">
                  <span className="text-[11px] text-teal-300 font-semibold">Chủ đề mở rộng:</span>
                  {visibleAiSuggestion.keywords.map((kw, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setSearchQuery(kw)}
                      className="px-2 py-0.5 bg-white/15 hover:bg-white/25 text-white rounded-lg text-[11px] font-medium transition-colors cursor-pointer border border-white/10"
                    >
                      {kw}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Thanh điều khiển catalog: Sắp xếp, Số lượng & View Mode */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[#e0eff0] text-[#00666B] flex items-center justify-center font-black text-xs font-mono shrink-0">
                  {totalResults}
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-900 block leading-tight">
                    Kết quả danh mục
                  </span>
                  <span className="text-[11px] text-slate-500 block">
                    {totalResults > 0 ? (
                      <>
                        Hiển thị <strong>{startIndex + 1} – {endIndex}</strong> trên tổng số <strong>{totalResults}</strong> giáo trình
                      </>
                    ) : (
                      'Không có giáo trình phù hợp'
                    )}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsTabletFilterOpen((prev) => !prev)}
                className={`lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isTabletFilterOpen || hasActiveFilters
                    ? 'bg-[#e0eff0] border-[#00666B] text-[#00666B]'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                <span>{isTabletFilterOpen ? 'Ẩn bộ lọc' : 'Bộ lọc'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              {/* Dropdown Sắp xếp */}
              <div className="flex items-center gap-1.5 text-xs shrink-0">
                <span className="text-slate-500 font-medium hidden sm:inline whitespace-nowrap">Sắp xếp:</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="bg-slate-50 border border-slate-200 text-slate-800 text-xs font-medium rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#00666B] cursor-pointer whitespace-nowrap"
                >
                  <option value="relevant">Phù hợp nhất</option>
                  <option value="newest">Mới nhất (Năm xuất bản)</option>
                  <option value="available">Còn sẵn nhiều nhất</option>
                  <option value="borrowCount">Lượt mượn nhiều nhất</option>
                  <option value="title">Tên sách (A – Z)</option>
                </select>
              </div>

              {/* Tùy chọn số lượng mỗi trang */}
              <div className="flex items-center gap-1.5 text-xs hidden md:flex shrink-0">
                <span className="text-slate-500 font-medium whitespace-nowrap">Hiện:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="bg-slate-50 border border-slate-200 text-slate-800 text-xs font-medium rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-[#00666B] cursor-pointer whitespace-nowrap"
                >
                  <option value={8}>8 / trang</option>
                  <option value={12}>12 / trang</option>
                  <option value={16}>16 / trang</option>
                  <option value={24}>24 / trang</option>
                </select>
              </div>

              {/* Chuyển chế độ xem */}
              <div className="flex items-center border border-slate-200 rounded-xl p-0.5 bg-slate-50 shadow-2xs shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`px-2.5 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 text-xs font-bold whitespace-nowrap ${
                    viewMode === 'grid'
                      ? 'bg-white text-[#00666B] shadow-2xs'
                      : 'text-slate-400 hover:text-slate-700'
                  }`}
                  title="Xem dạng lưới 3D"
                >
                  <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden md:inline">Lưới 3D</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('compact')}
                  className={`px-2.5 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 text-xs font-bold whitespace-nowrap ${
                    viewMode === 'compact'
                      ? 'bg-white text-[#00666B] shadow-2xs'
                      : 'text-slate-400 hover:text-slate-700'
                  }`}
                  title="Xem dạng danh sách gọn"
                >
                  <List className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden md:inline">Danh sách</span>
                </button>
              </div>
            </div>
          </div>

          {/* 3. DANH SÁCH GIÁO TRÌNH, SKELETON LOADER HOẶC EMPTY STATE */}
          {isLoadingApi ? (
            <div
              className={
                viewMode === 'grid'
                  ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4 sm:gap-5 lg:gap-6'
                  : 'space-y-3.5'
              }
            >
              {Array.from({ length: pageSize || 8 }).map((_, i) => (
                <BookCardSkeleton key={i} viewMode={viewMode} />
              ))}
            </div>
          ) : currentBooks.length > 0 ? (
            <div
              className={
                viewMode === 'grid'
                  ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4 sm:gap-5 lg:gap-6'
                  : 'space-y-3.5'
              }
            >
              {currentBooks.map((book) => {
                const isInCart = cartItems.some((item) => item.id === book.id);
                const isAlreadyBorrowed = borrowedBookIds.some(
                  (id) => String(id) === String(book.id)
                );
                return (
                  <BookCard
                    key={book.id}
                    book={book}
                    onAddToCart={onAddToCart}
                    onViewDetail={onViewDetail}
                    isInCart={isInCart}
                    isAlreadyBorrowed={isAlreadyBorrowed}
                    viewMode={viewMode}
                  />
                );
              })}
            </div>
          ) : (
            /* Empty state khi không tìm thấy kết quả */
            <div className="bg-white rounded-3xl border border-slate-200/90 p-12 text-center space-y-4 shadow-2xs">
              <div className="w-16 h-16 rounded-2xl bg-teal-50 text-[#00666B] flex items-center justify-center mx-auto shadow-xs">
                <Search className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-800">Không tìm thấy tài liệu phù hợp</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed mt-1">
                  Không có giáo trình nào khớp với từ khóa "{searchQuery}" hoặc tiêu chí lọc hiện tại. Bạn có thể xóa bộ lọc hoặc tìm bằng từ khóa khác.
                </p>
              </div>

              {aiSuggestion?.correctedQuery && aiSuggestion.correctedQuery.toLowerCase() !== searchQuery.toLowerCase() && (
                <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200 max-w-md mx-auto text-xs text-amber-900 space-y-2">
                  <p className="font-semibold flex items-center justify-center gap-1.5 text-amber-950">
                    <Sparkles className="w-4 h-4 text-amber-600" />
                    <span>Gợi ý từ AI: Có phải bạn muốn tìm "{aiSuggestion.correctedQuery}"?</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery(aiSuggestion.correctedQuery);
                      if (aiSuggestion.category && aiSuggestion.category !== 'ALL') {
                        setSelectedCategory(aiSuggestion.category);
                      }
                    }}
                    className="px-4 py-2 bg-[#00666B] hover:bg-[#005458] text-white font-bold rounded-xl text-xs transition-all cursor-pointer shadow-xs active:scale-95"
                  >
                    Tìm theo từ khóa "{aiSuggestion.correctedQuery}"
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#00666B] hover:bg-[#005458] text-white text-xs font-bold rounded-xl transition-all cursor-pointer shadow-xs active:scale-95"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Xóa toàn bộ bộ lọc</span>
              </button>
            </div>
          )}

          {/* 4. THANH PHÂN TRANG CHUẨN DESKTOP (PAGINATION BAR) */}
          {totalPages > 1 && (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 px-5 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="text-xs text-slate-500 font-medium">
                Trang <strong className="text-slate-800 font-bold">{safeCurrentPage}</strong> / <strong>{totalPages}</strong> (Tổng {totalResults} tài liệu)
              </div>

              <div className="flex items-center gap-1" aria-label="Điều hướng phân trang">
                {/* Về trang đầu */}
                <button
                  type="button"
                  onClick={() => handlePageChange(1)}
                  disabled={safeCurrentPage === 1}
                  className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-teal-50 hover:text-[#00666B] hover:border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  title="Về trang đầu"
                >
                  <ChevronsLeft className="w-4 h-4" />
                </button>

                {/* Trang trước */}
                <button
                  type="button"
                  onClick={() => handlePageChange(safeCurrentPage - 1)}
                  disabled={safeCurrentPage === 1}
                  className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-teal-50 hover:text-[#00666B] hover:border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  title="Trang trước"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {/* Các nút số trang */}
                <div className="flex items-center gap-1 px-1">
                  {getPageNumbers().map((pageNum, index) => {
                    if (pageNum === '...') {
                      return (
                        <span key={`ellipsis-${index}`} className="w-8 h-8 flex items-center justify-center text-slate-400 font-bold text-xs select-none">
                          ...
                        </span>
                      );
                    }
                    const isActive = pageNum === safeCurrentPage;
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => handlePageChange(pageNum)}
                        className={`w-8 h-8 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                          isActive
                            ? 'bg-[#00666B] text-white shadow-xs'
                            : 'border border-slate-200 text-slate-700 hover:bg-teal-50 hover:text-[#00666B] hover:border-teal-200'
                        }`}
                        aria-current={isActive ? 'page' : undefined}
                      >
                        {pageNum}
                      </button>
                    );
                  })}
                </div>

                {/* Trang kế tiếp */}
                <button
                  type="button"
                  onClick={() => handlePageChange(safeCurrentPage + 1)}
                  disabled={safeCurrentPage === totalPages}
                  className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-teal-50 hover:text-[#00666B] hover:border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  title="Trang sau"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>

                {/* Đến trang cuối */}
                <button
                  type="button"
                  onClick={() => handlePageChange(totalPages)}
                  disabled={safeCurrentPage === totalPages}
                  className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-teal-50 hover:text-[#00666B] hover:border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  title="Đến trang cuối"
                >
                  <ChevronsRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* 5. TÓM TẮT DỮ LIỆU CHÂN TRANG */}
          {totalResults > 0 && (
            <div className="p-4 bg-white rounded-2xl border border-slate-200/90 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 shadow-2xs">
              <span>
                Đang hiển thị toàn bộ <strong>{totalResults}</strong> giáo trình trên hệ thống Thư viện UTH.
              </span>
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span className="font-semibold text-slate-700">Dữ liệu thời gian thực · Liên thông 3 cơ sở</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
