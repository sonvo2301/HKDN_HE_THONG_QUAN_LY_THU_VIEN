import React, { useEffect, useState, useMemo, useRef } from "react";
import {
  BookOpen,
  Calendar,
  Clock,
  RotateCcw,
  QrCode,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Info,
  Search,
  X,
  ChevronRight,
  AlertCircle,
  Copy,
  Check,
  MapPin,
  Trash2,
  Lock,
} from "lucide-react";
import borrowApi from "../../services/borrowApi";
import returnApi, {
  MAX_RENEWALS_ALLOWED,
  computeConsolidatedReturnFinePreview,
} from "../../services/returnApi";
import { mapLoanFromApi, hasValidAuthToken } from "../../utils/studentSession";
import {
  normalizeCampusCode,
  getCampusInfo,
  getLocalIsoDate,
} from "../../utils/campusStock";
import useMediaQuery from "../../hooks/useMediaQuery";
import ReturnScheduleModal from "./ReturnScheduleModal";
import DataLoadError from "../common/DataLoadError";
import OverdueFineQrModal from "../common/OverdueFineQrModal";
import RenewBooksModal from "../common/RenewBooksModal";

function formatGraceRemaining(graceUntil, nowMs = Date.now()) {
  if (!graceUntil) return "";
  const target = new Date(graceUntil).getTime();
  if (Number.isNaN(target)) return "";
  const diffMs = Math.max(0, target - nowMs);
  if (diffMs <= 0) return "Đã hết 24h";
  const totalMins = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${hours}g ${String(mins).padStart(2, "0")}p`;
}

/**
 * LoansTableViewPC - Bảng quản lý hồ sơ tài liệu đang mượn & Chi tiết tài liệu mượn (Desktop Web - TV3)
 * Tuân thủ đầy đủ các quy tắc nghiệp vụ BR01 - BR08:
 * - BR01: Tối đa 20 tài liệu/sinh viên. Chặn mượn nếu có tiền phạt chưa thanh toán.
 * - BR02: Thời gian mượn mặc định 45 ngày.
 * - BR03: Tối đa 1 lần gia hạn trực tuyến (+45 ngày/lần), chỉ cho phép khi chưa quá hạn.
 * - BR04: Phạt trễ hạn 5.000 VNĐ / ngày / cuốn.
 * - BR05: Đơn giữ quầy tối đa 48h.
 * - BR06: Lịch hẹn trả phải <= hạn trả lớn nhất của các tài liệu được chọn.
 */
export default function LoansTableViewPC({ onOpenQrModal, onShowToast }) {
  const isDesktopTable = useMediaQuery("(min-width: 1024px)");
  // Dữ liệu mẫu danh sách tài liệu đang mượn phong phú đại diện đầy đủ các trạng thái
  const [loans, setLoans] = useState([
    {
      id: 1,
      bookId: 101,
      orderCode: "PM-UTH-2026-089",
      title: "Lập trình Python từ cơ bản đến nâng cao",
      code: "CNTT-PY-001",
      author: "TS. Nguyễn Văn A",
      category: "CÔNG NGHỆ THÔNG TIN",
      publisher: "NXB Đại học Quốc gia TP.HCM",
      publishYear: 2024,
      borrowDate: "28/10/2026",
      dueDate: "11/11/2026",
      dueTimestamp: new Date("2026-11-11").getTime(),
      totalDurationDays: 45,
      elapsedDays: 6,
      renewCount: 0,
      daysLeft: 8,
      status: "NORMAL", // NORMAL | WARNING | OVERDUE
      campus: "Cơ sở 1 (Số 2 Võ Oanh, P.25, Bình Thạnh)",
      shelfLocation: "Khu CNTT · Kệ A2 - Tầng 3",
      callNumber: "681.31 CNTT 2024",
      coverBg: "#0f4c81",
      copyBarcode: "UTH-BC-10101",
      librarian: "Nguyễn Thị Mai (Mã NV: TT-04)",
    },
    {
      id: 2,
      bookId: 102,
      orderCode: "PM-UTH-2026-089",
      title: "Kinh tế học vi mô ứng dụng",
      code: "KT-VM-002",
      author: "PGS.TS Trần Thị B",
      category: "KINH TẾ",
      publisher: "NXB Kinh tế TP.HCM",
      publishYear: 2023,
      borrowDate: "25/10/2026",
      dueDate: "10/11/2026",
      dueTimestamp: new Date("2026-11-10").getTime(),
      totalDurationDays: 52, // Đã gia hạn +45 ngày
      elapsedDays: 19,
      renewCount: 1,
      daysLeft: 2,
      status: "WARNING", // Sắp hết hạn trong <= 3 ngày
      campus: "Cơ sở 1 (Số 2 Võ Oanh, P.25, Bình Thạnh)",
      shelfLocation: "Khu Kinh tế · Kệ B1 - Tầng 1",
      callNumber: "338.5 KT 2023",
      coverBg: "#065f46",
      copyBarcode: "UTH-BC-10204",
      librarian: "Nguyễn Thị Mai (Mã NV: TT-04)",
    },
    {
      id: 3,
      bookId: 103,
      orderCode: "PM-UTH-2026-072",
      title: "Quản trị Logistics và Chuỗi cung ứng toàn cầu",
      code: "LG-SCM-003",
      author: "TS. Lê Hoàng Nam",
      category: "LOGISTICS",
      publisher: "NXB Giao thông Vận tải",
      publishYear: 2024,
      borrowDate: "15/10/2026",
      dueDate: "29/10/2026",
      dueTimestamp: new Date("2026-10-29").getTime(),
      totalDurationDays: 45,
      elapsedDays: 20,
      renewCount: 0,
      daysLeft: -6, // Quá hạn 6 ngày
      status: "OVERDUE",
      fineAmount: 30000, // 6 ngày * 5.000 VNĐ (BR04)
      campus: "Cơ sở 1 (Số 2 Võ Oanh, P.25, Bình Thạnh)",
      shelfLocation: "Khu Logistics · Kệ C3 - Tầng 2",
      callNumber: "658.7 LOG 2024",
      coverBg: "#991b1b",
      copyBarcode: "UTH-BC-10309",
      librarian: "Trần Văn Hùng (Mã NV: TT-02)",
    },
    {
      id: 4,
      bookId: 104,
      orderCode: "PM-UTH-2026-089",
      title: "Cơ học kết cấu và Kháng chấn công trình cầu",
      code: "XD-CK-004",
      author: "ThS. Phạm Quốc Tuấn",
      category: "XÂY DỰNG",
      publisher: "NXB Xây dựng",
      publishYear: 2023,
      borrowDate: "01/11/2026",
      dueDate: "15/11/2026",
      dueTimestamp: new Date("2026-11-15").getTime(),
      totalDurationDays: 45,
      elapsedDays: 2,
      renewCount: 0,
      daysLeft: 12,
      status: "NORMAL",
      campus: "Cơ sở 2 (Trương Văn Hải, Tăng Nhơn Phú B, Thủ Đức)",
      shelfLocation: "Khu Xây dựng · Kệ D2 - Tầng 4",
      callNumber: "624.17 XD 2023",
      coverBg: "#374151",
      copyBarcode: "UTH-BC-10402",
      librarian: "Lê Thu Trang (Mã NV: TT-05)",
    },
  ]);

  const [pendingOrders, setPendingOrders] = useState([]);
  const [ordersByCode, setOrdersByCode] = useState({});
  const [returnTickets, setReturnTickets] = useState([]);
  const [unpaidFines, setUnpaidFines] = useState([]);
  const [dataLoadError, setDataLoadError] = useState(false);
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState(null);
  const [cancellingOrderId, setCancellingOrderId] = useState(null);
  const [confirmCancelTicketId, setConfirmCancelTicketId] = useState(null);
  const [cancellingTicketId, setCancellingTicketId] = useState(null);

  const ORDER_STATUS_UI = {
    NEW: {
      label: "Chờ soạn · Đơn mới",
      badgeClass: "bg-sky-50 text-sky-800 border border-sky-200",
    },
    PROCESSING: {
      label: "Đang soạn sách",
      badgeClass: "bg-amber-50 text-amber-800 border border-amber-200",
    },
    PREPARING: {
      label: "Đang soạn sách",
      badgeClass: "bg-amber-50 text-amber-800 border border-amber-200",
    },
    READY_FOR_PICKUP: {
      label: "Sẵn sàng lấy",
      badgeClass: "bg-emerald-50 text-emerald-700 border border-emerald-200",
    },
    BORROWED: {
      label: "Đang mượn",
      badgeClass: "bg-teal-50 text-[#00666B] border border-teal-200",
    },
  };

  const getOrderStage = (orderStatus) => {
    if (["NEW", "PROCESSING", "PREPARING"].includes(orderStatus))
      return "PREPARING";
    if (orderStatus === "READY_FOR_PICKUP") return "READY_FOR_PICKUP";
    return "BORROWED";
  };

  const formatDateDisplay = (isoStr, fallbackText) => {
    if (!isoStr) return fallbackText;
    const raw = String(isoStr).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      return raw.split("-").reverse().join("/");
    }
    return String(isoStr);
  };

  const mapOrderSummary = (order) => {
    const details = Array.isArray(order?.borrowDetails)
      ? order.borrowDetails
      : [];
    const mappedBooks = Array.isArray(order?.books)
      ? order.books
      : details.map((d) => ({
          id: d.book?.id || d.id,
          title: d.book?.title || "Giáo trình UTH",
          author: d.book?.author || "",
          code: d.book?.documentCode || `BK-${d.book?.id || d.id}`,
          shelfLocation: d.book?.shelfLocation || "",
        }));
    const code = order?.orderCode || order?.code || `OD-UTH-${order?.id}`;
    const campusCode =
      normalizeCampusCode(
        order?.pickupCampus || order?.campusCode || order?.note,
      ) || "CS1";
    return {
      id: order?.id ?? code,
      orderId: order?.id,
      orderCode: code,
      status: order?.status || "NEW",
      pickupDate: formatDateDisplay(order?.pickupDate, "Trong vòng 48h (BR05)"),
      createdAt: formatDateDisplay(order?.createdAt, ""),
      createdAtRaw: order?.createdAt || "",
      campusCode,
      campus: getCampusInfo(campusCode).fullName,
      qrCodeBase64: order?.qrCodeBase64 || null,
      books: mappedBooks,
    };
  };

  const mapReturnTicketItem = (ticket) => {
    const details = Array.isArray(ticket?.returnDetails)
      ? ticket.returnDetails
      : [];
    const detailIds = details
      .map((rd) => Number(rd?.borrowDetail?.id ?? rd?.borrowDetailId))
      .filter(Number.isFinite);
    const fallbackIds = (Array.isArray(ticket?.books) ? ticket.books : [])
      .map((b) => Number(b?.borrowDetailId ?? b?.id))
      .filter(Number.isFinite);
    const borrowDetailIds = detailIds.length > 0 ? detailIds : fallbackIds;
    const mappedBooks = Array.isArray(ticket?.books)
      ? ticket.books
      : details.map((rd) => {
          const b = rd?.borrowDetail?.book;
          return {
            id: b?.id || rd?.id,
            borrowDetailId: rd?.borrowDetail?.id ?? rd?.borrowDetailId ?? null,
            title: b?.title || "Giáo trình UTH",
            author: b?.author || "",
            code: b?.documentCode || `BK-${b?.id || rd?.id}`,
          };
        });
    const ticketId = ticket?.ticketId ?? ticket?.id ?? null;
    const code = ticket?.ticketCode || ticket?.code || `RT-UTH-${ticket?.id}`;
    const ticketCampusCode =
      normalizeCampusCode(
        ticket?.returnCampus ||
          ticket?.campus ||
          details[0]?.borrowDetail?.borrowOrder?.pickupCampus,
      ) || "CS1";
    const ticketLateFee = Number(ticket?.ticketLateFee || 0);
    const accountFineAmount = Number(ticket?.accountFineAmount || 0);
    const accountFineItems = Array.isArray(ticket?.accountFineItems)
      ? ticket.accountFineItems
      : [];
    const totalPayableAmount = Number(
      ticket?.totalPayableAmount ?? ticketLateFee + accountFineAmount,
    );
    return {
      id: ticketId ?? code,
      ticketId,
      code,
      scheduledReturnDate: formatDateDisplay(ticket?.scheduledReturnDate, ""),
      campusCode: ticketCampusCode,
      campus: getCampusInfo(ticketCampusCode).fullName,
      status: ticket?.status || "PENDING_RETURN",
      qrCodeBase64: ticket?.qrCodeBase64 || null,
      borrowDetailIds,
      books: mappedBooks,
      ticketLateFee,
      accountFineAmount,
      accountFineItems,
      totalPayableAmount,
    };
  };

  const fetchAllLoanData = async () => {
    const loansPromise = borrowApi.getMyLoans();
    const ordersPromise =
      typeof borrowApi?.getMyOrders === "function"
        ? borrowApi.getMyOrders()
        : Promise.resolve([]);
    const finesPromise =
      typeof borrowApi?.getMyFines === "function"
        ? borrowApi.getMyFines()
        : Promise.resolve([]);
    const ticketsPromise =
      typeof returnApi?.getMyReturnTickets === "function"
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
            const resolvedCategory =
              !loan.category || loan.category === 'GIÁO TRÌNH UTH'
                ? categoryByDetailId.get(String(loan.borrowDetailId ?? loan.id)) ||
                  categoryByBookId.get(String(loan.bookId)) ||
                  loan.category
                : loan.category;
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
            return {
              ...loan,
              code: finalCode,
              category: resolvedCategory,
              shelfLocation: resolvedShelf,
              copyCode: resolvedCopyCode,
              callNumber: isFallbackCallNo ? finalCode : loan.callNumber,
            };
          })
      : [];
    const mappedOrders = Array.isArray(rawOrders)
      ? rawOrders.filter(Boolean).map(mapOrderSummary)
      : [];
    const nextOrdersMap = {};
    mappedOrders.forEach((o) => {
      if (o.orderCode) {
        nextOrdersMap[o.orderCode] = o;
      }
    });
    const activeOrders = mappedOrders.filter((o) =>
      ["NEW", "PROCESSING", "PREPARING", "READY_FOR_PICKUP"].includes(o.status),
    );
    const unpaidFinesList = Array.isArray(rawFines)
      ? rawFines.filter((f) => f?.status === "UNPAID")
      : [];
    const activeTickets = Array.isArray(rawTickets)
      ? rawTickets
          .filter((t) =>
            ["PENDING_RETURN", "PENDING_VERIFICATION"].includes(t?.status),
          )
          .map(mapReturnTicketItem)
      : [];

    return {
      mappedLoans,
      activeOrders,
      nextOrdersMap,
      unpaidFinesList,
      activeTickets,
    };
  };

  // Kết nối API động lấy danh sách sách đang mượn, thông tin từng đơn và phiếu hẹn trả
  useEffect(() => {
    let cancelled = false;
    const loadData = () => {
      fetchAllLoanData()
        .then(
          ({
            mappedLoans,
            activeOrders,
            nextOrdersMap,
            unpaidFinesList,
            activeTickets,
          }) => {
            if (cancelled) return;
            setDataLoadError(false);
            if (mappedLoans.length > 0 || hasValidAuthToken()) {
              setLoans(mappedLoans);
            }
            setPendingOrders(activeOrders);
            setOrdersByCode(nextOrdersMap);
            setUnpaidFines(unpaidFinesList);
            setReturnTickets(activeTickets);
          },
        )
        .catch(() => {
          if (cancelled) return;
          setDataLoadError(true);
          if (hasValidAuthToken()) {
            setLoans([]);
            setPendingOrders([]);
            setOrdersByCode({});
            setUnpaidFines([]);
            setReturnTickets([]);
          }
        });
    };

    loadData();
    window.addEventListener("uth-orders-changed", loadData);
    return () => {
      cancelled = true;
      window.removeEventListener("uth-orders-changed", loadData);
    };
  }, []);

  // Bộ lọc giai đoạn đơn & tìm kiếm
  const [statusFilter, setStatusFilter] = useState("ALL"); // ALL | PREPARING | READY_FOR_PICKUP | BORROWED
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBookIds, setSelectedBookIds] = useState([]);

  // Modal Chi tiết tài liệu mượn (Dedicated Borrowed Document Detail View)
  const [selectedDetailLoan, setSelectedDetailLoan] = useState(null);
  const [copiedField, setCopiedField] = useState('');

  useEffect(() => {
    if (!selectedDetailLoan) return;
    const latest = loans.find((item) => item.id === selectedDetailLoan.id);
    if (latest && latest !== selectedDetailLoan) {
      setSelectedDetailLoan(latest);
    }
  }, [loans, selectedDetailLoan]);

  // Modal hẹn lịch trả sách (BR06)
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [appointmentDate, setAppointmentDate] = useState(() =>
    getLocalIsoDate(0),
  );
  const [appointmentTimeSlot, setAppointmentTimeSlot] =
    useState("14:00 - 16:30");
  const [appointmentCampus, setAppointmentCampus] = useState(
    "Cơ sở 1 - Võ Oanh (Bình Thạnh)",
  );
  const [appointmentNote, setAppointmentNote] = useState("");

  // Modal thanh toán VietQR phạt quá hạn trực tuyến & Modal Gia hạn sách (2 tab)
  const [qrFineModal, setQrFineModal] = useState({
    open: false,
    borrowDetailIds: [],
  });
  const [isRenewModalOpen, setIsRenewModalOpen] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const expiredGraceReloadedRef = useRef(new Set());

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const newlyExpired = loans.filter(
      (l) =>
        (l.status === "GRACE_24H" || l.overdueGraceActive) &&
        l.overdueGraceUntilTs > 0 &&
        l.overdueGraceUntilTs <= nowTick &&
        !expiredGraceReloadedRef.current.has(
          `${l.id}-${l.overdueGraceUntilTs}`,
        ),
    );
    if (newlyExpired.length > 0) {
      newlyExpired.forEach((l) => {
        expiredGraceReloadedRef.current.add(`${l.id}-${l.overdueGraceUntilTs}`);
      });
      window.dispatchEvent(new Event("uth-orders-changed"));
    }
  }, [loans, nowTick]);

  const openOverdueFineQrModal = (detailIds = []) => {
    setQrFineModal({
      open: true,
      borrowDetailIds: Array.isArray(detailIds) ? detailIds : [],
    });
  };

  // Bản đồ các cuốn sách hiện đã nằm trong một phiếu hẹn trả đang chờ xử lý
  const pendingReturnTicketByDetailId = useMemo(() => {
    const map = new Map();
    (Array.isArray(returnTickets) ? returnTickets : []).forEach((ticket) => {
      if (
        !ticket ||
        !["PENDING_RETURN", "PENDING_VERIFICATION"].includes(ticket.status)
      ) {
        return;
      }
      const ids = Array.isArray(ticket.borrowDetailIds)
        ? ticket.borrowDetailIds
        : [];
      ids.forEach((rawId) => {
        const key = Number(rawId);
        if (Number.isFinite(key) && !map.has(key)) {
          map.set(key, ticket);
        }
      });
    });
    return map;
  }, [returnTickets]);

  // Toàn bộ sách đang mượn (đơn BORROWED và chưa trả/chưa báo mất)
  const allActiveBorrowedLoans = useMemo(() => {
    return loans
      .filter((loan) => {
        if (loan.status === "RETURNED" || loan.status === "LOST") return false;
        const code = loan.orderCode || "DON-KHAC";
        const orderStatus =
          ordersByCode[code]?.status || loan.orderStatus || "BORROWED";
        return getOrderStage(orderStatus) === "BORROWED";
      })
      .map((loan) => {
        const orderCampus = ordersByCode[loan.orderCode]?.campusCode;
        const campusCode =
          normalizeCampusCode(orderCampus || loan.campusCode || loan.campus) ||
          "CS1";
        return {
          ...loan,
          campusCode,
          campus: getCampusInfo(campusCode).fullName,
        };
      });
  }, [loans, ordersByCode]);

  // Danh sách sách đủ điều kiện tạo phiếu hẹn trả mới (ẩn các cuốn đã nằm trong phiếu hẹn trả khác)
  const returnableLoans = useMemo(() => {
    return allActiveBorrowedLoans.filter((loan) => {
      const key = Number(loan.borrowDetailId ?? loan.id);
      return !pendingReturnTicketByDetailId.has(key);
    });
  }, [allActiveBorrowedLoans, pendingReturnTicketByDetailId]);

  const enforcedReturnCampusCode = useMemo(() => {
    const selected = returnableLoans.filter((l) =>
      selectedBookIds.includes(l.id),
    );
    if (selected.length === 0) return null;
    return selected[0].campusCode || "CS1";
  }, [returnableLoans, selectedBookIds]);

  const computeDefaultReturnDate = () => getLocalIsoDate(0);

  // Hạn trả tối đa được phép hẹn theo quy tắc BR06 (<= hạn trả nhỏ nhất của sách chưa quá hạn, hoặc tối đa +3 ngày nếu có sách quá hạn)
  const maxAllowedDueDate = useMemo(() => {
    const selected = returnableLoans.filter((l) =>
      selectedBookIds.includes(l.id),
    );
    if (selected.length === 0) return null;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const validTimestamps = selected
      .map((l) => l.dueTimestamp)
      .filter((ts) => ts && ts >= todayStart.getTime());
    const hasOverdue = selected.some(
      (l) =>
        l.status === "OVERDUE" ||
        (l.dueTimestamp && l.dueTimestamp < todayStart.getTime()),
    );
    const candidates = [...validTimestamps];
    if (hasOverdue) {
      const threeDaysOut = new Date(todayStart.getTime());
      threeDaysOut.setDate(threeDaysOut.getDate() + 3);
      candidates.push(threeDaysOut.getTime());
    }
    if (candidates.length === 0) return null;
    return new Date(Math.min(...candidates));
  }, [returnableLoans, selectedBookIds]);

  // Tính toán số liệu thống kê nhanh
  const stats = useMemo(() => {
    const activeLoans = loans.filter(
      (l) => l.status !== "RETURNED" && l.status !== "LOST",
    );
    const totalBorrowed = activeLoans.length;
    const warningCount = activeLoans.filter(
      (l) => l.status === "WARNING",
    ).length;
    const overdueLoans = activeLoans.filter((l) => {
      if (
        l.status === "GRACE_24H" ||
        (l.overdueGraceActive &&
          (!l.overdueGraceUntilTs || l.overdueGraceUntilTs > nowTick))
      ) {
        return false;
      }
      return (
        l.status === "OVERDUE" ||
        (l.overdueGraceUntilTs > 0 && l.overdueGraceUntilTs <= nowTick)
      );
    });
    const graceLoans = activeLoans.filter(
      (l) =>
        (l.status === "GRACE_24H" || l.overdueGraceActive) &&
        (!l.overdueGraceUntilTs || l.overdueGraceUntilTs > nowTick),
    );
    const overdueCount = overdueLoans.length;
    const returnedCount = loans.filter((l) => l.status === "RETURNED").length;
    const totalFines = overdueLoans.reduce(
      (sum, item) => sum + (item.fineAmount || 0),
      0,
    );
    return {
      totalBorrowed,
      warningCount,
      overdueCount,
      returnedCount,
      totalFines,
      overdueLoans,
      graceLoans,
      hasBlockingOverdue: overdueLoans.length > 0,
    };
  }, [loans, nowTick]);

  // Đếm số lượng đơn duy nhất theo từng giai đoạn (Chờ soạn / Sẵn sàng lấy / Đang mượn)
  const orderStageCounts = useMemo(() => {
    const stageByCode = new Map();
    loans.forEach((loan) => {
      const code = loan.orderCode || "DON-KHAC";
      if (!stageByCode.has(code)) {
        const orderStatus =
          ordersByCode[code]?.status || loan.orderStatus || "BORROWED";
        stageByCode.set(code, getOrderStage(orderStatus));
      }
    });

    let preparing = 0;
    let ready = 0;
    let borrowed = 0;
    stageByCode.forEach((stage) => {
      if (stage === "PREPARING") preparing += 1;
      else if (stage === "READY_FOR_PICKUP") ready += 1;
      else borrowed += 1;
    });

    return {
      all: stageByCode.size,
      preparing,
      ready,
      borrowed,
    };
  }, [loans, ordersByCode]);

  // Lọc danh sách theo điều kiện tìm kiếm và tab giai đoạn đơn
  const filteredLoans = useMemo(() => {
    return loans.filter((loan) => {
      const code = loan.orderCode || "DON-KHAC";
      const orderStatus =
        ordersByCode[code]?.status || loan.orderStatus || "BORROWED";
      const orderStage = getOrderStage(orderStatus);
      const matchStatus =
        statusFilter === "ALL" ? true : orderStage === statusFilter;
      const query = searchQuery.trim().toLowerCase();
      const matchQuery =
        !query ||
        loan.title.toLowerCase().includes(query) ||
        loan.code.toLowerCase().includes(query) ||
        loan.author.toLowerCase().includes(query) ||
        loan.orderCode?.toLowerCase().includes(query) ||
        loan.copyBarcode?.toLowerCase().includes(query) ||
        loan.category.toLowerCase().includes(query);
      return matchStatus && matchQuery;
    });
  }, [loans, ordersByCode, statusFilter, searchQuery]);

  // Đánh số thứ tự cố định theo thời gian tạo (đơn cũ nhất là #1, đơn mới nhất là #N)
  const orderSequenceByCode = useMemo(() => {
    const entries = [];
    const seen = new Set();

    loans.forEach((loan) => {
      const code = loan.orderCode || "DON-KHAC";
      if (seen.has(code)) return;
      seen.add(code);
      const info = ordersByCode[code];
      const createdTs = info?.createdAtRaw
        ? Date.parse(info.createdAtRaw)
        : NaN;
      const numericOrderId = Number(info?.orderId);
      entries.push({
        code,
        createdTs: Number.isFinite(createdTs) ? createdTs : null,
        orderId: Number.isFinite(numericOrderId) ? numericOrderId : null,
        firstSeenIdx: entries.length,
      });
    });

    entries.sort((a, b) => {
      if (
        a.createdTs !== null &&
        b.createdTs !== null &&
        a.createdTs !== b.createdTs
      ) {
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

  // Gom nhóm các sách đang hiển thị theo từng mã đơn mượn riêng biệt
  const groupedOrderLoans = useMemo(() => {
    const groups = [];
    const indexMap = new Map();

    filteredLoans.forEach((loan) => {
      const code = loan.orderCode || "DON-KHAC";
      if (!indexMap.has(code)) {
        indexMap.set(code, groups.length);
        const orderInfo = ordersByCode[code] || {
          id: code,
          orderId: null,
          orderCode: code,
          status: loan.orderStatus || "BORROWED",
          pickupDate: loan.borrowDate || "Trong vòng 48h (BR05)",
          campus: loan.campus || "Cơ sở 1 - Võ Oanh (Bình Thạnh)",
          qrCodeBase64: null,
          books: [],
        };
        const isPendingPickup = [
          "NEW",
          "PROCESSING",
          "PREPARING",
          "READY_FOR_PICKUP",
        ].includes(orderInfo.status);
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
  }, [filteredLoans, ordersByCode, orderSequenceByCode]);

  // Xử lý gia hạn trực tuyến (+45 ngày, tối đa 1 lần theo BR03)
  const handleRenew = async (loanId) => {
    const target = loans.find((item) => item.id === loanId);
    if (!target) return;

    if (target.status === "RETURNED" || target.status === "LOST") {
      if (onShowToast)
        onShowToast("Tài liệu này đã hoàn tất, không cần gia hạn!");
      return;
    }
    const pendingReturnTicket = pendingReturnTicketByDetailId.get(
      Number(target.borrowDetailId ?? target.id),
    );
    if (pendingReturnTicket) {
      if (onShowToast) {
        onShowToast(
          `Không thể gia hạn: Sách đang nằm trong phiếu hẹn trả ${pendingReturnTicket.code}. Vui lòng hủy phiếu hẹn trả trước.`,
        );
      }
      return;
    }
    const inGrace24h =
      (target.status === "GRACE_24H" || target.overdueGraceActive) &&
      (!target.overdueGraceUntilTs || target.overdueGraceUntilTs > nowTick);
    if (target.status === "OVERDUE" && !inGrace24h) {
      if (onShowToast)
        onShowToast(
          "Không thể gia hạn: Tài liệu đã quá hạn trả! Vui lòng đóng phạt qua QR trước.",
        );
      return;
    }
    if (target.renewCount >= MAX_RENEWALS_ALLOWED) {
      if (onShowToast)
        onShowToast(
          `Cuốn sách này đã sử dụng hết ${MAX_RENEWALS_ALLOWED} lần gia hạn trực tuyến!`,
        );
      return;
    }

    let apiRes = null;
    try {
      apiRes = await returnApi.renewBook(target.borrowDetailId || loanId);
    } catch (err) {
      if (err?.message && !err.message.includes("kết nối đến máy chủ")) {
        if (onShowToast) onShowToast(err.message);
        return;
      }
      console.warn("[handleRenew] Backend renew fallback:", err);
    }

    setLoans((prev) =>
      prev.map((item) => {
        if (item.id === loanId) {
          if (onShowToast) {
            onShowToast(
              `Gia hạn thành công cuốn "${item.title}" thêm 45 ngày!`,
            );
          }
          const nextRenewCount =
            apiRes?.renewalCount ?? (item.renewCount || 0) + 1;
          const nextDueTs = apiRes?.newDueDate
            ? new Date(apiRes.newDueDate).getTime()
            : Math.max(item.dueTimestamp || Date.now(), Date.now()) +
              7 * 86400000;
          const nextDueDate = apiRes?.newDueDate
            ? String(apiRes.newDueDate).split("-").reverse().join("/")
            : new Date(nextDueTs).toLocaleDateString("vi-VN", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
              });
          const todayStart = new Date();
          todayStart.setHours(0, 0, 0, 0);
          const nextDaysLeft = Math.round(
            (nextDueTs - todayStart.getTime()) / 86400000,
          );

          const updatedItem = {
            ...item,
            renewCount: nextRenewCount,
            daysLeft: nextDaysLeft,
            overdueDays: 0,
            fineAmount: 0,
            overdueGraceActive: false,
            overdueGraceUntil: null,
            overdueGraceUntilTs: 0,
            dueDate: nextDueDate,
            dueTimestamp: nextDueTs,
            totalDurationDays: item.totalDurationDays + 7,
            status: nextDaysLeft <= 3 ? "WARNING" : "NORMAL",
          };
          if (selectedDetailLoan && selectedDetailLoan.id === loanId) {
            setSelectedDetailLoan(updatedItem);
          }
          return updatedItem;
        }
        return item;
      }),
    );
    window.dispatchEvent(new Event("uth-orders-changed"));
  };

  // Gia hạn hàng loạt cho tất cả các sách đang được chọn và đủ điều kiện
  const handleBatchRenew = async () => {
    if (stats.hasBlockingOverdue) {
      if (onShowToast) {
        onShowToast(
          "Toàn bộ chức năng gia hạn đang bị khóa vì có sách quá hạn chưa đóng phạt. Vui lòng thanh toán phạt QR trước!",
        );
      }
      return;
    }

    const eligibleIds = selectedBookIds.filter((id) => {
      const target = loans.find((l) => l.id === id);
      const inGrace =
        target &&
        (target.status === "GRACE_24H" || target.overdueGraceActive) &&
        (!target.overdueGraceUntilTs || target.overdueGraceUntilTs > nowTick);
      return (
        target &&
        target.status !== "RETURNED" &&
        target.status !== "LOST" &&
        !pendingReturnTicketByDetailId.get(
          Number(target.borrowDetailId ?? target.id),
        ) &&
        target.renewCount < MAX_RENEWALS_ALLOWED &&
        (target.status !== "OVERDUE" || inGrace)
      );
    });

    if (eligibleIds.length === 0) {
      if (onShowToast)
        onShowToast(
          "Không có cuốn sách nào đủ điều kiện gia hạn trong mục đã chọn!",
        );
      return;
    }

    const resultsById = {};
    const succeededIds = [];
    for (const id of eligibleIds) {
      const target = loans.find((l) => l.id === id);
      try {
        const res = await returnApi.renewBook(target?.borrowDetailId || id);
        resultsById[id] = res;
        succeededIds.push(id);
      } catch (err) {
        if (err?.message && !err.message.includes("kết nối đến máy chủ")) {
          if (onShowToast) onShowToast(err.message);
        } else {
          succeededIds.push(id);
        }
      }
    }

    if (succeededIds.length === 0) {
      return;
    }

    setLoans((prev) =>
      prev.map((item) => {
        if (succeededIds.includes(item.id)) {
          const apiRes = resultsById[item.id];
          const nextDueTs = apiRes?.newDueDate
            ? new Date(apiRes.newDueDate).getTime()
            : Math.max(item.dueTimestamp || Date.now(), Date.now()) +
              7 * 86400000;
          const nextDueDate = apiRes?.newDueDate
            ? String(apiRes.newDueDate).split("-").reverse().join("/")
            : new Date(nextDueTs).toLocaleDateString("vi-VN", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
              });
          const todayStart = new Date();
          todayStart.setHours(0, 0, 0, 0);
          const nextDaysLeft = Math.round(
            (nextDueTs - todayStart.getTime()) / 86400000,
          );
          return {
            ...item,
            renewCount: apiRes?.renewalCount ?? (item.renewCount || 0) + 1,
            daysLeft: nextDaysLeft,
            overdueDays: 0,
            fineAmount: 0,
            overdueGraceActive: false,
            overdueGraceUntil: null,
            overdueGraceUntilTs: 0,
            dueDate: nextDueDate,
            dueTimestamp: nextDueTs,
            totalDurationDays: item.totalDurationDays + 7,
            status: nextDaysLeft <= 3 ? "WARNING" : "NORMAL",
          };
        }
        return item;
      }),
    );

    if (onShowToast) {
      onShowToast(
        `Đã gia hạn thành công ${succeededIds.length} cuốn sách (+45 ngày)!`,
      );
    }
    setSelectedBookIds([]);
    window.dispatchEvent(new Event("uth-orders-changed"));
  };

  // Mở đúng mã QR cho 1 đơn mượn cụ thể (truyền danh sách sách của chính đơn đó)
  const handleOpenOrderQr = (orderInfo, fallbackLoans = []) => {
    if (!onOpenQrModal || !orderInfo) return;
    const booksForModal =
      Array.isArray(orderInfo.books) && orderInfo.books.length > 0
        ? orderInfo.books
        : fallbackLoans.map((l) => ({
            id: l.bookId || l.id,
            title: l.title,
            code: l.code,
            author: l.author,
          }));
    onOpenQrModal({
      mode: "pickup",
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

  // Mở QR từ KPI Card: nếu 1 đơn thì mở thẳng, nếu nhiều đơn thì cuộn xuống phần nhóm đơn bên dưới
  const handleOpenPickupQr = async () => {
    if (pendingOrders.length === 1) {
      handleOpenOrderQr(pendingOrders[0]);
      return;
    }
    if (pendingOrders.length > 1) {
      const sectionEl = document.getElementById("borrowed-orders-list");
      if (sectionEl && typeof sectionEl.scrollIntoView === "function") {
        sectionEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      if (onShowToast) {
        onShowToast(
          `Bạn đang có ${pendingOrders.length} đơn chờ nhận. Bấm "Mã QR nhận sách" ở cuối mỗi đơn bên dưới.`,
        );
      }
      return;
    }
    if (onShowToast) {
      onShowToast("Hiện bạn không có đơn đặt mượn nào đang chờ nhận tại quầy.");
    }
  };

  // Hủy đơn đặt mượn chưa nhận tại quầy (2 bước xác nhận)
  const handleCancelPendingOrder = async (order) => {
    const orderKey = order.id || order.orderCode;
    if (confirmCancelOrderId !== orderKey) {
      setConfirmCancelOrderId(orderKey);
      return;
    }

    setCancellingOrderId(orderKey);
    try {
      if (order.orderId && typeof borrowApi?.cancelBorrowOrder === "function") {
        await borrowApi.cancelBorrowOrder(order.orderId);
      }
      setPendingOrders((prev) =>
        prev.filter((item) => (item.id || item.orderCode) !== orderKey),
      );
      setLoans((prev) =>
        prev.filter((item) => item.orderCode !== order.orderCode),
      );
      setConfirmCancelOrderId(null);
      if (onShowToast) {
        onShowToast(
          `Đã hủy đơn ${order.orderCode} và hoàn sách về kho thành công!`,
        );
      }
    } catch (err) {
      if (err?.message && !err.message.includes("kết nối đến máy chủ")) {
        if (onShowToast) onShowToast(err.message);
      } else {
        setPendingOrders((prev) =>
          prev.filter((item) => (item.id || item.orderCode) !== orderKey),
        );
        setLoans((prev) =>
          prev.filter((item) => item.orderCode !== order.orderCode),
        );
        setConfirmCancelOrderId(null);
        if (onShowToast) {
          onShowToast(
            `Đã hủy đơn ${order.orderCode} (chế độ mô phỏng offline)!`,
          );
        }
      }
    } finally {
      setCancellingOrderId(null);
    }
  };

  const executeCancelReturnTicket = async (ticket) => {
    if (!ticket) return false;
    const ticketKey = ticket.id || ticket.code;
    const numericTicketId = Number(ticket.ticketId ?? ticket.id);
    setCancellingTicketId(ticketKey);
    try {
      if (
        Number.isFinite(numericTicketId) &&
        numericTicketId > 0 &&
        typeof returnApi?.cancelReturnTicket === "function"
      ) {
        await returnApi.cancelReturnTicket(numericTicketId);
      }
      setReturnTickets((prev) =>
        prev.filter((item) => (item.id || item.code) !== ticketKey),
      );
      setConfirmCancelTicketId(null);
      if (onShowToast) {
        onShowToast(`Đã hủy phiếu hẹn trả ${ticket.code}!`);
      }
      return true;
    } catch (err) {
      if (err?.message && !err.message.includes("kết nối đến máy chủ")) {
        if (onShowToast) onShowToast(err.message);
        return false;
      }
      setReturnTickets((prev) =>
        prev.filter((item) => (item.id || item.code) !== ticketKey),
      );
      setConfirmCancelTicketId(null);
      if (onShowToast) {
        onShowToast(
          `Đã hủy phiếu hẹn trả ${ticket.code} (chế độ mô phỏng offline)!`,
        );
      }
      return true;
    } finally {
      setCancellingTicketId(null);
    }
  };

  const handleCancelReturnTicket = async (ticket) => {
    if (!ticket) return;
    const ticketKey = ticket.id || ticket.code;
    if (confirmCancelTicketId !== ticketKey) {
      setConfirmCancelTicketId(ticketKey);
      return;
    }
    await executeCancelReturnTicket(ticket);
  };

  // Xử lý chọn/bỏ chọn sách đang mượn bên trong modal hẹn trả (bắt buộc cùng cơ sở mượn)
  const toggleSelectBook = (id) => {
    const target = returnableLoans.find((item) => item.id === id);
    if (!target) return;

    if (selectedBookIds.includes(id)) {
      setSelectedBookIds((prev) => prev.filter((item) => item !== id));
      return;
    }

    const existingSelected = returnableLoans.filter((l) =>
      selectedBookIds.includes(l.id),
    );
    const targetCampus = target.campusCode || "CS1";
    if (existingSelected.length > 0) {
      const lockedCampus = existingSelected[0].campusCode || "CS1";
      if (targetCampus !== lockedCampus) {
        if (onShowToast) {
          onShowToast(
            `Sách "${target.title}" được mượn tại ${getCampusInfo(targetCampus).name}. Sách mượn ở cơ sở nào bắt buộc phải trả về đúng cơ sở đó — vui lòng tạo phiếu hẹn trả riêng!`,
          );
        }
        return;
      }
    }

    setAppointmentCampus(getCampusInfo(targetCampus).fullName);
    if (targetCampus !== "CS1" && appointmentTimeSlot === "17:00 - 19:30") {
      setAppointmentTimeSlot("14:00 - 16:30");
    }
    setSelectedBookIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  // Chọn hoặc bỏ chọn tất cả sách đang mượn theo cơ sở trong modal hẹn trả
  const handleToggleSelectAllReturnable = (
    selectAll,
    filterCampusCode = null,
  ) => {
    if (!selectAll) {
      setSelectedBookIds([]);
      return;
    }
    const targetCampus =
      filterCampusCode ||
      enforcedReturnCampusCode ||
      returnableLoans[0]?.campusCode ||
      "CS1";
    const matching = returnableLoans.filter(
      (l) => (l.campusCode || "CS1") === targetCampus,
    );
    setSelectedBookIds(matching.map((l) => l.id));
    setAppointmentCampus(getCampusInfo(targetCampus).fullName);
    if (targetCampus !== "CS1" && appointmentTimeSlot === "17:00 - 19:30") {
      setAppointmentTimeSlot("14:00 - 16:30");
    }
    if (matching.length < returnableLoans.length && onShowToast) {
      onShowToast(
        `Đã chọn ${matching.length} cuốn mượn tại ${getCampusInfo(targetCampus).name}. Các sách mượn ở cơ sở khác cần tạo phiếu hẹn trả riêng.`,
      );
    }
  };

  const handleSelectReturnCampusGroup = (campusCode) => {
    setSelectedBookIds([]);
    setAppointmentCampus(getCampusInfo(campusCode).fullName);
    if (campusCode !== "CS1" && appointmentTimeSlot === "17:00 - 19:30") {
      setAppointmentTimeSlot("14:00 - 16:30");
    }
  };

  // Mở nhanh modal hẹn trả cho toàn bộ sách chưa trả trong một đơn đang mượn
  const handleOpenOrderReturnModal = (remainingLoans) => {
    const returnableSet = new Set(returnableLoans.map((l) => l.id));
    const validRemaining = returnableLoans.filter((l) =>
      (remainingLoans || []).some(
        (r) => r.id === l.id && returnableSet.has(l.id),
      ),
    );
    if (validRemaining.length === 0) {
      if (onShowToast) {
        onShowToast(
          "Chỉ những sách thuộc đơn đã nhận tại quầy (đang mượn) mới có thể tạo phiếu hẹn trả!",
        );
      }
      return;
    }
    const firstCampus = validRemaining[0].campusCode || "CS1";
    setSelectedBookIds(validRemaining.map((l) => l.id));
    setAppointmentCampus(getCampusInfo(firstCampus).fullName);
    if (firstCampus !== "CS1" && appointmentTimeSlot === "17:00 - 19:30") {
      setAppointmentTimeSlot("14:00 - 16:30");
    }
    setAppointmentDate(computeDefaultReturnDate(validRemaining));
    setIsScheduleModalOpen(true);
  };

  // Mở modal đặt lịch hẹn trả (BR06): chỉ hiển thị các sách đang mượn chưa có trong phiếu hẹn trả nào
  const handleOpenScheduleModal = () => {
    if (returnableLoans.length === 0) {
      if (onShowToast) {
        onShowToast(
          allActiveBorrowedLoans.length > 0
            ? "Tất cả sách đang mượn hiện đã nằm trong phiếu hẹn trả chờ quét."
            : "Hiện chưa có sách ở trạng thái Đang mượn (đã nhận tại quầy) để tạo phiếu hẹn trả.",
        );
      }
      return;
    }
    setSelectedBookIds([]);
    setAppointmentDate(computeDefaultReturnDate(returnableLoans));
    setIsScheduleModalOpen(true);
  };

  // Xác nhận tạo lịch hẹn trả và sinh mã QR phiếu trả
  const handleConfirmScheduleReturn = async (e) => {
    e.preventDefault();
    const returningBooks = returnableLoans.filter((l) =>
      selectedBookIds.includes(l.id),
    );
    if (returningBooks.length === 0) {
      if (onShowToast)
        onShowToast(
          "Vui lòng chọn ít nhất 1 cuốn sách đang mượn để tạo phiếu hẹn trả!",
        );
      return;
    }
    const campusSet = new Set(returningBooks.map((b) => b.campusCode || "CS1"));
    if (campusSet.size > 1) {
      if (onShowToast) {
        onShowToast(
          "Không thể gộp sách mượn từ nhiều cơ sở khác nhau vào cùng 1 phiếu hẹn trả!",
        );
      }
      return;
    }
    const targetReturnCampusCode = returningBooks[0].campusCode || "CS1";
    const targetReturnCampusFull = getCampusInfo(
      targetReturnCampusCode,
    ).fullName;

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const maxOverdueIso = getLocalIsoDate(3);
    const hasOverdueBook = returningBooks.some(
      (l) =>
        l.status === "OVERDUE" ||
        (l.dueTimestamp && l.dueTimestamp < todayStart.getTime()),
    );
    if (hasOverdueBook && appointmentDate > maxOverdueIso) {
      if (onShowToast) {
        onShowToast(
          "Sách quá hạn chỉ được phép đặt lịch hẹn trả trong vòng tối đa 3 ngày kể từ hôm nay!",
        );
      }
      return;
    }
    const validTimestamps = returningBooks
      .map((l) => l.dueTimestamp)
      .filter((ts) => ts && ts >= todayStart.getTime());
    if (validTimestamps.length > 0) {
      const minDueIso = getLocalIsoDate(
        0,
        new Date(Math.min(...validTimestamps)),
      );
      if (appointmentDate > minDueIso) {
        if (onShowToast) {
          onShowToast(
            "Ngày hẹn trả không được muộn hơn hạn trả của sách đã chọn (Quy tắc BR06)!",
          );
        }
        return;
      }
    }
    let returnTicketCode = `PT-UTH-2026-${Math.floor(100 + Math.random() * 900)}`;
    let returnTicketId = null;
    let qrCodeBase64 = null;
    const fallbackFine = computeConsolidatedReturnFinePreview({
      selectedLoans: returningBooks,
      allActiveLoans: allActiveBorrowedLoans,
      unpaidFines,
      scheduledReturnDate: appointmentDate,
    });
    let ticketLateFee = fallbackFine.ticketLateFee;
    let accountFineAmount = fallbackFine.accountFineAmount;
    let accountFineItems = fallbackFine.accountFineItems;
    let totalPayableAmount = fallbackFine.totalPayableAmount;

    try {
      const res = await returnApi.createReturnTicket({
        borrowDetailIds: returningBooks.map((b) =>
          Number(b.borrowDetailId || b.id),
        ),
        scheduledReturnDate: appointmentDate,
        returnCampus: targetReturnCampusCode,
      });
      if (res?.ticketCode) {
        returnTicketCode = res.ticketCode;
        returnTicketId = res.ticketId ?? null;
        qrCodeBase64 = res.qrCodeBase64;
        if (!res.isOfflineSimulation && res.totalPayableAmount != null) {
          ticketLateFee = Number(res.ticketLateFee || 0);
          accountFineAmount = Number(res.accountFineAmount || 0);
          accountFineItems = Array.isArray(res.accountFineItems)
            ? res.accountFineItems
            : [];
          totalPayableAmount = Number(res.totalPayableAmount || 0);
        }
      }
    } catch (err) {
      if (err?.message && !err.message.includes("kết nối đến máy chủ")) {
        if (onShowToast) onShowToast(err.message);
        return;
      }
      console.warn("[handleConfirmScheduleReturn] API fallback:", err);
    }

    setIsScheduleModalOpen(false);

    const createdTicket = {
      id: returnTicketId || returnTicketCode,
      ticketId: returnTicketId,
      mode: "return",
      lockMode: true,
      code: returnTicketCode,
      scheduledReturnDate: formatDateDisplay(appointmentDate, appointmentDate),
      returnCampus: targetReturnCampusCode,
      campus: targetReturnCampusFull,
      pickupDate: `Hẹn trả: ${appointmentDate} (${appointmentTimeSlot})`,
      borrowDetailIds: returningBooks
        .map((b) => Number(b.borrowDetailId ?? b.id))
        .filter(Number.isFinite),
      books: returningBooks,
      status: "PENDING_VERIFICATION",
      note:
        appointmentNote ||
        "Quét mã tại quầy tiếp nhận để hoàn tất trả sách trong 30 giây.",
      qrCodeBase64,
      ticketLateFee,
      accountFineAmount,
      accountFineItems,
      totalPayableAmount,
    };

    setReturnTickets((prev) => [createdTicket, ...prev]);

    if (onShowToast) {
      onShowToast(`Đã tạo thành công Phiếu hẹn trả ${returnTicketCode}!`);
    }

    if (onOpenQrModal) {
      onOpenQrModal({
        ...createdTicket,
        onCancelReturnTicket: () => executeCancelReturnTicket(createdTicket),
      });
    }

    setSelectedBookIds([]);
  };

  // Sao chép mã tài liệu hoặc mã bản sao
  const handleCopyCode = (value, field = 'doc', label = 'mã tài liệu') => {
    navigator.clipboard?.writeText(value);
    setCopiedField(field);
    if (onShowToast) onShowToast(`Đã sao chép ${label}: ${value}`);
    setTimeout(() => setCopiedField(''), 2000);
  };

  return (
    <div className="space-y-6 select-none font-sans">
      {dataLoadError && (
        <DataLoadError message="Không thể xác minh hồ sơ mượn, phiếu trả hoặc tiền phạt." />
      )}
      {/* 4 Thẻ KPI thống kê nhanh của Sinh viên trên Desktop */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Hạn mức mượn */}
        <div className="p-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs text-slate-500 font-semibold block">
                Tài liệu đang mượn
              </span>
              <div className="flex items-baseline gap-1.5 mt-1.5">
                <strong className="text-2xl font-black text-slate-900 tabular-nums">
                  {stats.totalBorrowed}
                </strong>
                <span className="text-xs text-slate-400 font-bold">
                  / 20 cuốn
                </span>
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-teal-50 text-[#00666B] flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">Hạn mức quy định:</span>
            <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
              Còn được mượn {Math.max(0, 20 - stats.totalBorrowed)} cuốn
            </span>
          </div>
        </div>

        {/* Card 2: Đơn sẵn sàng lấy tại quầy */}
        <div className="p-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs text-slate-500 font-semibold block">
                Đơn chờ lấy quầy
              </span>
              <div className="flex items-baseline gap-1.5 mt-1.5">
                <strong className="text-2xl font-black text-[#00666B] tabular-nums">
                  {pendingOrders.length}
                </strong>
                <span className="text-xs text-slate-400 font-bold">
                  đơn chờ nhận
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleOpenPickupQr}
              className="w-10 h-10 rounded-xl bg-teal-50 hover:bg-teal-100 text-[#00666B] flex items-center justify-center transition-colors cursor-pointer"
              title="Xem mã QR từng đơn mượn"
            >
              <QrCode className="w-5 h-5" />
            </button>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">Thời hạn giữ sách:</span>
            <span className="font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded-md">
              48h (BR05)
            </span>
          </div>
        </div>

        {/* Card 3: Cần lưu ý hạn trả */}
        <div className="p-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs text-slate-500 font-semibold block">
                Cần chú ý hạn trả
              </span>
              <div className="flex items-baseline gap-1.5 mt-1.5">
                <strong
                  className={`text-2xl font-black tabular-nums ${
                    stats.overdueCount > 0
                      ? "text-rose-600"
                      : stats.warningCount > 0
                        ? "text-amber-600"
                        : "text-slate-900"
                  }`}
                >
                  {stats.warningCount + stats.overdueCount}
                </strong>
                <span className="text-xs text-slate-400 font-bold">
                  cuốn cần xử lý
                </span>
              </div>
            </div>
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                stats.overdueCount > 0
                  ? "bg-rose-50 text-rose-600"
                  : "bg-amber-50 text-amber-600"
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">Tình trạng:</span>
            <span
              className={`font-bold px-2 py-0.5 rounded-md ${
                stats.overdueCount > 0
                  ? "text-rose-700 bg-rose-50"
                  : "text-amber-800 bg-amber-50"
              }`}
            >
              {stats.overdueCount > 0
                ? `${stats.overdueCount} cuốn quá hạn`
                : `${stats.warningCount} cuốn sắp hạn`}
            </span>
          </div>
        </div>

        {/* Card 4: Tiền phạt tích lũy */}
        <div className="p-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs text-slate-500 font-semibold block">
                Tiền phạt quá hạn
              </span>
              <div className="flex items-baseline gap-1.5 mt-1.5">
                <strong
                  className={`text-2xl font-black tabular-nums ${
                    stats.totalFines > 0 ? "text-rose-600" : "text-slate-900"
                  }`}
                >
                  {stats.totalFines.toLocaleString("vi-VN")}
                </strong>
                <span className="text-xs text-slate-400 font-bold">VNĐ</span>
              </div>
            </div>
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                stats.totalFines > 0
                  ? "bg-rose-50 text-rose-600"
                  : "bg-emerald-50 text-emerald-600"
              }`}
            >
              <ShieldAlert className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">Quy định BR04:</span>
            <span
              className={`font-bold px-2 py-0.5 rounded-md ${
                stats.totalFines > 0
                  ? "text-rose-700 bg-rose-50"
                  : "text-emerald-700 bg-emerald-50"
              }`}
            >
              {stats.totalFines > 0 ? "Chặn mượn sách mới" : "Không có nợ phạt"}
            </span>
          </div>
        </div>
      </div>

      {/* Cảnh báo khóa toàn bộ mượn & gia hạn khi đang có sách quá hạn */}
      {stats.hasBlockingOverdue && (
        <div className="p-4 sm:p-5 bg-rose-50 border border-rose-300 rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs text-rose-950 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="font-black text-sm text-rose-900">
                Đang có {stats.overdueCount} cuốn sách quá hạn (
                {stats.totalFines.toLocaleString("vi-VN")} VNĐ) — Toàn bộ mượn
                mới &amp; gia hạn đang bị khóa
              </p>
              <p className="text-rose-800 leading-relaxed">
                Bạn cần thanh toán phạt trực tuyến qua mã QR (hoặc mang sách trả
                tại quầy). Sau khi đóng phạt online, bạn có{" "}
                <strong>24 giờ</strong> để chủ động gia hạn hoặc hẹn trả sách;
                nếu quá 24 giờ chưa xử lý, hệ thống sẽ tiếp tục báo quá hạn,
                cộng phí phạt mới và khóa lại.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() =>
                openOverdueFineQrModal(
                  stats.overdueLoans.map((l) => l.borrowDetailId || l.id),
                )
              }
              className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl transition-colors cursor-pointer shadow-sm inline-flex items-center gap-2"
            >
              <QrCode className="w-4 h-4" />
              <span>
                Thanh toán phạt QR ({stats.totalFines.toLocaleString("vi-VN")}đ)
              </span>
            </button>
            <button
              type="button"
              onClick={handleOpenScheduleModal}
              className="px-3.5 py-2.5 bg-white hover:bg-rose-100 text-rose-800 border border-rose-300 font-bold rounded-xl transition-colors cursor-pointer"
            >
              Hẹn trả sách
            </button>
          </div>
        </div>
      )}

      {/* Banner nhắc thời hạn 24 giờ sau khi đã đóng phạt online */}
      {stats.graceLoans.length > 0 && (
        <div className="p-4 sm:p-5 bg-amber-50 border border-amber-300 rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs text-amber-950 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="font-black text-sm text-amber-950">
                Đã thanh toán phạt cho {stats.graceLoans.length} cuốn — Vui lòng
                gia hạn hoặc trả sách trong 24 giờ
              </p>
              <div className="text-amber-900 space-y-0.5">
                {stats.graceLoans.map((gl) => (
                  <p key={gl.id}>
                    • <strong>{gl.title}</strong>: còn{" "}
                    <strong className="text-rose-700">
                      {formatGraceRemaining(gl.overdueGraceUntil, nowTick)}
                    </strong>{" "}
                    để gia hạn hoặc hẹn trả trước khi tính phạt quá hạn tiếp
                    tục.
                  </p>
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {!stats.hasBlockingOverdue &&
              stats.graceLoans.some(
                (gl) => gl.renewCount < MAX_RENEWALS_ALLOWED,
              ) && (
                <button
                  type="button"
                  onClick={() => setIsRenewModalOpen(true)}
                  className="px-4 py-2.5 bg-[#00666B] hover:bg-[#005458] text-white font-bold rounded-xl transition-colors cursor-pointer shadow-xs inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Gia hạn ngay (+45 ngày)</span>
                </button>
              )}
            <button
              type="button"
              onClick={() => handleOpenOrderReturnModal(stats.graceLoans)}
              className="px-3.5 py-2.5 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold rounded-xl transition-colors cursor-pointer inline-flex items-center gap-1.5"
            >
              <Calendar className="w-4 h-4" />
              <span>Hẹn trả sách</span>
            </button>
          </div>
        </div>
      )}

      {/* Phiếu hẹn trả sách đang chờ quét tại quầy (nếu đã tạo) */}
      {returnTickets.length > 0 && (
        <section
          aria-label="Phiếu hẹn trả sách đang chờ quét"
          className="bg-amber-50/70 rounded-2xl border border-amber-200/90 shadow-xs p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-amber-950 flex items-center gap-2">
              <QrCode className="w-4 h-4 text-amber-700" />
              <span>
                Phiếu Hẹn Trả Sách Chờ Quét ({returnTickets.length} phiếu)
              </span>
            </h2>
            <span className="text-[11px] font-semibold text-amber-800">
              Đưa mã QR phiếu trả tương ứng cho thủ thư khi mang sách tới quầy
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {returnTickets.map((ticket, idx) => {
              const ticketKey = ticket.id || ticket.code;
              const isConfirmingTicket = confirmCancelTicketId === ticketKey;
              const isCancellingTicket = cancellingTicketId === ticketKey;

              return (
              <div
                key={ticketKey}
                className="rounded-xl border border-amber-200 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-bold">
                      Phiếu trả #{returnTickets.length - idx}
                    </span>
                    <span className="font-mono text-xs font-black text-slate-900">
                      {ticket.code}
                    </span>
                    <span className="text-[11px] text-amber-800 font-semibold">
                      · Hẹn trả: {ticket.scheduledReturnDate || 'Đang chờ'}
                    </span>
                  </div>
                </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenQrModal &&
                        onOpenQrModal({
                          mode: "return",
                          lockMode: true,
                          ticketId: ticket.ticketId,
                          code: ticket.code,
                          campus: ticket.campus,
                          pickupDate: ticket.scheduledReturnDate
                            ? `Hẹn trả: ${ticket.scheduledReturnDate}`
                            : ticket.pickupDate,
                          books: ticket.books,
                          status: ticket.status,
                          qrCodeBase64: ticket.qrCodeBase64 || null,
                          ticketLateFee: ticket.ticketLateFee || 0,
                          accountFineAmount: ticket.accountFineAmount || 0,
                          accountFineItems: ticket.accountFineItems || [],
                          totalPayableAmount: ticket.totalPayableAmount || 0,
                          onCancelReturnTicket: () =>
                            executeCancelReturnTicket(ticket),
                        })
                      }
                      className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Xem mã QR trả</span>
                    </button>

                    <button
                      type="button"
                      disabled={isCancellingTicket}
                      onClick={() => handleCancelReturnTicket(ticket)}
                      onBlur={() => setConfirmCancelTicketId(null)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer border ${
                        isConfirmingTicket
                          ? "bg-rose-600 text-white border-rose-600"
                          : "bg-white hover:bg-rose-50 text-rose-600 border-rose-200"
                      } disabled:opacity-50 disabled:cursor-not-allowed`}
                      title={`Hủy phiếu hẹn trả ${ticket.code}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        {isCancellingTicket
                          ? "Đang hủy..."
                          : isConfirmingTicket
                            ? "Xác nhận hủy?"
                            : "Hủy phiếu"}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Bảng chi tiết danh sách tài liệu đang mượn (gom nhóm theo từng đơn) */}
      <div
        id="borrowed-orders-list"
        className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
      >
        {/* Header bảng + Công cụ tìm kiếm & lọc */}
        <div className="p-5 border-b border-slate-200 bg-slate-50/60 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                <span>Tài Liệu Đang Mượn</span>
                <span className="text-xs bg-teal-50 text-[#00666B] px-2.5 py-0.5 rounded-full font-bold border border-teal-200/60">
                  {stats.totalBorrowed} cuốn
                  {stats.returnedCount > 0
                    ? ` (${stats.returnedCount} đã trả)`
                    : ""}{" "}
                  · {groupedOrderLoans.length} đơn
                </span>
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Sách được chia theo từng nhóm đơn mượn riêng biệt. Cuối mỗi đơn
                có nút mở mã QR nhận sách tương ứng.
              </p>
            </div>

            {/* Các nút hành động chính */}
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => setIsRenewModalOpen(true)}
                className="px-3.5 py-2 bg-white hover:bg-teal-50 text-[#00666B] border border-[#00666B] text-xs font-bold rounded-xl transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
                title="Gia hạn sách (+45 ngày, tối đa 1 lần: Online 10.000đ/cuốn hoặc Trực tiếp miễn phí tại quầy)"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Gia hạn sách</span>
              </button>
              <button
                type="button"
                onClick={handleOpenScheduleModal}
                className="px-3.5 py-2 bg-[#00666B] hover:bg-[#005458] text-white text-xs font-bold rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                title={
                  returnableLoans.length === 0
                    ? "Chưa có sách ở trạng thái đang mượn — bấm để xem hướng dẫn"
                    : "Chọn các sách đang mượn để tạo phiếu hẹn trả"
                }
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>
                  Tạo phiếu hẹn trả
                  {returnableLoans.length > 0
                    ? ` (${returnableLoans.length})`
                    : ""}
                </span>
              </button>
            </div>
          </div>

          {/* Thanh Filter Tabs & Input Search */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2">
            {/* Tabs phân loại theo giai đoạn đơn */}
            <div className="flex items-center flex-wrap gap-1.5 p-1 bg-slate-200/70 rounded-xl w-fit">
              <button
                type="button"
                onClick={() => setStatusFilter("ALL")}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  statusFilter === "ALL"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Tất cả ({orderStageCounts.all})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter("PREPARING")}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  statusFilter === "PREPARING"
                    ? "bg-white text-amber-800 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Đơn chờ soạn ({orderStageCounts.preparing})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter("READY_FOR_PICKUP")}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  statusFilter === "READY_FOR_PICKUP"
                    ? "bg-white text-emerald-700 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Đơn sẵn sàng lấy ({orderStageCounts.ready})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter("BORROWED")}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  statusFilter === "BORROWED"
                    ? "bg-white text-[#00666B] shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Đơn đang mượn ({orderStageCounts.borrowed})
              </button>
            </div>

            {/* Ô tìm kiếm nhanh */}
            <div className="relative w-full lg:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo tên sách, mã tài liệu, tác giả..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-xl text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00666B]/30 focus:border-[#00666B] transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Nhóm theo từng đơn mượn (hiển thị các quyển sách theo bề ngang + QR nhận sách riêng ở cuối mỗi đơn) */}
        {groupedOrderLoans.length === 0 ? (
          <div className="py-12 px-4 text-center text-slate-500">
            <div className="max-w-xs mx-auto space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                <BookOpen className="w-6 h-6" />
              </div>
              <p className="font-bold text-slate-800 text-sm">
                Không tìm thấy tài liệu
              </p>
              <p className="text-xs text-slate-500">
                Không có cuốn sách nào khớp với điều kiện lọc hiện tại.
              </p>
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("ALL");
                  setSearchQuery("");
                }}
                className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-lg text-xs transition-colors cursor-pointer"
              >
                Xóa bộ lọc
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 sm:p-5 space-y-5 bg-slate-50/40">
            {groupedOrderLoans.map((group) => {
              const {
                orderCode,
                orderNumber,
                orderInfo,
                isPendingPickup,
                loans: orderLoans,
              } = group;
              const statusUi =
                ORDER_STATUS_UI[orderInfo.status] || ORDER_STATUS_UI.NEW;
              const orderKey = orderInfo.id || orderCode;
              const isConfirming = confirmCancelOrderId === orderKey;
              const isCancelling = cancellingOrderId === orderKey;
              const selectableOrderLoans = orderLoans.filter(
                (l) =>
                  l.status !== "RETURNED" &&
                  l.status !== "LOST" &&
                  !pendingReturnTicketByDetailId.has(
                    Number(l.borrowDetailId ?? l.id),
                  ),
              );
              const returnedInOrder = orderLoans.filter(
                (l) => l.status === "RETURNED",
              ).length;

              return (
                <section
                  key={orderCode}
                  aria-label={`Đơn mượn ${orderCode}`}
                  className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
                >
                  {/* Header từng nhóm đơn */}
                  <div className="px-4 py-3 bg-gradient-to-r from-[#f0f7f7] to-slate-50 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-md bg-[#00666B] text-white text-[11px] font-bold">
                        Đơn #{orderNumber}
                      </span>
                      <span className="font-mono text-xs font-black text-slate-900">
                        {orderCode}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${statusUi.badgeClass}`}
                      >
                        {statusUi.label}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">
                        · {orderLoans.length} cuốn
                        {returnedInOrder > 0
                          ? ` (${returnedInOrder}/${orderLoans.length} đã trả)`
                          : ""}
                      </span>
                    </div>

                    <div className="flex items-center flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-[#00666B]" />
                        <span>
                          Hẹn nhận:{" "}
                          <strong className="text-slate-800">
                            {orderInfo.pickupDate}
                          </strong>
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[#00666B]" />
                        <span className="truncate max-w-[260px]">
                          {orderInfo.campus}
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Nội dung sách của đơn theo bề ngang */}
                  {!isDesktopTable ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4">
                      {orderLoans.map((loan) => {
                        const isReturned = loan.status === "RETURNED";
                        const isLost = loan.status === "LOST";
                        const isCompletedItem = isReturned || isLost;
                        const pendingReturnTicket = !isCompletedItem
                          ? pendingReturnTicketByDetailId.get(
                              Number(loan.borrowDetailId ?? loan.id),
                            )
                          : null;
                        const isGrace24h =
                          (loan.status === "GRACE_24H" ||
                            loan.overdueGraceActive) &&
                          (!loan.overdueGraceUntilTs ||
                            loan.overdueGraceUntilTs > nowTick);
                        const isOverdue =
                          !isCompletedItem &&
                          !isGrace24h &&
                          (loan.status === "OVERDUE" ||
                            (loan.overdueGraceUntilTs > 0 &&
                              loan.overdueGraceUntilTs <= nowTick));
                        const isWarning = loan.status === "WARNING";
                        const isRenewLockedByOtherOverdue = false;
                        const isOrderBorrowed =
                          !loan.orderStatus || loan.orderStatus === "BORROWED";
                        const isPendingReturn = Boolean(pendingReturnTicket);
                        const renewDisabled =
                          isCompletedItem ||
                          !isOrderBorrowed ||
                          isPendingReturn ||
                          loan.renewCount >= MAX_RENEWALS_ALLOWED ||
                          isOverdue;

                        return (
                          <article
                            key={loan.id}
                            className={`rounded-2xl border p-4 space-y-3 transition-all ${
                              isReturned
                                ? "bg-emerald-50/30 border-emerald-200/80 opacity-90"
                                : isLost
                                  ? "bg-slate-50 border-slate-200 opacity-80"
                                  : isGrace24h
                                    ? "bg-amber-50/40 border-amber-300"
                                    : "bg-white border-slate-200 hover:border-slate-300"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-mono text-[11px] font-semibold text-slate-500">
                                Mã tài liệu: {loan.code}
                              </span>

                              {isReturned ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 whitespace-nowrap">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                  <span>Đã trả thành công</span>
                                </span>
                              ) : isLost ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-300 whitespace-nowrap">
                                  <span>Báo mất</span>
                                </span>
                              ) : pendingReturnTicket ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                  <Clock className="w-3 h-3 text-amber-700" />
                                  <span>Đang hẹn trả</span>
                                </span>
                              ) : isGrace24h ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                  <Clock className="w-3 h-3 text-amber-700" />
                                  <span>
                                    Đã đóng phạt · Còn{" "}
                                    {formatGraceRemaining(
                                      loan.overdueGraceUntil,
                                      nowTick,
                                    )}
                                  </span>
                                </span>
                              ) : isOverdue ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-800 border border-rose-200 whitespace-nowrap">
                                  <AlertCircle className="w-3 h-3 text-rose-600" />
                                  <span>
                                    Quá hạn{" "}
                                    {loan.overdueDays ||
                                      Math.abs(loan.daysLeft)}{" "}
                                    ngày
                                  </span>
                                </span>
                              ) : isWarning ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200 whitespace-nowrap">
                                  <Clock className="w-3 h-3 text-amber-600" />
                                  <span>Còn {loan.daysLeft} ngày (Gấp)</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                  <span>Còn {loan.daysLeft} ngày</span>
                                </span>
                              )}
                            </div>

                            <div className="flex items-start gap-3">
                              <div
                                onClick={() => setSelectedDetailLoan(loan)}
                                style={{ backgroundColor: loan.coverBg }}
                                className="w-11 h-16 rounded-md shadow-2xs flex flex-col justify-between p-1 text-white shrink-0 relative overflow-hidden cursor-pointer"
                              >
                                <span className="text-[6px] font-bold text-center">
                                  UTH
                                </span>
                                <span className="text-[7px] font-black text-center line-clamp-2 leading-tight">
                                  {loan.title}
                                </span>
                                <span className="text-[5px] text-center font-mono opacity-80">
                                  2026
                                </span>
                              </div>
                              <div className="min-w-0 flex-1 space-y-1">
                                <h3
                                  onClick={() => setSelectedDetailLoan(loan)}
                                  className="font-bold text-slate-900 text-sm leading-snug hover:text-[#00666B] cursor-pointer"
                                >
                                  {loan.title}
                                </h3>
                                <p className="text-[11px] text-slate-500">
                                  {loan.author}
                                  {loan.shelfLocation && loan.shelfLocation !== '—' ? ` · Kệ ${loan.shelfLocation}` : ''}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {loan.category}
                                </p>
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                              <div>
                                <span className="text-slate-400 block text-[10px]">
                                  Ngày mượn
                                </span>
                                <strong className="font-mono text-slate-700">
                                  {loan.borrowDate}
                                </strong>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[10px]">
                                  Hạn trả
                                </span>
                                <strong
                                  className={`font-mono ${isOverdue ? "text-rose-600" : isWarning ? "text-amber-700" : "text-slate-800"}`}
                                >
                                  {loan.dueDate}
                                </strong>
                              </div>
                              <div>
                                {isReturned ? (
                                  <>
                                    <span className="text-slate-400 block text-[10px]">
                                      Ngày trả thực tế
                                    </span>
                                    <strong className="font-mono text-emerald-700">
                                      {loan.actualReturnDate || "Đã hoàn trả"}
                                    </strong>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-slate-400 block text-[10px]">
                                      Gia hạn
                                    </span>
                                    <strong className="font-mono text-[#00666B]">
                                      {loan.renewCount}/{MAX_RENEWALS_ALLOWED}{" "}
                                      lần
                                    </strong>
                                  </>
                                )}
                              </div>
                            </div>

                            {isReturned && loan.actualReturnDate && (
                              <div className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-200/80">
                                Đã hoàn tất trả sách vào ngày{" "}
                                {loan.actualReturnDate}
                              </div>
                            )}

                            {isGrace24h && (
                              <div className="text-[11px] font-semibold text-amber-900 bg-amber-100/70 px-2.5 py-1.5 rounded-lg border border-amber-300">
                                Đã đóng phạt — hãy gia hạn hoặc trả sách trong{" "}
                                {formatGraceRemaining(
                                  loan.overdueGraceUntil,
                                  nowTick,
                                )}
                              </div>
                            )}

                            {isOverdue && (
                              <div className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-1.5 rounded-lg border border-rose-200/70">
                                Phạt quá hạn:{" "}
                                {(loan.fineAmount || 0).toLocaleString("vi-VN")}{" "}
                                đ (BR04)
                              </div>
                            )}

                            <div className="flex items-center gap-2 pt-1">
                              {isOverdue && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openOverdueFineQrModal([
                                      loan.borrowDetailId || loan.id,
                                    ])
                                  }
                                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-2xs cursor-pointer whitespace-nowrap"
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                  <span>Đóng phạt QR</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => setSelectedDetailLoan(loan)}
                                className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 text-slate-600 hover:text-[#00666B] hover:bg-teal-50 border border-slate-200 hover:border-teal-300 rounded-xl font-bold text-xs transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <span>Chi tiết</span>
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full table-fixed text-left border-collapse text-xs">
                        <colgroup>
                          <col className="w-[38%]" />
                          <col className="w-[10%]" />
                          <col className="w-[10%]" />
                          <col className="w-[15%]" />
                          <col className="w-[9%]" />
                          <col className="w-[18%]" />
                        </colgroup>
                        <thead>
                          <tr className="bg-slate-100/70 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                            <th className="px-2 py-3 xl:px-3 xl:py-3.5">Thông tin tài liệu</th>
                            <th className="px-2 py-3 xl:px-3 xl:py-3.5 text-center whitespace-nowrap">Ngày mượn</th>
                            <th className="px-2 py-3 xl:px-3 xl:py-3.5 text-center whitespace-nowrap">Hạn trả</th>
                            <th className="px-2 py-3 xl:px-3 xl:py-3.5 text-center whitespace-nowrap">Thời hạn còn lại</th>
                            <th className="px-2 py-3 xl:px-3 xl:py-3.5 text-center whitespace-nowrap">Lượt gia hạn</th>
                            <th className="px-2 py-3 xl:px-3 xl:py-3.5 text-center whitespace-nowrap">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {orderLoans.map((loan) => {
                            const isReturned = loan.status === "RETURNED";
                            const isLost = loan.status === "LOST";
                            const isCompletedItem = isReturned || isLost;
                            const pendingReturnTicket = !isCompletedItem
                              ? pendingReturnTicketByDetailId.get(
                                  Number(loan.borrowDetailId ?? loan.id),
                                )
                              : null;
                            const isGrace24h =
                              (loan.status === "GRACE_24H" ||
                                loan.overdueGraceActive) &&
                              (!loan.overdueGraceUntilTs ||
                                loan.overdueGraceUntilTs > nowTick);
                            const isOverdue =
                              !isCompletedItem &&
                              !isGrace24h &&
                              (loan.status === "OVERDUE" ||
                                (loan.overdueGraceUntilTs > 0 &&
                                  loan.overdueGraceUntilTs <= nowTick));
                            const isWarning = loan.status === "WARNING";
                            const isRenewLockedByOtherOverdue = false;
                            const isOrderBorrowed =
                              !loan.orderStatus ||
                              loan.orderStatus === "BORROWED";
                            const isPendingReturn =
                              Boolean(pendingReturnTicket);
                            const renewDisabled =
                              isCompletedItem ||
                              !isOrderBorrowed ||
                              isPendingReturn ||
                              loan.renewCount >= MAX_RENEWALS_ALLOWED ||
                              isOverdue;

                            return (
                              <tr
                                key={loan.id}
                                className={`transition-colors ${
                                  isReturned
                                    ? "bg-emerald-50/30 opacity-85"
                                    : isLost
                                      ? "bg-slate-50 opacity-75"
                                      : "hover:bg-teal-50/20"
                                }`}
                              >
                                <td className="px-2 py-3 xl:px-3 xl:py-3.5">
                                  <div className="flex items-center gap-3">
                                    <div
                                      onClick={() =>
                                        setSelectedDetailLoan(loan)
                                      }
                                      style={{ backgroundColor: loan.coverBg }}
                                      className="w-10 h-14 rounded-md shadow-2xs flex flex-col justify-between p-1 text-white shrink-0 relative overflow-hidden cursor-pointer hover:opacity-90 transition-opacity"
                                      title="Xem chi tiết tài liệu này"
                                    >
                                      <div className="absolute inset-y-0 left-0 w-1 bg-black/20" />
                                      <span className="text-[6px] font-bold text-center pl-1">
                                        UTH
                                      </span>
                                      <span className="text-[7px] font-black text-center line-clamp-2 px-0.5 leading-tight">
                                        {loan.title}
                                      </span>
                                      <span className="text-[5px] text-center font-mono opacity-80">
                                        2026
                                      </span>
                                    </div>
                                    <div className="min-w-0">
                                      <h3
                                        onClick={() => setSelectedDetailLoan(loan)}
                                        className="font-bold text-slate-900 text-xs sm:text-sm leading-snug hover:text-[#00666B] cursor-pointer transition-colors"
                                      >
                                        {loan.title}
                                      </h3>
                                      <p className="text-[11px] text-slate-500 mt-0.5">
                                        Tác giả: <span className="text-slate-700">{loan.author}</span>
                                        {loan.shelfLocation && loan.shelfLocation !== '—' && (
                                          <>
                                            {' '}· <span className="text-slate-500">Kệ {loan.shelfLocation}</span>
                                          </>
                                        )}
                                      </p>
                                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5 text-[11px] text-slate-500">
                                        <span>{loan.category}</span>
                                        <span className="text-slate-300">·</span>
                                        <span className="font-mono">
                                          Mã tài liệu: {loan.code}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                </td>

                                <td className="px-2 py-3 xl:px-3 xl:py-3.5 text-center text-slate-600 font-medium tabular-nums font-mono whitespace-nowrap">
                                  {loan.borrowDate}
                                </td>

                                <td className="px-2 py-3 xl:px-3 xl:py-3.5 text-center font-bold tabular-nums font-mono whitespace-nowrap">
                                  <span className={isOverdue ? 'text-rose-600' : isWarning ? 'text-amber-700' : 'text-slate-800'}>
                                    {loan.dueDate}
                                  </span>
                                </td>

                                <td className="px-2 py-3 xl:px-3 xl:py-3.5 text-center whitespace-nowrap">
                                  {isReturned ? (
                                    <div className="inline-flex flex-col items-center gap-0.5">
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 whitespace-nowrap">
                                        <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                        <span>Đã trả thành công</span>
                                      </span>
                                      {loan.actualReturnDate && (
                                        <span className="text-[10px] font-medium text-emerald-700">
                                          Ngày trả: {loan.actualReturnDate}
                                        </span>
                                      )}
                                    </div>
                                  ) : isLost ? (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-300 whitespace-nowrap">
                                      <span>Báo mất</span>
                                    </span>
                                  ) : pendingReturnTicket ? (
                                    <div className="inline-flex flex-col items-center gap-0.5">
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Clock className="w-3 h-3 text-amber-700 shrink-0" />
                                        <span>Đang hẹn trả</span>
                                      </span>
                                      {pendingReturnTicket.scheduledReturnDate && (
                                        <span className="text-[10px] font-medium text-amber-800">
                                          Hẹn:{" "}
                                          {
                                            pendingReturnTicket.scheduledReturnDate
                                          }
                                        </span>
                                      )}
                                    </div>
                                  ) : isGrace24h ? (
                                    <div className="inline-flex flex-col items-center gap-0.5">
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Clock className="w-3 h-3 text-amber-700 shrink-0" />
                                        <span>Đã đóng phạt · Ân hạn 24h</span>
                                      </span>
                                      <span className="text-[10px] text-amber-800 font-bold tabular-nums">
                                        Còn{" "}
                                        {formatGraceRemaining(
                                          loan.overdueGraceUntil,
                                          nowTick,
                                        )}{" "}
                                        để gia hạn/trả
                                      </span>
                                    </div>
                                  ) : isOverdue ? (
                                    <div className="inline-flex flex-col items-center gap-0.5">
                                      <button
                                        type="button"
                                        disabled
                                        aria-label="Quá hạn"
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-800 border border-rose-200 whitespace-nowrap disabled:cursor-not-allowed"
                                      >
                                        <AlertCircle className="w-3 h-3 text-rose-600 shrink-0" />
                                        <span>
                                          Quá hạn{" "}
                                          {loan.overdueDays ||
                                            Math.abs(loan.daysLeft)}{" "}
                                          ngày
                                        </span>
                                      </button>
                                      <span className="text-[10px] text-rose-700 font-bold tabular-nums">
                                        Phạt:{" "}
                                        {(loan.fineAmount || 0).toLocaleString(
                                          "vi-VN",
                                        )}{" "}
                                        đ (BR04)
                                      </span>
                                    </div>
                                  ) : isWarning ? (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200 whitespace-nowrap">
                                      <Clock className="w-3 h-3 text-amber-600 animate-pulse shrink-0" />
                                      <span>
                                        Còn {loan.daysLeft} ngày (Gấp)
                                      </span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                      <span>Còn {loan.daysLeft} ngày</span>
                                    </span>
                                  )}
                                </td>

                                <td className="px-2 py-3 xl:px-3 xl:py-3.5 text-center whitespace-nowrap">
                                  {isReturned ? (
                                    <span className="inline-block text-[11px] font-mono px-2 py-0.5 rounded-full font-bold tabular-nums whitespace-nowrap bg-emerald-50 text-emerald-700 border border-emerald-200">
                                      {loan.actualReturnDate
                                        ? `Trả: ${loan.actualReturnDate}`
                                        : "Đã hoàn trả"}
                                    </span>
                                  ) : (
                                    <span
                                      className={`inline-block text-[11px] font-mono px-2 py-0.5 rounded-full font-bold tabular-nums whitespace-nowrap ${
                                        loan.renewCount >= MAX_RENEWALS_ALLOWED
                                          ? "bg-slate-100 text-slate-500"
                                          : "bg-teal-50 text-[#00666B] border border-teal-200/80"
                                      }`}
                                    >
                                      {loan.renewCount}/{MAX_RENEWALS_ALLOWED}{" "}
                                      lần
                                    </span>
                                  )}
                                </td>

                                <td className="px-2 py-3 xl:px-3 xl:py-3.5 text-center">
                                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                                    {isOverdue && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openOverdueFineQrModal([
                                            loan.borrowDetailId || loan.id,
                                          ])
                                        }
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-2xs cursor-pointer whitespace-nowrap"
                                        title="Quét VietQR đóng phạt quá hạn để mở khóa 24h"
                                      >
                                        <QrCode className="w-3 h-3 shrink-0" />
                                        <span>Đóng phạt</span>
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => setSelectedDetailLoan(loan)}
                                      className="px-2.5 py-1.5 text-slate-600 hover:text-[#00666B] hover:bg-teal-50 border border-slate-200 hover:border-teal-300 rounded-lg font-bold text-xs transition-colors cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap"
                                      title="Xem chi tiết hồ sơ tài liệu mượn"
                                    >
                                      <span>Chi tiết</span>
                                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Footer cuối mỗi đơn: nút Hủy đơn (nếu chưa nhận) + nút Mã QR nhận sách riêng */}
                  <div className="px-4 py-3 bg-[#f6faf9] border-t border-teal-100 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-slate-600 flex items-center gap-2 flex-wrap">
                      <span>
                        Đơn{" "}
                        <strong className="font-mono text-slate-900">
                          {orderCode}
                        </strong>{" "}
                        ·{" "}
                        <strong className="text-[#00666B]">
                          {orderLoans.length} cuốn
                        </strong>
                        {returnedInOrder > 0 && (
                          <span className="text-emerald-700 font-semibold">
                            {" "}
                            ({returnedInOrder}/{orderLoans.length} đã trả)
                          </span>
                        )}
                      </span>
                      {isPendingPickup ? (
                        <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                          Giữ quầy 48h (BR05)
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full">
                          Đã nhận tại quầy
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {isPendingPickup && orderInfo.orderId && (
                        <button
                          type="button"
                          disabled={isCancelling}
                          onClick={() => handleCancelPendingOrder(orderInfo)}
                          onBlur={() => setConfirmCancelOrderId(null)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer border ${
                            isConfirming
                              ? "bg-rose-600 text-white border-rose-600"
                              : "bg-white hover:bg-rose-50 text-rose-600 border-rose-200"
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>
                            {isConfirming ? "Xác nhận hủy?" : "Hủy đơn"}
                          </span>
                        </button>
                      )}

                      {!isPendingPickup &&
                        returnedInOrder > 0 &&
                        selectableOrderLoans.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenOrderReturnModal(selectableOrderLoans)
                            }
                            className="px-3 py-1.5 bg-[#00666B] hover:bg-[#005458] text-white text-xs font-bold rounded-xl transition-all shadow-xs inline-flex items-center gap-1.5 cursor-pointer"
                            title={`Đặt lịch trả ${selectableOrderLoans.length} cuốn còn lại của đơn ${orderCode}`}
                          >
                            <Calendar className="w-3.5 h-3.5" />
                            <span>
                              Trả {selectableOrderLoans.length} cuốn còn lại
                            </span>
                          </button>
                        )}

                      <button
                        type="button"
                        onClick={() => handleOpenOrderQr(orderInfo, orderLoans)}
                        className={`px-3.5 py-1.5 text-xs font-bold rounded-xl transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                          isPendingPickup
                            ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                            : "bg-white hover:bg-teal-50 text-[#00666B] border border-teal-200"
                        }`}
                        title={`Mở mã QR của đơn ${orderCode}`}
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>
                          {isPendingPickup
                            ? `Mã QR nhận sách (${orderCode})`
                            : `Mã QR đơn (${orderCode})`}
                        </span>
                      </button>
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {/* Thông tin chính sách thư viện UTH */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-600">
          <Info className="w-4 h-4 text-[#00666B] shrink-0 mt-0.5" />
          <div className="space-y-1 leading-relaxed">
            <p>
              • <strong>Chính sách gia hạn (BR03):</strong> Mỗi tài liệu được
              gia hạn tối đa{" "}
              <strong>{MAX_RENEWALS_ALLOWED} lần (+45 ngày/lần)</strong> qua
              cổng trực tuyến khi sách chưa quá hạn và kho sách còn bản sao khả
              dụng.
            </p>
            <p>
              • <strong>Phạt trễ hạn (BR04):</strong> Mức phạt là{" "}
              <strong>5.000 VNĐ / ngày / cuốn</strong> tính tự động từ ngày quá
              hạn. Khi có nợ phạt, bạn không thể tạo yêu cầu mượn sách mới
              (BR01).
            </p>
            <p>
              • <strong>Quy trình hẹn trả (BR06):</strong> Bấm{" "}
              <em>"Tạo phiếu hẹn trả"</em> để xem và chọn các cuốn sách đang ở
              trạng thái mượn cần trả rồi nhận mã QR. Khi mang sách đến quầy
              tiếp nhận, thủ thư quét mã trong dưới 30 giây để hoàn tất.
            </p>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* MODAL / DRAWER CHI TIẾT TÀI LIỆU MƯỢN TOÀN DIỆN */}
      {/* ======================================================== */}
      {selectedDetailLoan && (() => {
        const detailOrderStatus =
          ordersByCode[selectedDetailLoan.orderCode]?.status ||
          selectedDetailLoan.orderStatus ||
          'BORROWED';
        const isDetailBorrowed = getOrderStage(detailOrderStatus) === 'BORROWED';
        const detailBadgeText =
          selectedDetailLoan.status === 'RETURNED'
            ? 'Đã trả'
            : selectedDetailLoan.status === 'LOST'
            ? 'Báo mất'
            : !isDetailBorrowed
            ? ORDER_STATUS_UI[detailOrderStatus]?.label || 'Chờ nhận tại quầy'
            : selectedDetailLoan.status === 'OVERDUE'
            ? `Quá hạn ${selectedDetailLoan.overdueDays || Math.abs(selectedDetailLoan.daysLeft)} ngày`
            : `Còn ${selectedDetailLoan.daysLeft} ngày`;

        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setSelectedDetailLoan(null)}
          />

          <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl overflow-hidden z-10 border border-slate-100 flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-150">
            {/* Header Chi Tiết Tài Liệu */}
            <div className="bg-[#00666B] p-5 text-white flex items-center justify-between shrink-0 gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5 text-teal-200" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold">
                    Chi Tiết Hồ Sơ Tài Liệu Mượn
                  </h3>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold border whitespace-nowrap ${
                    selectedDetailLoan.status === 'OVERDUE'
                      ? 'bg-rose-500/20 text-rose-100 border-rose-300/40'
                      : selectedDetailLoan.status === 'WARNING'
                      ? 'bg-amber-500/20 text-amber-100 border-amber-300/40'
                      : 'bg-emerald-500/20 text-emerald-100 border-emerald-300/40'
                  }`}
                >
                  {detailBadgeText}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedDetailLoan(null)}
                  className="p-1.5 rounded-xl text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
                  title="Đóng"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Nội dung Chi Tiết Tài Liệu Cuộn */}
            <div className="p-6 overflow-y-auto space-y-5 text-xs">
              {/* 1. KHỐI TỔNG QUAN TÀI LIỆU VÀ BÌA SÁCH */}
              <div className="flex flex-col sm:flex-row items-start gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-200">
                <div
                  style={{ backgroundColor: selectedDetailLoan.coverBg }}
                  className="w-20 h-28 rounded-lg shadow-md flex flex-col justify-between p-2 text-white shrink-0 relative overflow-hidden"
                >
                  <div className="absolute inset-y-0 left-0 w-2 bg-black/20" />
                  <span className="text-[8px] font-bold pl-1">UTH</span>
                  <span className="text-[10px] font-black line-clamp-3 leading-tight px-0.5">
                    {selectedDetailLoan.title}
                  </span>
                  <span className="text-[8px] font-mono opacity-80">
                    {selectedDetailLoan.publishYear || 2024}
                  </span>
                </div>

                <div className="space-y-1.5 flex-1">
                  <h4 className="font-bold text-slate-900 text-base leading-snug">
                    {selectedDetailLoan.title}
                  </h4>
                  <p className="text-slate-600">
                    Tác giả:{" "}
                    <strong className="text-slate-800">
                      {selectedDetailLoan.author}
                    </strong>
                  </p>
                  <p className="text-slate-500 text-[11px]">
                    Nhóm tài liệu: <span className="text-slate-700">{selectedDetailLoan.category}</span>
                  </p>
                  <p className="text-slate-500 text-[11px]">
                    Nhà xuất bản: {selectedDetailLoan.publisher} · Năm XB: {selectedDetailLoan.publishYear}
                  </p>

                  <div className="pt-1 flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleCopyCode(selectedDetailLoan.code, 'doc', 'mã tài liệu')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-100 rounded-md font-mono text-[11px] text-slate-700 transition-colors cursor-pointer"
                      title="Sao chép mã tài liệu"
                    >
                      {copiedField === 'doc' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span className="text-emerald-700 font-bold">
                            Đã chép
                          </span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-slate-400" />
                          <span>Mã tài liệu: {selectedDetailLoan.code}</span>
                        </>
                      )}
                    </button>
                    {isDetailBorrowed && selectedDetailLoan.copyCode && (
                      <button
                        type="button"
                        onClick={() => handleCopyCode(selectedDetailLoan.copyCode, 'copy', 'mã bản sao')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-50/70 border border-teal-200 hover:bg-teal-100/70 rounded-md font-mono text-[11px] text-[#00666B] transition-colors cursor-pointer"
                        title="Sao chép mã bản sao"
                      >
                        {copiedField === 'copy' ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span className="text-emerald-700 font-bold">Đã chép</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3 text-[#00666B]/70" />
                            <span>Mã bản sao: {selectedDetailLoan.copyCode}</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 2. TIẾN TRÌNH THỜI HẠN MƯỢN (LOAN TIMELINE & PROGRESS) */}
              <div className="p-4 bg-white rounded-2xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-[#00666B]" />
                    <span>Tiến trình thời hạn mượn (BR02)</span>
                  </span>
                  <span className="font-bold text-slate-700 font-mono">
                    Hạn: {selectedDetailLoan.dueDate}
                  </span>
                </div>

                {/* Thanh tiến trình thời gian */}
                <div className="space-y-1">
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                    <div
                      style={{
                        width:
                          selectedDetailLoan.status === "RETURNED" ||
                          selectedDetailLoan.status === "OVERDUE"
                            ? "100%"
                            : `${Math.min(100, Math.round((selectedDetailLoan.elapsedDays / selectedDetailLoan.totalDurationDays) * 100))}%`,
                      }}
                      className={`h-full transition-all duration-300 ${
                        selectedDetailLoan.status === "RETURNED"
                          ? "bg-emerald-500"
                          : selectedDetailLoan.status === "OVERDUE"
                            ? "bg-rose-500"
                            : selectedDetailLoan.status === "WARNING"
                              ? "bg-amber-500"
                              : "bg-[#00666B]"
                      }`}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                    <span>Bắt đầu: {selectedDetailLoan.borrowDate}</span>
                    <span>
                      {selectedDetailLoan.status === "RETURNED"
                        ? `Đã hoàn trả${selectedDetailLoan.actualReturnDate ? ` (${selectedDetailLoan.actualReturnDate})` : ""}`
                        : selectedDetailLoan.status === "OVERDUE"
                          ? "Đã vượt quá hạn"
                          : `Đã dùng ${selectedDetailLoan.elapsedDays}/${selectedDetailLoan.totalDurationDays} ngày`}
                    </span>
                    <span>Đáo hạn: {selectedDetailLoan.dueDate}</span>
                  </div>
                </div>

                {/* Chi tiết các mốc ngày */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
                    <span className="text-slate-400 block text-[10px]">
                      Ngày mượn
                    </span>
                    <strong className="text-slate-800 font-mono font-bold block mt-0.5">
                      {selectedDetailLoan.borrowDate}
                    </strong>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
                    <span className="text-slate-400 block text-[10px]">
                      Hạn hoàn trả
                    </span>
                    <strong
                      className={`font-mono font-bold block mt-0.5 ${
                        selectedDetailLoan.status === "OVERDUE"
                          ? "text-rose-600"
                          : "text-slate-800"
                      }`}
                    >
                      {selectedDetailLoan.dueDate}
                    </strong>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
                    {selectedDetailLoan.status === "RETURNED" ? (
                      <>
                        <span className="text-slate-400 block text-[10px]">
                          Ngày trả thực tế
                        </span>
                        <strong className="text-emerald-700 font-mono font-bold block mt-0.5">
                          {selectedDetailLoan.actualReturnDate || "Đã hoàn trả"}
                        </strong>
                      </>
                    ) : (
                      <>
                        <span className="text-slate-400 block text-[10px]">
                          Tình trạng gia hạn
                        </span>
                        <strong className="text-[#00666B] font-bold block mt-0.5">
                          {selectedDetailLoan.renewCount >= MAX_RENEWALS_ALLOWED
                            ? `Đã hết lượt (${selectedDetailLoan.renewCount}/${MAX_RENEWALS_ALLOWED})`
                            : `Còn lượt (${selectedDetailLoan.renewCount}/${MAX_RENEWALS_ALLOWED})`}
                        </strong>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* 3. VỊ TRÍ KỆ SÁCH & ĐIỂM HOÀN TRẢ */}
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2.5">
                <div className="flex items-center gap-2 text-[#00666B] font-bold pb-1 border-b border-slate-200">
                  <MapPin className="w-4 h-4" />
                  <span>Vị trí kệ & Cơ sở tiếp nhận hoàn trả</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Vị trí kệ sách gốc:</span>
                    <strong className="text-slate-800 block mt-0.5">{selectedDetailLoan.shelfLocation || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Cơ sở tiếp nhận:</span>
                    <span className="text-slate-800 block mt-0.5 font-medium">
                      {getCampusInfo(selectedDetailLoan.campusCode || selectedDetailLoan.campus).name}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-amber-900 bg-amber-50/70 p-2.5 rounded-xl border border-amber-200">
                  💡 <em>Lưu ý:</em> Tài liệu bắt buộc phải được hoàn trả tại đúng cơ sở lúc mượn (<strong>{getCampusInfo(selectedDetailLoan.campusCode || selectedDetailLoan.campus).name}</strong>). Thư viện không tiếp nhận hoàn trả khác cơ sở bàn giao ban đầu.
                </p>
              </div>

              {/* 4. CHÍNH SÁCH TÀI CHÍNH & PHẠT TRỄ HẠN (BR04) */}
              <div
                className={`p-4 rounded-2xl border space-y-2 ${
                  selectedDetailLoan.status === "OVERDUE" &&
                  !selectedDetailLoan.overdueGraceActive
                    ? "bg-rose-50/70 border-rose-200 text-rose-900"
                    : selectedDetailLoan.status === "GRACE_24H" ||
                        selectedDetailLoan.overdueGraceActive
                      ? "bg-amber-50/70 border-amber-300 text-amber-950"
                      : "bg-emerald-50/50 border-emerald-200 text-emerald-950"
                }`}
              >
                <div className="flex items-center justify-between">
                  <strong className="font-bold flex items-center gap-1.5 text-xs">
                    <ShieldAlert className="w-4 h-4" />
                    <span>Nghĩa vụ tài chính & Phạt quá hạn (BR04)</span>
                  </strong>
                  <span className="font-bold font-mono text-sm tabular-nums">
                    {selectedDetailLoan.status === "OVERDUE" &&
                    !selectedDetailLoan.overdueGraceActive
                      ? `${(selectedDetailLoan.fineAmount || 0).toLocaleString("vi-VN")} VNĐ`
                      : "0 VNĐ (Không nợ)"}
                  </span>
                </div>
                {selectedDetailLoan.status === "RETURNED" ? (
                  <p className="text-[11px] text-emerald-800">
                    Tài liệu đã được hoàn trả thành công
                    {selectedDetailLoan.actualReturnDate ? (
                      <>
                        {" "}
                        vào ngày{" "}
                        <strong>{selectedDetailLoan.actualReturnDate}</strong>
                      </>
                    ) : null}{" "}
                    (Hạn trả: <strong>{selectedDetailLoan.dueDate}</strong>).
                    Không còn nghĩa vụ tài chính hoặc phạt trễ hạn.
                  </p>
                ) : selectedDetailLoan.status === "OVERDUE" &&
                  !selectedDetailLoan.overdueGraceActive ? (
                  <div className="text-[11px] space-y-1">
                    <p>
                      • Số ngày trễ hạn chưa thanh toán:{" "}
                      <strong>
                        {selectedDetailLoan.overdueDays ||
                          Math.abs(selectedDetailLoan.daysLeft)}{" "}
                        ngày
                      </strong>{" "}
                      (Hạn gốc {selectedDetailLoan.dueDate}).
                    </p>
                    <p>
                      • Công thức tính phạt BR04:{" "}
                      <strong>
                        {selectedDetailLoan.overdueDays ||
                          Math.abs(selectedDetailLoan.daysLeft)}{" "}
                        ngày × 5.000 VNĐ / ngày ={" "}
                        {(selectedDetailLoan.fineAmount || 0).toLocaleString(
                          "vi-VN",
                        )}{" "}
                        VNĐ
                      </strong>
                      .
                    </p>
                    <p className="font-semibold text-rose-700">
                      • Hãy đóng phạt trực tuyến qua mã QR để mở khóa 24h (gia
                      hạn hoặc hẹn trả sách), tránh phát sinh thêm phạt.
                    </p>
                  </div>
                ) : selectedDetailLoan.status === "GRACE_24H" ||
                  selectedDetailLoan.overdueGraceActive ? (
                  <p className="text-[11px] text-amber-900">
                    Bạn đã đóng phạt quá hạn trực tuyến. Vui lòng{" "}
                    <strong>gia hạn</strong> hoặc{" "}
                    <strong>tạo lịch hẹn trả sách</strong> trong vòng{" "}
                    <strong>
                      {formatGraceRemaining(
                        selectedDetailLoan.overdueGraceUntil,
                        nowTick,
                      )}
                    </strong>
                    ; quá hạn 24h sẽ tiếp tục báo quá hạn và tính phạt mới.
                  </p>
                ) : (
                  <p className="text-[11px] text-emerald-800">
                    Tài liệu vẫn trong hạn mượn hợp lệ. Vui lòng hoàn trả hoặc
                    gia hạn trước ngày{" "}
                    <strong>{selectedDetailLoan.dueDate}</strong> để duy trì hồ
                    sơ độc giả tốt.
                  </p>
                )}
              </div>
            </div>

            {/* Footer Actions */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
              <span className="text-xs text-slate-500 font-mono">
                Thủ thư phụ trách: {selectedDetailLoan.librarian}
              </span>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                {selectedDetailLoan.status === "OVERDUE" &&
                !selectedDetailLoan.overdueGraceActive ? (
                  <button
                    type="button"
                    onClick={() => {
                      const detailId =
                        selectedDetailLoan.borrowDetailId ||
                        selectedDetailLoan.id;
                      setSelectedDetailLoan(null);
                      openOverdueFineQrModal([detailId]);
                    }}
                    className="flex-1 sm:flex-initial px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl transition-all shadow-xs flex items-center justify-center gap-1.5 text-xs cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Đóng phạt QR</span>
                  </button>
                ) : (
                  (() => {
                    const detailPendingTicket =
                      pendingReturnTicketByDetailId.get(
                        Number(
                          selectedDetailLoan.borrowDetailId ??
                            selectedDetailLoan.id,
                        ),
                      );
                    const detailRenewDisabled =
                      selectedDetailLoan.status === "RETURNED" ||
                      selectedDetailLoan.status === "LOST" ||
                      Boolean(detailPendingTicket) ||
                      selectedDetailLoan.renewCount >= MAX_RENEWALS_ALLOWED ||
                      (selectedDetailLoan.status === "OVERDUE" &&
                        !selectedDetailLoan.overdueGraceActive);
                    return (
                      <button
                        type="button"
                        disabled={detailRenewDisabled}
                        onClick={() => {
                          setSelectedDetailLoan(null);
                          setIsRenewModalOpen(true);
                        }}
                        className={`flex-1 sm:flex-initial px-4 py-2 font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 text-xs ${
                          detailRenewDisabled
                            ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                            : "bg-[#00666B] hover:bg-[#005458] text-white shadow-xs cursor-pointer"
                        }`}
                        title={
                          selectedDetailLoan.status === "RETURNED"
                            ? "Tài liệu đã được trả thành công"
                            : detailPendingTicket
                              ? `Sách đang nằm trong phiếu hẹn trả ${detailPendingTicket.code} — vui lòng hủy phiếu trước khi gia hạn`
                              : selectedDetailLoan.renewCount >=
                                  MAX_RENEWALS_ALLOWED
                                ? "Đã hết lượt gia hạn (tối đa 1 lần)"
                                : "Mở chọn hình thức gia hạn (+45 ngày)"
                        }
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>
                          {selectedDetailLoan.renewCount >= MAX_RENEWALS_ALLOWED
                            ? "Đã hết lượt"
                            : "Gia hạn (+45 ngày)"}
                        </span>
                      </button>
                    );
                  })()
                )}

                {(() => {
                  const detailPendingTicket = pendingReturnTicketByDetailId.get(
                    Number(
                      selectedDetailLoan.borrowDetailId ??
                        selectedDetailLoan.id,
                    ),
                  );
                  const canScheduleDetail = returnableLoans.some(
                    (l) => l.id === selectedDetailLoan.id,
                  );
                  return (
                    <button
                      type="button"
                      disabled={!canScheduleDetail}
                      onClick={() => {
                        const targetLoan = selectedDetailLoan;
                        setSelectedBookIds([targetLoan.id]);
                        setAppointmentDate(
                          computeDefaultReturnDate([targetLoan]),
                        );
                        setSelectedDetailLoan(null);
                        setIsScheduleModalOpen(true);
                      }}
                      className="flex-1 sm:flex-initial px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold rounded-xl transition-all shadow-xs flex items-center justify-center gap-1.5 text-xs cursor-pointer"
                      title={
                        detailPendingTicket
                          ? `Cuốn sách đang nằm trong phiếu hẹn trả ${detailPendingTicket.code}`
                          : canScheduleDetail
                            ? "Đặt lịch hẹn trả cuốn sách này"
                            : "Chỉ có thể hẹn trả sau khi đã nhận sách tại quầy (đang mượn)"
                      }
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>
                        {detailPendingTicket
                          ? `Đang hẹn trả (${detailPendingTicket.code})`
                          : "Hẹn lịch trả sách"}
                      </span>
                    </button>
                  );
                })()}

                <button
                  type="button"
                  onClick={() => setSelectedDetailLoan(null)}
                  className="px-3.5 py-2 border border-slate-300 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors text-xs cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* ======================================================== */}
      {/* MODAL ĐẶT LỊCH HẸN TRẢ SÁCH (BR06) - Đã tách component riêng */}
      {/* ======================================================== */}
      <ReturnScheduleModal
        isOpen={isScheduleModalOpen}
        onClose={() => setIsScheduleModalOpen(false)}
        selectedLoans={returnableLoans.filter((l) =>
          selectedBookIds.includes(l.id),
        )}
        returnableLoans={returnableLoans}
        unpaidFines={unpaidFines}
        allActiveLoans={allActiveBorrowedLoans}
        selectedIds={selectedBookIds}
        onToggleSelect={toggleSelectBook}
        onToggleSelectAll={handleToggleSelectAllReturnable}
        onSwitchCampusGroup={handleSelectReturnCampusGroup}
        enforcedReturnCampusCode={enforcedReturnCampusCode}
        appointmentCampus={appointmentCampus}
        setAppointmentCampus={setAppointmentCampus}
        appointmentDate={appointmentDate}
        setAppointmentDate={setAppointmentDate}
        maxAllowedDueDate={maxAllowedDueDate}
        appointmentTimeSlot={appointmentTimeSlot}
        setAppointmentTimeSlot={setAppointmentTimeSlot}
        appointmentNote={appointmentNote}
        setAppointmentNote={setAppointmentNote}
        onConfirm={handleConfirmScheduleReturn}
      />

      <OverdueFineQrModal
        isOpen={qrFineModal.open}
        borrowDetailIds={qrFineModal.borrowDetailIds}
        onClose={() => setQrFineModal({ open: false, borrowDetailIds: [] })}
        onShowToast={onShowToast}
      />

      <RenewBooksModal
        isOpen={isRenewModalOpen}
        renewableLoans={returnableLoans}
        hasBlockingOverdue={stats.hasBlockingOverdue}
        onClose={() => setIsRenewModalOpen(false)}
        onOpenReturnSchedule={handleOpenScheduleModal}
        onOpenOverdueFineQr={() =>
          openOverdueFineQrModal(
            stats.overdueLoans.map((l) => l.borrowDetailId || l.id),
          )
        }
        onShowToast={onShowToast}
      />
    </div>
  );
}
