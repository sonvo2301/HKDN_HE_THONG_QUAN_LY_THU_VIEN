import React, { useEffect, useState, useMemo } from "react";
import { createPortal } from "react-dom";
import borrowApi from "../../services/borrowApi";
import {
  getStoredStudentProfile,
  hasValidAuthToken,
  mapReturnedHistoryItemsFromOrders,
} from "../../utils/studentSession";
import useMediaQuery from "../../hooks/useMediaQuery";
import { BREAKPOINTS } from "../../constants/libraryConfig";
import DataLoadError from "../common/DataLoadError";
import { useRealtimeSync } from "../../services/realtimeSync";
import {
  History,
  Search,
  CheckCircle2,
  AlertCircle,
  XCircle,
  FileText,
  RotateCcw,
  Printer,
  MapPin,
  ChevronDown,
  X,
  Receipt,
  ShieldCheck,
} from "lucide-react";
import { APP_EVENTS } from '../../utils/appEvents';

const STATUS_CONFIG = {
  ALL: { label: "Tất cả trạng thái" },
  ON_TIME: {
    label: "Trả đúng hạn",
    bg: "bg-emerald-50 text-emerald-800 border-emerald-200",
    dot: "bg-emerald-500",
    icon: CheckCircle2,
  },
  LATE: {
    label: "Trả trễ hạn (Có phí phạt)",
    bg: "bg-amber-50 text-amber-800 border-amber-200",
    dot: "bg-amber-500",
    icon: AlertCircle,
  },
  CANCELLED: {
    label: "Đã hủy đơn",
    bg: "bg-slate-100 text-slate-700 border-slate-200",
    dot: "bg-slate-400",
    icon: XCircle,
  },
  IN_PROGRESS: {
    label: "Đang xử lý / Mượn",
    bg: "bg-teal-50 text-[#00666B] border-teal-200",
    dot: "bg-[#00666B]",
    icon: CheckCircle2,
  },
};

const SEMESTERS = [
  "Tất cả học kỳ",
  "HK1 (2026 - 2027)",
  "HK2 (2025 - 2026)",
  "HK1 (2025 - 2026)",
];

const CAMPUSES = [
  { code: "ALL", label: "Tất cả 3 cơ sở UTH" },
  { code: "CS1", label: "Cơ sở 1 (Bình Thạnh)" },
  { code: "CS2", label: "Cơ sở 2 (Thủ Đức)" },
  { code: "CS3", label: "Cơ sở 3 (Quận 12)" },
];

/**
 * LoanHistoryTableViewPC - Bảng lịch sử mượn trả & đối soát nợ phạt (Desktop)
 */
export default function LoanHistoryTableViewPC({ onBorrowAgain }) {
  const isDesktopTable = useMediaQuery(BREAKPOINTS.TABLET_QUERY);
  const studentProfile = getStoredStudentProfile();
  const [historyList, setHistoryList] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [selectedSemester, setSelectedSemester] = useState('Tất cả học kỳ');
  const [selectedCampus, setSelectedCampus] = useState('ALL');
  const [selectedReceipt, setSelectedReceipt] = useState(null); // Bản ghi đang xem biên nhận
  const [unpaidFineTotal, setUnpaidFineTotal] = useState(0);
  const [dataLoadError, setDataLoadError] = useState(false);

  // Kết nối API lấy danh sách sách đã trả & tiền phạt thực tế (sắp xếp trả gần nhất lên đầu)
  useEffect(() => {
    let cancelled = false;
    const loadHistory = () => {
      Promise.all([borrowApi.getMyOrders(), borrowApi.getMyFines()])
        .then(([data, finesData]) => {
          if (cancelled) return;
          setDataLoadError(false);
          const mapped = mapReturnedHistoryItemsFromOrders(data, finesData);
          setHistoryList(mapped);
          if (Array.isArray(finesData)) {
            const totalUnpaid = finesData
              .filter((f) => f.status === "UNPAID")
              .reduce(
                (sum, f) => sum + (Number(f.totalAmount ?? f.amount ?? 0) || 0),
                0,
              );
            setUnpaidFineTotal(totalUnpaid);
          }
        })
        .catch(() => {
          if (cancelled) return;
          setDataLoadError(true);
          if (hasValidAuthToken()) setHistoryList([]);
          setUnpaidFineTotal(0);
        });
    };

    loadHistory();
    window.addEventListener(APP_EVENTS.ORDERS_CHANGED, loadHistory);
    return () => {
      cancelled = true;
      window.removeEventListener(APP_EVENTS.ORDERS_CHANGED, loadHistory);
    };
  }, []);

  useRealtimeSync(
    () => {
      Promise.all([borrowApi.getMyOrders(), borrowApi.getMyFines()])
        .then(([data, finesData]) => {
          setDataLoadError(false);
          setHistoryList(mapReturnedHistoryItemsFromOrders(data, finesData));
          if (Array.isArray(finesData)) {
            const totalUnpaid = finesData
              .filter((f) => f.status === "UNPAID")
              .reduce(
                (sum, f) => sum + (Number(f.totalAmount ?? f.amount ?? 0) || 0),
                0
              );
            setUnpaidFineTotal(totalUnpaid);
          }
        })
        .catch(() => {});
    },
    { intervalMs: 15000 }
  );

  // Thống kê nhanh chỉ số học thuật
  const stats = useMemo(() => {
    const total = historyList.length;
    const onTime = historyList.filter(
      (item) => item.status === "ON_TIME",
    ).length;
    const late = historyList.filter((item) => item.status === "LATE").length;
    const totalFinePaid = historyList.reduce(
      (acc, cur) => acc + (cur.fineAmount || 0),
      0,
    );
    const completedCount = onTime + late;
    const onTimeRate =
      completedCount > 0 ? Math.round((onTime / completedCount) * 100) : 100;

    return { total, onTime, late, totalFinePaid, onTimeRate };
  }, [historyList]);

  // Bộ lọc dữ liệu
  const filteredList = useMemo(() => {
    return historyList.filter((item) => {
      // 1. Lọc theo trạng thái
      if (selectedStatus !== "ALL" && item.status !== selectedStatus)
        return false;

      // 2. Lọc theo học kỳ
      if (
        selectedSemester !== "Tất cả học kỳ" &&
        item.semester !== selectedSemester
      )
        return false;

      // 3. Lọc theo cơ sở
      if (selectedCampus !== "ALL" && item.campusCode !== selectedCampus)
        return false;

      // 4. Tìm kiếm từ khóa
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchCode = item.code.toLowerCase().includes(q);
        const matchOrder = item.orderCode.toLowerCase().includes(q);
        const matchAuthor = item.author.toLowerCase().includes(q);
        const matchReceipt =
          (item.receiptCode || '').toLowerCase().includes(q) ||
          (Array.isArray(item.fineReceipts) &&
            item.fineReceipts.some(
              (r) =>
                (r.receiptCode || '').toLowerCase().includes(q) ||
                (r.fineCode || '').toLowerCase().includes(q),
            ));
        if (
          !matchTitle &&
          !matchCode &&
          !matchOrder &&
          !matchAuthor &&
          !matchReceipt
        ) {
          return false;
        }
      }

      return true;
    });
  }, [
    historyList,
    selectedStatus,
    selectedSemester,
    selectedCampus,
    searchQuery,
  ]);

  const handlePrintReceipt = () => {
    window.print();
  };

  return (
    <div className="space-y-6 select-none font-sans">
      {dataLoadError && (
        <DataLoadError message="Không thể tải lịch sử mượn và đối soát tiền phạt." />
      )}
      {/* 1. HERO BANNER HỌC THUẬT & ĐỐI SOÁT UTH */}
      <section className="relative rounded-3xl overflow-hidden shadow-xl border border-teal-800/40 bg-gradient-to-r from-[#00383b] via-[#004e53] to-[#00282b] text-white p-6 sm:p-8 lg:p-10">
        <div className="absolute -top-20 -right-20 w-72 h-72 bg-teal-400/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-20 left-1/4 w-72 h-72 bg-emerald-400/10 rounded-full blur-3xl pointer-events-none" />
        <div
          className="absolute inset-0 opacity-[0.04] pointer-events-none bg-[radial-gradient(#fff_1px,transparent_1px)] [background-size:20px_20px]"
          aria-hidden="true"
        />

        <div className="relative z-1 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-teal-200 text-xs font-bold backdrop-blur-md">
              <History className="w-3.5 h-3.5 text-teal-300" />
              <span>
                Hồ Sơ Mượn Trả Toàn Khóa · Thư Viện Đại Học GTVT TP.HCM
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black font-heading tracking-tight leading-tight">
              Lịch Sử Mượn Trả & Đối Soát Nợ Phạt
            </h1>
            <p className="text-sm text-teal-100/90 leading-relaxed font-medium">
              Theo dõi chi tiết các đợt mượn tài liệu, kiểm tra đối soát phí
              phạt quá hạn  (5.000đ/ngày) và lưu trữ biên nhận
              điện tử tại quầy tiếp nhận UTH.
            </p>
          </div>

          {/* Cụm KPI Badge nhanh */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 w-full lg:w-auto shrink-0">
            <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/15 text-center min-w-[120px]">
              <span className="text-[11px] font-bold text-teal-200 block uppercase tracking-wider">
                Lượt mượn
              </span>
              <span className="text-2xl font-black text-white mt-0.5 block">
                {stats.total}
              </span>
              <span className="text-[10px] text-teal-300">
                Hoàn tất thủ tục
              </span>
            </div>

            <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/15 text-center min-w-[120px]">
              <span className="text-[11px] font-bold text-emerald-300 block uppercase tracking-wider">
                Đúng hạn
              </span>
              <span className="text-2xl font-black text-emerald-400 mt-0.5 block">
                {stats.onTimeRate}%
              </span>
              <span className="text-[10px] text-teal-300">Đạt chuẩn KPI</span>
            </div>

            <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/15 text-center col-span-2 sm:col-span-1 min-w-[130px]">
              <span className="text-[11px] font-bold text-teal-200 block uppercase tracking-wider">
                Dư nợ phạt
              </span>
              <span
                className={`text-2xl font-black mt-0.5 block tabular-nums ${unpaidFineTotal > 0 ? "text-amber-300" : "text-white"}`}
              >
                {unpaidFineTotal.toLocaleString("vi-VN")} đ
              </span>
              <span
                className={`text-[10px] flex items-center justify-center gap-1 ${unpaidFineTotal > 0 ? "text-amber-200" : "text-emerald-300"}`}
              >
                <ShieldCheck className="w-3 h-3" />{" "}
                {unpaidFineTotal > 0
                  ? "Cần nộp phạt"
                  : "Đủ điều kiện mượn"}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. THANH CÔNG CỤ TÌM KIẾM & BỘ LỌC ĐA CHIỀU (DESKTOP CONTROLS) */}
      <section className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
          {/* Ô tìm kiếm thông minh */}
          <div className="relative flex-1 min-w-[280px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên giáo trình, tác giả, mã sách, mã đơn (PM-...) hoặc mã biên lai..."
              className="w-full pl-11 pr-10 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#00666B]/30 focus:border-[#00666B] bg-slate-50/60 hover:bg-white transition-all font-medium placeholder:text-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                title="Xóa tìm kiếm"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Các bộ lọc chuyên nghiệp */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Lọc theo Học kỳ */}
            <div className="relative">
              <select
                value={selectedSemester}
                onChange={(e) => setSelectedSemester(e.target.value)}
                className="appearance-none pl-3.5 pr-8 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#00666B]/20 cursor-pointer shadow-2xs"
              >
                {SEMESTERS.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* Lọc theo Cơ sở UTH */}
            <div className="relative">
              <select
                value={selectedCampus}
                onChange={(e) => setSelectedCampus(e.target.value)}
                className="appearance-none pl-3.5 pr-8 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#00666B]/20 cursor-pointer shadow-2xs"
              >
                {CAMPUSES.map((cam) => (
                  <option key={cam.code} value={cam.code}>
                    {cam.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* Lọc theo Trạng thái mượn trả */}
            <div className="relative">
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="appearance-none pl-3.5 pr-8 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#00666B]/20 cursor-pointer shadow-2xs"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="ON_TIME">Trả đúng hạn</option>
                <option value="LATE">Trả trễ hạn</option>
                <option value="CANCELLED">Đã hủy đơn</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* Nút đặt lại bộ lọc */}
            {(searchQuery ||
              selectedStatus !== "ALL" ||
              selectedSemester !== "Tất cả học kỳ" ||
              selectedCampus !== "ALL") && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSelectedStatus("ALL");
                  setSelectedSemester("Tất cả học kỳ");
                  setSelectedCampus("ALL");
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 text-xs font-bold transition-colors cursor-pointer"
                title="Đặt lại toàn bộ lọc"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Xóa lọc</span>
              </button>
            )}
          </div>
        </div>

        {/* Tóm tắt số lượng kết quả */}
        <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-slate-100">
          <span>
            Tìm thấy <strong>{filteredList.length}</strong> hồ sơ mượn trả phù
            hợp.
          </span>
          <span className="flex items-center gap-1 text-[11px] text-teal-700 font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Dữ liệu đã
            đối soát 100% với hệ thống máy chủ thư viện
          </span>
        </div>
      </section>

      {/* 3. BẢNG DỮ LIỆU ĐỐI SOÁT CHUẨN DESKTOP (DATA TABLE) */}
      <section className="bg-white rounded-3xl border border-slate-200/90 shadow-sm overflow-hidden">
        {filteredList.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-teal-50 text-[#00666B] flex items-center justify-center mx-auto">
              <History className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-slate-800">
              Không tìm thấy hồ sơ mượn trả nào
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Không có kết quả khớp với các tiêu chí tìm kiếm hoặc bộ lọc hiện
              tại. Thử chọn "Tất cả học kỳ" hoặc xóa từ khóa tìm kiếm.
            </p>
          </div>
        ) : !isDesktopTable ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4">
            {filteredList.map((record) => {
              const statusInfo =
                STATUS_CONFIG[record.status] || STATUS_CONFIG.ALL;

              return (
                <article
                  key={record.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 hover:border-slate-300 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <span className="font-mono font-bold text-slate-900 text-xs block truncate">
                        {record.orderCode}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono block">
                        {record.semester}
                      </span>
                    </div>

                    <div className="flex flex-col items-end gap-0.5 shrink-0">
                      {record.fineAmount > 0 ? (
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap ${
                            record.finePaid === false
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : "bg-amber-50 text-amber-800 border-amber-200"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              record.finePaid === false
                                ? "bg-rose-500"
                                : "bg-amber-500"
                            }`}
                          />
                          <span>
                            {record.finePaid === false
                              ? "Chưa đóng phạt"
                              : "Đã đóng phạt"}
                          </span>
                        </span>
                      ) : (
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap ${statusInfo.bg}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${statusInfo.dot}`}
                          />
                          <span>{statusInfo.label}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#00666B] bg-[#e0eff0] px-2 py-0.5 rounded-full border border-teal-200/60 inline-block">
                      {record.category}
                    </span>
                    <h4 className="font-bold text-slate-900 text-sm leading-snug line-clamp-2">
                      {record.title}
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      {record.author} ·{" "}
                      <span className="font-mono">{record.code}</span>
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                    <div>
                      <span className="text-slate-400 block text-[10px]">
                        Ngày mượn
                      </span>
                      <strong className="font-mono text-slate-800">
                        {record.borrowDate}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">
                        Hạn trả
                      </span>
                      <strong className="font-mono text-slate-800">
                        {record.dueDate}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">
                        Trả thực tế
                      </span>
                      <strong className="font-mono text-emerald-700">
                        {record.actualReturnDate}
                        {record.actualReturnTime
                          ? ` · ${record.actualReturnTime}`
                          : ""}
                      </strong>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] pt-1">
                    <div className="flex items-center gap-1 text-slate-600 min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-[#00666B] shrink-0" />
                      <span className="truncate font-semibold">
                        {record.campusName || record.campus}
                      </span>
                    </div>
                    <div className="shrink-0 flex items-center gap-2">
                      {record.damageFee > 0 && (
                        <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded whitespace-nowrap">
                          Hư hại: {record.damageFee.toLocaleString("vi-VN")} đ
                        </span>
                      )}
                      {record.status === "CANCELLED" ? (
                        <span className="text-slate-400 italic">Đã hủy</span>
                      ) : record.fineAmount > 0 ? (
                        <span className="font-bold text-rose-600 whitespace-nowrap">
                          {record.fineAmount.toLocaleString("vi-VN")} VNĐ
                        </span>
                      ) : (
                        <span className="text-emerald-700 font-bold whitespace-nowrap">
                          0 VNĐ
                        </span>
                      )}
                    </div>
                  </div>

                  {record.status !== "CANCELLED" && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedReceipt(record)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-slate-700 hover:text-[#00666B] hover:border-teal-300 hover:bg-teal-50/60 font-bold text-xs transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Xem chi tiết</span>
                      </button>

                      {onBorrowAgain && (
                        <button
                          type="button"
                          onClick={() => onBorrowAgain(record)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#00666B] text-white hover:bg-[#005256] font-bold text-xs transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Mượn lại</span>
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 text-[10.5px] xl:text-[11px] font-black uppercase tracking-wider text-slate-600 border-b border-slate-200/80">
                  <th className="py-3.5 px-2 xl:px-4 whitespace-nowrap">
                    Mã Đơn Mượn
                  </th>
                  <th className="py-3.5 px-2 xl:px-3">Tài Liệu Giáo Trình</th>
                  <th className="py-3.5 px-2 xl:px-3 whitespace-nowrap">
                    Tiến Độ Mượn - Trả
                  </th>
                  <th className="hidden xl:table-cell py-3.5 px-3 whitespace-nowrap">
                    Điểm Phục Vụ
                  </th>
                  <th className="py-3.5 px-2 xl:px-2.5 text-right whitespace-nowrap">
                    Phí Hư Hại
                  </th>
                  <th className="py-3.5 px-2 xl:px-2.5 text-right whitespace-nowrap">
                    Phí Trễ Hạn
                  </th>
                  <th className="py-3.5 px-2 xl:px-2.5 text-right whitespace-nowrap">
                    Tổng Cộng
                  </th>
                  <th className="py-3.5 px-2 xl:px-3 text-center whitespace-nowrap">
                    Trạng Thái
                  </th>
                  <th className="py-3.5 px-2 xl:px-4 text-center whitespace-nowrap">
                    Thao Tác
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
                {filteredList.map((record) => {
                  const statusInfo =
                    STATUS_CONFIG[record.status] || STATUS_CONFIG.ALL;

                  return (
                    <tr
                      key={record.id}
                      className="hover:bg-teal-50/30 transition-colors group"
                    >
                      {/* Cột 1: Mã đơn mượn (đã ẩn mã biên lai) */}
                      <td className="py-3.5 px-2 xl:px-4 align-top whitespace-nowrap">
                        <div className="space-y-1">
                          <span className="font-mono font-bold text-slate-900 group-hover:text-[#00666B] transition-colors block text-[11px] xl:text-xs">
                            {record.orderCode}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono block">
                            {record.semester}
                          </span>
                        </div>
                      </td>

                      {/* Cột 2: Tên sách & mã tài liệu */}
                      <td className="py-3.5 px-2 xl:px-3 align-top max-w-[220px]">
                        <div className="space-y-1">
                          <h4 className="font-bold text-slate-900 text-xs sm:text-[13px] leading-snug line-clamp-2">
                            {record.title}
                          </h4>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 flex-wrap">
                            <span>•</span>
                            <span className="font-mono text-slate-400">
                              {record.code}
                            </span>
                          </div>
                          <div className="xl:hidden flex items-center gap-1 text-[10px] text-slate-500 pt-0.5">
                            <MapPin className="w-3 h-3 text-[#00666B] shrink-0" />
                            <span>{record.campusName || record.campus}</span>
                          </div>
                        </div>
                      </td>

                      {/* Cột 3: Quá trình Mượn - Trả */}
                      <td className="py-3.5 px-2 xl:px-3 align-top whitespace-nowrap">
                        <div className="space-y-1.5 text-[11px] xl:text-xs">
                          <div className="flex items-center gap-1.5 text-slate-600">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                            <span>
                              Mượn:{" "}
                              <strong className="text-slate-800 font-mono">
                                {record.borrowDate}
                              </strong>
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-600">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                            <span>
                              Hạn trả:{" "}
                              <strong className="text-slate-800 font-mono">
                                {record.dueDate}
                              </strong>
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-600">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            <span>
                              Trả:{" "}
                              <strong className="text-emerald-700 font-mono">
                                {record.actualReturnDate}
                                {record.actualReturnTime
                                  ? ` · ${record.actualReturnTime}`
                                  : ""}
                              </strong>
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Cột 4: Chỉ hiển thị cơ sở (không địa chỉ) */}
                      <td className="hidden xl:table-cell py-3.5 px-3 align-top whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-bold text-slate-800">
                          <MapPin className="w-3.5 h-3.5 text-[#00666B] shrink-0" />
                          <span>{record.campusName || record.campus}</span>
                        </div>
                      </td>

                      {/* Cột 5: Phí hư hại */}
                      <td className="py-3.5 px-2 xl:px-2.5 align-top text-right whitespace-nowrap">
                        {record.status === "CANCELLED" ? (
                          <span className="text-slate-400 text-xs italic">
                            Không phát sinh
                          </span>
                        ) : (
                          <span
                            className={`font-bold text-xs tabular-nums ${
                              record.damageFee > 0
                                ? "text-amber-700"
                                : "text-slate-600"
                            }`}
                          >
                            {(Number(record.damageFee) || 0).toLocaleString("vi-VN")} VNĐ
                          </span>
                        )}
                      </td>

                      {/* Cột 6: Phí trễ hạn */}
                      <td className="py-3.5 px-2 xl:px-2.5 align-top text-right whitespace-nowrap">
                        {record.status === "CANCELLED" ? (
                          <span className="text-slate-400 text-xs italic">
                            Không phát sinh
                          </span>
                        ) : (
                          <span
                            className={`font-bold text-xs tabular-nums ${
                              record.lateFee > 0
                                ? "text-amber-700"
                                : "text-slate-600"
                            }`}
                          >
                            {(Number(record.lateFee) || 0).toLocaleString("vi-VN")} VNĐ
                          </span>
                        )}
                      </td>

                      {/* Cột 7: Tổng cộng */}
                      <td className="py-3.5 px-2 xl:px-2.5 align-top text-right whitespace-nowrap">
                        {record.status === "CANCELLED" ? (
                          <span className="text-slate-400 text-xs italic">
                            Không phát sinh
                          </span>
                        ) : (
                          <span
                            className={`font-bold text-xs tabular-nums ${
                              record.fineAmount > 0
                                ? "text-rose-600"
                                : "text-emerald-700"
                            }`}
                          >
                            {(Number(record.fineAmount) || 0).toLocaleString("vi-VN")} VNĐ
                          </span>
                        )}
                      </td>

                      {/* Cột 8: Trạng thái */}
                      <td className="py-3.5 px-2 xl:px-3 align-top text-center whitespace-nowrap">
                        {record.fineAmount > 0 ? (
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] xl:text-[11px] font-bold border whitespace-nowrap ${
                              record.finePaid === false
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : "bg-amber-50 text-amber-800 border-amber-200"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                record.finePaid === false
                                  ? "bg-rose-500"
                                  : "bg-amber-500"
                              }`}
                            />
                            <span>
                              {record.finePaid === false
                                ? "Chưa đóng phạt"
                                : "Đã đóng phạt"}
                            </span>
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] xl:text-[11px] font-bold border whitespace-nowrap ${statusInfo.bg}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusInfo.dot}`}
                            />
                            <span>{statusInfo.label}</span>
                          </span>
                        )}
                      </td>

                      {/* Cột 8: Thao tác */}
                      <td className="py-3.5 px-2 xl:px-4 align-top text-center whitespace-nowrap">
                        <div className="flex flex-col xl:flex-row items-center justify-center gap-1.5">
                          {/* Nút Xem chi tiết */}
                          {record.status !== "CANCELLED" && (
                            <button
                              type="button"
                              onClick={() => setSelectedReceipt(record)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-slate-700 hover:text-[#00666B] hover:border-teal-300 hover:bg-teal-50/60 font-bold text-[11px] xl:text-xs transition-colors cursor-pointer shadow-2xs"
                              title="Xem chi tiết mượn trả"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Xem chi tiết</span>
                            </button>
                          )}

                          {/* Nút Mượn lại */}
                          {onBorrowAgain && record.status !== "CANCELLED" && (
                            <button
                              type="button"
                              onClick={() => onBorrowAgain(record)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#00666B] text-white hover:bg-[#005256] font-bold text-[11px] xl:text-xs transition-colors cursor-pointer shadow-xs"
                              title="Thêm cuốn sách này vào giỏ mượn để mượn lại"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Mượn lại</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 4. MODAL BIÊN LAI ĐỐI SOÁT ĐIỆN TỬ (RECEIPT MODAL) - Portal phủ 100% viewport */}
      {selectedReceipt &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm select-none animate-in fade-in duration-150">
            {/* Lớp nền click outside để đóng */}
            <div
              className="fixed inset-0"
              onClick={() => setSelectedReceipt(null)}
            />

            <div className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-200 z-10 flex flex-col max-h-[92vh]">
              {/* Header Chi tiết mượn trả */}
              <div className="bg-[#00666B] text-white p-5 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center">
                    <Receipt className="w-5 h-5 text-teal-200" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base leading-tight">
                      {selectedReceipt.fineAmount > 0
                        ? "Biên Nhận Mượn Trả & Thu Phạt"
                        : "Chi Tiết Mượn Trả Tài Liệu"}
                    </h3>
                    <p className="text-[11px] text-teal-200">
                      Thư viện Đại học Giao thông Vận tải TP.HCM (UTH)
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedReceipt(null)}
                  className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  title="Đóng modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Nội dung chi tiết - cuộn mượt khi màn hình nhỏ */}
              <div className="p-6 space-y-5 text-xs text-slate-700 bg-white overflow-y-auto flex-1">
                {/* Thẻ mã đơn mượn & mã biên lai (chỉ hiển thị mã biên lai khi có phát sinh phạt) */}
                <div className="flex items-start justify-between gap-4 pb-3 border-b border-dashed border-slate-200">
                  {selectedReceipt.fineAmount > 0 ? (
                    <div className="min-w-0">
                      <span className="text-[11px] text-slate-400 block font-mono">
                        {Array.isArray(selectedReceipt.fineReceipts) &&
                        selectedReceipt.fineReceipts.length > 1
                          ? `MÃ BIÊN LAI (${selectedReceipt.fineReceipts.length})`
                          : "MÃ BIÊN LAI"}
                      </span>
                      {Array.isArray(selectedReceipt.fineReceipts) &&
                      selectedReceipt.fineReceipts.length > 1 ? (
                        <div className="space-y-1.5 mt-1">
                          {selectedReceipt.fineReceipts.map((r, rIdx) => (
                            <div
                              key={r.fineId || r.receiptCode || rIdx}
                              className="text-[11px] bg-teal-50/70 border border-teal-200/80 rounded-lg px-2.5 py-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <strong className="font-mono text-slate-900">
                                  {r.receiptCode}
                                </strong>
                                <span className="font-bold text-rose-600 tabular-nums whitespace-nowrap">
                                  {(Number(r.totalAmount) || 0).toLocaleString("vi-VN")} đ
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                {r.lateFee > 0 && r.damageFee > 0
                                  ? "Phí trễ hạn & hư hại"
                                  : r.damageFee > 0
                                  ? "Phí hư hại tài liệu"
                                  : `Phí trễ hạn${r.overdueDays > 0 ? ` (${r.overdueDays} ngày)` : ""}`}
                                {r.paymentMethodLabel ? ` · ${r.paymentMethodLabel}` : ""}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-sm font-black font-mono text-slate-900">
                          {selectedReceipt.fineReceipts?.[0]?.receiptCode ||
                            selectedReceipt.receiptCode}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div>
                      <span className="text-[11px] text-slate-400 block font-mono">
                        TÌNH TRẠNG PHẠT
                      </span>
                      <span className="text-xs font-bold text-emerald-700">
                        Không phát sinh nợ phạt
                      </span>
                    </div>
                  )}
                  <div className="text-right shrink-0">
                    <span className="text-[11px] text-slate-400 block font-mono">
                      MÃ ĐƠN MƯỢN
                    </span>
                    <span className="text-xs font-bold font-mono text-[#00666B]">
                      {selectedReceipt.orderCode}
                    </span>
                  </div>
                </div>

                {/* Thông tin sinh viên & thủ thư (đã bỏ dòng Quầy thủ thư) */}
                <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/80 space-y-2">
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Sinh viên:</span>
                    <span className="font-bold text-slate-800 text-right">
                      {studentProfile.fullName} (MSSV:{" "}
                      {studentProfile.studentId})
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Điểm tiếp nhận:</span>
                    <span className="font-semibold text-slate-800 text-right">
                      {selectedReceipt.campusName || selectedReceipt.campus}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Thủ thư tiếp nhận:</span>
                    <span className="font-semibold text-slate-800 text-right">
                      {selectedReceipt.librarian ||
                        `Thủ thư ${selectedReceipt.campusName || "Cơ sở 1"}`}
                    </span>
                  </div>
                </div>

                {/* Chi tiết tài liệu */}
                <div className="space-y-2">
                  <span className="font-bold text-slate-900 block text-xs uppercase tracking-wider">
                    Chi tiết tài liệu
                  </span>
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-start gap-3">
                    <div className="w-8 h-10 rounded bg-[#00666B] text-white flex items-center justify-center text-[8px] font-black shrink-0 shadow-xs">
                      UTH
                    </div>
                    <div className="min-w-0 flex-1">
                      <h5 className="font-bold text-slate-900 text-xs leading-snug line-clamp-1">
                        {selectedReceipt.title}
                      </h5>
                      <p className="text-[11px] text-slate-500">
                        {selectedReceipt.author} • Mã: {selectedReceipt.code}
                      </p>
                      <p className="text-[11px] text-emerald-700 font-medium mt-1">
                        Tình trạng: {selectedReceipt.bookCondition}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Tiến độ và Tiền phạt đối soát */}
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <div className="flex justify-between text-slate-600">
                    <span>Ngày mượn:</span>
                    <span className="font-mono font-bold text-slate-800">
                      {selectedReceipt.borrowDate}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Hạn trả quy định:</span>
                    <span className="font-mono font-bold text-slate-800">
                      {selectedReceipt.dueDate}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Ngày hoàn trả thực tế:</span>
                    <span className="font-mono font-bold text-emerald-700">
                      {selectedReceipt.actualReturnDate}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Số ngày trễ hạn:</span>
                    <span className="font-mono font-bold text-slate-800">
                      {selectedReceipt.overdueDays} ngày
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Phí trễ hạn:</span>
                    <span className="font-mono font-bold text-slate-800">
                      {(Number(selectedReceipt.lateFee) || 0).toLocaleString("vi-VN")} VNĐ
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Phí hư hại tài liệu:</span>
                    <span
                      className={`font-mono font-bold ${
                        selectedReceipt.damageFee > 0
                          ? "text-amber-700"
                          : "text-slate-800"
                      }`}
                    >
                      {(Number(selectedReceipt.damageFee) || 0).toLocaleString("vi-VN")} VNĐ
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-900 pt-2 border-t border-slate-200 text-sm font-bold">
                    <span>Tiền phạt đối soát:</span>
                    <span
                      className={
                        selectedReceipt.fineAmount > 0
                          ? "text-rose-600"
                          : "text-emerald-700"
                      }
                    >
                      {(Number(selectedReceipt.fineAmount) || 0).toLocaleString("vi-VN")} VNĐ
                    </span>
                  </div>
                  {selectedReceipt.fineAmount > 0 && (
                    <div className="flex justify-between text-slate-600 text-[11px] pt-1">
                      <span>Hình thức thanh toán:</span>
                      <span className="font-bold text-slate-800">
                        {selectedReceipt.paymentMethod || "Tiền mặt tại quầy"}
                      </span>
                    </div>
                  )}
                  {selectedReceipt.fineAmount > 0 && (
                    <div
                      className={`text-right text-[11px] font-bold ${
                        selectedReceipt.finePaid === false
                          ? "text-rose-600"
                          : "text-emerald-700"
                      }`}
                    >
                      {selectedReceipt.finePaid === false
                        ? "Chưa hoàn tất thanh toán"
                        : `✓ Đã thanh toán đầy đủ (${selectedReceipt.paymentMethod || "Tiền mặt tại quầy"})`}
                    </div>
                  )}
                </div>

                {/* Nút Thao tác: chỉ hiển thị nút In biên lai khi sách có phát sinh nợ phạt */}
                <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSelectedReceipt(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-bold text-xs cursor-pointer"
                  >
                    Đóng
                  </button>
                  {selectedReceipt.fineAmount > 0 && (
                    <button
                      type="button"
                      onClick={handlePrintReceipt}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00666B] text-white hover:bg-[#005458] font-bold text-xs transition-colors cursor-pointer shadow-sm"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>In biên lai</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
