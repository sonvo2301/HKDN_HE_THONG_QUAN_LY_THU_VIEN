import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Filter,
  GraduationCap,
  LayoutGrid,
  List,
  MapPin,
  Mic,
  MicOff,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import BookCardSkeleton from '../components/common/BookCardSkeleton';
import DataLoadError from '../components/common/DataLoadError';
import SearchBar from '../components/common/SearchBar';
import FilterModalMobile from '../components/responsive/FilterModalMobile';
import { bookApi, DEFAULT_UTH_CATEGORIES } from '../services/bookApi';
import {
  expandQueryWithAI,
  matchBookSmart,
  normalizeUthCategory,
  removeVietnameseAccents,
} from '../services/aiSearchService';
import {
  getBookCampusQty,
  getCampusInfo,
} from '../utils/campusStock';
import { getBookCoverColor } from '../utils/bookCoverTheme';
import { useRealtimeSync } from '../services/realtimeSync';
import mockPCBooks from '../mockPCBooks.json';
import { STORAGE_KEYS } from '../constants/libraryConfig';
import { readStorageItem, writeStorageItem, removeStorageItem } from '../utils/storage';

/**
 * MobileBookCard - Thẻ sách chuyên biệt cho TV2 Mobile & Tablet (Tailwind v3.4)
 * - Bấm trực tiếp vào toàn bộ ô thẻ sách để mở trang chi tiết (bỏ nút Xem chi tiết / Chi tiết).
 * - Chỉ giữ duy nhất 1 nút hành động (Thêm vào giỏ / Đã trong giỏ / Đang mượn / Đã đặt).
 */
export function MobileBookCard({
  book,
  onAddToCart,
  onViewDetail,
  isInCart = false,
  isAlreadyBorrowed = false,
  viewMode = 'grid',
}) {
  if (!book) return null;

  const availQty = Math.max(0, Number(book.availableQuantity ?? 0));
  const isOutOfStock = availQty <= 0;

  const handleOpenDetail = () => {
    onViewDetail?.(book);
  };

  const handleCardKeyDown = (e) => {
    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      handleOpenDetail();
    }
  };

  const handleAddClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isAlreadyBorrowed || isInCart || isOutOfStock) return;
    onAddToCart?.(book);
  };

  const docTypeLabel =
    book.documentType ||
    (['Giáo trình chính', 'Sách tham khảo', 'Sách chuyên ngành'].includes(book.type)
      ? book.type
      : null);

  const campusStockEntries = [
    { code: 'CS1', name: 'Cơ sở 1 (Bình Thạnh)', qty: book.campusStock?.CS1 ?? book.cs1Quantity },
    { code: 'CS2', name: 'Cơ sở 2 (Thủ Đức)', qty: book.campusStock?.CS2 ?? book.cs2Quantity },
    { code: 'CS3', name: 'Cơ sở 3 (Quận 12)', qty: book.campusStock?.CS3 ?? book.cs3Quantity },
  ].filter((c) => c.qty !== undefined && c.qty !== null);

  if (viewMode === 'compact') {
    return (
      <article
        tabIndex={0}
        onClick={handleOpenDetail}
        onKeyDown={handleCardKeyDown}
        className="bg-white rounded-2xl border border-slate-200/90 hover:border-[#00666b]/50 shadow-sm p-3.5 flex flex-col gap-2.5 cursor-pointer transition-colors select-none focus:outline-none focus:ring-2 focus:ring-[#00666b]"
      >
        <div className="flex items-start gap-3 min-w-0">
          <div
            style={{ backgroundColor: getBookCoverColor(book) }}
            className="w-14 h-20 rounded-r-md rounded-l-sm text-white p-1.5 flex flex-col justify-between shadow-sm shrink-0 relative overflow-hidden"
          >
            <div className="absolute inset-y-0 left-0 w-1.5 bg-black/25 border-r border-white/20" />
            <span className="text-[7px] font-bold text-center block pl-1">UTH</span>
            <span className="text-[8px] font-black uppercase text-center line-clamp-2 leading-tight pl-1">
              {book.title}
            </span>
            <span className="text-[6px] font-mono text-center opacity-80 block">
              {book.publishYear || '2024'}
            </span>
          </div>

          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-bold text-[#00666b] bg-teal-50 border border-teal-200/70 px-2 py-0.5 rounded-full truncate max-w-[160px]">
                {book.category}
              </span>
              <span className="text-[10px] font-mono text-slate-400 truncate">
                {book.code}
              </span>
            </div>
            <h3 className="text-sm font-bold text-slate-900 line-clamp-2 leading-snug">
              {book.title}
            </h3>
            <p className="text-[11px] text-slate-500 truncate">
              {book.author} · {book.publishYear || '2024'}
            </p>
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                  isOutOfStock
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}
              >
                {isOutOfStock ? 'Hết bản khả dụng' : `Còn ${availQty} cuốn`}
              </span>
              {['CS1', 'CS2', 'CS3'].map((code) => {
                const qty = getBookCampusQty(book, code);
                return (
                  <span
                    key={code}
                    className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
                      qty > 0
                        ? 'bg-teal-50/70 text-[#00666b] border-teal-200/70'
                        : 'bg-slate-50 text-slate-400 border-slate-200/70'
                    }`}
                  >
                    {code}:{qty}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        <div
          className="flex items-center justify-end pt-2 border-t border-slate-100"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            disabled={isOutOfStock || isAlreadyBorrowed || isInCart}
            onClick={handleAddClick}
            className={`px-3.5 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 transition-all ${
              isAlreadyBorrowed
                ? 'bg-amber-50 text-amber-800 border border-amber-300 cursor-not-allowed'
                : isOutOfStock
                  ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                  : isInCart
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 cursor-default'
                    : 'bg-[#00666b] hover:bg-[#005458] text-white shadow-sm cursor-pointer active:scale-95'
            }`}
          >
            {isAlreadyBorrowed ? (
              <>
                <BookOpen className="w-3.5 h-3.5" />
                <span>Đang mượn / Đã đặt</span>
              </>
            ) : isOutOfStock ? (
              <span>Hết bản khả dụng</span>
            ) : isInCart ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Đã trong giỏ</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm vào giỏ</span>
              </>
            )}
          </button>
        </div>
      </article>
    );
  }

  return (
    <article
      tabIndex={0}
      onClick={handleOpenDetail}
      onKeyDown={handleCardKeyDown}
      className="group h-full bg-white rounded-3xl border-2 border-slate-100 hover:border-teal-400/80 shadow-[0_8px_24px_-4px_rgba(0,56,59,0.12),0_4px_12px_-2px_rgba(0,0,0,0.05)] hover:shadow-[0_20px_40px_-8px_rgba(0,56,59,0.22),0_8px_20px_-4px_rgba(0,0,0,0.08)] hover:-translate-y-1 transition-all duration-300 flex flex-col overflow-hidden select-none cursor-pointer relative focus:outline-none focus:ring-2 focus:ring-[#00666b]"
      title="Nhấn để xem chi tiết tài liệu"
    >
      {/* 1. Khu trưng bày bìa sách 3D */}
      <div className="bg-gradient-to-b from-[#bfe7de] via-[#ccede5] to-[#dcf3ed] h-48 sm:h-52 md:h-56 w-full flex flex-col items-center justify-center p-3 sm:p-4 relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(255,255,255,0.75)_0%,transparent_65%)] pointer-events-none" />

        <div className="absolute top-3 left-3 z-10 max-w-[calc(100%-1.5rem)]">
          <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider text-[#00666B] bg-white/95 backdrop-blur-md px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full shadow-sm border border-teal-200/80 truncate block">
            {book.category}
          </span>
        </div>

        <div
          style={{ backgroundColor: getBookCoverColor(book) }}
          className="w-28 h-[9.5rem] sm:w-32 sm:h-44 md:w-36 md:h-48 rounded-r-lg rounded-l-sm text-white p-2.5 sm:p-3 md:p-3.5 flex flex-col justify-between shadow-[0_16px_32px_-4px_rgba(0,0,0,0.42)] relative transition-all duration-300 group-hover:scale-105 group-hover:-translate-y-1 z-[1]"
        >
          <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/10 to-white/20 rounded-r-lg pointer-events-none" />
          <div className="absolute inset-y-0 left-0 w-2.5 sm:w-3 bg-black/30 rounded-l-sm border-r border-white/20" />

          <div className="text-center pl-2 pr-1">
            <p className="text-[9px] sm:text-[10px] font-medium text-white/95 truncate tracking-wide drop-shadow-sm">
              {book.coverTheme?.author || book.author}
            </p>
          </div>

          <div className="text-center px-1 my-auto">
            <h4 className="text-[10px] sm:text-[11px] font-black uppercase tracking-tight leading-snug line-clamp-2 text-white drop-shadow-md">
              {book.coverTheme?.title || book.title}
            </h4>
          </div>

          <div className="text-center pt-1 sm:pt-1.5 border-t border-white/25 pl-2 pr-1">
            <span className="text-[7px] sm:text-[8px] font-bold tracking-wider uppercase text-white/85 truncate block">
              {book.coverTheme?.series || 'TỦ SÁCH ĐẠI HỌC'}
            </span>
          </div>
        </div>

        <div className="w-24 sm:w-28 md:w-32 h-2 sm:h-2.5 md:h-3 bg-teal-950/25 rounded-[100%] blur-[3px] mt-1 group-hover:scale-110 group-hover:opacity-60 transition-all duration-300" />
      </div>

      {/* 2. Thông tin sách */}
      <div className="p-3.5 sm:p-4 md:p-5 flex-1 flex flex-col justify-between gap-3 sm:gap-4 bg-white">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center justify-end text-xs gap-2">
            <span className="text-[11px] font-mono text-slate-500 font-medium truncate">
              {book.code}
            </span>
          </div>

          <h3
            className="font-black text-sm sm:text-base text-slate-900 group-hover:text-[#00666B] line-clamp-2 transition-colors leading-snug pt-0.5 min-h-[2.5rem]"
            title={book.title}
          >
            {book.title}
          </h3>

          <div className="space-y-0.5 min-w-0">
            <p className="text-xs text-slate-500 truncate font-medium">
              Tác giả: <span className="text-slate-700 font-semibold">{book.author}</span>
            </p>
            {(docTypeLabel || book.location) && (
              <div className="flex items-center justify-between gap-2 min-w-0">
                {docTypeLabel && (
                  <p className="text-[11px] text-slate-400 font-medium truncate min-w-0">
                    {docTypeLabel}
                  </p>
                )}
                {book.location && (
                  <p
                    className="text-[11px] text-slate-600 font-semibold flex items-center gap-0.5 shrink-0 max-w-[45%]"
                    title={`Vị trí kệ: ${book.location}`}
                  >
                    <MapPin className="w-3 h-3 text-[#00666B] shrink-0" />
                    <span className="truncate">{book.location}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="pt-1 space-y-1.5">
            <div
              className={`w-full h-8 px-3 rounded-lg border text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 ${
                isOutOfStock && !book.statusText
                  ? 'bg-rose-50 border-rose-200/80 text-rose-800'
                  : 'bg-emerald-50 border-emerald-200/80 text-emerald-900'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isOutOfStock && !book.statusText
                    ? 'bg-rose-500'
                    : 'bg-emerald-500 animate-pulse'
                }`}
              />
              <span className="truncate">
                {book.statusText ||
                  (isOutOfStock ? 'Hết bản khả dụng' : `Còn ${availQty} cuốn sẵn sàng`)}
              </span>
            </div>
            {campusStockEntries.length > 0 && (
              <div className="grid grid-cols-3 gap-1.5 w-full text-center">
                {campusStockEntries.map((c) => (
                  <span
                    key={c.code}
                    title={`${c.name}: ${c.qty} cuốn khả dụng`}
                    className={`text-[10px] font-mono font-bold py-1 px-1 rounded-md border tabular-nums ${
                      c.qty > 0
                        ? 'bg-teal-50/80 text-[#00666B] border-teal-200/70'
                        : 'bg-slate-50 text-slate-400 border-slate-200/70'
                    }`}
                  >
                    {c.code}: {c.qty}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 3. Duy nhất 1 nút hành động */}
        <div
          className="pt-2 border-t border-slate-100"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={handleAddClick}
            disabled={isOutOfStock || isInCart || isAlreadyBorrowed}
            className={`w-full h-10 sm:h-11 px-3 text-xs sm:text-[13px] font-bold rounded-xl flex items-center justify-center gap-2 transition-all whitespace-nowrap select-none ${
              isAlreadyBorrowed
                ? 'bg-amber-50 text-amber-800 border-2 border-amber-300 font-bold cursor-not-allowed'
                : isOutOfStock
                  ? 'bg-slate-100 text-slate-400 border-2 border-slate-200 font-bold cursor-not-allowed'
                  : isInCart
                    ? 'bg-emerald-100 text-emerald-800 border-2 border-emerald-300 font-bold cursor-default shadow-sm'
                    : 'bg-[#00666B] hover:bg-[#005458] text-white shadow-md hover:shadow-lg active:bg-[#00383b] cursor-pointer active:scale-[0.98]'
            }`}
            title={
              isAlreadyBorrowed
                ? 'Bạn hiện đang mượn hoặc đã đặt giữ cuốn sách này'
                : isOutOfStock
                  ? 'Sách hiện tạm hết bản khả dụng tại tất cả cơ sở'
                  : isInCart
                    ? 'Sách đã có trong giỏ mượn'
                    : 'Thêm sách vào giỏ mượn'
            }
          >
            {isAlreadyBorrowed ? (
              <>
                <BookOpen className="w-4 h-4 shrink-0 stroke-[2.3]" />
                <span className="truncate">Đang mượn / Đã đặt</span>
              </>
            ) : isOutOfStock ? (
              <span className="truncate">Hết bản khả dụng</span>
            ) : isInCart ? (
              <>
                <Check className="w-4 h-4 shrink-0 stroke-[2.5]" />
                <span className="truncate">Đã trong giỏ</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4 shrink-0 stroke-[2.5]" />
                <span className="truncate">Thêm vào giỏ</span>
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
}

/**
 * Danh sách từ khóa tìm nhanh đặc trưng UTH (tương thích cả kho 2.000 sách & offline fallback)
 */
const QUICK_KEYWORDS = [
  'Lập trình',
  'Kinh tế vi mô',
  'Kỹ thuật điện',
  'Hàng hải',
  'Logistics',
];

const SEARCH_ALIAS_MAP = {
  cntt: ['cong nghe thong tin', 'lap trinh', 'tri tue nhan tao', 'giai thuat'],
  kt: ['kinh te', 'tai chinh', 'marketing'],
  log: ['logistics', 'chuoi cung ung', 'cang bien', 'van tai'],
  nn: ['ngoai ngu', 'tieng anh'],
  ai: ['tri tue nhan tao', 'hoc may'],
  dsa: ['cau truc du lieu', 'giai thuat'],
  py: ['python'],
};

function matchCategorySmart(bookCat = '', selectedCat = 'ALL') {
  if (!selectedCat || selectedCat === 'ALL') return true;
  const normBook = normalizeUthCategory(bookCat);
  const normSel = normalizeUthCategory(selectedCat);
  if (normBook && normSel && normBook === normSel) {
    return true;
  }
  const cleanBook = removeVietnameseAccents(String(bookCat || ''));
  const cleanSel = removeVietnameseAccents(String(selectedCat || ''));
  if (!cleanBook) return false;
  if (cleanBook === cleanSel || cleanBook.includes(cleanSel) || cleanSel.includes(cleanBook)) {
    return true;
  }
  if (cleanSel.includes('cong nghe thong tin') || cleanSel === 'cntt') {
    return cleanBook.includes('cong nghe thong tin') || cleanBook.includes('cntt');
  }
  if (cleanSel.includes('kinh te')) {
    return cleanBook.includes('kinh te');
  }
  if (
    cleanSel.includes('logistics') ||
    cleanSel.includes('van tai') ||
    cleanSel.includes('hang hai') ||
    cleanSel.includes('chuoi cung ung')
  ) {
    return (
      cleanBook.includes('logistics') ||
      cleanBook.includes('van tai') ||
      cleanBook.includes('hang hai') ||
      cleanBook.includes('chuoi cung ung')
    );
  }
  if (cleanSel.includes('ngoai ngu') || cleanSel.includes('tieng anh')) {
    return cleanBook.includes('ngoai ngu') || cleanBook.includes('tieng anh');
  }
  return false;
}

function matchSearchSmart(book, query) {
  if (!query || !query.trim()) return true;
  if (matchBookSmart(book, query).matched) return true;
  const cleanQuery = removeVietnameseAccents(query.trim().toLowerCase());
  const aliases = SEARCH_ALIAS_MAP[cleanQuery];
  if (aliases) {
    const combined = removeVietnameseAccents(
      `${book.title || ''} ${book.category || ''} ${book.code || ''} ${book.documentCode || ''} ${book.description || ''}`
    ).toLowerCase();
    return aliases.some((expanded) => combined.includes(expanded));
  }
  return false;
}

/**
 * BookListPage - Trang Tra Cứu & Danh Sách Sách Thư Viện UTH (Mobile & Tablet < 1024px - TV2)
 *
 * Tính năng chính:
 * 1. Banner học thuật thu nhỏ đồng bộ UTH Deep Teal (#00666b) kèm các chỉ số thư viện.
 * 2. Tích hợp SearchBar với nút mở Bộ lọc nâng cao (badge đếm số bộ lọc đang chọn).
 * 3. Dải từ khóa tìm nhanh một chạm (Quick keywords).
 * 4. Thanh trượt chip chuyên ngành UTH cuộn ngang mượt mà.
 * 5. Dải tag các bộ lọc đang kích hoạt kèm nút bấm xóa nhanh từng tiêu chí và nút xóa tất cả.
 * 6. Thanh công cụ chuyển đổi hiển thị: Lưới 3D (Grid) và Danh sách gọn (Compact) + Sắp xếp nhanh.
 * 7. Lưới sách hiển thị BookCard TV3 PC co giãn chuẩn từ 375px đến 1023px.
 * 8. Trạng thái rỗng (Empty state) thân thiện khi không tìm thấy kết quả.
 * 9. Tích hợp Bottom Sheet FilterModalMobile hoàn chỉnh.
 */
const RECENT_SEARCHES_KEY = STORAGE_KEYS.RECENT_SEARCHES;
const PAGE_SIZE = 12;

function readRecentSearches() {
  try {
    const raw = readStorageItem(RECENT_SEARCHES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];
  }
}

function sortBooks(list, sortKey) {
  return [...list].sort((a, b) => {
    if (sortKey === 'newest') return (b.publishYear || 0) - (a.publishYear || 0);
    if (sortKey === 'available') return (b.availableQuantity || 0) - (a.availableQuantity || 0);
    if (sortKey === 'borrowCount') return (b.borrowCount || 0) - (a.borrowCount || 0);
    if (sortKey === 'title') return String(a.title || '').localeCompare(String(b.title || ''));
    return Number(a.id || 0) - Number(b.id || 0);
  });
}

export default function BookListPage({
  books: propBooks,
  preloadedBooks,
  isLoadingBooks,
  booksError,
  onRetryBooks,
  onShowToast,
  searchQuery: propSearchQuery,
  onSearchChange: propOnSearchChange,
  selectedCategory: propSelectedCategory,
  onSelectCategory: propOnSelectCategory,
  onlyAvailable: propOnlyAvailable,
  onToggleOnlyAvailable: propOnToggleOnlyAvailable,
  selectedType: propSelectedType,
  onSelectType: propOnSelectType,
  selectedCampus: propSelectedCampus,
  onSelectCampus: propOnSelectCampus,
  sortBy: propSortBy,
  onChangeSortBy: propOnChangeSortBy,
  onAddToCart,
  onRemoveFromCart: _onRemoveFromCart,
  onClearCart: _onClearCart,
  onOpenCart: _onOpenCart,
  onViewDetail,
  cartItems = [],
  borrowedBookIds = [],
  onNavigateTab,
  onFilterOpenChange,
}) {
  const hasPreloaded = Array.isArray(preloadedBooks) && preloadedBooks.length > 0;
  // State nội bộ làm fallback khi không truyền prop từ ngoài
  const [internalBooks, setInternalBooks] = useState(
    () => propBooks || (hasPreloaded ? preloadedBooks : mockPCBooks)
  );
  const books = propBooks || (hasPreloaded && internalBooks === mockPCBooks ? preloadedBooks : internalBooks);
  const [internalLoading, setInternalLoading] = useState(!propBooks && !hasPreloaded);
  const isLoading = propBooks ? false : hasPreloaded ? false : Boolean(isLoadingBooks ?? internalLoading);
  const [categoryStats, setCategoryStats] = useState(null);
  const [filterStats, setFilterStats] = useState(null);
  const [liveQuery, setLiveQuery] = useState(null);
  const [isFallbackSearch, setIsFallbackSearch] = useState(false);
  const [fetchError, setFetchError] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (typeof bookApi?.getFilterStats === 'function') {
      bookApi
        .getFilterStats()
        .then((res) => {
          if (cancelled || !res) return;
          setFilterStats(res);
          if (Array.isArray(res.categories) && res.categories.length > 0) {
            setCategoryStats({
              items: res.categories,
              totalCount: res.totalBooks,
              hasCounts: res.hasCategoryCounts,
            });
          }
        })
        .catch(() => {});
    } else if (typeof bookApi?.getCategoryStats === 'function') {
      bookApi
        .getCategoryStats()
        .then((res) => {
          if (!cancelled && res && Array.isArray(res.items) && res.items.length > 0) {
            setCategoryStats(res);
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const [internalSearchQuery, setInternalSearchQuery] = useState('');
  const [internalSelectedCategory, setInternalSelectedCategory] = useState('ALL');
  const [internalOnlyAvailable, setInternalOnlyAvailable] = useState(false);
  const [internalSelectedType, setInternalSelectedType] = useState('ALL');
  const [internalSelectedCampus, setInternalSelectedCampus] = useState('ALL');
  const [internalSortBy, setInternalSortBy] = useState('default');

  // Quản lý Modal Bộ Lọc, AI Search Hint, Lịch sử tìm kiếm, Voice Search và Chế độ xem
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'compact'
  const [aiHint, setAiHint] = useState(null);
  const [recentSearches, setRecentSearches] = useState(() => readRecentSearches());
  const [isListening, setIsListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState('');
  const [isFetching, setIsFetching] = useState(false);
  const recognitionRef = useRef(null);
  const voiceTimerRef = useRef(null);

  useEffect(() => {
    onFilterOpenChange?.(isFilterOpen);
    return () => {
      onFilterOpenChange?.(false);
    };
  }, [isFilterOpen, onFilterOpenChange]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Bỏ qua lỗi dừng micro khi unmount
      }
      if (voiceTimerRef.current) clearTimeout(voiceTimerRef.current);
    };
  }, []);

  // Hợp nhất dữ liệu Controlled / Uncontrolled
  const searchQuery = propSearchQuery !== undefined ? propSearchQuery : internalSearchQuery;
  const rawSetSearchQuery = propOnSearchChange || setInternalSearchQuery;
  const setSearchQuery = (nextVal) => {
    rawSetSearchQuery(nextVal);
    if (String(nextVal || '').trim().length < 3) {
      setAiHint(null);
    }
  };

  const selectedCategory =
    propSelectedCategory !== undefined ? propSelectedCategory : internalSelectedCategory;
  const setSelectedCategory = propOnSelectCategory || setInternalSelectedCategory;

  const onlyAvailable =
    propOnlyAvailable !== undefined ? propOnlyAvailable : internalOnlyAvailable;
  const setOnlyAvailable = propOnToggleOnlyAvailable || setInternalOnlyAvailable;

  const selectedType = propSelectedType !== undefined ? propSelectedType : internalSelectedType;
  const setSelectedType = propOnSelectType || setInternalSelectedType;

  const selectedCampus =
    propSelectedCampus !== undefined ? propSelectedCampus : internalSelectedCampus;
  const setSelectedCampus = propOnSelectCampus || setInternalSelectedCampus;

  const sortBy = propSortBy !== undefined ? propSortBy : internalSortBy;
  const setSortBy = propOnChangeSortBy || setInternalSortBy;

  // Tìm kiếm thông minh AI kèm bộ nhớ đệm Cache
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 3) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      expandQueryWithAI(q)
        .then((res) => {
          if (cancelled) return;
          if (
            res?.success &&
            res.correctedQuery &&
            res.correctedQuery.toLowerCase() !== q.toLowerCase()
          ) {
            setAiHint({ ...res, originalQuery: q });
          } else {
            setAiHint(null);
          }
        })
        .catch(() => {
          if (!cancelled) setAiHint(null);
        });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  // Lưu từ khóa tìm kiếm gần đây vào localStorage (tối đa 5 từ khóa)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) return;
    const timer = setTimeout(() => {
      setRecentSearches((prev) => {
        const next = [q, ...prev.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(0, 5);
        try {
          writeStorageItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
        } catch {
          // Bỏ qua nếu bộ nhớ trình duyệt bị khóa
        }
        return next;
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleRemoveRecentSearch = (kw) => {
    setRecentSearches((prev) => {
      const next = prev.filter((item) => item !== kw);
      try {
        writeStorageItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      } catch {
        // Bỏ qua nếu bộ nhớ trình duyệt bị khóa
      }
      return next;
    });
  };

  const handleClearAllRecentSearches = () => {
    setRecentSearches([]);
    try {
      removeStorageItem(RECENT_SEARCHES_KEY);
    } catch {
      // Bỏ qua nếu bộ nhớ trình duyệt bị khóa
    }
  };

  const showVoiceStatus = (msg) => {
    setVoiceNotice(msg);
    if (voiceTimerRef.current) clearTimeout(voiceTimerRef.current);
    voiceTimerRef.current = setTimeout(() => setVoiceNotice(''), 3000);
  };

  const handleToggleVoiceSearch = () => {
    const SpeechRecognition =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRecognition) {
      showVoiceStatus('Trình duyệt hiện tại chưa hỗ trợ tìm kiếm bằng giọng nói.');
      return;
    }

    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Bỏ qua lỗi dừng nhận diện
      }
      setIsListening(false);
      setVoiceNotice('');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'vi-VN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognitionRef.current = recognition;

      recognition.onresult = (event) => {
        const transcript = event?.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setSearchQuery(transcript);
          showVoiceStatus(`Đã nhận diện: "${transcript}"`);
        }
        setIsListening(false);
      };
      recognition.onerror = () => {
        setIsListening(false);
        showVoiceStatus('Không thu được giọng nói. Vui lòng thử lại.');
      };
      recognition.onend = () => {
        setIsListening(false);
        setVoiceNotice((prev) =>
          prev.startsWith('Đang lắng nghe') ? '' : prev
        );
      };

      setIsListening(true);
      setVoiceNotice('Đang lắng nghe giọng nói (Tiếng Việt)...');
      recognition.start();
    } catch {
      setIsListening(false);
      showVoiceStatus('Không thể khởi động micro trên thiết bị này.');
    }
  };

  // Danh mục chuyên ngành UTH (luôn hiển thị đủ 12 chuyên ngành chuẩn)
  const categories = useMemo(() => {
    if (Array.isArray(categoryStats?.items) && categoryStats.items.length > 0) {
      return [
        {
          id: 'ALL',
          label: 'Tất cả',
          ...(categoryStats.hasCounts && categoryStats.totalCount !== undefined
            ? { count: categoryStats.totalCount }
            : {}),
        },
        ...categoryStats.items.map((item) => ({
          id: item.category,
          label: item.category,
          ...(item.count !== undefined ? { count: item.count } : {}),
        })),
      ];
    }

    return [
      { id: 'ALL', label: 'Tất cả', count: books.length },
      ...DEFAULT_UTH_CATEGORIES.map((cat) => ({
        id: cat,
        label: cat,
        count: books.filter((b) => matchCategorySmart(b.category, cat)).length,
      })),
    ];
  }, [categoryStats, books]);

  // Đếm số tiêu chí lọc nâng cao đang bật
  const activeFilterCount = useMemo(() => {
    return (
      (selectedCategory !== 'ALL' ? 1 : 0) +
      (onlyAvailable ? 1 : 0) +
      (selectedType !== 'ALL' ? 1 : 0) +
      (selectedCampus !== 'ALL' ? 1 : 0) +
      (sortBy !== 'default' ? 1 : 0)
    );
  }, [selectedCategory, onlyAvailable, selectedType, selectedCampus, sortBy]);

  const hasActiveFilters = activeFilterCount > 0 || searchQuery.trim() !== '';

  // Xóa toàn bộ bộ lọc về mặc định
  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('ALL');
    setOnlyAvailable(false);
    setSelectedType('ALL');
    setSelectedCampus('ALL');
    setSortBy('default');
  };

  // Gỡ các bộ lọc phụ nhưng giữ nguyên từ khóa đang tìm
  const handleClearFiltersKeepSearch = () => {
    setSelectedCategory('ALL');
    setOnlyAvailable(false);
    setSelectedType('ALL');
    setSelectedCampus('ALL');
    setSortBy('default');
  };

  // Lọc và sắp xếp danh sách sách (Fallback cục bộ khi offline/mock test)
  const filteredBooks = useMemo(() => {
    const matched = books.filter((book) => {
      const matchCat = matchCategorySmart(book.category, selectedCategory);
      const matchType =
        selectedType === 'ALL' ||
        (book.documentType || book.type || 'Giáo trình chính') === selectedType;
      const matchCampus =
        selectedCampus === 'ALL' || getBookCampusQty(book, selectedCampus) > 0;
      const matchAvailable = !onlyAvailable || (book.availableQuantity || 0) > 0;
      const query = searchQuery.trim();
      const matchSearch = !query || matchSearchSmart(book, query);
      return matchCat && matchType && matchCampus && matchAvailable && matchSearch;
    });
    return sortBooks(matched, sortBy);
  }, [books, selectedCategory, selectedType, selectedCampus, onlyAvailable, searchQuery, sortBy]);

  // Phân trang số (Pagination) theo lô 12 cuốn giống bản PC
  const filterSignature = `${searchQuery}|${selectedCategory}|${onlyAvailable}|${selectedType}|${selectedCampus}|${sortBy}`;
  const [pagination, setPagination] = useState({ sig: '', page: 1 });
  const currentPage = pagination.sig === filterSignature ? pagination.page : 1;

  const apiSortMap = {
    default: { sortBy: 'id', sortDir: 'asc' },
    newest: { sortBy: 'publishYear', sortDir: 'desc' },
    available: { sortBy: 'availableQuantity', sortDir: 'desc' },
    borrowCount: { sortBy: 'borrowCount', sortDir: 'desc' },
    popular: { sortBy: 'borrowCount', sortDir: 'desc' },
    title: { sortBy: 'title', sortDir: 'asc' },
  };
  const apiSort = apiSortMap[sortBy] || apiSortMap.default;
  const isDefaultQuery =
    !searchQuery.trim() &&
    selectedCategory === 'ALL' &&
    selectedType === 'ALL' &&
    selectedCampus === 'ALL' &&
    !onlyAvailable &&
    sortBy === 'default' &&
    currentPage === 1;

  // Đồng bộ truy vấn động trên toàn bộ kho 2.000 đầu sách từ Backend Spring Boot
  useEffect(() => {
    if (propBooks) return undefined;
    // Tránh gọi trùng API khi MobileApp đang tải lô sách khởi tạo cho cấu hình mặc định
    if (isLoadingBooks && isDefaultQuery && retryTick === 0) {
      return undefined;
    }

    let cancelled = false;
    const delay = searchQuery.trim() ? 150 : 0;

    const timer = setTimeout(() => {
      if (!cancelled) setIsFetching(true);
      bookApi
        .getBooks({
          search: searchQuery,
          category: selectedCategory,
          documentType: selectedType,
          campus: selectedCampus,
          onlyAvailable,
          sortBy: apiSort.sortBy,
          sortDir: apiSort.sortDir,
          page: Math.max(0, currentPage - 1),
          size: PAGE_SIZE,
        })
        .then((res) => {
          if (cancelled) return;
          const list = Array.isArray(res?.content) ? res.content : null;
          const isFallback = Boolean(res?.isFallback || res?.isOfflineFallback);
          setFetchError(false);
          if (!isFallback && list && typeof res.totalElements === 'number') {
            if (isDefaultQuery && list.length > 0) {
              setInternalBooks(list);
            }
            setLiveQuery({
              items: list,
              total: res.totalElements,
              sig: filterSignature,
              page: currentPage,
            });
            setIsFallbackSearch(false);
          } else {
            if (isDefaultQuery && list && list.length > 0) {
              setInternalBooks(list);
            }
            setLiveQuery(null);
            setIsFallbackSearch(
              Boolean(isFallback) &&
              searchQuery.trim() !== '' &&
              (selectedCategory !== 'ALL' ||
                selectedType !== 'ALL' ||
                selectedCampus !== 'ALL' ||
                onlyAvailable ||
                sortBy !== 'default')
            );
          }
          setIsFetching(false);
          setInternalLoading(false);
        })
        .catch(() => {
          if (!cancelled) {
            setLiveQuery(null);
            setIsFetching(false);
            setFetchError(true);
            setIsFallbackSearch(
              searchQuery.trim() !== '' &&
              (selectedCategory !== 'ALL' ||
                selectedType !== 'ALL' ||
                selectedCampus !== 'ALL' ||
                onlyAvailable ||
                sortBy !== 'default')
            );
            setInternalLoading(false);
          }
        });
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    propBooks,
    isLoadingBooks,
    searchQuery,
    selectedCategory,
    selectedType,
    selectedCampus,
    onlyAvailable,
    sortBy,
    apiSort.sortBy,
    apiSort.sortDir,
    isDefaultQuery,
    currentPage,
    filterSignature,
    retryTick,
  ]);

  useRealtimeSync(
    () => {
      if (propBooks || isLoadingBooks) return;
      bookApi
        .getBooks({
          search: searchQuery,
          category: selectedCategory,
          documentType: selectedType,
          campus: selectedCampus,
          onlyAvailable,
          sortBy: apiSort.sortBy,
          sortDir: apiSort.sortDir,
          page: Math.max(0, currentPage - 1),
          size: PAGE_SIZE,
        })
        .then((res) => {
          const list = Array.isArray(res?.content) ? res.content : null;
          const isFallback = Boolean(res?.isFallback || res?.isOfflineFallback);
          if (!isFallback && list && typeof res.totalElements === 'number') {
            if (isDefaultQuery && list.length > 0) {
              setInternalBooks(list);
            }
            setLiveQuery({
              items: list,
              total: res.totalElements,
              sig: filterSignature,
              page: currentPage,
            });
          }
        })
        .catch(() => {});
    },
    { intervalMs: 15000, listenOrdersChanged: true, enabled: !propBooks }
  );

  const usingLiveServer =
    !propBooks &&
    liveQuery !== null &&
    liveQuery.sig === filterSignature &&
    liveQuery.page === currentPage;
  const keepPreviousLiveWhileFetching = !propBooks && isFetching && liveQuery !== null;
  const totalResultsCount =
    usingLiveServer || keepPreviousLiveWhileFetching ? liveQuery.total : filteredBooks.length;
  const totalPages = Math.max(1, Math.ceil(totalResultsCount / PAGE_SIZE));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const displayedBooks = useMemo(() => {
    if (usingLiveServer || keepPreviousLiveWhileFetching) {
      return liveQuery.items;
    }
    const startIdx = (safeCurrentPage - 1) * PAGE_SIZE;
    return filteredBooks.slice(startIdx, startIdx + PAGE_SIZE);
  }, [usingLiveServer, keepPreviousLiveWhileFetching, liveQuery, filteredBooks, safeCurrentPage]);

  const handlePageChange = (nextPage) => {
    const clamped = Math.min(Math.max(1, nextPage), totalPages);
    if (clamped === safeCurrentPage) return;
    setPagination({ sig: filterSignature, page: clamped });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const getPageNumbers = () => {
    const pages = [];
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i += 1) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safeCurrentPage > 3) pages.push('...');
    const start = Math.max(2, safeCurrentPage - 1);
    const end = Math.min(totalPages - 1, safeCurrentPage + 1);
    for (let i = start; i <= end; i += 1) pages.push(i);
    if (safeCurrentPage < totalPages - 2) pages.push('...');
    pages.push(totalPages);
    return pages;
  };

  const handleSafeAddToCart = (book) => {
    if (!book) return;
    if (Number(book.availableQuantity ?? 0) <= 0) {
      const msg = 'Sách hiện tạm hết bản khả dụng tại tất cả cơ sở.';
      if (onShowToast) {
        onShowToast(msg);
      } else {
        showVoiceStatus(msg);
      }
      return;
    }
    onAddToCart?.(book);
  };

  const visibleAiHint =
    aiHint &&
    searchQuery.trim().length >= 3 &&
    aiHint.originalQuery === searchQuery.trim()
      ? aiHint
      : null;

  return (
    <div className="space-y-4 select-none pb-12">
      {/* 1. ACADEMIC MINI BANNER (Chuẩn nhận diện Thư viện UTH) */}
      <section
        aria-label="Giới thiệu Kho sách UTH"
        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#002e32] via-[#00474b] to-[#002528] text-white p-4 sm:p-5 shadow-sm border border-teal-800"
      >
        {/* Họa tiết quầng sáng học thuật */}
        <div className="absolute -top-12 -right-12 w-44 h-44 bg-teal-400/15 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute -bottom-12 -left-12 w-44 h-44 bg-amber-400/10 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 space-y-3">
          {/* Breadcrumb nhỏ */}
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-teal-200/90 flex-wrap">
            <button
              type="button"
              onClick={() => onNavigateTab && onNavigateTab('home')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Trang chủ
            </button>
            <span className="text-teal-400/60">/</span>
            <span className="text-teal-100 font-bold">Kho giáo trình & Sách UTH</span>
            {selectedCategory !== 'ALL' && (
              <>
                <span className="text-teal-400/60">/</span>
                <span className="text-amber-300 font-bold">{selectedCategory}</span>
              </>
            )}
          </div>

          <div>
            <h1 className="text-base sm:text-xl font-black text-white tracking-tight flex items-center gap-2">
              <GraduationCap className="w-5 h-5 text-amber-300 shrink-0" />
              <span>Kho Giáo Trình & Tài Liệu UTH</span>
            </h1>
            <p className="mt-1 text-xs text-teal-100/90 leading-relaxed font-medium">
              Tra cứu nguồn tài liệu phục vụ giảng dạy, liên thông dữ liệu sách 3 cơ sở Thư viện Đại học GTVT TP.HCM.
            </p>
          </div>

          {/* 3 Chỉ số nhanh */}
          <div className="grid grid-cols-3 gap-2 pt-1 text-center">
            <div className="bg-white/10 backdrop-blur-sm rounded-xl py-1.5 px-2 border border-white/10">
              <span className="block text-[9px] font-bold text-teal-200 uppercase">Tài liệu</span>
              <strong className="text-xs font-black text-white font-mono">
                {(filterStats?.totalBooks ?? (usingLiveServer && !hasActiveFilters ? totalResultsCount : books.length)).toLocaleString('vi-VN')}+
              </strong>
            </div>
            <div className="bg-white/10 backdrop-blur-sm rounded-xl py-1.5 px-2 border border-white/10">
              <span className="block text-[9px] font-bold text-teal-200 uppercase">Mạng lưới</span>
              <strong className="text-xs font-black text-teal-100 font-mono">3 Cơ sở</strong>
            </div>
            <div className="bg-white/10 backdrop-blur-sm rounded-xl py-1.5 px-2 border border-white/10">
              <span className="block text-[9px] font-bold text-amber-300 uppercase">Hạn mức mượn</span>
              <strong className="text-xs font-black text-amber-300 font-mono">20 cuốn / SV</strong>
            </div>
          </div>

          {/* Dải từ khóa tìm kiếm nhanh */}
          <div className="pt-2 border-t border-white/15 flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-bold text-teal-200 flex items-center gap-1 shrink-0">
              <Sparkles className="w-3 h-3 text-amber-300" />
              <span>Tìm nhanh:</span>
            </span>
            {QUICK_KEYWORDS.map((kw) => (
              <button
                key={kw}
                type="button"
                onClick={() => setSearchQuery(kw)}
                className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all cursor-pointer font-medium ${
                  searchQuery === kw
                    ? 'bg-amber-400 text-slate-950 border-amber-300 font-black shadow-sm'
                    : 'bg-white/10 hover:bg-white/20 text-teal-100 border-white/15'
                }`}
              >
                {kw}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 2. THANH TÌM KIẾM, GIỌNG NÓI & NÚT BỘ LỌC (SearchBar gọn không che viewport) */}
      <div className="sticky top-14 z-20 bg-[#f4f8f7]/95 backdrop-blur-md pt-1 pb-1.5">
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              onClear={() => {
                setSearchQuery('');
                setAiHint(null);
              }}
              placeholder="Tìm tên giáo trình, tác giả, mã tài liệu UTH..."
              onOpenFilter={() => setIsFilterOpen(true)}
              activeFilterCount={activeFilterCount}
            />
          </div>
          <button
            type="button"
            onClick={handleToggleVoiceSearch}
            className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 transition-all cursor-pointer shadow-sm ${
              isListening
                ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                : 'bg-white text-[#00666b] border-slate-200 hover:border-[#00666b]'
            }`}
            aria-label={isListening ? 'Dừng tìm kiếm giọng nói' : 'Tìm kiếm bằng giọng nói'}
            title="Tìm kiếm bằng giọng nói (Tiếng Việt)"
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Trạng thái tìm kiếm giọng nói, gợi ý AI & lịch sử tìm kiếm (nằm ngoài sticky để không chiếm màn hình) */}
      {(voiceNotice || visibleAiHint || (recentSearches.length > 0 && !searchQuery.trim())) && (
        <div className="space-y-2">
          {voiceNotice && (
            <div
              role="status"
              className="px-3 py-1.5 rounded-xl bg-teal-50 border border-teal-200 text-[11px] font-medium text-[#00666b] flex items-center justify-between gap-2"
            >
              <span className="truncate">{voiceNotice}</span>
              <button
                type="button"
                onClick={() => setVoiceNotice('')}
                className="text-slate-400 hover:text-slate-600 shrink-0 cursor-pointer"
                aria-label="Đóng thông báo giọng nói"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Gợi ý sửa lỗi / mở rộng từ khóa AI Search */}
          {visibleAiHint && (
            <div className="px-3 py-2 rounded-xl bg-teal-50/90 border border-teal-200/80 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <Sparkles className="w-3.5 h-3.5 text-[#00666b] shrink-0" />
                <span className="text-slate-600 truncate">
                  Ý bạn là{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery(visibleAiHint.correctedQuery);
                      if (visibleAiHint.category && visibleAiHint.category !== 'ALL') {
                        setSelectedCategory(visibleAiHint.category);
                      }
                      setAiHint(null);
                    }}
                    className="font-bold text-[#00666b] underline cursor-pointer"
                  >
                    {visibleAiHint.correctedQuery}
                  </button>
                  ?
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAiHint(null)}
                className="text-slate-400 hover:text-slate-600 shrink-0 cursor-pointer"
                aria-label="Ẩn gợi ý AI"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Lịch sử tìm kiếm gần đây (Recent Searches) */}
          {recentSearches.length > 0 && !searchQuery.trim() && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-400 uppercase shrink-0">
                <Clock className="w-3 h-3" />
                Gần đây:
              </span>
              {recentSearches.map((kw) => (
                <span
                  key={kw}
                  className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-medium text-slate-700 shrink-0 shadow-sm"
                >
                  <button
                    type="button"
                    onClick={() => setSearchQuery(kw)}
                    className="hover:text-[#00666b] cursor-pointer"
                  >
                    {kw}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveRecentSearch(kw)}
                    className="text-slate-400 hover:text-rose-500 cursor-pointer"
                    aria-label={`Xóa từ khóa ${kw}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={handleClearAllRecentSearches}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold text-rose-600 hover:bg-rose-50 shrink-0 cursor-pointer"
                aria-label="Xóa hết lịch sử tìm kiếm"
              >
                <Trash2 className="w-3 h-3" />
                <span>Xóa hết</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3. KHUNG TRẠNG THÁI BỘ LỌC DUY NHẤT (chỉ hiện khi đang lọc/tìm kiếm/sắp xếp) */}
      {hasActiveFilters && (
      <section
        aria-label="Trạng thái bộ lọc đang áp dụng"
        className="flex flex-wrap items-center gap-1.5 p-2.5 bg-teal-50/70 rounded-xl border border-teal-200/70 text-xs"
      >
        <span className="font-bold text-[#00666B] text-[10px] uppercase tracking-wider flex items-center gap-1 shrink-0 mr-0.5">
          <Filter className="w-3 h-3" />
          <span>Đang lọc:</span>
        </span>

        {/* 1. Tình trạng sách */}
        {onlyAvailable ? (
          <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-900 border border-emerald-300 px-2.5 py-1 rounded-full text-[11px] font-semibold shadow-sm">
            <span>Còn sẵn trong kho</span>
            <button
              type="button"
              onClick={() => setOnlyAvailable(false)}
              className="hover:text-rose-600 cursor-pointer p-0.5"
              aria-label="Bỏ lọc còn sẵn"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setIsFilterOpen(true)}
            className="inline-flex items-center bg-white border border-slate-200 text-slate-600 hover:border-[#00666b] hover:text-[#00666b] px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors"
          >
            Tất cả sách
          </button>
        )}

        {/* 2. Chuyên ngành */}
        {selectedCategory !== 'ALL' ? (
          <span className="inline-flex items-center gap-1 bg-white border border-[#00666b] text-[#00666b] px-2.5 py-1 rounded-full text-[11px] font-semibold shadow-sm">
            <span className="max-w-[160px] truncate">{selectedCategory}</span>
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className="hover:text-rose-600 cursor-pointer p-0.5"
              aria-label="Bỏ lọc chuyên ngành"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setIsFilterOpen(true)}
            className="inline-flex items-center bg-white border border-slate-200 text-slate-600 hover:border-[#00666b] hover:text-[#00666b] px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors"
          >
            Tất cả chuyên ngành
          </button>
        )}

        {/* 3. Cơ sở */}
        {selectedCampus !== 'ALL' ? (
          <span className="inline-flex items-center gap-1 bg-white border border-[#00666b] text-[#00666b] px-2.5 py-1 rounded-full text-[11px] font-semibold shadow-sm">
            <span>{getCampusInfo(selectedCampus).name}</span>
            <button
              type="button"
              onClick={() => setSelectedCampus('ALL')}
              className="hover:text-rose-600 cursor-pointer p-0.5"
              aria-label="Bỏ lọc cơ sở"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setIsFilterOpen(true)}
            className="inline-flex items-center bg-white border border-slate-200 text-slate-600 hover:border-[#00666b] hover:text-[#00666b] px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors"
          >
            Tất cả cơ sở
          </button>
        )}

        {/* 4. Loại tài liệu */}
        {selectedType !== 'ALL' ? (
          <span className="inline-flex items-center gap-1 bg-white border border-[#00666b] text-[#00666b] px-2.5 py-1 rounded-full text-[11px] font-semibold shadow-sm">
            <span className="max-w-[140px] truncate">{selectedType}</span>
            <button
              type="button"
              onClick={() => setSelectedType('ALL')}
              className="hover:text-rose-600 cursor-pointer p-0.5"
              aria-label="Bỏ lọc loại tài liệu"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setIsFilterOpen(true)}
            className="inline-flex items-center bg-white border border-slate-200 text-slate-600 hover:border-[#00666b] hover:text-[#00666b] px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors"
          >
            Tất cả loại tài liệu
          </button>
        )}

        {searchQuery.trim() && (
          <span className="inline-flex items-center gap-1 bg-white border border-teal-300 text-teal-900 px-2.5 py-1 rounded-full text-[11px] font-semibold shadow-sm">
            <span className="max-w-[120px] truncate">&quot;{searchQuery.trim()}&quot;</span>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="hover:text-rose-600 cursor-pointer p-0.5"
              aria-label="Bỏ từ khóa tìm kiếm"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        )}

        {sortBy !== 'default' && (
          <span className="inline-flex items-center gap-1 bg-white border border-teal-300 text-teal-900 px-2.5 py-1 rounded-full text-[11px] font-semibold shadow-sm">
            <span>
              {sortBy === 'newest' && 'Mới xuất bản'}
              {sortBy === 'available' && 'Còn nhiều bản'}
              {sortBy === 'borrowCount' && 'Mượn nhiều'}
              {sortBy === 'title' && 'Tên A-Z'}
            </span>
            <button
              type="button"
              onClick={() => setSortBy('default')}
              className="hover:text-rose-600 cursor-pointer p-0.5"
              aria-label="Bỏ sắp xếp"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        )}

        <button
          type="button"
          onClick={handleResetFilters}
          className="ml-auto inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-full transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Xóa tất cả</span>
        </button>
      </section>
      )}

      {/* 5. THANH CÔNG CỤ KẾT QUẢ & CHUYỂN ĐỔI CHẾ ĐỘ HIỂN THỊ (Result & View Toolbar) */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-b border-slate-200/80 pb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <BookOpen className="w-4 h-4 text-[#00666B] shrink-0" />
          <h2 className="text-xs sm:text-sm font-bold text-slate-800 tracking-tight whitespace-nowrap">
            Kết quả ({totalResultsCount.toLocaleString('vi-VN')})
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Quick Sort Dropdown thu nhỏ */}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="text-[11px] bg-white border border-slate-200 rounded-lg px-2 py-1 text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-[#00666b] cursor-pointer"
            aria-label="Sắp xếp kết quả"
          >
            <option value="default">Mặc định</option>
            <option value="borrowCount">Mượn nhiều nhất</option>
            <option value="newest">Mới xuất bản</option>
            <option value="available">Còn nhiều bản</option>
            <option value="title">Tên sách A–Z</option>
          </select>

          {/* Toggle View Mode: Grid (Lưới) vs Compact (Danh sách rút gọn) */}
          <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1 rounded-md transition-colors cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-[#00666b] text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Xem dạng lưới"
              aria-label="Xem dạng lưới"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('compact')}
              className={`p-1 rounded-md transition-colors cursor-pointer ${
                viewMode === 'compact'
                  ? 'bg-[#00666b] text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Xem dạng danh sách gọn"
              aria-label="Xem dạng danh sách gọn"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {!isLoading && (booksError || fetchError) && (
        <div className="space-y-2">
          <DataLoadError
            message={
              typeof booksError === 'string' && booksError
                ? booksError
                : 'Không thể kết nối máy chủ thư viện để cập nhật danh sách sách mới nhất.'
            }
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setFetchError(false);
                onRetryBooks?.();
                setRetryTick((n) => n + 1);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 hover:bg-amber-50 text-xs font-bold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Thử lại</span>
            </button>
          </div>
        </div>
      )}

      {!isLoading && displayedBooks.length > 0 && isFallbackSearch && searchQuery.trim() && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 flex items-center justify-center">
          <button
            type="button"
            onClick={handleClearFiltersKeepSearch}
            aria-label={`Tìm "${searchQuery.trim()}" trên toàn bộ kho sách`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold shadow-sm transition-colors cursor-pointer"
          >
            Tìm &quot;{searchQuery.trim()}&quot; trên toàn bộ kho sách
          </button>
        </div>
      )}

      {/* 6. LƯỚI SÁCH, SKELETON LOADING HOẶC TRẠNG THÁI RỖNG (Empty State) */}
      {isLoading ? (
        viewMode === 'compact' ? (
          <div className="space-y-2.5">
            {[1, 2, 3, 4].map((i) => (
              <BookCardSkeleton key={i} variant="compact" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 gap-3 md:gap-4">
            {[1, 2, 3, 4].map((i) => (
              <BookCardSkeleton key={i} variant="grid" />
            ))}
          </div>
        )
      ) : displayedBooks.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-teal-50 text-[#00666B] flex items-center justify-center mx-auto">
            <BookOpen className="w-6 h-6 stroke-[1.8]" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-800">
              Không tìm thấy tài liệu phù hợp
            </h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
              {searchQuery.trim() && activeFilterCount > 0
                ? `Không có sách khớp từ khóa "${searchQuery.trim()}" trong nhóm bộ lọc đang bật.`
                : 'Thử tìm kiếm với từ khóa khác hoặc đặt lại các tiêu chí bộ lọc để xem toàn bộ danh mục tài liệu UTH.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {searchQuery.trim() && activeFilterCount > 0 && (
              <button
                type="button"
                onClick={handleClearFiltersKeepSearch}
                aria-label={`Tìm "${searchQuery.trim()}" trên toàn bộ kho sách`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold shadow-sm transition-colors cursor-pointer"
              >
                <span>Tìm &quot;{searchQuery.trim()}&quot; trên toàn bộ kho sách</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00666b] text-white text-xs font-bold shadow-sm hover:bg-[#005458] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Đặt lại tất cả bộ lọc</span>
            </button>
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        <div
          className={`grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 gap-3 md:gap-4 items-stretch transition-opacity ${
            isFetching ? 'opacity-65' : ''
          }`}
        >
          {displayedBooks.map((book) => {
            const isSelected = cartItems.some((c) => String(c.id) === String(book.id));
            const isAlreadyBorrowed = borrowedBookIds.some(
              (id) => String(id) === String(book.id)
            );
            return (
              <div key={book.id} className="relative h-full">
                <MobileBookCard
                  book={book}
                  onAddToCart={handleSafeAddToCart}
                  onViewDetail={onViewDetail}
                  isInCart={isSelected}
                  isAlreadyBorrowed={isAlreadyBorrowed}
                  viewMode="grid"
                />
              </div>
            );
          })}
        </div>
      ) : (
        <div className={`space-y-2.5 transition-opacity ${isFetching ? 'opacity-65' : ''}`}>
          {displayedBooks.map((book) => {
            const isSelected = cartItems.some((c) => String(c.id) === String(book.id));
            const isAlreadyBorrowed = borrowedBookIds.some(
              (id) => String(id) === String(book.id)
            );
            return (
              <MobileBookCard
                key={book.id}
                book={book}
                onAddToCart={handleSafeAddToCart}
                onViewDetail={onViewDetail}
                isInCart={isSelected}
                isAlreadyBorrowed={isAlreadyBorrowed}
                viewMode="compact"
              />
            );
          })}
        </div>
      )}

      {/* Thanh phân trang chuẩn Mobile (Pagination) */}
      {!isLoading && totalPages > 1 && (
        <div className="bg-white rounded-2xl border border-slate-200/90 p-3 shadow-sm flex flex-col items-center gap-2.5">
          <div className="text-[11px] text-slate-500 font-medium tabular-nums">
            Trang <strong className="text-slate-800 font-bold">{safeCurrentPage}</strong> /{' '}
            <strong>{totalPages}</strong> · Tổng{' '}
            <strong>{totalResultsCount.toLocaleString('vi-VN')}</strong> tài liệu
          </div>

          <div className="flex items-center justify-center gap-1 flex-wrap" aria-label="Điều hướng phân trang">
            <button
              type="button"
              onClick={() => handlePageChange(1)}
              disabled={safeCurrentPage === 1 || isFetching}
              className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-teal-50 hover:text-[#00666b] hover:border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              aria-label="Về trang đầu"
              title="Về trang đầu"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => handlePageChange(safeCurrentPage - 1)}
              disabled={safeCurrentPage === 1 || isFetching}
              className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-teal-50 hover:text-[#00666b] hover:border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              aria-label="Trang trước"
              title="Trang trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {getPageNumbers().map((pageNum, idx) =>
              pageNum === '...' ? (
                <span
                  key={`ellipsis-${idx}`}
                  className="w-7 h-8 flex items-center justify-center text-slate-400 font-bold text-xs select-none"
                >
                  ...
                </span>
              ) : (
                <button
                  key={pageNum}
                  type="button"
                  disabled={isFetching}
                  onClick={() => handlePageChange(pageNum)}
                  className={`min-w-[32px] h-8 px-1.5 rounded-lg font-bold text-xs transition-all cursor-pointer tabular-nums disabled:opacity-60 ${
                    pageNum === safeCurrentPage
                      ? 'bg-[#00666b] text-white shadow-sm'
                      : 'border border-slate-200 text-slate-700 hover:bg-teal-50 hover:text-[#00666b] hover:border-teal-200'
                  }`}
                  aria-current={pageNum === safeCurrentPage ? 'page' : undefined}
                >
                  {pageNum}
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => handlePageChange(safeCurrentPage + 1)}
              disabled={safeCurrentPage === totalPages || isFetching}
              className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-teal-50 hover:text-[#00666b] hover:border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              aria-label="Trang sau"
              title="Trang sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => handlePageChange(totalPages)}
              disabled={safeCurrentPage === totalPages || isFetching}
              className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-teal-50 hover:text-[#00666b] hover:border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              aria-label="Đến trang cuối"
              title="Đến trang cuối"
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 7. BOTTOM SHEET BỘ LỌC NÂNG CAO (FilterModalMobile) */}
      <FilterModalMobile
        isOpen={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        categories={categories}
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
        onlyAvailable={onlyAvailable}
        onToggleOnlyAvailable={setOnlyAvailable}
        documentTypes={filterStats?.documentTypes}
        selectedType={selectedType}
        onSelectType={setSelectedType}
        campuses={filterStats?.campuses}
        selectedCampus={selectedCampus}
        onSelectCampus={setSelectedCampus}
        sortBy={sortBy}
        onChangeSortBy={setSortBy}
        onResetFilters={handleClearFiltersKeepSearch}
        hasActiveFilters={activeFilterCount > 0}
        totalResults={totalResultsCount}
      />
    </div>
  );
}
