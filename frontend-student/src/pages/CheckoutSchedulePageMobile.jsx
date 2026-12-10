import React, { useState, useMemo, useEffect, useRef } from 'react';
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
  AlertCircle,
  ChevronRight,
  Zap,
  ShieldCheck,
  Info,
  QrCode,
} from 'lucide-react';
import { borrowApi } from '../services/borrowApi';
import { returnApi } from '../services/returnApi';
import ReturnQrModal from '../components/common/ReturnQrModal';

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
const CAMPUSES = [
  {
    id: 'CS1',
    code: 'CS1',
    name: 'Cơ sở 1 – Trụ sở chính',
    address: 'Số 2 Võ Oanh, P.25, Bình Thạnh',
    badge: 'Quầy trung tâm',
    hours: '07:30 – 20:30',
    colorClass: 'bg-teal-600',
  },
  {
    id: 'CS2',
    code: 'CS2',
    name: 'Cơ sở 2 – Kỹ thuật',
    address: 'Số 10 Đường 12, P. An Khánh, TP. Thủ Đức',
    badge: 'Khuôn viên xanh',
    hours: '07:30 – 17:00',
    colorClass: 'bg-blue-600',
  },
  {
    id: 'CS3',
    code: 'CS3',
    name: 'Cơ sở 3 – CNTT & Kinh tế',
    address: 'Số 70 Tô Ký, P. Trung Mỹ Tây, Quận 12',
    badge: 'Phòng đọc số',
    hours: '07:30 – 17:00',
    colorClass: 'bg-purple-600',
  },
];

const TIME_SLOTS = [
  { id: 'morning', label: 'Buổi Sáng', time: '08:00 – 11:30', desc: 'Thủ thư soạn từ 07:30' },
  { id: 'afternoon', label: 'Buổi Chiều', time: '13:30 – 17:00', desc: 'Lấy trước giờ tan học' },
  { id: 'evening', label: 'Buổi Tối', time: '17:30 – 20:00', desc: 'Chỉ áp dụng CS1' },
];

/* Lấy ngày hôm nay dạng yyyy-mm-dd */
function getToday() {
  return new Date().toISOString().split('T')[0];
}

/* Lấy ngày mặc định hợp lệ (ngày mai) dạng yyyy-mm-dd */
function getTomorrow() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().split('T')[0];
}

/* Lấy ngày tối đa hợp lệ (+7 ngày, đồng bộ PC & BorrowService.java) */
function getMaxDate() {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return d.toISOString().split('T')[0];
}

/* Định dạng ngày yyyy-mm-dd → dd/mm/yyyy */
function formatDate(iso) {
  if (!iso) return '';
  const [y, m, day] = iso.split('-');
  return `${day}/${m}/${y}`;
}

/* Tính tồn kho từng cơ sở UTH (đồng bộ bookApi) */
function getBookCampusQty(book, campusCode) {
  if (book?.campusStock && book.campusStock[campusCode] !== undefined) {
    return Math.max(0, Number(book.campusStock[campusCode]) || 0);
  }
  const fieldMap = { CS1: 'cs1Quantity', CS2: 'cs2Quantity', CS3: 'cs3Quantity' };
  const field = fieldMap[campusCode];
  if (field && book?.[field] !== undefined && book[field] !== null) {
    return Math.max(0, Number(book[field]) || 0);
  }
  const avail = Math.max(0, Number(book?.availableQuantity ?? 4));
  const base = Math.floor(avail / 3);
  const rem = avail % 3;
  if (campusCode === 'CS1') return base + (rem >= 1 ? 1 : 0);
  if (campusCode === 'CS2') return base + (rem >= 2 ? 1 : 0);
  return base;
}

/* Chuyển đổi DD/MM/YYYY hoặc YYYY-MM-DD sang YYYY-MM-DD */
function parseDateToIso(dateStr) {
  if (!dateStr) return '';
  const str = String(dateStr).trim();
  const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const viMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!viMatch) return '';
  const [, dd, mm, yyyy] = viMatch;
  return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
}

/* Tải tệp lịch hẹn (.ics) vào lịch điện thoại */
function downloadScheduleIcs({ code, summary, description, location, isoDate }) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const safeIso = parseDateToIso(isoDate) || new Date().toISOString().slice(0, 10);
  const compactDate = safeIso.replace(/-/g, '');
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
  link.download = `${code || 'uth-schedule'}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const PREFERRED_CAMPUS_KEY = 'uth_mobile_preferred_campus';

function readPreferredCampus() {
  try {
    const raw = localStorage.getItem(PREFERRED_CAMPUS_KEY);
    return ['CS1', 'CS2', 'CS3'].includes(raw) ? raw : 'CS1';
  } catch {
    return 'CS1';
  }
}

/* ─── Component chính ───────────────────────────────────────── */
export default function CheckoutSchedulePageMobile({
  cartItems = [],
  mode = 'pickup', // 'pickup' | 'return'
  onBack,
  onConfirm,
  onShowToast,
}) {
  /* ── State lịch hẹn ── */
  const [todayIso] = useState(() => getToday());
  const [maxPickupIso] = useState(() => getMaxDate());
  const [selectedCampus, setSelectedCampus] = useState(() => readPreferredCampus());
  const [pickupDate, setPickupDate] = useState(() => getTomorrow());
  const [selectedSlot, setSelectedSlot] = useState(TIME_SLOTS[0].id);
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState(null);
  const [isQrExpanded, setIsQrExpanded] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
  }, [confirmedOrder]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleScroll = () => {
      setShowBackToTop(window.scrollY > 240);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleSelectCampus = (campusId) => {
    setSelectedCampus(campusId);
    if (campusId !== 'CS1' && selectedSlot === 'evening') {
      setSelectedSlot('morning');
    }
  };

  const campusObj = useMemo(
    () => CAMPUSES.find((c) => c.id === selectedCampus) || CAMPUSES[0],
    [selectedCampus]
  );
  const slotObj = useMemo(
    () => TIME_SLOTS.find((s) => s.id === selectedSlot) || TIME_SLOTS[0],
    [selectedSlot]
  );

  const isReturn = mode === 'return';
  const pageTitle = isReturn ? 'Đặt lịch hẹn trả sách' : 'Lên lịch hẹn nhận sách';
  const ctaLabel = isReturn ? 'XÁC NHẬN HẸN TRẢ & TẠO MÃ QR' : 'XÁC NHẬN HẸN LẤY & TẠO MÃ QR';

  // BR06: Ngày hẹn trả không được vượt quá hạn trả (min dueDate trong các cuốn đã chọn)
  const maxReturnDateInfo = useMemo(() => {
    if (!isReturn) return { iso: '', vi: '' };
    let earliestValidIso = '';
    let earliestValidVi = '';
    let earliestAnyIso = '';
    let earliestAnyVi = '';
    cartItems.forEach((b) => {
      const iso = parseDateToIso(b.dueDate);
      if (!iso) return;
      const vi = b.dueDate.includes('/') ? b.dueDate : formatDate(iso);
      if (!earliestAnyIso || iso < earliestAnyIso) {
        earliestAnyIso = iso;
        earliestAnyVi = vi;
      }
      if (iso >= todayIso && (!earliestValidIso || iso < earliestValidIso)) {
        earliestValidIso = iso;
        earliestValidVi = vi;
      }
    });
    if (earliestValidIso) {
      return { iso: earliestValidIso, vi: earliestValidVi };
    }
    return { iso: earliestAnyIso, vi: earliestAnyVi };
  }, [cartItems, isReturn, todayIso]);

  const effectivePickupDate =
    isReturn && maxReturnDateInfo.iso && pickupDate > maxReturnDateInfo.iso && maxReturnDateInfo.iso >= todayIso
      ? maxReturnDateInfo.iso
      : pickupDate;

  const bookCount = cartItems.length;

  const campusAvailability = useMemo(
    () =>
      CAMPUSES.map((c) => {
        const count = cartItems.filter((b) => getBookCampusQty(b, c.id) > 0).length;
        return {
          id: c.id,
          code: c.code,
          count,
          missingCount: Math.max(0, cartItems.length - count),
        };
      }),
    [cartItems]
  );

  const bestCampus = useMemo(
    () =>
      campusAvailability.reduce(
        (best, cur) => (cur.count > best.count ? cur : best),
        campusAvailability[0]
      ),
    [campusAvailability]
  );

  const selectedCampusAvail =
    campusAvailability.find((c) => c.id === selectedCampus) || campusAvailability[0];
  const isValid = bookCount > 0 && effectivePickupDate;

  /* ── Xử lý xác nhận ── */
  const handleConfirm = async () => {
    if (!isValid) {
      if (onShowToast) onShowToast('Vui lòng chọn ngày và khung giờ hợp lệ!');
      return;
    }
    if (
      isReturn &&
      maxReturnDateInfo.iso &&
      maxReturnDateInfo.iso >= todayIso &&
      effectivePickupDate > maxReturnDateInfo.iso
    ) {
      const msg = `Ngày hẹn trả không được vượt quá hạn trả (${maxReturnDateInfo.vi}) theo quy định BR06!`;
      setErrorMessage(msg);
      if (onShowToast) onShowToast(msg);
      return;
    }
    setIsSubmitting(true);
    setErrorMessage('');

    let generatedCode = '';
    let qrCodeBase64 = null;
    const prefix = isReturn ? 'PT' : 'DH';
    const fallbackCode = `${prefix}-UTH-2026-${Math.floor(100 + Math.random() * 900)}`;

    try {
      if (isReturn) {
        const res = await returnApi.createReturnTicket({
          borrowDetailIds: cartItems.map((b) => Number(b.borrowDetailId || b.id || b.bookId || 1)),
          scheduledReturnDate: effectivePickupDate,
        });
        generatedCode = res?.ticketCode || res?.code || fallbackCode;
        qrCodeBase64 = res?.qrCodeBase64 || null;
      } else {
        // Kiểm tra quy định BR01 (nợ phạt UNPAID hoặc vượt hạn mức 20 cuốn)
        const eligibility = await borrowApi.checkStudentBorrowEligibility({
          addingCount: cartItems.length,
        });
        if (!eligibility.eligible && eligibility.reason) {
          setErrorMessage(eligibility.reason);
          setIsSubmitting(false);
          if (onShowToast) onShowToast(eligibility.reason);
          return;
        }

        const res = await borrowApi.createBorrowOrder({
          bookIds: cartItems.map((b) => Number(b.id || b.bookId || 1)),
          pickupDate: effectivePickupDate,
          note: `${campusObj.name} (${slotObj.time})${note.trim() ? ' - ' + note.trim() : ''}`,
        });
        generatedCode = res?.orderCode || res?.code || fallbackCode;
        qrCodeBase64 = res?.qrCodeBase64 || null;
      }
    } catch (err) {
      if (err?.message && !err.message.includes('kết nối đến máy chủ')) {
        setErrorMessage(err.message);
        setIsSubmitting(false);
        if (onShowToast) onShowToast(err.message);
        return;
      }
      generatedCode = fallbackCode;
    }

    const order = {
      mode: isReturn ? 'return' : 'pickup',
      code: generatedCode || fallbackCode,
      orderCode: !isReturn ? generatedCode || fallbackCode : undefined,
      campus: `${campusObj.name} – ${campusObj.address}`,
      isoDate: effectivePickupDate,
      pickupDate: `${formatDate(effectivePickupDate)} (${slotObj.time})`,
      dueDate: isReturn ? '' : '45 ngày kể từ khi nhận sách tại quầy',
      books: cartItems,
      status: isReturn ? 'PENDING_VERIFICATION' : 'READY_FOR_PICKUP',
      qrCodeBase64,
      note: note || (isReturn
        ? 'Quét mã tại quầy tiếp nhận để hoàn tất trả sách trong 30 giây.'
        : 'Xuất trình mã QR tại quầy Pick & Go để nhận sách.'),
    };

    setIsSubmitting(false);
    setConfirmedOrder(order);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('uth-orders-changed'));
    }
    if (onConfirm) onConfirm(order);
    if (onShowToast) onShowToast(`Đã tạo ${isReturn ? 'phiếu hẹn trả' : 'đơn mượn'}: ${order.code}`);
  };

  /* ── Màn hình xác nhận thành công ── */
  if (confirmedOrder) {
    const handleCopyConfirmedCode = () => {
      navigator.clipboard?.writeText(confirmedOrder.code);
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
          <div>
            <h1 className="text-sm font-bold leading-tight">Đặt lịch thành công!</h1>
            <p className="text-[10px] text-teal-100/80">Thư viện UTH · Pick &amp; Go</p>
          </div>
        </header>

        <main className="flex-1 flex flex-col items-center justify-center p-5 space-y-5">
          {/* Badge thành công */}
          <div className="w-16 h-16 rounded-3xl bg-emerald-100 border-2 border-emerald-300 flex items-center justify-center shadow-lg">
            <CheckCircle2 className="w-9 h-9 text-emerald-600" />
          </div>

          <div className="text-center space-y-1">
            <h2 className="text-lg font-black text-slate-900">
              {isReturn ? 'Phiếu hẹn trả đã tạo!' : 'Đơn mượn đã được xác nhận!'}
            </h2>
            <p className="text-xs text-slate-500">
              {isReturn
                ? 'Mang theo mã QR khi đến trả sách tại quầy.'
                : 'Thủ thư sẽ gom sách trước giờ bạn đến. Xuất trình mã QR tại quầy.'}
            </p>
          </div>

          {/* Card thông tin đơn & Mã QR quét trực tiếp tại quầy */}
          <div className="w-full max-w-sm bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            {/* Header card */}
            <div className="bg-gradient-to-r from-[#00383b] to-[#00666b] text-white px-4 py-3 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                <QrCode className="w-5 h-5 text-teal-200 shrink-0" />
                <div>
                  <p className="text-[10px] text-teal-100">{isReturn ? 'Mã phiếu trả' : 'Mã đơn'}</p>
                  <p className="text-sm font-black font-mono">{confirmedOrder.code}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyConfirmedCode}
                className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                aria-label="Sao chép mã giao dịch"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Đã chép' : 'Sao chép'}</span>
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
                      confirmedOrder.qrCodeBase64.startsWith('data:')
                        ? confirmedOrder.qrCodeBase64
                        : `data:image/png;base64,${confirmedOrder.qrCodeBase64}`
                    }
                    alt={`Mã QR ${confirmedOrder.code}`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <svg className="w-full h-full text-slate-900" viewBox="0 0 100 100" fill="currentColor">
                    <rect x="5" y="5" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="6" rx="3" />
                    <rect x="12" y="12" width="14" height="14" />
                    <rect x="67" y="5" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="6" rx="3" />
                    <rect x="74" y="12" width="14" height="14" />
                    <rect x="5" y="67" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="6" rx="3" />
                    <rect x="12" y="74" width="14" height="14" />
                    <rect x="42" y="42" width="16" height="16" fill={isReturn ? '#1d4ed8' : '#00666B'} />
                    <rect x="38" y="12" width="8" height="8" />
                    <rect x="65" y="40" width="8" height="8" />
                    <rect x="40" y="68" width="8" height="8" />
                    <rect x="70" y="66" width="10" height="8" />
                  </svg>
                )}
              </div>
              <div className="flex items-center gap-2">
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
                      summary: `${isReturn ? 'Tra sach' : 'Nhan sach'} Thu vien UTH (${confirmedOrder.code})`,
                      description: `Ma: ${confirmedOrder.code} - ${confirmedOrder.books.length} tai lieu`,
                      location: confirmedOrder.campus,
                      isoDate: confirmedOrder.isoDate,
                    });
                    if (onShowToast) onShowToast(`Đã tải lịch hẹn ${confirmedOrder.code} (.ics)!`);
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
                  <p className="text-[11px] text-slate-400">{isReturn ? 'Điểm trả sách' : 'Điểm nhận sách'}</p>
                  <p className="font-bold text-slate-800 leading-snug">{confirmedOrder.campus}</p>
                </div>
              </div>
              {/* Thời gian */}
              <div className="flex items-start gap-2.5 pt-2.5 border-t border-slate-100">
                <Clock className="w-4 h-4 text-[#00666b] shrink-0 mt-0.5" />
                <div>
                  <p className="text-[11px] text-slate-400">Thời gian hẹn</p>
                  <p className="font-bold text-slate-800">{confirmedOrder.pickupDate}</p>
                </div>
              </div>
              {/* Danh sách sách */}
              <div className="flex items-start gap-2.5 pt-2.5 border-t border-slate-100">
                <BookOpen className="w-4 h-4 text-[#00666b] shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] text-slate-400">Tài liệu ({confirmedOrder.books.length})</p>
                  <ul className="mt-1 space-y-0.5">
                    {confirmedOrder.books.map((b, idx) => (
                      <li key={b.id || idx} className="font-semibold text-slate-800 truncate">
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
          <h1 className="text-sm font-bold leading-tight truncate">{pageTitle}</h1>
          <p className="text-[10px] text-teal-100/80">Thư viện UTH · Pick & Go</p>
        </div>
        {/* Badge BR05 */}
        {!isReturn && (
          <span className="shrink-0 text-[10px] font-bold text-amber-900 bg-amber-300 px-2 py-0.5 rounded-full">
            Giữ 48h (BR05)
          </span>
        )}
      </header>

      {/* Nội dung cuộn */}
      <main className="flex-1 p-4 pb-32 space-y-4 max-w-lg mx-auto w-full">

        {/* ── 1. Giỏ sách / sách trả ── */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="bg-gradient-to-r from-[#003b3e] to-[#00666b] text-white px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-teal-200 shrink-0" />
              <h2 className="text-xs font-bold">
                {isReturn ? 'Sách cần trả' : 'Tài liệu trong đơn'}
              </h2>
            </div>
            {/* Thanh slot BR01 */}
            {!isReturn && (
              <span className="text-[10px] font-mono font-bold text-amber-300">
                {bookCount} / 20 cuốn
              </span>
            )}
          </div>

          {bookCount === 0 ? (
            <div className="p-6 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-600">
                {isReturn ? 'Chưa chọn sách nào để trả.' : 'Giỏ sách đang trống.'}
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
            <ul className="divide-y divide-slate-100">
              {cartItems.map((book, idx) => (
                <li key={book.id || idx} className="flex items-center gap-3 px-4 py-3">
                  <div
                    className="w-10 h-12 rounded-lg flex items-center justify-center text-white text-[10px] font-black shrink-0 shadow-sm"
                    style={{ backgroundColor: book.coverTheme?.bg || '#0f4c81' }}
                  >
                    {(book.code || 'BK').split('-')[0]}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-800 leading-snug line-clamp-2">
                      {book.title}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                      {book.author} · <span className="font-mono">{book.code}</span>
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ── 2. Chọn cơ sở UTH ── */}
        <section className="space-y-2.5">
          <h2 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2 px-0.5">
            <MapPin className="w-4 h-4 text-[#00666b]" />
            {isReturn ? 'Chọn điểm trả sách' : 'Chọn điểm nhận sách'}
          </h2>

          <div className="space-y-2">
            {CAMPUSES.map((campus) => {
              const isSelected = selectedCampus === campus.id;
              const availInfo = campusAvailability.find((a) => a.id === campus.id);
              const isRecommended =
                !isReturn &&
                bookCount > 0 &&
                bestCampus.count > 0 &&
                campus.id === bestCampus.id;
              return (
                <button
                  key={campus.id}
                  type="button"
                  onClick={() => handleSelectCampus(campus.id)}
                  className={`w-full text-left p-3.5 rounded-2xl border flex items-center gap-3 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-teal-50 border-[#00666b] ring-2 ring-[#00666b]/15 shadow-sm'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {/* Badge cơ sở */}
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-xs text-white shrink-0 ${
                      isSelected ? campus.colorClass : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    {campus.code}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {campus.name}
                      </span>
                      <span className="text-[9px] font-bold px-1.5 py-0.5 bg-teal-50 text-teal-800 border border-teal-200/60 rounded shrink-0">
                        {campus.badge}
                      </span>
                      {!isReturn && bookCount > 0 && availInfo && (
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                            isRecommended
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : availInfo.missingCount === 0
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {isRecommended
                            ? `Khuyên dùng · Đủ ${availInfo.count}/${bookCount} cuốn`
                            : `Đủ ${availInfo.count}/${bookCount} cuốn`}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">{campus.address}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-[#00666b]" />
                      {campus.hours}
                    </p>
                  </div>

                  {/* Radio indicator */}
                  <div
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                      isSelected
                        ? 'border-[#00666b] bg-[#00666b]'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {isSelected && <div className="w-2 h-2 rounded-full bg-white" />}
                  </div>
                </button>
              );
            })}
          </div>

          {!isReturn && bookCount > 0 && selectedCampusAvail?.missingCount > 0 && (
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <span className="text-[11px] leading-snug">
                Cơ sở đang chọn thiếu {selectedCampusAvail.missingCount} cuốn trong giỏ.
              </span>
              {bestCampus.count > selectedCampusAvail.count && (
                <button
                  type="button"
                  onClick={() => handleSelectCampus(bestCampus.id)}
                  className="px-2.5 py-1 rounded-xl bg-amber-400 text-slate-950 font-bold text-[11px] shrink-0 cursor-pointer"
                >
                  Đổi sang {bestCampus.code} ({bestCampus.count}/{bookCount})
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
              Ngày hẹn {isReturn ? 'trả' : 'nhận'} sách
            </h2>
            {!isReturn ? (
              <span className="text-[10px] text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                Tối đa 48h (BR05)
              </span>
            ) : maxReturnDateInfo.vi ? (
              <span className="text-[10px] text-rose-700 font-bold bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                Tối đa {maxReturnDateInfo.vi} (BR06)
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
            <input
              id="checkout-schedule-date"
              type="date"
              value={effectivePickupDate}
              min={todayIso}
              max={
                isReturn
                  ? maxReturnDateInfo.iso && maxReturnDateInfo.iso >= todayIso
                    ? maxReturnDateInfo.iso
                    : undefined
                  : maxPickupIso
              }
              onChange={(e) => setPickupDate(e.target.value)}
              required
              className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#00666b] focus:ring-2 focus:ring-[#00666b]/20 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 font-semibold cursor-pointer transition-all"
            />
            {!isReturn ? (
              <p className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                <Info className="w-3 h-3 shrink-0" />
                Đặt lịch trong vòng 7 ngày tới; đơn giữ quầy 48h kể từ giờ hẹn (BR05).
              </p>
            ) : maxReturnDateInfo.vi ? (
              <p className="text-[11px] text-rose-600 font-medium flex items-center gap-1 mt-0.5">
                <Info className="w-3 h-3 shrink-0" />
                Theo quy định BR06, ngày hẹn trả sớm không được vượt quá hạn trả {maxReturnDateInfo.vi}.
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
                /* Khung Tối chỉ CS1 */
                const isDisabled = slot.id === 'evening' && selectedCampus !== 'CS1';
                return (
                  <button
                    key={slot.id}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => !isDisabled && setSelectedSlot(slot.id)}
                    className={`min-h-[64px] p-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                      isDisabled
                        ? 'bg-slate-100 border-slate-200 text-slate-300 cursor-not-allowed'
                        : isActive
                        ? 'bg-[#00666b] text-white border-[#00666b] shadow-sm'
                        : 'bg-slate-50 hover:bg-teal-50 hover:border-teal-300 text-slate-700 border-slate-200'
                    }`}
                  >
                    <span className="text-[11px] font-bold leading-tight">{slot.label}</span>
                    <span
                      className={`text-[10px] font-mono mt-0.5 ${
                        isActive ? 'text-teal-100' : isDisabled ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {slot.time}
                    </span>
                    {isDisabled && (
                      <span className="text-[9px] text-slate-400 mt-0.5">CS1 only</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* ── 4. Ghi chú (tuỳ chọn) ── */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
          <label className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
            <Info className="w-4 h-4 text-[#00666b]" />
            Ghi chú {isReturn ? 'tình trạng sách khi trả' : '(tuỳ chọn)'}
          </label>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              isReturn
                ? 'Ví dụ: Sách nguyên vẹn, còn đủ phụ lục và bìa bọc...'
                : 'Ví dụ: Sinh viên có thể đến muộn 15 phút, xin thủ thư chờ...'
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
                  •{' '}
                  <strong>Bàn giao nhanh:</strong> Thủ thư gom sẵn tài liệu vào khay chờ trước giờ bạn tới.
                </li>
                <li>
                  • <strong>Thời hạn mượn (BR02):</strong> 45 ngày kể từ khi nhận tại quầy.
                </li>
                <li>
                  • <strong>Bảo lưu đơn (BR05):</strong> Hủy tự động & phục hồi kho sau 48h không đến lấy.
                </li>
                <li>
                  • <strong>Gia hạn (BR03):</strong> Tối đa 2 lần (+7 ngày/lần) trực tuyến trên hệ thống.
                </li>
              </>
            ) : (
              <>
                <li>
                  • <strong>Trả nhanh:</strong> Quét mã QR tại quầy, thủ thư xác nhận trong dưới 30 giây.
                </li>
                <li>
                  • <strong>Phí trễ hạn (BR04):</strong> 5.000 VNĐ / ngày / cuốn, tính tự động trên hệ thống.
                </li>
                <li>
                  • <strong>Phong toả (BR06):</strong> Tài khoản bị khoá nếu còn phí chưa thanh toán.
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
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed bottom-32 right-4 z-30 w-10 h-10 rounded-full bg-[#00666b]/95 hover:bg-[#005155] text-white shadow-lg border border-white/30 flex items-center justify-center active:scale-95 transition-all cursor-pointer"
          aria-label="Lên đầu trang"
          title="Lên đầu trang"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}

      {/* ── Sticky Bottom CTA ── */}
      <div
        className="fixed bottom-0 inset-x-0 z-20 bg-white border-t border-slate-200 shadow-[0_-6px_24px_rgba(0,0,0,0.08)] px-4 py-3 max-w-lg mx-auto"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.75rem)' }}
      >
        {/* Tóm tắt nhanh */}
        {bookCount > 0 && (
          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2.5 px-0.5">
            <span>
              <strong className="text-slate-800">{campusObj.code}</strong> · {formatDate(effectivePickupDate)} · {slotObj.time}
            </span>
            <span>
              <strong className="text-[#00666b]">{bookCount}</strong> tài liệu
            </span>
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
              ? 'bg-gradient-to-r from-amber-400 via-amber-300 to-amber-400 hover:from-amber-300 hover:to-amber-200 text-slate-950 ring-2 ring-amber-400/30'
              : 'bg-slate-200 text-slate-400 cursor-not-allowed'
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
            {isReturn ? 'Chưa chọn sách nào để đặt lịch trả.' : 'Giỏ sách đang trống – quay lại chọn sách.'}
          </p>
        )}
      </div>
    </div>
  );
}
