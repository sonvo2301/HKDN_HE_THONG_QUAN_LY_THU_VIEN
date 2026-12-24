import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Lock,
  MapPin,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { borrowApi } from '../../services/borrowApi';
import {
  returnApi,
  LATE_FINE_PER_DAY,
  MAX_RENEWALS_ALLOWED,
  computeConsolidatedReturnFinePreview,
  computeLoanOverdueForDate,
} from '../../services/returnApi';
import { mapLoanFromApi, hasValidAuthToken, resolveLoanCategory } from '../../utils/studentSession';
import {
  getLocalIsoDate,
  getTimeSlotStatus,
  getFirstAvailableSlot,
  normalizeCampusCode,
  getCampusInfo,
} from '../../utils/campusStock';
import LoanCardSkeleton from './LoanCardSkeleton';
import DataLoadError from '../common/DataLoadError';
import OverdueFineQrModal from '../common/OverdueFineQrModal';
import RenewBooksModal from '../common/RenewBooksModal';

function formatGraceRemaining(graceUntil, nowMs = Date.now()) {
  if (!graceUntil) return '';
  const target = new Date(graceUntil).getTime();
  if (Number.isNaN(target)) return '';
  const diffMs = Math.max(0, target - nowMs);
  if (diffMs <= 0) return 'Đã hết 24h';
  const totalMins = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${hours}g ${String(mins).padStart(2, '0')}p`;
}

function buildPendingReturnTicketMap(returnTickets) {
  const map = new Map();
  if (!Array.isArray(returnTickets)) return map;
  for (const ticket of returnTickets) {
    if (!ticket || !['PENDING_RETURN', 'PENDING_VERIFICATION'].includes(ticket.status)) {
      continue;
    }
    const ids = Array.isArray(ticket.borrowDetailIds) ? ticket.borrowDetailIds : [];
    for (const rawId of ids) {
      const key = Number(rawId);
      if (Number.isFinite(key) && !map.has(key)) {
        map.set(key, ticket);
      }
    }
  }
  return map;
}

const MOBILE_RETURN_TIME_SLOTS = [
  { id: 'morning', value: '07:30 - 11:30', label: '07:30 - 11:30', startMinutes: 7 * 60 + 30, cs1Only: false },
  { id: 'afternoon', value: '14:00 - 16:30', label: '14:00 - 16:30', startMinutes: 14 * 60, cs1Only: false },
  { id: 'evening', value: '17:00 - 20:00', label: '17:00 - 20:00 (Chỉ CS1)', startMinutes: 17 * 60, cs1Only: true },
];

/**
 * LoansCardListMobile - Danh sách tài liệu đang mượn & phiếu mượn dạng thẻ cho Mobile/Tablet (TV2)
 * Đồng bộ dữ liệu, quy tắc nghiệp vụ (BR01, BR02, BR03, BR04, BR06) và bảng màu #00666b với LoansTableViewPC (TV3).
 */
const INITIAL_LOANS = [
  {
    id: 1,
    bookId: 101,
    orderCode: 'PM-UTH-2026-089',
    title: 'Lập trình Python từ cơ bản đến nâng cao',
    code: 'CNTT-PY-001',
    author: 'TS. Nguyễn Văn A',
    category: 'CÔNG NGHỆ THÔNG TIN',
    publisher: 'NXB Đại học Quốc gia TP.HCM',
    publishYear: 2024,
    borrowDate: '28/10/2026',
    dueDate: '11/11/2026',
    totalDurationDays: 45,
    elapsedDays: 6,
    renewCount: 0,
    daysLeft: 8,
    status: 'NORMAL', // NORMAL | WARNING | OVERDUE
    campus: 'Cơ sở 1 (Số 2 Võ Oanh, P.25, Bình Thạnh)',
    shelfLocation: 'Khu CNTT · Kệ A2 - Tầng 3',
    callNumber: '681.31 CNTT 2024',
    coverBg: '#0f4c81',
    copyBarcode: 'UTH-BC-10101',
    librarian: 'Nguyễn Thị Mai (Mã NV: TT-04)',
  },
  {
    id: 2,
    bookId: 102,
    orderCode: 'PM-UTH-2026-089',
    title: 'Kinh tế học vi mô ứng dụng',
    code: 'KT-VM-002',
    author: 'PGS.TS Trần Thị B',
    category: 'KINH TẾ',
    publisher: 'NXB Kinh tế TP.HCM',
    publishYear: 2023,
    borrowDate: '25/10/2026',
    dueDate: '10/11/2026',
    totalDurationDays: 52,
    elapsedDays: 19,
    renewCount: 1,
    daysLeft: 2,
    status: 'WARNING',
    campus: 'Cơ sở 1 (Số 2 Võ Oanh, P.25, Bình Thạnh)',
    shelfLocation: 'Khu Kinh tế · Kệ B1 - Tầng 1',
    callNumber: '338.5 KT 2023',
    coverBg: '#065f46',
    copyBarcode: 'UTH-BC-10204',
    librarian: 'Nguyễn Thị Mai (Mã NV: TT-04)',
  },
  {
    id: 3,
    bookId: 103,
    orderCode: 'PM-UTH-2026-072',
    title: 'Quản trị Logistics và Chuỗi cung ứng toàn cầu',
    code: 'LG-SCM-003',
    author: 'TS. Lê Hoàng Nam',
    category: 'LOGISTICS',
    publisher: 'NXB Giao thông Vận tải',
    publishYear: 2024,
    borrowDate: '15/10/2026',
    dueDate: '29/10/2026',
    totalDurationDays: 45,
    elapsedDays: 20,
    renewCount: 0,
    daysLeft: -6,
    status: 'OVERDUE',
    fineAmount: 30000,
    campus: 'Cơ sở 1 (Số 2 Võ Oanh, P.25, Bình Thạnh)',
    shelfLocation: 'Khu Logistics · Kệ C3 - Tầng 2',
    callNumber: '658.7 LOG 2024',
    coverBg: '#991b1b',
    copyBarcode: 'UTH-BC-10309',
    librarian: 'Trần Văn Hùng (Mã NV: TT-02)',
  },
  {
    id: 4,
    bookId: 104,
    orderCode: 'PM-UTH-2026-089',
    title: 'Cơ học kết cấu và Kháng chấn công trình cầu',
    code: 'XD-CK-004',
    author: 'ThS. Phạm Quốc Tuấn',
    category: 'XÂY DỰNG',
    publisher: 'NXB Xây dựng',
    publishYear: 2023,
    borrowDate: '01/11/2026',
    dueDate: '15/11/2026',
    totalDurationDays: 45,
    elapsedDays: 2,
    renewCount: 0,
    daysLeft: 12,
    status: 'NORMAL',
    campus: 'Cơ sở 2 (Số 10 Đường số 12, P. An Khánh, Thủ Đức)',
    shelfLocation: 'Khu Xây dựng · Kệ D2 - Tầng 4',
    callNumber: '624.17 XD 2023',
    coverBg: '#374151',
    copyBarcode: 'UTH-BC-10402',
    librarian: 'Lê Thu Trang (Mã NV: TT-05)',
  },
];

const STATUS_FILTERS = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'PREPARING', label: 'Đơn chờ soạn' },
  { id: 'READY_FOR_PICKUP', label: 'Đơn sẵn sàng lấy' },
  { id: 'BORROWED', label: 'Đơn đang mượn' },
];

const STATUS_BADGE_MAP = {
  PENDING_PICKUP: {
    label: 'Chờ nhận tại quầy',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    accentBorder: 'border-sky-200',
  },
  NORMAL: {
    label: 'Đang mượn',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    accentBorder: 'border-slate-200',
  },
  WARNING: {
    label: 'Sắp hết hạn',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    accentBorder: 'border-amber-200',
  },
  PENDING_RETURN: {
    label: 'Đang hẹn trả',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    accentBorder: 'border-amber-300',
  },
  GRACE_24H: {
    label: 'Đã đóng phạt · 24h',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    accentBorder: 'border-amber-300',
  },
  OVERDUE: {
    label: 'Quá hạn',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    accentBorder: 'border-rose-200',
  },
  RETURNED: {
    label: 'Đã trả thành công',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    accentBorder: 'border-emerald-200',
  },
  LOST: {
    label: 'Báo mất',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    accentBorder: 'border-slate-200',
  },
};

const INITIAL_PENDING_ORDERS = [
  {
    id: 'ORD-089',
    orderCode: 'DH-UTH-2026-089',
    code: 'DH-UTH-2026-089',
    campus: 'Cơ sở 1 (Số 2 Võ Oanh, P.25, Bình Thạnh)',
    pickupDate: 'Hôm nay (07:30 – 20:30)',
    status: 'READY_FOR_PICKUP',
    books: [
      { title: 'Nhập môn Trí tuệ nhân tạo & Học máy', code: 'CNTT-AI-005' },
      { title: 'Khai phá dữ liệu lớn với Spark', code: 'CNTT-BD-006' },
    ],
  },
];

const ORDER_STATUS_UI = {
  NEW: { label: 'Chờ soạn', badgeClass: 'bg-sky-50 text-sky-800 border border-sky-200' },
  PROCESSING: { label: 'Đang soạn sách', badgeClass: 'bg-amber-50 text-amber-800 border border-amber-200' },
  PREPARING: { label: 'Đang soạn sách', badgeClass: 'bg-amber-50 text-amber-800 border border-amber-200' },
  READY_FOR_PICKUP: { label: 'Sẵn sàng lấy', badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  BORROWED: { label: 'Đang mượn', badgeClass: 'bg-teal-50 text-[#00666b] border border-teal-200' },
};

const PENDING_ORDER_STATUS_UI = {
  NEW: { label: 'Đơn mới', badgeClass: 'bg-sky-100 text-sky-800' },
  PROCESSING: { label: 'Đang gom sách', badgeClass: 'bg-amber-100 text-amber-800' },
  PREPARING: { label: 'Đang gom sách', badgeClass: 'bg-amber-100 text-amber-800' },
  READY_FOR_PICKUP: { label: 'Sẵn sàng nhận', badgeClass: 'bg-emerald-100 text-emerald-700' },
};

function formatDateDisplay(isoStr, fallbackText = '—') {
  if (!isoStr) return fallbackText;
  const raw = String(isoStr).trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return raw.split('-').reverse().join('/');
  }
  return String(isoStr);
}

function parseViDateToIso(dateStr) {
  if (!dateStr) return '';
  const str = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const isoMatch = str.match(/(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const viMatch = str.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!viMatch) return '';
  const [, dd, mm, yyyy] = viMatch;
  return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
}

function downloadCalendarEvent({ code, summary, description, location, dateText, fallbackIso }) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const iso = parseViDateToIso(dateText) || fallbackIso || getLocalIsoDate(0);
  const compactDate = iso.replace(/-/g, '');
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const icsLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//UTH Digital Library//TV2 Mobile//VI',
    'BEGIN:VEVENT',
    `UID:${code}@uth-library.edu.vn`,
    `DTSTAMP:${nowStamp}`,
    `DTSTART:${compactDate}T083000`,
    `DTEND:${compactDate}T093000`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    `LOCATION:${location || 'Thu vien Dai hoc GTVT TP.HCM (UTH)'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  const blob = new Blob([icsLines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${code || 'uth-library-schedule'}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function LoansCardListMobile({
  onOpenQrModal,
  onShowToast,
  onOpenScheduleReturn,
  onModalOpenChange,
}) {
  void onOpenScheduleReturn;
  const [loans, setLoans] = useState(INITIAL_LOANS);
  const [pendingOrders, setPendingOrders] = useState(INITIAL_PENDING_ORDERS);
  const [ordersByCode, setOrdersByCode] = useState({});
  const [returnTickets, setReturnTickets] = useState([]);
  const [unpaidFines, setUnpaidFines] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [dataLoadError, setDataLoadError] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBookIds, setSelectedBookIds] = useState([]);
  const [returnModalBookIds, setReturnModalBookIds] = useState([]);
  const [selectedDetailLoanState, setSelectedDetailLoan] = useState(null);
  const selectedDetailLoan = useMemo(() => {
    if (!selectedDetailLoanState) return null;
    return loans.find((item) => item.id === selectedDetailLoanState.id) || selectedDetailLoanState;
  }, [loans, selectedDetailLoanState]);
  const [copiedField, setCopiedField] = useState('');
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState(null);
  const [cancellingOrderId, setCancellingOrderId] = useState(null);
  const [confirmCancelTicketId, setConfirmCancelTicketId] = useState(null);

  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [todayIso] = useState(() => getLocalIsoDate(0));
  const [appointmentDate, setAppointmentDate] = useState(() => getLocalIsoDate(0));
  const [appointmentTimeSlotChoice, setAppointmentTimeSlotChoice] = useState('14:00 - 16:30');
  const [appointmentNote, setAppointmentNote] = useState('');
  const [isSubmittingReturn, setIsSubmittingReturn] = useState(false);

  const [qrFineModal, setQrFineModal] = useState({ open: false, borrowDetailIds: [] });
  const [isRenewModalOpen, setIsRenewModalOpen] = useState(false);
  const [renewTargetLoanIds, setRenewTargetLoanIds] = useState(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const expiredGraceReloadedRef = useRef(new Set());

  const ticketSeqRef = useRef(201);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const newlyExpired = loans.filter(
      (l) =>
        (l.status === 'GRACE_24H' || l.overdueGraceActive) &&
        l.overdueGraceUntilTs > 0 &&
        l.overdueGraceUntilTs <= nowTick &&
        !expiredGraceReloadedRef.current.has(`${l.id}-${l.overdueGraceUntilTs}`)
    );
    if (newlyExpired.length > 0) {
      newlyExpired.forEach((l) => {
        expiredGraceReloadedRef.current.add(`${l.id}-${l.overdueGraceUntilTs}`);
      });
      window.dispatchEvent(new Event('uth-orders-changed'));
    }
  }, [loans, nowTick]);

  const openOverdueFineQrModal = (detailIds = []) => {
    setQrFineModal({
      open: true,
      borrowDetailIds: Array.isArray(detailIds) ? detailIds : [],
    });
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const notify = (msg) => {
    if (onShowToast) onShowToast(msg);
  };

  const emitOrdersChanged = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('uth-orders-changed'));
    }
  };

  useEffect(() => {
    if (!confirmCancelOrderId && !confirmCancelTicketId) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setConfirmCancelOrderId(null);
      setConfirmCancelTicketId(null);
    }, 4000);
    return () => clearTimeout(timer);
  }, [confirmCancelOrderId, confirmCancelTicketId]);

  const getOrderStage = (orderStatus) => {
    if (['NEW', 'PROCESSING', 'PREPARING'].includes(orderStatus)) return 'PREPARING';
    if (orderStatus === 'READY_FOR_PICKUP') return 'READY_FOR_PICKUP';
    return 'BORROWED';
  };

  const mapPendingOrder = (order) => {
    const details = Array.isArray(order?.borrowDetails) ? order.borrowDetails : [];
    const books = Array.isArray(order?.books)
      ? order.books
      : details.map((d) => ({
          title: d.book?.title || d.title || 'Giáo trình UTH',
          code: d.book?.documentCode || d.book?.code || 'UTH',
        }));
    const code = order?.orderCode || order?.code || `DH-UTH-${order?.id}`;
    const campusCode = normalizeCampusCode(order?.pickupCampus || order?.campusCode || order?.note) || 'CS1';
    return {
      id: order?.id || order?.orderId || code,
      orderId: order?.id || order?.orderId,
      orderCode: code,
      code,
      campusCode,
      campus: getCampusInfo(campusCode).fullName,
      pickupDate: formatDateDisplay(order?.pickupDate, 'Trong vòng 48h (BR05)'),
      status: order?.status || 'NEW',
      qrCodeBase64: order?.qrCodeBase64 || null,
      books,
    };
  };

  const fetchAllLoanData = async () => {
    const loansPromise = borrowApi.getMyLoans();
    const ordersPromise =
      typeof borrowApi.getMyOrders === 'function'
        ? borrowApi.getMyOrders()
        : Promise.resolve([]);
    const finesPromise =
      typeof borrowApi.getMyFines === 'function'
        ? borrowApi.getMyFines()
        : Promise.resolve([]);
    const ticketsPromise =
      typeof returnApi.getMyReturnTickets === 'function'
        ? returnApi.getMyReturnTickets()
        : Promise.resolve([]);

    const [rawLoans, rawOrders, rawFines, rawTickets] = await Promise.all([
      loansPromise,
      ordersPromise,
      finesPromise,
      ticketsPromise,
    ]);

    const docCodeByDetailId = new Map();
    const docCodeByBookId = new Map();
    const categoryByDetailId = new Map();
    const categoryByBookId = new Map();
    const shelfByDetailId = new Map();
    const shelfByBookId = new Map();
    const copyCodeByDetailId = new Map();
    const stripCopySuffix = (val) =>
      val ? String(val).trim().replace(/-BC\d+$/i, '') : '';
    const normalizeShelfCode = (val) => {
      if (!val) return '';
      const str = String(val).trim();
      const match = str.match(/\b([A-D]\d)\b/i);
      if (match) return match[1].toUpperCase();
      if (/^[A-Z]\d+$/i.test(str)) return str.toUpperCase();
      return '';
    };
    if (Array.isArray(rawOrders)) {
      rawOrders.forEach((o) => {
        const details = Array.isArray(o?.borrowDetails) ? o.borrowDetails : [];
        details.forEach((d) => {
          const cleanCode = stripCopySuffix(d?.book?.documentCode || d?.book?.code);
          const cleanCategory = d?.book?.category ? String(d.book.category).trim() : '';
          const cleanShelf = normalizeShelfCode(d?.book?.shelfLocation);
          const cleanCopyCode = d?.copyCode ? String(d.copyCode).trim() : '';
          if (cleanCode) {
            if (d?.id != null) docCodeByDetailId.set(String(d.id), cleanCode);
            if (d?.book?.id != null) docCodeByBookId.set(String(d.book.id), cleanCode);
          }
          if (cleanCategory) {
            if (d?.id != null) categoryByDetailId.set(String(d.id), cleanCategory);
            if (d?.book?.id != null) categoryByBookId.set(String(d.book.id), cleanCategory);
          }
          if (cleanShelf) {
            if (d?.id != null) shelfByDetailId.set(String(d.id), cleanShelf);
            if (d?.book?.id != null) shelfByBookId.set(String(d.book.id), cleanShelf);
          }
          if (cleanCopyCode && d?.id != null) {
            copyCodeByDetailId.set(String(d.id), cleanCopyCode);
          }
        });
      });
    }

    const mappedLoans = Array.isArray(rawLoans)
      ? rawLoans
          .map(mapLoanFromApi)
          .filter(Boolean)
          .map((loan) => {
            const isFallbackCode = !loan.code || /^UTH-BK-\d+$/i.test(loan.code);
            const resolvedCode = isFallbackCode
              ? docCodeByDetailId.get(String(loan.borrowDetailId ?? loan.id)) ||
                docCodeByBookId.get(String(loan.bookId)) ||
                stripCopySuffix(loan.code)
              : stripCopySuffix(loan.code);
            const resolvedShelf =
              normalizeShelfCode(loan.shelfLocation) ||
              shelfByDetailId.get(String(loan.borrowDetailId ?? loan.id)) ||
              shelfByBookId.get(String(loan.bookId)) ||
              '—';
            const resolvedCopyCode =
              loan.copyCode || copyCodeByDetailId.get(String(loan.borrowDetailId ?? loan.id)) || null;
            const isFallbackCallNo =
              !loan.callNumber || /^UTH\s+UTH-BK-\d+$/i.test(loan.callNumber) || /^UTH-BK-\d+$/i.test(loan.callNumber);
            const finalCode = resolvedCode || loan.code;
            const rawCat =
              (loan.category && loan.category.toUpperCase() !== 'GIÁO TRÌNH UTH' && loan.category !== 'Tài liệu chuyên ngành UTH'
                ? loan.category
                : '') ||
              categoryByDetailId.get(String(loan.borrowDetailId ?? loan.id)) ||
              categoryByBookId.get(String(loan.bookId)) ||
              loan.category;
            return {
              ...loan,
              code: finalCode,
              category: resolveLoanCategory(rawCat, resolvedShelf, finalCode),
              shelfLocation: resolvedShelf,
              copyCode: resolvedCopyCode,
              callNumber: isFallbackCallNo ? finalCode : loan.callNumber,
            };
          })
      : [];

    const nextOrdersMap = {};
    if (Array.isArray(rawOrders)) {
      rawOrders.forEach((o) => {
        const code = o?.orderCode || o?.code || (o?.id ? `DH-UTH-${o.id}` : null);
        if (code) {
          nextOrdersMap[code] = o;
        }
      });
    }

    const activeOrders = Array.isArray(rawOrders)
      ? rawOrders
          .filter((o) => ['NEW', 'PROCESSING', 'PREPARING', 'READY_FOR_PICKUP'].includes(o?.status))
          .map(mapPendingOrder)
      : [];

    const unpaidFinesList = Array.isArray(rawFines)
      ? rawFines.filter((f) => f?.status === 'UNPAID')
      : [];

    const mappedTickets = Array.isArray(rawTickets)
      ? rawTickets
          .filter((t) => t && ['PENDING_RETURN', 'PENDING_VERIFICATION'].includes(t.status))
          .map((t) => {
            const details = Array.isArray(t.returnDetails) ? t.returnDetails : [];
            const detailIds = details
              .map((rd) => Number(rd?.borrowDetail?.id ?? rd?.borrowDetailId))
              .filter(Number.isFinite);
            const fallbackIds = (Array.isArray(t.books) ? t.books : [])
              .map((b) => Number(b?.borrowDetailId ?? b?.id))
              .filter(Number.isFinite);
            const borrowDetailIds = detailIds.length > 0 ? detailIds : fallbackIds;
            const ticketBooks = Array.isArray(t.books)
              ? t.books
              : details.map((rd) => {
                  const b = rd?.borrowDetail?.book;
                  return {
                    id: b?.id || rd?.id,
                    borrowDetailId: rd?.borrowDetail?.id ?? rd?.borrowDetailId ?? null,
                    title: b?.title || 'Giáo trình UTH',
                    code: b?.documentCode || `BK-${b?.id || rd?.id}`,
                  };
                });
            const ticketCampusCode =
              normalizeCampusCode(
                t.returnCampus ||
                  t.campus ||
                  details[0]?.borrowDetail?.borrowOrder?.pickupCampus
              ) || 'CS1';
            const ticketLateFee = Number(t.ticketLateFee || 0);
            const accountFineAmount = Number(t.accountFineAmount || 0);
            const accountFineItems = Array.isArray(t.accountFineItems) ? t.accountFineItems : [];
            const totalPayableAmount = Number(
              t.totalPayableAmount ?? ticketLateFee + accountFineAmount
            );
            const scheduledVi = formatDateDisplay(t.scheduledReturnDate, '');
            return {
              id: t.ticketId || t.id || t.ticketCode,
              ticketId: t.ticketId || t.id || null,
              code: t.ticketCode || t.code || `PT-UTH-${t.id}`,
              campusCode: ticketCampusCode,
              campus: getCampusInfo(ticketCampusCode).fullName,
              scheduledReturnDate: scheduledVi,
              pickupDate: scheduledVi ? `Hẹn trả: ${scheduledVi}` : 'Đang hẹn trả',
              status: t.status || 'PENDING_RETURN',
              qrCodeBase64: t.qrCodeBase64 || null,
              borrowDetailIds,
              books: ticketBooks,
              ticketLateFee,
              accountFineAmount,
              accountFineItems,
              totalPayableAmount,
            };
          })
      : [];

    return { mappedLoans, activeOrders, nextOrdersMap, unpaidFinesList, mappedTickets };
  };

  const applyLoanData = ({
    mappedLoans,
    activeOrders,
    nextOrdersMap,
    unpaidFinesList,
    mappedTickets,
  }) => {
    const isLoggedIn = hasValidAuthToken();
    setDataLoadError(false);
    setLoans(mappedLoans.length > 0 || isLoggedIn ? mappedLoans : INITIAL_LOANS);
    setOrdersByCode(nextOrdersMap);
    setUnpaidFines(unpaidFinesList);
    setPendingOrders(
      activeOrders.length > 0 || isLoggedIn ? activeOrders : INITIAL_PENDING_ORDERS
    );
    setReturnTickets(mappedTickets);
  };

  const handleRefreshLoans = async () => {
    setIsLoading(true);
    try {
      const data = await fetchAllLoanData();
      applyLoanData(data);
      notify('Đã cập nhật trạng thái phiếu mượn mới nhất!');
    } catch {
      setDataLoadError(true);
      if (hasValidAuthToken()) {
        setLoans([]);
        setPendingOrders([]);
        setOrdersByCode({});
        setUnpaidFines([]);
        setReturnTickets([]);
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Kết nối API động + Fallback mượt mà & đồng bộ sự kiện uth-orders-changed
  useEffect(() => {
    let cancelled = false;
    const syncData = () => {
      fetchAllLoanData().then((data) => {
        if (cancelled) return;
        applyLoanData(data);
        setIsLoading(false);
      }).catch(() => {
        if (cancelled) return;
        setDataLoadError(true);
        if (hasValidAuthToken()) {
          setLoans([]);
          setPendingOrders([]);
          setOrdersByCode({});
          setUnpaidFines([]);
          setReturnTickets([]);
        }
        setIsLoading(false);
      });
    };
    syncData();
    window.addEventListener('uth-orders-changed', syncData);
    return () => {
      cancelled = true;
      window.removeEventListener('uth-orders-changed', syncData);
    };
  }, []);

  // Báo trạng thái modal ra MobileApp & khóa cuộn nền + đóng modal bằng phím Escape
  const hasOpenModal = Boolean(
    selectedDetailLoan || isScheduleModalOpen || qrFineModal.open || isRenewModalOpen
  );
  useEffect(() => {
    onModalOpenChange?.(hasOpenModal);
    if (!hasOpenModal) return undefined;

    const prevOverflow =
      typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSelectedDetailLoan(null);
        setIsScheduleModalOpen(false);
        setQrFineModal({ open: false, borrowDetailIds: [] });
        setIsRenewModalOpen(false);
        setRenewTargetLoanIds(null);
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
  }, [hasOpenModal, onModalOpenChange]);

  const stats = useMemo(() => {
    const activeLoans = loans.filter((l) => l.status !== 'RETURNED' && l.status !== 'LOST');
    const totalBorrowed = activeLoans.length;
    const warningCount = activeLoans.filter((l) => l.status === 'WARNING').length;
    const overdueLoans = activeLoans.filter((l) => {
      if (
        l.status === 'GRACE_24H' ||
        (l.overdueGraceActive && (!l.overdueGraceUntilTs || l.overdueGraceUntilTs > nowTick))
      ) {
        return false;
      }
      return l.status === 'OVERDUE' || (l.overdueGraceUntilTs > 0 && l.overdueGraceUntilTs <= nowTick);
    });
    const graceLoans = activeLoans.filter(
      (l) =>
        (l.status === 'GRACE_24H' || l.overdueGraceActive) &&
        (!l.overdueGraceUntilTs || l.overdueGraceUntilTs > nowTick)
    );
    const overdueCount = overdueLoans.length;
    const overdueFines = overdueLoans.reduce((sum, item) => sum + (item.fineAmount || 0), 0);
    const overdueDetailIdSet = new Set(
      overdueLoans
        .map((item) => String(item.borrowDetailId ?? item.id ?? ''))
        .filter(Boolean)
    );
    const unpaidFinesTotal = unpaidFines.reduce(
      (sum, f) => sum + (Number(f.totalAmount ?? f.amount ?? 0) || 0),
      0
    );
    const extraUnpaidFines = unpaidFines.reduce((sum, f) => {
      const fDetailId = f?.borrowDetailId ? String(f.borrowDetailId) : '';
      if (fDetailId && overdueDetailIdSet.has(fDetailId)) return sum;
      return sum + (Number(f.totalAmount ?? f.amount ?? 0) || 0);
    }, 0);
    const totalFines = overdueLoans.length > 0 ? overdueFines + extraUnpaidFines : unpaidFinesTotal;
    return {
      totalBorrowed,
      warningCount,
      overdueCount,
      totalFines,
      unpaidFinesTotal,
      overdueLoans,
      graceLoans,
      hasBlockingOverdue: overdueLoans.length > 0 || unpaidFines.length > 0,
    };
  }, [loans, unpaidFines, nowTick]);

  const orderStageCounts = useMemo(() => {
    const stageByCode = new Map();
    loans.forEach((loan) => {
      const code = loan.orderCode || 'DON-KHAC';
      if (!stageByCode.has(code)) {
        const orderStatus = ordersByCode[code]?.status || loan.orderStatus || 'BORROWED';
        stageByCode.set(code, getOrderStage(orderStatus));
      }
    });

    let preparing = 0;
    let ready = 0;
    let borrowed = 0;
    stageByCode.forEach((stage) => {
      if (stage === 'PREPARING') preparing += 1;
      else if (stage === 'READY_FOR_PICKUP') ready += 1;
      else borrowed += 1;
    });

    return {
      ALL: stageByCode.size,
      PREPARING: preparing,
      READY_FOR_PICKUP: ready,
      BORROWED: borrowed,
    };
  }, [loans, ordersByCode]);

  const filteredLoans = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return loans.filter((loan) => {
      const code = loan.orderCode || 'DON-KHAC';
      const orderStatus = ordersByCode[code]?.status || loan.orderStatus || 'BORROWED';
      const matchStatus = statusFilter === 'ALL' || getOrderStage(orderStatus) === statusFilter;
      const matchQuery =
        !query ||
        (loan.title || '').toLowerCase().includes(query) ||
        (loan.code || '').toLowerCase().includes(query) ||
        (loan.author || '').toLowerCase().includes(query) ||
        (loan.orderCode || '').toLowerCase().includes(query) ||
        (loan.copyBarcode || '').toLowerCase().includes(query);
      return matchStatus && matchQuery;
    });
  }, [loans, ordersByCode, statusFilter, searchQuery]);

  const pendingReturnTicketByDetailId = useMemo(
    () => buildPendingReturnTicketMap(returnTickets),
    [returnTickets]
  );

  const allActiveBorrowedLoans = useMemo(() => {
    return loans
      .filter((loan) => {
        if (loan.status === 'RETURNED' || loan.status === 'LOST') return false;
        const code = loan.orderCode || 'DON-KHAC';
        const orderStatus = ordersByCode[code]?.status || loan.orderStatus || 'BORROWED';
        return getOrderStage(orderStatus) === 'BORROWED';
      })
      .map((loan) => {
        const orderCampus = ordersByCode[loan.orderCode]?.pickupCampus || ordersByCode[loan.orderCode]?.campusCode;
        const campusCode = normalizeCampusCode(orderCampus || loan.campusCode || loan.campus) || 'CS1';
        return {
          ...loan,
          campusCode,
          campus: getCampusInfo(campusCode).fullName,
        };
      });
  }, [loans, ordersByCode]);

  const returnableLoans = useMemo(() => {
    return allActiveBorrowedLoans.filter((loan) => {
      const key = Number(loan.borrowDetailId ?? loan.id);
      return !pendingReturnTicketByDetailId.has(key);
    });
  }, [allActiveBorrowedLoans, pendingReturnTicketByDetailId]);

  const isLoanBorrowedStage = (loan) => {
    const code = loan?.orderCode || 'DON-KHAC';
    const orderStatus = ordersByCode[code]?.status || loan?.orderStatus || 'BORROWED';
    return getOrderStage(orderStatus) === 'BORROWED';
  };

  const selectableFilteredLoans = filteredLoans.filter(
    (loan) => loan.status !== 'RETURNED' && loan.status !== 'LOST' && isLoanBorrowedStage(loan)
  );
  const allFilteredSelected =
    selectableFilteredLoans.length > 0 &&
    selectableFilteredLoans.every((loan) => selectedBookIds.includes(loan.id));

  const handleToggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedBookIds([]);
    } else {
      setSelectedBookIds(selectableFilteredLoans.map((loan) => loan.id));
    }
  };

  const openRenewModal = (targetIds = null) => {
    setRenewTargetLoanIds(Array.isArray(targetIds) && targetIds.length > 0 ? targetIds : null);
    setIsRenewModalOpen(true);
  };

  const handleBatchRenewClick = () => {
    const returnableSet = new Set(returnableLoans.map((l) => l.id));
    const matchedIds = selectedBookIds.filter((id) => returnableSet.has(id));
    if (selectedBookIds.length > 0 && matchedIds.length === 0) {
      notify('Các sách đã chọn chưa nhận tại quầy hoặc đang nằm trong phiếu hẹn trả.');
      return;
    }
    openRenewModal(matchedIds.length > 0 ? matchedIds : null);
  };

  const handleRemoveBookFromPendingOrder = async (order, bookIdx) => {
    const orderKey = order.id || order.orderCode;
    const currentBooks = Array.isArray(order.books) ? order.books : [];
    const removedBook = currentBooks[bookIdx];
    const remainingBooks = currentBooks.filter((_, idx) => idx !== bookIdx);

    if (remainingBooks.length === 0) {
      let syncedWithServer = false;
      if (hasValidAuthToken() && order.orderId && typeof borrowApi.cancelBorrowOrder === 'function') {
        try {
          const cancelRes = await borrowApi.cancelBorrowOrder(order.orderId);
          syncedWithServer = !cancelRes?.isOfflineSimulation;
        } catch {
          // Fallback hủy cục bộ
        }
      }
      setPendingOrders((prev) => prev.filter((item) => (item.id || item.orderCode) !== orderKey));
      if (syncedWithServer) emitOrdersChanged();
      notify(`Đã xóa "${removedBook?.title || 'sách'}" và hủy đơn ${order.orderCode}.`);
      return;
    }

    setPendingOrders((prev) =>
      prev.map((item) =>
        (item.id || item.orderCode) === orderKey ? { ...item, books: remainingBooks } : item
      )
    );
    notify(`Đã bỏ "${removedBook?.title || 'sách'}" khỏi đơn ${order.orderCode}.`);
  };

  const executeCancelReturnTicket = async (ticket) => {
    if (!ticket) return false;
    const ticketKey = ticket.id || ticket.code;
    const numericTicketId = Number(ticket.ticketId ?? ticket.id);
    try {
      let syncedWithServer = false;
      if (
        hasValidAuthToken() &&
        Number.isFinite(numericTicketId) &&
        numericTicketId > 0 &&
        typeof returnApi.cancelReturnTicket === 'function'
      ) {
        const res = await returnApi.cancelReturnTicket(numericTicketId);
        syncedWithServer = !res?.isOfflineSimulation;
      }
      setConfirmCancelTicketId(null);
      setReturnTickets((prev) => prev.filter((t) => (t.id || t.code) !== ticketKey));
      if (syncedWithServer) emitOrdersChanged();
      notify(`Đã hủy phiếu hẹn trả ${ticket.code}.`);
      return true;
    } catch (err) {
      if (err?.message && !err.message.includes('kết nối đến máy chủ')) {
        notify(err.message);
        return false;
      }
      setConfirmCancelTicketId(null);
      setReturnTickets((prev) => prev.filter((t) => (t.id || t.code) !== ticketKey));
      notify(`Đã hủy phiếu hẹn trả ${ticket.code}.`);
      return true;
    }
  };

  const handleCancelReturnTicket = async (ticket) => {
    const ticketKey = ticket.id || ticket.code;
    if (confirmCancelTicketId !== ticketKey) {
      setConfirmCancelTicketId(ticketKey);
      return;
    }
    await executeCancelReturnTicket(ticket);
  };

  const toggleSelectBook = (id) => {
    const target = loans.find((item) => item.id === id);
    if (
      target &&
      (target.status === 'RETURNED' || target.status === 'LOST' || !isLoanBorrowedStage(target))
    ) {
      return;
    }
    setSelectedBookIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Đánh số thứ tự cố định theo thời gian tạo (đơn cũ nhất là #1, đơn mới nhất là #N — đồng bộ với PC)
  const orderSequenceByCode = useMemo(() => {
    const entries = [];
    const seen = new Set();

    loans.forEach((loan) => {
      const code = loan.orderCode || 'DON-KHAC';
      if (seen.has(code)) return;
      seen.add(code);
      const info = ordersByCode[code];
      const createdTs = info?.createdAt ? Date.parse(info.createdAt) : NaN;
      const numericOrderId = Number(info?.id ?? info?.orderId);
      entries.push({
        code,
        createdTs: Number.isFinite(createdTs) ? createdTs : null,
        orderId: Number.isFinite(numericOrderId) ? numericOrderId : null,
        firstSeenIdx: entries.length,
      });
    });

    entries.sort((a, b) => {
      if (a.createdTs !== null && b.createdTs !== null && a.createdTs !== b.createdTs) {
        return a.createdTs - b.createdTs;
      }
      if (a.orderId !== null && b.orderId !== null && a.orderId !== b.orderId) {
        return a.orderId - b.orderId;
      }
      return b.firstSeenIdx - a.firstSeenIdx;
    });

    const seqMap = new Map();
    entries.forEach((entry, index) => {
      seqMap.set(entry.code, index + 1);
    });
    return seqMap;
  }, [loans, ordersByCode]);

  // Gom nhóm các cuốn sách hiển thị theo từng mã đơn mượn riêng biệt
  const groupedOrderLoans = useMemo(() => {
    const groups = [];
    const indexMap = new Map();

    filteredLoans.forEach((loan) => {
      const code = loan.orderCode || 'DON-KHAC';
      if (!indexMap.has(code)) {
        indexMap.set(code, groups.length);
        const rawOrder = ordersByCode[code];
        const pendingMatch = pendingOrders.find((p) => (p.orderCode || p.code) === code);
        const campusCode =
          normalizeCampusCode(
            rawOrder?.pickupCampus ||
              rawOrder?.campusCode ||
              pendingMatch?.campusCode ||
              loan.campusCode ||
              loan.campus
          ) || 'CS1';
        const status = rawOrder?.status || pendingMatch?.status || loan.orderStatus || 'BORROWED';
        const orderInfo = {
          id: rawOrder?.id ?? pendingMatch?.id ?? code,
          orderId: rawOrder?.id ?? pendingMatch?.orderId ?? null,
          orderCode: code,
          status,
          campusCode,
          campus: getCampusInfo(campusCode).fullName,
          pickupDate: formatDateDisplay(
            rawOrder?.pickupDate || pendingMatch?.pickupDate,
            loan.borrowDate || 'Trong vòng 48h (BR05)'
          ),
          qrCodeBase64: rawOrder?.qrCodeBase64 || pendingMatch?.qrCodeBase64 || loan.qrCodeBase64 || null,
          books: Array.isArray(rawOrder?.borrowDetails)
            ? rawOrder.borrowDetails.map((d) => ({
                id: d.book?.id || d.id,
                title: d.book?.title || 'Giáo trình UTH',
                code: d.book?.documentCode || `BK-${d.book?.id || d.id}`,
              }))
            : pendingMatch?.books || [],
        };
        const isPendingPickup = ['NEW', 'PROCESSING', 'PREPARING', 'READY_FOR_PICKUP'].includes(status);
        groups.push({
          orderCode: code,
          orderNumber: orderSequenceByCode.get(code) ?? groups.length + 1,
          orderInfo,
          isPendingPickup,
          loans: [],
        });
      }
      groups[indexMap.get(code)].loans.push(loan);
    });

    return groups;
  }, [filteredLoans, ordersByCode, pendingOrders, orderSequenceByCode]);

  // Mở mã QR dùng chung cho cả 1 đơn mượn (1 lần duy nhất cho toàn đơn)
  const handleOpenOrderQr = (orderInfo, fallbackLoans = []) => {
    if (!onOpenQrModal || !orderInfo) return;
    const booksForModal =
      Array.isArray(orderInfo.books) && orderInfo.books.length > 0
        ? orderInfo.books
        : fallbackLoans.map((l) => ({
            id: l.bookId || l.id,
            title: l.title,
            code: l.code,
          }));
    onOpenQrModal({
      mode: 'pickup',
      lockMode: true,
      code: orderInfo.orderCode,
      orderCode: orderInfo.orderCode,
      orderId: orderInfo.orderId,
      campus: orderInfo.campus,
      pickupDate: orderInfo.pickupDate,
      books: booksForModal,
      status: orderInfo.status,
      qrCodeBase64: orderInfo.qrCodeBase64 || null,
    });
  };

  const primaryPendingOrder = pendingOrders[0] || null;

  // Mở QR nhận sách tại banner Pick & Go (ưu tiên đơn chờ nhận thật mới nhất)
  const handleOpenPickupQr = () => {
    if (!onOpenQrModal) return;
    if (primaryPendingOrder) {
      onOpenQrModal({
        mode: 'pickup',
        lockMode: true,
        orderCode: primaryPendingOrder.orderCode,
        code: primaryPendingOrder.code || primaryPendingOrder.orderCode,
        campus: primaryPendingOrder.campus,
        pickupDate: primaryPendingOrder.pickupDate,
        books: primaryPendingOrder.books,
        status: primaryPendingOrder.status,
        qrCodeBase64: primaryPendingOrder.qrCodeBase64 || null,
      });
      return;
    }

    if (loans.length === 0 && hasValidAuthToken()) {
      notify('Hiện chưa có đơn mượn hay tài liệu đang theo dõi để tạo mã QR.');
      return;
    }

    const sampleOrderCode = loans[0]?.orderCode || 'PM-UTH-2026-089';
    const sameOrderLoans = loans.filter((l) => l.orderCode === sampleOrderCode);
    const orderBooks = sameOrderLoans.length > 0
      ? sameOrderLoans.map((l) => ({ title: l.title, code: l.code }))
      : loans.slice(0, 2).map((l) => ({ title: l.title, code: l.code }));

    onOpenQrModal({
      mode: 'pickup',
      lockMode: true,
      orderCode: sampleOrderCode,
      code: sampleOrderCode,
      campus: sameOrderLoans[0]?.campus || 'Cơ sở 1 (Số 2 Võ Oanh, P.25, Bình Thạnh)',
      pickupDate: 'Hôm nay (Giờ làm việc 07:30 - 20:30)',
      books: orderBooks,
      status: 'READY_FOR_PICKUP',
      qrCodeBase64: sameOrderLoans[0]?.qrCodeBase64 || null,
    });
  };

  // Mở QR nhận sách cho từng cuốn cụ thể (1 chạm từ thẻ hoặc trong modal Chi tiết)
  const handleOpenSinglePickupQr = (loan) => {
    if (!onOpenQrModal) return;
    onOpenQrModal({
      mode: 'pickup',
      lockMode: true,
      orderCode: loan.orderCode,
      code: loan.orderCode,
      campus: loan.campus,
      pickupDate: `Mượn: ${loan.borrowDate} · Hạn trả: ${loan.dueDate}`,
      books: [{ title: loan.title, code: loan.code }],
      qrCodeBase64: loan.qrCodeBase64 || null,
    });
  };

  const enforcedMobileReturnCampusCode = useMemo(() => {
    const selected = returnableLoans.filter((l) => returnModalBookIds.includes(l.id));
    if (selected.length === 0) return null;
    return selected[0].campusCode || 'CS1';
  }, [returnableLoans, returnModalBookIds]);

  const campusForScheduleCheck = enforcedMobileReturnCampusCode || 'CS1';
  const matchedMobileReturnSlot =
    MOBILE_RETURN_TIME_SLOTS.find((s) => s.value === appointmentTimeSlotChoice) ||
    MOBILE_RETURN_TIME_SLOTS[0];
  const appointmentTimeSlot =
    isScheduleModalOpen &&
    getTimeSlotStatus(matchedMobileReturnSlot, appointmentDate, campusForScheduleCheck).disabled
      ? getFirstAvailableSlot(
          MOBILE_RETURN_TIME_SLOTS,
          appointmentDate,
          campusForScheduleCheck
        )?.value || ''
      : appointmentTimeSlotChoice;

  const maxReturnDateInfo = useMemo(() => {
    const selected = returnableLoans.filter((l) => returnModalBookIds.includes(l.id));
    if (selected.length === 0) return { iso: '', vi: '' };
    let earliestValidIso = '';
    let hasOverdue = false;
    selected.forEach((l) => {
      const iso = parseViDateToIso(l.dueDate);
      if (!iso) return;
      if (iso >= todayIso) {
        if (!earliestValidIso || iso < earliestValidIso) {
          earliestValidIso = iso;
        }
      } else {
        hasOverdue = true;
      }
    });
    const maxOverdueIso = getLocalIsoDate(3);
    const candidates = [];
    if (earliestValidIso) candidates.push(earliestValidIso);
    if (hasOverdue) candidates.push(maxOverdueIso);
    if (candidates.length === 0) return { iso: '', vi: '' };
    const finalIso = candidates.sort()[0];
    return { iso: finalIso, vi: finalIso.split('-').reverse().join('/') };
  }, [returnableLoans, returnModalBookIds, todayIso]);

  const mobileReturnFinePreview = useMemo(() => {
    const selectedBooks = returnableLoans.filter((l) => returnModalBookIds.includes(l.id));
    return computeConsolidatedReturnFinePreview({
      selectedLoans: selectedBooks,
      allActiveLoans: allActiveBorrowedLoans,
      unpaidFines,
      scheduledReturnDate: appointmentDate,
    });
  }, [returnableLoans, allActiveBorrowedLoans, returnModalBookIds, unpaidFines, appointmentDate]);

  const handleCancelPendingOrder = async (order) => {
    const orderKey = order.id || order.orderCode;
    if (confirmCancelOrderId !== orderKey) {
      setConfirmCancelOrderId(orderKey);
      return;
    }

    setCancellingOrderId(orderKey);
    try {
      let syncedWithServer = false;
      if (hasValidAuthToken() && order.orderId && typeof borrowApi.cancelBorrowOrder === 'function') {
        const res = await borrowApi.cancelBorrowOrder(order.orderId);
        syncedWithServer = !res?.isOfflineSimulation;
      }
      setPendingOrders((prev) => prev.filter((item) => (item.id || item.orderCode) !== orderKey));
      setConfirmCancelOrderId(null);
      if (syncedWithServer) emitOrdersChanged();
      notify(`Đã hủy đơn ${order.orderCode} và hoàn tồn kho theo quy định!`);
    } catch (err) {
      if (err?.message && !err.message.includes('kết nối đến máy chủ')) {
        notify(err.message);
      } else {
        setPendingOrders((prev) => prev.filter((item) => (item.id || item.orderCode) !== orderKey));
        setConfirmCancelOrderId(null);
        notify(`Đã hủy đơn ${order.orderCode} (chế độ mô phỏng offline)!`);
      }
    } finally {
      setCancellingOrderId(null);
    }
  };

  const toggleReturnModalBook = (id) => {
    const target = returnableLoans.find((item) => item.id === id);
    if (!target) return;

    if (returnModalBookIds.includes(id)) {
      setReturnModalBookIds((prev) => prev.filter((item) => item !== id));
      return;
    }

    const existingSelected = returnableLoans.filter((l) => returnModalBookIds.includes(l.id));
    const targetCampus = target.campusCode || 'CS1';
    if (existingSelected.length > 0) {
      const lockedCampus = existingSelected[0].campusCode || 'CS1';
      if (targetCampus !== lockedCampus) {
        notify(
          `Sách "${target.title}" mượn tại ${getCampusInfo(targetCampus).name}. Sách mượn ở cơ sở nào bắt buộc phải trả về đúng cơ sở đó — vui lòng tạo phiếu hẹn trả riêng!`
        );
        return;
      }
    }

    if (targetCampus !== 'CS1' && appointmentTimeSlot === '17:00 - 20:00') {
      setAppointmentTimeSlotChoice('14:00 - 16:30');
    }
    setReturnModalBookIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const handleToggleSelectAllReturnModal = (targetCampusCode = null) => {
    if (returnableLoans.length === 0) return;
    if (returnModalBookIds.length > 0 && !targetCampusCode) {
      setReturnModalBookIds([]);
      return;
    }
    const campus =
      targetCampusCode ||
      enforcedMobileReturnCampusCode ||
      returnableLoans[0]?.campusCode ||
      'CS1';
    const matching = returnableLoans.filter((l) => (l.campusCode || 'CS1') === campus);
    const allMatchingSelected =
      matching.length > 0 && matching.every((l) => returnModalBookIds.includes(l.id));
    if (allMatchingSelected) {
      setReturnModalBookIds([]);
      return;
    }
    setReturnModalBookIds(matching.map((l) => l.id));
    if (campus !== 'CS1' && appointmentTimeSlot === '17:00 - 20:00') {
      setAppointmentTimeSlotChoice('14:00 - 16:30');
    }
    if (matching.length < returnableLoans.length) {
      notify(
        `Đã chọn ${matching.length} cuốn mượn tại ${getCampusInfo(campus).name}. Các sách ở cơ sở khác cần tạo phiếu riêng.`
      );
    }
  };

  const handleOpenScheduleModal = (explicitIds = null) => {
    if (returnableLoans.length === 0) {
      notify(
        allActiveBorrowedLoans.length > 0
          ? 'Tất cả sách đang mượn hiện đã nằm trong phiếu hẹn trả chờ quét.'
          : 'Hiện chưa có cuốn sách nào ở trạng thái đang mượn để tạo phiếu hẹn trả!'
      );
      return;
    }
    const sourceIds = Array.isArray(explicitIds) ? explicitIds : selectedBookIds;
    const returnableSet = new Set(returnableLoans.map((l) => l.id));
    const preselected = sourceIds.filter((id) => returnableSet.has(id));
    const preselectedBooks = returnableLoans.filter((l) => preselected.includes(l.id));
    const preselectedCampuses = new Set(preselectedBooks.map((b) => b.campusCode || 'CS1'));

    const clampAppointmentDate = (booksForDate, campusCode) => {
      const validIsos = booksForDate
        .map((l) => parseViDateToIso(l.dueDate))
        .filter((iso) => iso && iso >= todayIso)
        .sort();
      const minValidIso = validIsos[0];
      const hasOverdue = booksForDate.some((l) => {
        const iso = parseViDateToIso(l.dueDate);
        return l.status === 'OVERDUE' || (iso && iso < todayIso);
      });
      const effectiveMaxIso = [minValidIso, hasOverdue ? getLocalIsoDate(3) : null]
        .filter(Boolean)
        .sort()[0];
      let nextDate = appointmentDate;
      if (nextDate < todayIso) {
        nextDate = todayIso;
      }
      if (effectiveMaxIso && nextDate > effectiveMaxIso) {
        nextDate = effectiveMaxIso;
      }
      // Nếu hôm nay đã hết ca và ngày mai vẫn hợp lệ thì tự chuyển sang ngày mai
      if (
        nextDate === todayIso &&
        !getFirstAvailableSlot(MOBILE_RETURN_TIME_SLOTS, todayIso, campusCode)
      ) {
        const tomorrowIso = getLocalIsoDate(1);
        if (!effectiveMaxIso || tomorrowIso <= effectiveMaxIso) {
          nextDate = tomorrowIso;
        }
      }
      setAppointmentDate(nextDate);
    };

    if (preselectedCampuses.size > 1) {
      const firstCampus = preselectedBooks[0].campusCode || 'CS1';
      const sameCampusBooks = preselectedBooks.filter(
        (b) => (b.campusCode || 'CS1') === firstCampus
      );
      const sameCampusIds = sameCampusBooks.map((b) => b.id);
      setReturnModalBookIds(sameCampusIds);
      clampAppointmentDate(sameCampusBooks, firstCampus);
      notify(
        `Sách mượn ở cơ sở nào phải trả về đúng cơ sở đó! Hệ thống đang giữ ${sameCampusIds.length} cuốn thuộc ${getCampusInfo(firstCampus).name}.`
      );
      setIsScheduleModalOpen(true);
      return;
    }

    setReturnModalBookIds(preselected);

    const booksForDate = preselectedBooks.length > 0 ? preselectedBooks : returnableLoans;
    const targetCampus = booksForDate[0]?.campusCode || 'CS1';
    clampAppointmentDate(booksForDate, targetCampus);
    setIsScheduleModalOpen(true);
  };

  const handleConfirmScheduleReturn = async (e) => {
    e.preventDefault();
    const returningBooks = returnableLoans.filter((l) => returnModalBookIds.includes(l.id));
    if (returningBooks.length === 0) {
      notify('Vui lòng chọn ít nhất 1 cuốn sách đang mượn để tạo phiếu hẹn trả!');
      return;
    }
    const campusSet = new Set(returningBooks.map((b) => b.campusCode || 'CS1'));
    if (campusSet.size > 1) {
      notify('Không thể gộp sách mượn từ nhiều cơ sở khác nhau vào cùng 1 phiếu hẹn trả!');
      return;
    }
    const targetReturnCampusCode = returningBooks[0].campusCode || 'CS1';
    const targetReturnCampusFull = getCampusInfo(targetReturnCampusCode).fullName;

    if (maxReturnDateInfo.iso && maxReturnDateInfo.iso >= todayIso && appointmentDate > maxReturnDateInfo.iso) {
      notify(`Ngày hẹn trả không được vượt quá hạn trả (${maxReturnDateInfo.vi}) theo quy định BR06!`);
      return;
    }
    if (!appointmentTimeSlot) {
      notify(`Đã hết ca tiếp nhận trong ngày tại ${targetReturnCampusFull}. Vui lòng chọn ngày khác!`);
      return;
    }

    ticketSeqRef.current += 1;
    const fallbackCode = `PT-UTH-2026-${ticketSeqRef.current}`;

    setIsSubmittingReturn(true);
    let ticketCode = fallbackCode;
    let ticketId = null;
    let qrCodeBase64 = null;
    let ticketLateFee = mobileReturnFinePreview.ticketLateFee;
    let accountFineAmount = mobileReturnFinePreview.accountFineAmount;
    let accountFineItems = mobileReturnFinePreview.accountFineItems;
    let totalPayableAmount = mobileReturnFinePreview.totalPayableAmount;

    let syncedWithServer = false;
    try {
      const res = await returnApi.createReturnTicket({
        borrowDetailIds: returningBooks.map((b) => Number(b.borrowDetailId || b.id || 1)),
        scheduledReturnDate: appointmentDate,
        returnCampus: targetReturnCampusCode,
      });
      syncedWithServer = Boolean(res && !res.isOfflineSimulation);
      ticketCode = res?.ticketCode || res?.code || fallbackCode;
      ticketId = res?.ticketId || res?.id || null;
      qrCodeBase64 = res?.qrCodeBase64 || null;
      if (!res?.isOfflineSimulation && res?.totalPayableAmount != null) {
        ticketLateFee = Number(res.ticketLateFee || 0);
        accountFineAmount = Number(res.accountFineAmount || 0);
        accountFineItems = Array.isArray(res.accountFineItems) ? res.accountFineItems : [];
        totalPayableAmount = Number(res.totalPayableAmount || 0);
      }
    } catch (err) {
      if (err?.message && !err.message.includes('kết nối đến máy chủ')) {
        setIsSubmittingReturn(false);
        notify(err.message);
        return;
      }
    }

    const newTicket = {
      id: ticketId || ticketCode,
      ticketId,
      mode: 'return',
      code: ticketCode,
      returnCampus: targetReturnCampusCode,
      campus: targetReturnCampusFull,
      scheduledReturnDate: formatDateDisplay(appointmentDate, appointmentDate),
      pickupDate: `Hẹn trả: ${formatDateDisplay(appointmentDate, appointmentDate)} (${appointmentTimeSlot})`,
      borrowDetailIds: returningBooks
        .map((b) => Number(b.borrowDetailId ?? b.id))
        .filter(Number.isFinite),
      books: returningBooks,
      status: 'PENDING_RETURN',
      qrCodeBase64,
      note: appointmentNote || 'Quét mã tại quầy tiếp nhận để hoàn tất trả sách trong 30 giây.',
      ticketLateFee,
      accountFineAmount,
      accountFineItems,
      totalPayableAmount,
    };

    setReturnTickets((prev) => [newTicket, ...prev]);
    setIsSubmittingReturn(false);
    setIsScheduleModalOpen(false);
    if (hasValidAuthToken() && syncedWithServer) {
      emitOrdersChanged();
    }
    notify(`Đã tạo thành công Phiếu hẹn trả ${ticketCode}!`);

    if (onOpenQrModal) {
      onOpenQrModal({
        ...newTicket,
        onCancelReturnTicket: () => executeCancelReturnTicket(newTicket),
      });
    }
    setReturnModalBookIds([]);
    setSelectedBookIds([]);
  };

  const handleCopyCode = async (value, field = 'doc', label = 'mã tài liệu') => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        setCopiedField(field);
        notify(`Đã sao chép ${label}: ${value}`);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedField(''), 2000);
        return;
      }
    } catch {
      // Trình duyệt chặn clipboard trên HTTP LAN
    }
    notify(`Không thể sao chép ${label} trên trình duyệt này.`);
  };

  return (
    <div className="space-y-4 select-none">
      {dataLoadError && (
        <DataLoadError message="Không thể xác minh hồ sơ mượn, phiếu trả hoặc tiền phạt." />
      )}
      {/* Banner Pick & Go QR nổi bật */}
      <div className="rounded-2xl bg-gradient-to-r from-[#00383b] via-[#005458] to-[#00666b] text-white p-4 shadow-sm border border-teal-700/40">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[10px] font-bold text-teal-100 mb-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              {primaryPendingOrder
                ? `${(PENDING_ORDER_STATUS_UI[primaryPendingOrder.status] || PENDING_ORDER_STATUS_UI.READY_FOR_PICKUP).label} · Pick & Go (< 30s)`
                : 'Cổng Pick & Go Thư viện UTH (< 30s)'}
            </div>
            <h2 className="text-sm sm:text-base font-bold leading-snug">
              Hồ sơ mượn &amp; Gia hạn trực tuyến
            </h2>
            <p className="text-[11px] text-teal-100/90 mt-0.5">
              Tối đa 20 cuốn / 45 ngày (BR02)
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={() => handleOpenScheduleModal()}
              className="px-3 py-2.5 rounded-xl bg-white text-[#00666b] hover:bg-teal-50 font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer whitespace-nowrap"
            >
              <Calendar className="w-4 h-4 shrink-0" />
              <span>Hẹn trả sách</span>
            </button>
            <button
              type="button"
              onClick={() => openRenewModal(null)}
              className="px-3 py-2.5 rounded-xl bg-teal-900/40 hover:bg-teal-900/60 border border-white/30 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4 shrink-0" />
              <span>Gia hạn sách</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 Thẻ KPI co giãn 2x2 trên Mobile, 4 cột trên Tablet/Desktop */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <span>Đang mượn</span>
            <BookOpen className="w-3.5 h-3.5 text-[#00666b]" />
          </div>
          <div className="mt-1 flex items-baseline gap-1">
            <strong className="text-lg font-black text-slate-900 tabular-nums">{stats.totalBorrowed}</strong>
            <span className="text-[11px] text-slate-400 font-semibold">/ 20 cuốn</span>
          </div>
        </div>

        <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <span>Sắp hết hạn</span>
            <Clock className="w-3.5 h-3.5 text-amber-600" />
          </div>
          <div className="mt-1 flex items-baseline gap-1">
            <strong className="text-lg font-black text-amber-600 tabular-nums">{stats.warningCount}</strong>
            <span className="text-[11px] text-slate-400 font-semibold">cuốn (≤3 ngày)</span>
          </div>
        </div>

        <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <span>Quá hạn</span>
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
          </div>
          <div className="mt-1 flex items-baseline gap-1">
            <strong className="text-lg font-black text-rose-600 tabular-nums">{stats.overdueCount}</strong>
            <span className="text-[11px] text-slate-400 font-semibold">cuốn</span>
          </div>
        </div>

        <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <span>Phạt tạm tính</span>
            <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
          </div>
          <div className="mt-1 truncate">
            <strong className={`text-base sm:text-lg font-black tabular-nums ${stats.totalFines > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              {stats.totalFines.toLocaleString('vi-VN')}đ
            </strong>
          </div>
        </div>
      </div>

      {/* Cảnh báo khóa mượn mới & gia hạn khi có sách quá hạn hoặc nợ phạt */}
      {(stats.overdueLoans.length > 0 || unpaidFines.length > 0) && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 border border-rose-300 p-3.5 text-rose-900 shadow-sm space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs min-w-0">
              <div className="font-extrabold">
                Đang có {Math.max(stats.overdueCount, unpaidFines.length)} khoản quá hạn / phạt ({stats.totalFines.toLocaleString('vi-VN')} VNĐ)
              </div>
              <p className="text-[11px] text-rose-800 leading-relaxed">
                Toàn bộ việc tạo đơn mượn mới và gia hạn đang bị khóa. Quét QR đóng phạt online để mở khóa <strong>24 giờ</strong> gia hạn hoặc trả sách (quá 24h sẽ tiếp tục báo quá hạn và tính phạt).
              </p>
            </div>
          </div>
          {stats.overdueLoans.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openOverdueFineQrModal(stats.overdueLoans.map((l) => l.borrowDetailId || l.id))}
                className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Thanh toán phạt QR ({stats.totalFines.toLocaleString('vi-VN')}đ)</span>
              </button>
              <button
                type="button"
                onClick={handleOpenScheduleModal}
                className="py-2 px-3 rounded-xl bg-white border border-rose-300 text-rose-800 text-xs font-bold cursor-pointer"
              >
                Hẹn trả
              </button>
            </div>
          )}
        </div>
      )}

      {/* Nhắc cửa sổ 24 giờ sau khi đã đóng phạt online */}
      {stats.graceLoans.length > 0 && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3.5 text-amber-950 shadow-sm space-y-2 text-xs">
          <div className="flex items-start gap-2">
            <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <div className="font-extrabold">
                Đã đóng phạt {stats.graceLoans.length} cuốn — Vui lòng xử lý trong 24 giờ
              </div>
              {stats.graceLoans.map((gl) => (
                <p key={gl.id} className="text-[11px] text-amber-900">
                  • {gl.title}: còn <strong>{formatGraceRemaining(gl.overdueGraceUntil, nowTick)}</strong> để gia hạn hoặc trả sách.
                </p>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Đơn đặt chờ nhận tại quầy & Phiếu hẹn trả đã tạo */}
      {(pendingOrders.length > 0 || returnTickets.length > 0) && (
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
              <QrCode className="w-4 h-4 text-[#00666b]" />
              <span>Đơn chờ nhận &amp; Phiếu hẹn trả ({pendingOrders.length + returnTickets.length})</span>
            </span>
            <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
              Giữ quầy 48h (BR05)
            </span>
          </div>

          <div className="space-y-2">
            {pendingOrders.map((order) => {
              const orderKey = order.id || order.orderCode;
              const isConfirming = confirmCancelOrderId === orderKey;
              const isCancelling = cancellingOrderId === orderKey;
              const statusUi =
                PENDING_ORDER_STATUS_UI[order.status] || PENDING_ORDER_STATUS_UI.READY_FOR_PICKUP;
              return (
                <div
                  key={orderKey}
                  className="p-2.5 rounded-xl bg-[#f4f8f7] border border-teal-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-mono font-black text-[#00666b]">
                        {order.orderCode}
                      </span>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${statusUi.badgeClass}`}>
                        {statusUi.label} ({order.books?.length || 0} cuốn)
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 truncate">
                      {order.campus} · {order.pickupDate}
                    </p>
                    {Array.isArray(order.books) && order.books.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {order.books.map((bk, idx) => (
                          <span
                            key={`${orderKey}-${bk.code || idx}`}
                            className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] text-slate-700 max-w-full"
                          >
                            <span className="truncate max-w-[180px]">{bk.title}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveBookFromPendingOrder(order, idx)}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer p-0.5"
                              aria-label={`Xóa sách ${bk.title} khỏi đơn`}
                              title="Bỏ cuốn này khỏi đơn mượn"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenQrModal &&
                        onOpenQrModal({
                          mode: 'pickup',
                          lockMode: true,
                          orderCode: order.orderCode,
                          code: order.orderCode,
                          campus: order.campus,
                          pickupDate: order.pickupDate,
                          books: order.books,
                          status: order.status,
                          qrCodeBase64: order.qrCodeBase64,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#00666b] hover:bg-[#005458] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <QrCode className="w-3 h-3" />
                      <span>Mở QR</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        downloadCalendarEvent({
                          code: order.orderCode,
                          summary: `Nhan sach Thu vien UTH (${order.orderCode})`,
                          description: `Don muon ${order.orderCode} - ${order.books?.length || 0} cuon`,
                          location: order.campus,
                          dateText: order.pickupDate,
                          fallbackIso: todayIso,
                        });
                        notify(`Đã tải lịch hẹn nhận ${order.orderCode} (.ics)!`);
                      }}
                      className="px-2 py-1.5 rounded-lg bg-white hover:bg-teal-50 text-[#00666b] border border-teal-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      title="Lưu lịch hẹn nhận sách vào điện thoại (.ics)"
                    >
                      <Calendar className="w-3 h-3" />
                      <span>Lịch</span>
                    </button>

                    <button
                      type="button"
                      disabled={isCancelling}
                      onClick={() => handleCancelPendingOrder(order)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors border ${
                        isConfirming
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white hover:bg-rose-50 text-rose-600 border-rose-200'
                      }`}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{isConfirming ? 'Xác nhận hủy?' : 'Hủy đơn'}</span>
                    </button>
                  </div>
                </div>
              );
            })}

            {returnTickets.map((ticket) => (
              <div
                key={ticket.id || ticket.code}
                className="p-2.5 rounded-xl bg-amber-50/60 border border-amber-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-mono font-black text-amber-900">
                      {ticket.code}
                    </span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-200/70 text-amber-900">
                      Phiếu hẹn trả
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-900/80 truncate mt-0.5">
                    {ticket.pickupDate}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      downloadCalendarEvent({
                        code: ticket.code,
                        summary: `Tra sach Thu vien UTH (${ticket.code})`,
                        description: `Phieu hen tra ${ticket.code}`,
                        location: ticket.campus,
                        dateText: ticket.pickupDate,
                        fallbackIso: todayIso,
                      });
                      notify(`Đã tải lịch hẹn trả ${ticket.code} (.ics)!`);
                    }}
                    className="px-2 py-1.5 rounded-lg bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    title="Lưu lịch hẹn trả sách vào điện thoại (.ics)"
                  >
                    <Calendar className="w-3 h-3" />
                    <span>Lịch</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onOpenQrModal &&
                      onOpenQrModal({
                        mode: 'return',
                        lockMode: true,
                        ...ticket,
                        onCancelReturnTicket: () => executeCancelReturnTicket(ticket),
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <QrCode className="w-3 h-3" />
                    <span>Mở QR trả</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCancelReturnTicket(ticket)}
                    className={`px-2 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border ${
                      confirmCancelTicketId === (ticket.id || ticket.code)
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-white hover:bg-rose-50 text-rose-600 border-rose-200'
                    }`}
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>
                      {confirmCancelTicketId === (ticket.id || ticket.code) ? 'Xác nhận hủy?' : 'Hủy phiếu'}
                    </span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tìm kiếm & Bộ lọc trạng thái */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 flex items-center">
            <Search className="w-4 h-4 absolute left-3.5 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên sách, mã sách, mã đơn PM-UTH..."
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
            onClick={handleRefreshLoans}
            disabled={isLoading}
            className="shrink-0 h-[38px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-teal-50 hover:border-[#00666b]/40 text-slate-700 hover:text-[#00666b] text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-60"
            title="Làm mới trạng thái phiếu mượn"
            aria-label="Làm mới trạng thái phiếu mượn"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-[#00666b]' : ''}`} />
            <span className="hidden sm:inline">Làm mới</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          {STATUS_FILTERS.map((filter) => {
            const count = orderStageCounts[filter.id] ?? 0;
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
      </div>

      {/* Danh sách sách gom nhóm theo từng đơn mượn (đánh số thứ tự & 1 nút QR ở đầu đơn giống PC) */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <LoanCardSkeleton key={i} />
          ))}
        </div>
      ) : dataLoadError ? null : groupedOrderLoans.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-xs font-semibold text-slate-700">
            Không tìm thấy tài liệu phù hợp với bộ lọc hiện tại.
          </p>
          <div className="flex items-center justify-center gap-3 flex-wrap pt-1">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('ALL');
                setSearchQuery('');
              }}
              className="text-xs font-bold text-[#00666b] underline cursor-pointer"
            >
              Xem tất cả tài liệu đang mượn
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedOrderLoans.map((group) => {
            const { orderCode, orderNumber, orderInfo, isPendingPickup, loans: orderLoans } = group;
            const statusUi = ORDER_STATUS_UI[orderInfo.status] || ORDER_STATUS_UI.NEW;
            const orderKey = orderInfo.id || orderCode;
            const isConfirmingCancel = confirmCancelOrderId === orderKey;
            const isCancelling = cancellingOrderId === orderKey;

            return (
              <section
                key={orderCode}
                aria-label={`Đơn mượn ${orderCode}`}
                className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden"
              >
                {/* Header đơn mượn: Số thứ tự + Mã đơn + Trạng thái + 1 nút QR duy nhất cho cả đơn */}
                <div className="px-3.5 py-3 bg-gradient-to-r from-[#f0f7f7] to-slate-50 border-b border-slate-200/80 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-[#00666b] text-white text-[10px] font-bold shrink-0">
                        Đơn #{orderNumber}
                      </span>
                      <span className="font-mono text-xs font-black text-slate-900 truncate">
                        {orderCode}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenOrderQr(orderInfo, orderLoans)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 shrink-0 transition-all cursor-pointer active:scale-95 ${
                        isPendingPickup
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                          : 'bg-white hover:bg-teal-50 text-[#00666b] border border-[#00666b]/40'
                      }`}
                      title={`Mở mã QR của đơn ${orderCode}`}
                    >
                      <QrCode className="w-3.5 h-3.5 shrink-0" />
                      <span>{isPendingPickup ? 'QR nhận sách' : 'Mã QR'}</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-600">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${statusUi.badgeClass}`}>
                        {statusUi.label}
                      </span>
                      <span className="font-semibold text-slate-500">· {orderLoans.length} cuốn</span>
                      <span className="inline-flex items-center gap-0.5 text-slate-500">
                        <MapPin className="w-3 h-3 text-[#00666b] shrink-0" />
                        <span>{getCampusInfo(orderInfo.campusCode).name}</span>
                      </span>
                    </div>

                    {isPendingPickup && orderInfo.orderId && (
                      <button
                        type="button"
                        disabled={isCancelling}
                        onClick={() => handleCancelPendingOrder(orderInfo)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer border ${
                          isConfirmingCancel
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-white hover:bg-rose-50 text-rose-600 border-rose-200'
                        }`}
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{isConfirmingCancel ? 'Xác nhận?' : 'Hủy đơn'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Danh sách từng cuốn sách thuộc đơn (không lặp QR trên từng cuốn) */}
                <div className="divide-y divide-slate-100">
                  {orderLoans.map((loan) => {
                    const isGrace24h =
                      (loan.status === 'GRACE_24H' || loan.overdueGraceActive) &&
                      (!loan.overdueGraceUntilTs || loan.overdueGraceUntilTs > nowTick);
                    const isCompletedOriginal = loan.status === 'RETURNED' || loan.status === 'LOST';
                    const isOrderBorrowed = isLoanBorrowedStage(loan);
                    const pendingReturnTicket =
                      !isCompletedOriginal && isOrderBorrowed
                        ? pendingReturnTicketByDetailId.get(Number(loan.borrowDetailId ?? loan.id))
                        : null;
                    const effectiveStatus = isCompletedOriginal
                      ? loan.status
                      : !isOrderBorrowed
                      ? 'PENDING_PICKUP'
                      : pendingReturnTicket
                      ? 'PENDING_RETURN'
                      : isGrace24h
                      ? 'GRACE_24H'
                      : loan.status === 'OVERDUE' ||
                        (loan.overdueGraceUntilTs > 0 && loan.overdueGraceUntilTs <= nowTick)
                      ? 'OVERDUE'
                      : loan.status;
                    const badge = STATUS_BADGE_MAP[effectiveStatus] || STATUS_BADGE_MAP.NORMAL;
                    const isReturned = effectiveStatus === 'RETURNED';
                    const isLost = effectiveStatus === 'LOST';
                    const isPendingPickupItem = effectiveStatus === 'PENDING_PICKUP';
                    const isPendingReturn = effectiveStatus === 'PENDING_RETURN';
                    const isOverdue = effectiveStatus === 'OVERDUE';
                    const progressPct = Math.min(
                      100,
                      Math.max(8, Math.round((loan.elapsedDays / (loan.totalDurationDays || 45)) * 100))
                    );

                    return (
                      <article key={loan.id} className="p-3.5 space-y-2.5">
                        {/* Thông tin sách */}
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            onClick={() => setSelectedDetailLoan(loan)}
                            className="w-11 h-14 rounded-xl text-white flex items-center justify-center text-[10px] font-black tracking-tight shrink-0 shadow-sm px-1 text-center leading-tight cursor-pointer"
                            style={{ backgroundColor: loan.coverBg }}
                          >
                            {(loan.code || 'UTH').split('-')[0]}
                          </div>
                          <div className="flex-1 min-w-0 space-y-0.5">
                            <h3
                              onClick={() => setSelectedDetailLoan(loan)}
                              className="text-xs sm:text-sm font-bold text-slate-900 leading-snug line-clamp-2 cursor-pointer"
                            >
                              {loan.title}
                            </h3>
                            <p className="text-[11px] text-slate-500 truncate">
                              {loan.author}
                              {loan.shelfLocation && loan.shelfLocation !== '—' ? ` · Kệ ${loan.shelfLocation}` : ''}
                            </p>
                            {loan.category ? (
                              <p className="text-[11px] text-slate-500 truncate">
                                {loan.category}
                              </p>
                            ) : null}
                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              <span className="text-[11px] font-mono text-slate-500 truncate">
                                {loan.code}
                              </span>
                              <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 whitespace-nowrap ${badge.badgeClass}`}>
                                {badge.label}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Hạn trả & Thanh tiến độ */}
                        <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] gap-2">
                            <span className="text-slate-500">
                              {isPendingPickupItem ? 'Dự kiến nhận:' : 'Hạn trả:'}{' '}
                              <strong className="text-slate-800">
                                {isPendingPickupItem ? loan.borrowDate : loan.dueDate}
                              </strong>
                            </span>
                            {isReturned ? (
                              <span className="font-bold text-emerald-700 shrink-0">
                                {loan.actualReturnDate ? `Đã trả: ${loan.actualReturnDate}` : 'Đã hoàn trả'}
                              </span>
                            ) : isLost ? (
                              <span className="font-bold text-slate-600 shrink-0">Đã báo mất</span>
                            ) : isPendingPickupItem ? (
                              <span className="font-bold text-sky-700 shrink-0">Chờ nhận tại quầy</span>
                            ) : isPendingReturn ? (
                              <span className="font-bold text-amber-800 shrink-0">Đang hẹn trả</span>
                            ) : isGrace24h ? (
                              <span className="font-bold text-amber-800 shrink-0">
                                Đã đóng phạt • Còn {formatGraceRemaining(loan.overdueGraceUntil, nowTick)}
                              </span>
                            ) : isOverdue ? (
                              <span className="font-bold text-rose-600 shrink-0">
                                Trễ {loan.overdueDays || Math.abs(loan.daysLeft)} ngày • {(loan.fineAmount || 0).toLocaleString('vi-VN')}đ
                              </span>
                            ) : (
                              <span className={`font-bold shrink-0 ${loan.status === 'WARNING' ? 'text-amber-700' : 'text-emerald-700'}`}>
                                Còn {loan.daysLeft} ngày
                              </span>
                            )}
                          </div>
                          <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                effectiveStatus === 'PENDING_PICKUP'
                                  ? 'bg-sky-500'
                                  : effectiveStatus === 'OVERDUE'
                                  ? 'bg-rose-500'
                                  : effectiveStatus === 'WARNING' || effectiveStatus === 'GRACE_24H' || effectiveStatus === 'PENDING_RETURN'
                                  ? 'bg-amber-500'
                                  : 'bg-[#00666b]'
                              }`}
                              style={{ width: `${isPendingPickupItem ? 15 : progressPct}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span>{isPendingPickupItem ? 'Đặt mượn trực tuyến' : `Mượn ngày ${loan.borrowDate}`}</span>
                            {isReturned ? (
                              <span className="font-semibold text-emerald-700">
                                Ngày trả: {loan.actualReturnDate || 'Đã hoàn trả'}
                              </span>
                            ) : isPendingPickupItem ? (
                              <span className="font-semibold text-sky-700">Giữ quầy 48h (BR05)</span>
                            ) : (
                              <span>Gia hạn: {loan.renewCount}/{MAX_RENEWALS_ALLOWED} lần</span>
                            )}
                          </div>
                        </div>

                        {/* Nút hành động cân đối trên từng cuốn sách */}
                        {isOverdue ? (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => openOverdueFineQrModal([loan.borrowDetailId || loan.id])}
                              className="py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer bg-rose-600 hover:bg-rose-700 text-white shadow-sm"
                            >
                              <QrCode className="w-3.5 h-3.5 shrink-0" />
                              <span>Đóng phạt</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedDetailLoan(loan)}
                              className="py-2 px-3 rounded-xl bg-slate-50 hover:bg-teal-50 text-slate-700 hover:text-[#00666b] border border-slate-200 hover:border-[#00666b]/40 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5 shrink-0" />
                              <span>Xem chi tiết</span>
                            </button>
                          </div>
                        ) : pendingReturnTicket ? (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedDetailLoan(loan)}
                              className="py-2 px-3 rounded-xl bg-slate-50 hover:bg-teal-50 text-slate-700 hover:text-[#00666b] border border-slate-200 hover:border-[#00666b]/40 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5 shrink-0" />
                              <span>Xem chi tiết</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenQrModal &&
                                onOpenQrModal({
                                  ...pendingReturnTicket,
                                  mode: 'return',
                                  lockMode: true,
                                  onCancelReturnTicket: () => executeCancelReturnTicket(pendingReturnTicket),
                                })
                              }
                              className="py-2 px-3 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <QrCode className="w-3.5 h-3.5 shrink-0" />
                              <span>QR phiếu trả</span>
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setSelectedDetailLoan(loan)}
                            className="w-full py-2 px-3 rounded-xl bg-slate-50 hover:bg-teal-50 text-slate-700 hover:text-[#00666b] border border-slate-200 hover:border-[#00666b]/40 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            <span>Xem chi tiết</span>
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Modal Chi tiết tài liệu đang mượn */}
      {selectedDetailLoan && (() => {
        const detailReturned = selectedDetailLoan.status === 'RETURNED';
        const detailLost = selectedDetailLoan.status === 'LOST';
        const detailCompleted = detailReturned || detailLost;
        const detailOrderBorrowed = isLoanBorrowedStage(selectedDetailLoan);
        const detailInGrace =
          (selectedDetailLoan.status === 'GRACE_24H' || selectedDetailLoan.overdueGraceActive) &&
          (!selectedDetailLoan.overdueGraceUntilTs || selectedDetailLoan.overdueGraceUntilTs > nowTick);
        const detailIsOverdue =
          !detailCompleted &&
          detailOrderBorrowed &&
          !detailInGrace &&
          (selectedDetailLoan.status === 'OVERDUE' ||
            (selectedDetailLoan.overdueGraceUntilTs > 0 && selectedDetailLoan.overdueGraceUntilTs <= nowTick));
        const detailPendingTicket = pendingReturnTicketByDetailId.get(
          Number(selectedDetailLoan.borrowDetailId ?? selectedDetailLoan.id)
        );
        const detailRemainingRenewals = Math.max(
          0,
          MAX_RENEWALS_ALLOWED - (Number(selectedDetailLoan.renewCount) || 0)
        );
        const detailCanRenew =
          !detailCompleted &&
          detailOrderBorrowed &&
          !detailPendingTicket &&
          !stats.hasBlockingOverdue &&
          !detailIsOverdue &&
          detailRemainingRenewals > 0;
        const detailCanSchedule =
          !detailCompleted && detailOrderBorrowed && !detailPendingTicket;

        return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chi tiết tài liệu đang mượn"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => setSelectedDetailLoan(null)}
          />
          <div className="relative z-10 w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="bg-gradient-to-r from-[#00383b] to-[#00666b] text-white px-5 py-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] font-mono text-teal-200 block">
                  {selectedDetailLoan.orderCode} • {selectedDetailLoan.code}
                </span>
                <h3 className="text-sm font-bold truncate">{selectedDetailLoan.title}</h3>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!detailOrderBorrowed && (
                  <span className="px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-300/40 text-sky-100 text-[10px] font-bold">
                    Chờ nhận tại quầy
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedDetailLoan(null)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  aria-label="Đóng chi tiết"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <span className="text-[10px] text-slate-400 block">
                    {detailOrderBorrowed ? 'Ngày mượn' : 'Ngày hẹn nhận'}
                  </span>
                  <strong className="text-slate-800">{selectedDetailLoan.borrowDate}</strong>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <span className="text-[10px] text-slate-400 block">
                    {detailOrderBorrowed ? 'Hạn trả dự kiến / hiện tại' : 'Trạng thái đơn'}
                  </span>
                  {detailOrderBorrowed ? (
                    <strong className={detailIsOverdue ? 'text-rose-600' : 'text-[#00666b]'}>
                      {selectedDetailLoan.dueDate}
                    </strong>
                  ) : (
                    <strong className="text-sky-700">Chờ nhận tại quầy</strong>
                  )}
                </div>
                {detailReturned && (
                  <div className="col-span-2 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-emerald-800">Ngày trả thực tế</span>
                    <strong className="text-emerald-700 font-mono">
                      {selectedDetailLoan.actualReturnDate || 'Đã hoàn trả'}
                    </strong>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500 shrink-0">Nhóm tài liệu:</span>
                  <span className="font-medium text-slate-800 text-right">{selectedDetailLoan.category}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Mã tài liệu:</span>
                  <button
                    type="button"
                    onClick={() => handleCopyCode(selectedDetailLoan.code, 'doc', 'mã tài liệu')}
                    className="inline-flex items-center gap-1 font-mono font-bold text-[#00666b] cursor-pointer"
                  >
                    <span>{selectedDetailLoan.code}</span>
                    {copiedField === 'doc' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                {detailOrderBorrowed && selectedDetailLoan.copyCode && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Mã bản sao:</span>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(selectedDetailLoan.copyCode, 'copy', 'mã bản sao')}
                      className="inline-flex items-center gap-1 font-mono font-bold text-[#00666b] cursor-pointer"
                    >
                      <span>{selectedDetailLoan.copyCode}</span>
                      {copiedField === 'copy' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                )}
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500 shrink-0">Vị trí kệ:</span>
                  <span className="font-semibold text-slate-800 text-right">{selectedDetailLoan.shelfLocation || '—'}</span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500 shrink-0">Cơ sở tiếp nhận:</span>
                  <span className="font-semibold text-slate-800 text-right">
                    {getCampusInfo(selectedDetailLoan.campusCode || selectedDetailLoan.campus).name}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500 shrink-0 flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5 text-[#00666b]" /> Thủ thư giao:
                  </span>
                  <span className="font-medium text-slate-700 text-right">{selectedDetailLoan.librarian}</span>
                </div>
                <p className="text-[11px] text-amber-900 bg-amber-50/70 p-2 rounded-lg border border-amber-200 mt-1">
                  💡 <em>Lưu ý:</em> Tài liệu bắt buộc phải được hoàn trả tại đúng cơ sở lúc mượn (<strong>{getCampusInfo(selectedDetailLoan.campusCode || selectedDetailLoan.campus).name}</strong>).
                </p>
              </div>

              {detailReturned && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800">
                  <strong>Đã hoàn trả thành công:</strong>{' '}
                  {selectedDetailLoan.actualReturnDate ? (
                    <>Ngày trả thực tế <strong>{selectedDetailLoan.actualReturnDate}</strong> (</>
                  ) : '('}
                  Hạn trả: <strong>{selectedDetailLoan.dueDate}</strong>). Không còn nghĩa vụ tài chính hoặc phạt trễ hạn.
                </div>
              )}

              {!detailOrderBorrowed && !detailCompleted && (
                <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900">
                  <strong>Chờ nhận tại quầy:</strong> Tài liệu thuộc đơn đặt chưa xác nhận đã nhận sách. Sau khi quét QR nhận sách tại quầy Pick &amp; Go, hệ thống sẽ kích hoạt đếm hạn trả, gia hạn (+45 ngày) và hẹn trả.
                </div>
              )}

              {detailOrderBorrowed && !detailReturned && !detailLost && !detailIsOverdue && !detailInGrace && (
                <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-emerald-800">
                  <strong>Nghĩa vụ tài chính &amp; Phạt quá hạn (BR04):</strong> 0 VNĐ (Không nợ). Vui lòng hoàn trả hoặc gia hạn trước ngày{' '}
                  <strong>{selectedDetailLoan.dueDate}</strong>.
                </div>
              )}

              {detailIsOverdue && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
                  <strong>Phí trễ hạn tạm tính (BR04):</strong>{' '}
                  {(selectedDetailLoan.fineAmount || 0).toLocaleString('vi-VN')} VNĐ (
                  {selectedDetailLoan.overdueDays || Math.abs(selectedDetailLoan.daysLeft)} ngày × 5.000đ/ngày).
                  Hãy quét mã QR để đóng phạt và mở khóa 24 giờ gia hạn hoặc hẹn trả sách.
                </div>
              )}

              {detailInGrace && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950">
                  <strong>Đã thanh toán phạt quá hạn:</strong> Còn{' '}
                  <strong>{formatGraceRemaining(selectedDetailLoan.overdueGraceUntil, nowTick)}</strong> để gia hạn
                  hoặc hẹn trả sách trước khi hệ thống báo quá hạn và tính phạt lại.
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-100 bg-slate-50 grid grid-cols-2 gap-2.5">
              {detailIsOverdue ? (
                <button
                  type="button"
                  onClick={() => {
                    const id = selectedDetailLoan.borrowDetailId || selectedDetailLoan.id;
                    setSelectedDetailLoan(null);
                    openOverdueFineQrModal([id]);
                  }}
                  className="py-2.5 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white shadow-sm cursor-pointer transition-colors"
                >
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span>Đóng phạt</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const targetId = selectedDetailLoan.id;
                    setSelectedDetailLoan(null);
                    openRenewModal([targetId]);
                  }}
                  disabled={!detailCanRenew}
                  title={
                    detailReturned
                      ? 'Tài liệu đã được trả thành công'
                      : detailPendingTicket
                      ? `Sách đang nằm trong phiếu hẹn trả ${detailPendingTicket.code} — vui lòng hủy phiếu trước khi gia hạn`
                      : detailRemainingRenewals <= 0
                      ? `Đã hết lượt gia hạn (tối đa ${MAX_RENEWALS_ALLOWED} lần)`
                      : undefined
                  }
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    detailCanRenew
                      ? 'bg-[#00666b] hover:bg-[#005458] text-white shadow-sm cursor-pointer'
                      : 'bg-slate-200/80 text-slate-400 opacity-60 cursor-not-allowed'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Gia hạn (còn {detailRemainingRenewals} lượt)</span>
                </button>
              )}
              <button
                type="button"
                disabled={!detailCanSchedule}
                onClick={() => {
                  const targetId = selectedDetailLoan.id;
                  setSelectedDetailLoan(null);
                  handleOpenScheduleModal([targetId]);
                }}
                className={`py-2.5 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  detailCanSchedule
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm cursor-pointer'
                    : 'bg-slate-200/80 text-slate-400 opacity-60 cursor-not-allowed'
                }`}
              >
                {detailReturned ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {detailReturned
                    ? 'Đã trả sách'
                    : detailLost
                    ? 'Đã báo mất'
                    : detailPendingTicket
                    ? 'Đang hẹn trả'
                    : !detailOrderBorrowed
                    ? 'Chờ nhận sách'
                    : 'Hẹn trả'}
                </span>
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Modal Đặt lịch hẹn trả (BR06) - Mở toàn màn hình trên Mobile */}
      {isScheduleModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Đặt lịch hẹn trả sách"
          className="fixed inset-0 z-[70] bg-white flex flex-col"
        >
          <form
            onSubmit={handleConfirmScheduleReturn}
            className="w-full h-[100dvh] bg-white flex flex-col overflow-hidden"
          >
            <div className="bg-gradient-to-r from-[#00383b] to-[#00666b] text-white px-5 py-4 pt-[max(1rem,env(safe-area-inset-top))] flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-bold">Đặt lịch hẹn trả sách (Pick &amp; Go)</h3>
                <p className="text-[11px] text-teal-100">
                  Đã chọn {returnModalBookIds.length}/{returnableLoans.length} cuốn đang mượn
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsScheduleModalOpen(false)}
                aria-label="Đóng"
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 text-xs">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="font-semibold text-slate-700">
                    Chọn sách đang mượn cần trả:
                  </label>
                  {returnableLoans.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleToggleSelectAllReturnModal()}
                      className="text-[11px] font-bold text-[#00666b] hover:underline cursor-pointer"
                    >
                      {returnModalBookIds.length > 0 ? 'Bỏ chọn tất cả' : 'Chọn theo cơ sở'}
                    </button>
                  )}
                </div>
                <div className="max-h-60 overflow-y-auto space-y-1.5 p-2 rounded-xl bg-slate-50 border border-slate-200">
                  {returnableLoans.map((item) => {
                    const checked = returnModalBookIds.includes(item.id);
                    const itemCampus = item.campusCode || 'CS1';
                    const isDifferentCampus = Boolean(
                      enforcedMobileReturnCampusCode && itemCampus !== enforcedMobileReturnCampusCode
                    );
                    const projected = computeLoanOverdueForDate(item, appointmentDate);
                    return (
                      <label
                        key={item.id}
                        className={`flex items-center justify-between gap-2 p-2 rounded-lg border transition-colors ${
                          isDifferentCampus
                            ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                            : checked
                            ? 'bg-teal-50 border-[#00666b]/40 cursor-pointer'
                            : 'bg-white border-slate-200 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={isDifferentCampus}
                            onChange={() => toggleReturnModalBook(item.id)}
                            className="w-4 h-4 rounded border-slate-300 text-[#00666b] focus:ring-[#00666b] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-800 block truncate max-w-[190px]">{item.title}</span>
                              <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-teal-50 text-[#00666b] border border-teal-200 shrink-0">
                                {itemCampus}
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-slate-500 block">
                              Đơn {item.orderCode} • Hạn: {item.dueDate}
                              {isDifferentCampus ? ' • Khác cơ sở' : ''}
                            </span>
                          </div>
                        </div>
                        {projected.overdueDays > 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap shrink-0">
                            Quá hạn {projected.overdueDays}d{projected.extraDays > 0 ? ` (+${projected.extraDays}d)` : ''}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-semibold text-slate-700">Cơ sở trả sách bắt buộc</label>
                  <span className="text-[10px] font-bold text-[#00666b] inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Mượn đâu trả đó
                  </span>
                </div>
                {enforcedMobileReturnCampusCode ? (
                  <div className="w-full rounded-xl border border-[#00666b]/40 bg-teal-50/70 px-3 py-2.5 text-slate-800 flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-lg bg-[#00666b] text-white font-mono font-bold text-[10px] shrink-0">
                      {enforcedMobileReturnCampusCode}
                    </span>
                    <span className="font-semibold text-[11px] truncate">
                      {getCampusInfo(enforcedMobileReturnCampusCode).fullName}
                    </span>
                  </div>
                ) : (
                  <div className="w-full rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5 text-[11px] text-slate-500">
                    Tích chọn sách ở trên để hệ thống tự động khóa đúng cơ sở đã mượn.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Ngày hẹn trả</label>
                  <div className="relative">
                    <input
                      type="date"
                      min={todayIso}
                      max={maxReturnDateInfo.iso || undefined}
                      value={appointmentDate}
                      onChange={(e) => setAppointmentDate(e.target.value)}
                      required
                      className="uth-date-input w-full min-h-[42px] rounded-xl border border-slate-200 px-3 pr-10 py-2.5 bg-white text-left text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#00666b]"
                    />
                    <Calendar className="w-4 h-4 text-slate-600 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                  {maxReturnDateInfo.vi && (
                    <span className="block text-[10px] text-amber-700 font-medium mt-1">
                      BR06: Tối đa đến {maxReturnDateInfo.vi}
                    </span>
                  )}
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Khung giờ</label>
                  <select
                    value={appointmentTimeSlot}
                    onChange={(e) => setAppointmentTimeSlotChoice(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#00666b]"
                  >
                    {MOBILE_RETURN_TIME_SLOTS.map((slot) => {
                      const slotStatus = getTimeSlotStatus(
                        slot,
                        appointmentDate,
                        enforcedMobileReturnCampusCode || 'CS1'
                      );
                      return (
                        <option key={slot.id} value={slot.value} disabled={slotStatus.disabled}>
                          {slot.label}
                          {slotStatus.reason === 'PASSED' ? ' (Đã qua ca)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-snug">
                <strong>Lưu ý hiệu lực phiếu trả:</strong> Phiếu chỉ có hiệu lực đến hết ngày{' '}
                <strong>{String(appointmentDate || '').slice(0, 10).split('-').reverse().join('/')}</strong>. Nếu hết ngày hẹn chưa trả sách tại quầy, hệ thống sẽ <strong>tự động hủy phiếu</strong> và cộng tiếp ngày trễ hạn.
              </div>

              {mobileReturnFinePreview.totalPayableAmount > 0 && (
                <div className="p-3 rounded-xl bg-rose-50/90 border border-rose-200 text-xs space-y-1.5">
                  <div className="flex items-center gap-1.5 font-bold text-rose-900">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>
                      {mobileReturnFinePreview.ticketLateFee === 0 && mobileReturnFinePreview.accountFineAmount > 0
                        ? 'Tài khoản hiện còn sách quá hạn / nợ phạt khác'
                        : 'Phí phạt phiếu trả & nợ tài khoản (có thể thu gộp tại quầy)'}
                    </span>
                  </div>
                  {mobileReturnFinePreview.extraDaysFromToday > 0 && (
                    <div className="px-2.5 py-1.5 rounded-lg bg-amber-100/80 border border-amber-300 text-[11px] text-amber-950 font-medium">
                      Hẹn trả ngày{' '}
                      <strong>{String(appointmentDate || '').slice(0, 10).split('-').reverse().join('/')}</strong>{' '}
                      (trễ thêm <strong>+{mobileReturnFinePreview.extraDaysFromToday} ngày</strong> so với hôm nay) sẽ cộng thêm{' '}
                      <strong>{(mobileReturnFinePreview.extraDaysFromToday * LATE_FINE_PER_DAY).toLocaleString('vi-VN')} đ</strong>/cuốn quá hạn.
                    </div>
                  )}
                  {mobileReturnFinePreview.ticketLateFee === 0 && mobileReturnFinePreview.accountFineAmount > 0 && (
                    <p className="text-[11px] text-amber-900 leading-snug">
                      Các sách trong phiếu trả đều đúng hạn. Tài khoản hiện còn sách quá hạn khác (có thể tích chọn đóng gộp tại quầy):
                    </p>
                  )}
                  <div className="space-y-1 text-[11px]">
                    <div className="flex items-center justify-between text-slate-700">
                      <span>Phí trễ hạn sách trong phiếu:</span>
                      <strong className="text-slate-900">
                        {mobileReturnFinePreview.ticketLateFee.toLocaleString('vi-VN')} đ
                      </strong>
                    </div>
                    {mobileReturnFinePreview.selectedFineItems?.length > 0 && (
                      <ul className="pl-3 pt-1 space-y-0.5 text-[10.5px] text-rose-800 border-t border-rose-200/70">
                        {mobileReturnFinePreview.selectedFineItems.map((si, idx) => (
                          <li key={idx} className="flex items-center justify-between gap-2">
                            <span className="truncate">
                              • Quá hạn {si.overdueDays} ngày
                              {si.extraDays > 0 ? ` (+${si.extraDays}d)` : ''} - {si.title}
                            </span>
                            <span className="font-semibold shrink-0">
                              {Number(si.amount || 0).toLocaleString('vi-VN')} đ
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {mobileReturnFinePreview.accountFineAmount > 0 && (
                      <div className="flex items-center justify-between text-amber-800 pt-1">
                        <span>Sách quá hạn còn lại trên tài khoản:</span>
                        <strong>
                          {mobileReturnFinePreview.accountFineAmount.toLocaleString('vi-VN')} đ
                        </strong>
                      </div>
                    )}
                    {mobileReturnFinePreview.accountFineItems.length > 0 && (
                      <ul className="pl-3 pt-1 space-y-0.5 text-[10.5px] text-amber-900 border-t border-rose-200/70">
                        {mobileReturnFinePreview.accountFineItems.map((fi, idx) => (
                          <li key={idx} className="flex items-center justify-between gap-2">
                            <span className="truncate">
                              • {fi.label}
                              {fi.extraDays > 0 ? ` (+${fi.extraDays}d)` : ''}
                            </span>
                            <span className="font-semibold shrink-0">
                              {Number(fi.amount || 0).toLocaleString('vi-VN')} đ
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex items-center justify-between pt-1.5 border-t border-rose-200 font-bold text-rose-800">
                      <span>
                        {mobileReturnFinePreview.ticketLateFee === 0 && mobileReturnFinePreview.accountFineAmount > 0
                          ? 'Tổng nợ quá hạn còn lại:'
                          : 'Tổng dự kiến (nếu đóng gộp toàn bộ):'}
                      </span>
                      <span className="text-sm text-rose-700">
                        {mobileReturnFinePreview.totalPayableAmount.toLocaleString('vi-VN')} đ
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Ghi chú tình trạng sách (nếu có)</label>
                <textarea
                  rows={2}
                  value={appointmentNote}
                  onChange={(e) => setAppointmentNote(e.target.value)}
                  placeholder="Ví dụ: Sách nguyên vẹn, trả đủ phụ lục..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#00666b]"
                />
              </div>
            </div>

            <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] bg-slate-50 border-t border-slate-100 flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsScheduleModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isSubmittingReturn || returnModalBookIds.length === 0 || !appointmentTimeSlot}
                className="flex-1 py-2.5 rounded-xl bg-[#00666b] hover:bg-[#005458] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isSubmittingReturn ? 'Đang tạo phiếu...' : 'Tạo phiếu & Lấy QR'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      <OverdueFineQrModal
        isOpen={qrFineModal.open}
        borrowDetailIds={qrFineModal.borrowDetailIds}
        onClose={() => setQrFineModal({ open: false, borrowDetailIds: [] })}
        onShowToast={onShowToast}
      />

      <RenewBooksModal
        isOpen={isRenewModalOpen}
        renewableLoans={
          renewTargetLoanIds
            ? returnableLoans.filter((l) => renewTargetLoanIds.includes(l.id))
            : returnableLoans
        }
        hasBlockingOverdue={stats.hasBlockingOverdue}
        onClose={() => {
          setIsRenewModalOpen(false);
          setRenewTargetLoanIds(null);
        }}
        onOpenReturnSchedule={() => handleOpenScheduleModal()}
        onOpenOverdueFineQr={
          stats.overdueLoans.length > 0
            ? () => openOverdueFineQrModal(stats.overdueLoans.map((l) => l.borrowDetailId || l.id))
            : undefined
        }
        onShowToast={onShowToast}
      />
    </div>
  );
}

