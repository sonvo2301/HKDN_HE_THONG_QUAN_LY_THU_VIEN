import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  History,
  MapPin,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { borrowApi } from '../services/borrowApi';
import {
  getStoredStudentProfile,
  hasValidAuthToken,
  mapReturnedHistoryItemsFromOrders,
} from '../utils/studentSession';
import { normalizeCampusCode } from '../utils/campusStock';
import DataLoadError from '../components/common/DataLoadError';
import LoanCardSkeleton from '../components/responsive/LoanCardSkeleton';

/**
 * LoanHistoryPage - Trang Lịch sử mượn trả & Đối soát tiền phạt cho Mobile/Tablet (TV2)
 * Đồng bộ quy tắc nghiệp vụ UTH (BR02 45 ngày, BR04 phạt 5.000đ/ngày) và bảng màu #00666b.
 */
const INITIAL_HISTORY = [
  {
    id: 'H-01',
    orderCode: 'PM-UTH-2026-061',
    receiptCode: 'BL-UTH-26-8812',
    title: 'Giải tích 1 - Giáo trình Đại học GTVT',
    code: 'CB-GT1-012',
    author: 'TS. Đặng Văn Minh',
    category: 'CƠ BẢN',
    borrowDate: '10/10/2026',
    dueDate: '24/10/2026',
    actualReturnDate: '23/10/2026',
    campus: 'Cơ sở 1 - Võ Oanh (Bình Thạnh)',
    librarian: 'Nguyễn Thị Mai (TT-04)',
    bookCondition: 'Nguyên vẹn tem mã vạch',
    overdueDays: 0,
    fineAmount: 0,
    finePaid: true,
    status: 'ON_TIME', // ON_TIME | LATE | CANCELLED
    note: 'Tình trạng sách nguyên vẹn khi trả tại quầy Pick & Go.',
  },
  {
    id: 'H-02',
    orderCode: 'PM-UTH-2026-048',
    receiptCode: 'BL-UTH-26-8204',
    title: 'Cơ sở dữ liệu phân tán & SQL Server',
    code: 'CNTT-DB-009',
    author: 'ThS. Hoàng Anh Tuấn',
    category: 'CÔNG NGHỆ THÔNG TIN',
    borrowDate: '22/09/2026',
    dueDate: '06/10/2026',
    actualReturnDate: '09/10/2026',
    campus: 'Cơ sở 1 - Võ Oanh (Bình Thạnh)',
    librarian: 'Trần Văn Hùng (TT-02)',
    bookCondition: 'Tốt, sạch sẽ',
    overdueDays: 3,
    fineAmount: 15000, // 3 ngày * 5.000đ (BR04)
    finePaid: true,
    paymentMethod: 'Chuyển khoản QR',
    status: 'LATE',
    note: 'Trễ 3 ngày theo quy định BR04 (5.000đ/ngày), đã hoàn tất đối soát.',
  },
  {
    id: 'H-03',
    orderCode: 'PM-UTH-2026-035',
    receiptCode: 'BL-UTH-26-7641',
    title: 'Vận tải đa phương thức và Cảng biển',
    code: 'LG-VT-015',
    author: 'PGS.TS Nguyễn Hữu Phước',
    category: 'LOGISTICS',
    borrowDate: '05/09/2026',
    dueDate: '19/09/2026',
    actualReturnDate: '18/09/2026',
    campus: 'Cơ sở 2 - Thủ Đức',
    librarian: 'Lê Hoàng Yến (TT-07)',
    bookCondition: 'Nguyên bản',
    overdueDays: 0,
    fineAmount: 0,
    finePaid: true,
    status: 'ON_TIME',
    note: 'Trả đúng hạn tại quầy tiếp nhận Cơ sở 2.',
  },
  {
    id: 'H-04',
    orderCode: 'DH-UTH-2026-029',
    receiptCode: '—',
    title: 'Kinh tế vận tải biển quốc tế',
    code: 'KT-VTB-007',
    author: 'TS. Vũ Thị Lan',
    category: 'KINH TẾ',
    borrowDate: '28/08/2026',
    dueDate: '—',
    actualReturnDate: '—',
    campus: 'Cơ sở 3 - Quận 12',
    librarian: '—',
    bookCondition: '—',
    overdueDays: 0,
    fineAmount: 0,
    finePaid: true,
    status: 'CANCELLED',
    note: 'Sinh viên hủy đơn đặt trước giờ hẹn lấy tại quầy.',
  },
];

const HISTORY_FILTERS = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'ON_TIME', label: 'Đúng hạn' },
  { id: 'LATE', label: 'Trả trễ' },
  { id: 'IN_PROGRESS', label: 'Đang xử lý' },
  { id: 'CANCELLED', label: 'Đã hủy' },
];

const CAMPUS_FILTERS = [
  { id: 'ALL', label: 'Tất cả cơ sở' },
  { id: 'CS1', label: 'CS1 · Bình Thạnh' },
  { id: 'CS2', label: 'CS2 · Thủ Đức' },
  { id: 'CS3', label: 'CS3 · Quận 12' },
];

const HISTORY_BADGE_MAP = {
  ON_TIME: {
    label: 'Trả đúng hạn',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: CheckCircle2,
  },
  LATE: {
    label: 'Trả trễ hạn',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: AlertCircle,
  },
  IN_PROGRESS: {
    label: 'Đang xử lý / Mượn',
    badgeClass: 'bg-teal-50 text-[#00666b] border-teal-200',
    icon: Clock,
  },
  CANCELLED: {
    label: 'Đã hủy đơn',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    icon: XCircle,
  },
};

export default function LoanHistoryPage({
  onBorrowAgain,
  onShowToast,
  onModalOpenChange,
  onNavigateLoans,
}) {
  const studentProfile = getStoredStudentProfile();
  const [history, setHistory] = useState(INITIAL_HISTORY);
  const [unpaidFineTotal, setUnpaidFineTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [dataLoadError, setDataLoadError] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [campusFilter, setCampusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedReceipt, setSelectedReceipt] = useState(null);

  useEffect(() => {
    const isReceiptOpen = Boolean(selectedReceipt);
    onModalOpenChange?.(isReceiptOpen);
    if (!isReceiptOpen) return undefined;

    const prevOverflow =
      typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSelectedReceipt(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      if (typeof document !== 'undefined') {
        document.body.style.overflow = prevOverflow;
      }
      window.removeEventListener('keydown', handleKeyDown);
      onModalOpenChange?.(false);
    };
  }, [selectedReceipt, onModalOpenChange]);

  const fetchHistorySnapshot = () => {
    const ordersPromise = borrowApi.getMyOrders();
    const finesPromise = borrowApi.getMyFines();
    return Promise.all([ordersPromise, finesPromise]);
  };

  // Kết nối API động borrowApi.getMyOrders() & getMyFines() -> tách từng cuốn đã trả & xếp mới trả nhất lên đầu
  useEffect(() => {
    let cancelled = false;
    const loadHistory = () => {
      fetchHistorySnapshot()
        .then(([data, finesData]) => {
          if (cancelled) return;
          setDataLoadError(false);
          const mapped = mapReturnedHistoryItemsFromOrders(data);
          setHistory(mapped.length > 0 || hasValidAuthToken() ? mapped : INITIAL_HISTORY);
          if (Array.isArray(finesData)) {
            const totalUnpaid = finesData
              .filter((f) => f?.status === 'UNPAID')
              .reduce((sum, f) => sum + (Number(f.totalAmount ?? f.amount ?? 0) || 0), 0);
            setUnpaidFineTotal(totalUnpaid);
          }
          setIsLoading(false);
        })
        .catch(() => {
          if (!cancelled) {
            setDataLoadError(true);
            setHistory(hasValidAuthToken() ? [] : INITIAL_HISTORY);
            setUnpaidFineTotal(0);
            setIsLoading(false);
          }
        });
    };

    loadHistory();
    window.addEventListener('uth-orders-changed', loadHistory);
    return () => {
      cancelled = true;
      window.removeEventListener('uth-orders-changed', loadHistory);
    };
  }, []);

  const handleRefreshHistory = () => {
    setIsLoading(true);
    fetchHistorySnapshot()
      .then(([data, finesData]) => {
        setDataLoadError(false);
        const mapped = mapReturnedHistoryItemsFromOrders(data);
        setHistory(mapped.length > 0 || hasValidAuthToken() ? mapped : INITIAL_HISTORY);
        if (Array.isArray(finesData)) {
          const totalUnpaid = finesData
            .filter((f) => f?.status === 'UNPAID')
            .reduce((sum, f) => sum + (Number(f.totalAmount ?? f.amount ?? 0) || 0), 0);
          setUnpaidFineTotal(totalUnpaid);
        }
        setIsLoading(false);
        if (onShowToast) onShowToast('Đã cập nhật lịch sử mượn trả mới nhất!');
      })
      .catch(() => {
        setDataLoadError(true);
        setHistory(hasValidAuthToken() ? [] : INITIAL_HISTORY);
        setUnpaidFineTotal(0);
        setIsLoading(false);
        if (onShowToast) onShowToast('Không thể tải lịch sử mượn trả, vui lòng thử lại!');
      });
  };

  const summary = useMemo(() => {
    const total = history.length;
    const onTime = history.filter((h) => h.status === 'ON_TIME').length;
    const late = history.filter((h) => h.status === 'LATE').length;
    const completed = onTime + late;
    const onTimeRate = completed > 0 ? Math.round((onTime / completed) * 100) : 100;
    const totalFine = history.reduce((sum, h) => sum + (h.fineAmount || 0), 0);
    return { total, onTime, late, onTimeRate, totalFine };
  }, [history]);

  const filteredHistory = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return history.filter((item) => {
      const matchStatus = statusFilter === 'ALL' || item.status === statusFilter;
      const itemCampus = normalizeCampusCode(item.campusCode || item.campus) || 'CS1';
      const matchCampus = campusFilter === 'ALL' || itemCampus === campusFilter;
      const matchQuery =
        !query ||
        item.title?.toLowerCase().includes(query) ||
        item.code?.toLowerCase().includes(query) ||
        item.orderCode?.toLowerCase().includes(query) ||
        item.author?.toLowerCase().includes(query);
      return matchStatus && matchCampus && matchQuery;
    });
  }, [history, statusFilter, campusFilter, searchQuery]);

  const handleBorrowAgain = (item) => {
    if (!item || item.status === 'CANCELLED' || item.status === 'IN_PROGRESS') return;
    const hasBookId =
      item.bookId !== undefined && item.bookId !== null && item.bookId !== '';
    if (!hasBookId && !item.code) {
      onShowToast?.('Không xác định được mã tài liệu để mượn lại.');
      return;
    }
    if (onBorrowAgain) {
      onBorrowAgain({
        ...(hasBookId ? { id: item.bookId, bookId: item.bookId } : {}),
        documentCode: item.code,
        code: item.code,
        title: item.title,
        author: item.author,
        category: item.category,
      });
      return;
    }
    if (onShowToast) {
      onShowToast(`Đã thêm "${item.title}" vào giỏ mượn!`);
    }
  };

  const handleShareReceipt = async (receipt) => {
    if (!receipt) return;
    const returnDateDisplay = `${receipt.actualReturnDate}${
      receipt.actualReturnTime ? ` · ${receipt.actualReturnTime}` : ''
    }`;
    const summaryText = [
      `BIÊN LAI THƯ VIỆN UTH (${receipt.receiptCode || receipt.orderCode})`,
      `Giáo trình: ${receipt.title} (${receipt.code})`,
      `Ngày trả: ${returnDateDisplay} · Cơ sở: ${receipt.campus}`,
      `Phí phạt BR04: ${(receipt.fineAmount || 0).toLocaleString('vi-VN')} VNĐ`,
    ].join('\n');
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `Biên lai mượn trả UTH - ${receipt.orderCode}`,
          text: summaryText,
        });
        onShowToast?.('Đã chia sẻ thông tin biên lai điện tử!');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summaryText);
        onShowToast?.('Đã sao chép thông tin biên lai điện tử!');
        return;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      // Trình duyệt chặn clipboard
    }
    onShowToast?.('Không thể sao chép biên lai trên trình duyệt này.');
  };

  return (
    <div className="space-y-6 select-none font-sans">
      {dataLoadError && (
        <DataLoadError message="Không thể tải lịch sử mượn và đối soát tiền phạt." />
      )}
      {/* Header giới thiệu phong cách học thuật UTH */}
      <div className="relative rounded-3xl overflow-hidden shadow-xl border border-teal-800/40 bg-gradient-to-r from-[#00383b] via-[#004e53] to-[#00282b] text-white p-6 sm:p-8">
        <div className="absolute -top-20 -right-20 w-72 h-72 bg-teal-400/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-20 left-1/4 w-72 h-72 bg-emerald-400/10 rounded-full blur-3xl pointer-events-none" />
        <div
          className="absolute inset-0 opacity-[0.04] pointer-events-none bg-[radial-gradient(#fff_1px,transparent_1px)] [background-size:20px_20px]"
          aria-hidden="true"
        />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-teal-200 text-xs font-bold w-fit backdrop-blur-md shadow-sm">
              <History className="w-3.5 h-3.5" />
              <span>Nhật Ký Mượn Trả &amp; Đối Soát Tiền Phạt · Thư Viện UTH</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black font-heading tracking-tight text-white leading-tight">
              Lịch Sử Mượn Trả &amp; Biên Lai Phạt
            </h1>
            <p className="text-xs sm:text-sm text-teal-100/90 leading-relaxed font-normal">
              Tra cứu toàn bộ lịch sử các lượt mượn đã hoàn tất, phiếu hủy đơn và minh bạch công thức phạt 5.000đ/ngày/cuốn theo quy định BR04.
            </p>
          </div>
        </div>
      </div>

      {/* Thống kê tổng quan 4 cột trên Desktop */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 bg-white rounded-2xl border border-slate-200/90 shadow-sm">
          <span className="text-xs text-slate-500 font-medium block">Tổng lượt giao dịch</span>
          <strong className="text-xl font-black text-slate-900 tabular-nums mt-1 block">
            {summary.total} <span className="text-xs font-normal text-slate-400">lượt</span>
          </strong>
        </div>

        <div className="p-4 bg-white rounded-2xl border border-slate-200/90 shadow-sm">
          <span className="text-xs text-slate-500 font-medium block">Trả đúng hạn</span>
          <strong className="text-xl font-black text-emerald-600 tabular-nums mt-1 block">
            {summary.onTime} <span className="text-xs font-normal text-slate-400">lượt ({summary.onTimeRate}%)</span>
          </strong>
        </div>

        <div className="p-4 bg-white rounded-2xl border border-slate-200/90 shadow-sm">
          <span className="text-xs text-slate-500 font-medium block">Lượt trả trễ</span>
          <strong className="text-xl font-black text-amber-600 tabular-nums mt-1 block">
            {summary.late} <span className="text-xs font-normal text-slate-400">lượt</span>
          </strong>
        </div>

        <div className="p-4 bg-white rounded-2xl border border-slate-200/90 shadow-sm">
          <span className="text-xs text-slate-500 font-medium block">Dư nợ phạt hiện tại</span>
          <strong
            className={`text-xl font-black tabular-nums mt-1 block truncate ${
              unpaidFineTotal > 0 ? 'text-rose-600' : 'text-[#00666b]'
            }`}
          >
            {unpaidFineTotal.toLocaleString('vi-VN')} đ
          </strong>
          <span
            className={`text-[10px] font-semibold block mt-0.5 ${
              unpaidFineTotal > 0 ? 'text-rose-600' : 'text-emerald-700'
            }`}
          >
            {unpaidFineTotal > 0 ? 'Cần nộp phạt (BR01)' : 'Đủ điều kiện BR01'}
          </span>
        </div>
      </div>

      {/* Cảnh báo khoản phạt chưa thanh toán theo quy định BR01 (đồng bộ PC) */}
      {unpaidFineTotal > 0 && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 border border-rose-200 p-3.5 text-rose-900 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5 text-xs min-w-0">
              <div className="font-extrabold">
                Đang còn khoản phạt chưa thanh toán: {unpaidFineTotal.toLocaleString('vi-VN')} VNĐ
              </div>
              <p className="text-[11px] text-rose-800 leading-relaxed">
                Quyền đặt mượn mới đang tạm khóa (BR01). Biên lai phạt đã chốt vui lòng thanh toán trực tiếp tại quầy Thủ thư; nếu còn sách quá hạn đang giữ, bạn có thể mở mục Phiếu mượn để quét VietQR đóng phạt trực tuyến.
              </p>
            </div>
          </div>
          {onNavigateLoans && (
            <button
              type="button"
              onClick={onNavigateLoans}
              className="shrink-0 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer transition-colors"
            >
              Mở Phiếu mượn
            </button>
          )}
        </div>
      )}

      {/* Tìm kiếm & Bộ lọc */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 flex items-center">
            <Search className="w-4 h-4 absolute left-3.5 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên sách, tác giả, mã đơn..."
              className="w-full bg-white text-slate-800 placeholder-slate-400 pl-10 pr-9 py-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#00666b] shadow-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Xóa tìm kiếm"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={handleRefreshHistory}
            disabled={isLoading}
            className="shrink-0 h-[38px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-teal-50 hover:border-[#00666b]/40 text-slate-700 hover:text-[#00666b] text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-60"
            title="Làm mới lịch sử mượn trả"
            aria-label="Làm mới lịch sử mượn trả"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-[#00666b]' : ''}`} />
            <span className="hidden sm:inline">Làm mới</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          {HISTORY_FILTERS.map((filter) => {
            const count =
              filter.id === 'ALL'
                ? history.length
                : history.filter((h) => h.status === filter.id).length;
            const isActive = statusFilter === filter.id;
            return (
              <button
                key={filter.id}
                type="button"
                onClick={() => setStatusFilter(filter.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-[#00666b] text-white shadow-sm'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                {filter.label} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          {CAMPUS_FILTERS.map((campus) => {
            const isActive = campusFilter === campus.id;
            return (
              <button
                key={campus.id}
                type="button"
                onClick={() => setCampusFilter(campus.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer shrink-0 flex items-center gap-1 ${
                  isActive
                    ? 'bg-teal-50 text-[#00666b] border border-[#00666b]/40 shadow-xs'
                    : 'bg-white text-slate-500 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                <MapPin className="w-3 h-3 shrink-0" />
                <span>{campus.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Danh sách thẻ lịch sử (1 cột Mobile, 2 cột Tablet) */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <LoanCardSkeleton key={i} />
          ))}
        </div>
      ) : dataLoadError ? null : filteredHistory.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-xs font-semibold text-slate-700">Chưa có bản ghi lịch sử phù hợp.</p>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('ALL');
              setCampusFilter('ALL');
              setSearchQuery('');
            }}
            className="text-xs font-bold text-[#00666b] underline cursor-pointer"
          >
            Hiển thị tất cả lịch sử
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredHistory.map((item) => {
            const badge = HISTORY_BADGE_MAP[item.status] || HISTORY_BADGE_MAP.ON_TIME;
            const BadgeIcon = badge.icon;

            return (
              <article
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-sm flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-mono font-bold text-[#00666b] truncate">
                    {item.orderCode}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${badge.badgeClass}`}
                  >
                    <BadgeIcon className="w-3 h-3" />
                    <span>{badge.label}</span>
                  </span>
                </div>

                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                    {item.title}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {item.author} • <span className="font-mono">{item.code}</span>
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1 truncate">
                    <MapPin className="w-3 h-3 text-[#00666b] shrink-0" />
                    <span className="truncate">{item.campus}</span>
                  </p>
                </div>

                <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100 grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <span className="text-[10px] text-slate-400 flex items-center gap-1">
                      <Calendar className="w-3 h-3" /> Ngày mượn
                    </span>
                    <strong className="text-slate-700 block mt-0.5">{item.borrowDate}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Hạn trả
                    </span>
                    <strong className="text-slate-700 block mt-0.5">{item.dueDate}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Thực tế trả</span>
                    <strong className="text-slate-800 block mt-0.5">
                      {item.actualReturnDate}
                      {item.actualReturnTime ? ` · ${item.actualReturnTime}` : ''}
                    </strong>
                  </div>
                </div>

                {/* Khối đối soát tiền phạt */}
                <div
                  className={`rounded-xl p-2.5 border text-[11px] flex items-center justify-between gap-2 ${
                    item.fineAmount > 0
                      ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                      : 'bg-emerald-50/60 border-emerald-200/80 text-emerald-800'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Receipt className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {item.fineAmount > 0
                        ? `Trễ ${item.overdueDays} ngày (${item.paymentMethod || 'Đã nộp'})`
                        : 'Phí phạt: 0 VNĐ'}
                    </span>
                  </div>
                  <strong className="font-bold shrink-0">
                    {(Number(item.fineAmount) || 0).toLocaleString('vi-VN')} VNĐ
                  </strong>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <p className="text-[10px] text-slate-400 line-clamp-1 flex-1">{item.note}</p>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedReceipt(item)}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#00666b]" />
                      <span>Biên lai</span>
                    </button>
                    {item.status !== 'CANCELLED' &&
                      item.status !== 'IN_PROGRESS' &&
                      Boolean(item.bookId || item.code) && (
                        <button
                          type="button"
                          onClick={() => handleBorrowAgain(item)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-[#00666b] border border-teal-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Mượn lại</span>
                        </button>
                      )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal Biên lai điện tử & Đối soát phạt BR04 */}
      {selectedReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-receipt-title"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => setSelectedReceipt(null)}
          />
          <div className="relative z-10 w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="bg-gradient-to-r from-[#00383b] to-[#00666b] text-white px-5 py-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] font-mono text-teal-200 block">
                  BIÊN LAI THƯ VIỆN UTH · {selectedReceipt.receiptCode || '—'}
                </span>
                <h3 id="mobile-receipt-title" className="text-sm font-bold truncate">
                  {selectedReceipt.orderCode}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReceipt(null)}
                aria-label="Đóng biên lai"
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-[#f4f8f7] border border-teal-100 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] text-slate-500 block">Sinh viên thực hiện</span>
                  <strong className="text-slate-900">{studentProfile.fullName}</strong>
                </div>
                <span className="font-mono font-bold text-[#00666b] bg-white px-2.5 py-1 rounded-lg border border-teal-200">
                  {studentProfile.studentId}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                <div>
                  <span className="text-[10px] text-slate-400 block">Tài liệu mượn trả</span>
                  <strong className="text-slate-900">{selectedReceipt.title}</strong>
                  <span className="block text-[11px] font-mono text-slate-500 mt-0.5">
                    {selectedReceipt.code} · {selectedReceipt.author}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/70">
                  <div>
                    <span className="text-[10px] text-slate-400 block">Ngày mượn</span>
                    <strong className="text-slate-800">{selectedReceipt.borrowDate}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Hạn trả</span>
                    <strong className="text-slate-800">{selectedReceipt.dueDate}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Thực tế trả</span>
                    <strong className="text-slate-900">
                      {selectedReceipt.actualReturnDate}
                      {selectedReceipt.actualReturnTime
                        ? ` · ${selectedReceipt.actualReturnTime}`
                        : ''}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Điểm tiếp nhận:</span>
                  <span className="font-semibold text-slate-800 text-right">{selectedReceipt.campus}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Tình trạng sách:</span>
                  <span className="font-medium text-slate-700 text-right">{selectedReceipt.bookCondition || 'Đã đối soát'}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Thủ thư xác nhận:</span>
                  <span className="font-medium text-slate-700 text-right">{selectedReceipt.librarian || 'Thủ thư trực quầy'}</span>
                </div>
              </div>

              <div
                className={`p-3 rounded-xl border space-y-1 ${
                  selectedReceipt.fineAmount > 0
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>Đối soát phí phạt (BR04):</span>
                  <span className="font-mono">
                    {(Number(selectedReceipt.fineAmount) || 0).toLocaleString('vi-VN')} VNĐ
                  </span>
                </div>
                <p className="text-[11px] opacity-90">
                  {selectedReceipt.status === 'CANCELLED'
                    ? 'Đơn đặt đã được hủy trước khi nhận sách — Không phát sinh phí phạt.'
                    : selectedReceipt.overdueDays > 0
                    ? `Công thức: ${selectedReceipt.overdueDays} ngày × 5.000 VNĐ/ngày (${selectedReceipt.paymentMethod || 'Đã thanh toán'}).`
                    : 'Hoàn trả đúng hạn — Không phát sinh phí phạt (0 × 5.000 VNĐ).'}
                </p>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 px-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Chứng từ điện tử hợp lệ tại hệ thống Thư viện UTH.</span>
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedReceipt(null)}
                className="py-2.5 px-3.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => handleShareReceipt(selectedReceipt)}
                className="flex-1 py-2.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-[#00666b] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Chia sẻ</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-2.5 rounded-xl bg-[#00666b] hover:bg-[#005458] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>In biên lai</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

