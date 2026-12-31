import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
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
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { borrowApi } from '../services/borrowApi';
import {
  getStoredStudentProfile,
  mapReturnedHistoryItemsFromOrders,
} from '../utils/studentSession';
import { getCampusInfo, normalizeCampusCode } from '../utils/campusStock';
import DataLoadError from '../components/common/DataLoadError';
import LoanCardSkeleton from '../components/responsive/LoanCardSkeleton';
import { useRealtimeSync } from '../services/realtimeSync';

function resolveReceiptFileBaseName(receipt) {
  const rawReceiptCode = String(receipt?.receiptCode || '').trim();
  const hasValidReceiptCode =
    rawReceiptCode !== '' && rawReceiptCode !== '—' && rawReceiptCode !== '-';
  const rawOrderCode = String(receipt?.orderCode || '').trim();
  const base = hasValidReceiptCode
    ? rawReceiptCode
    : rawOrderCode && rawOrderCode !== '—'
      ? rawOrderCode
      : 'bien-lai-uth';
  const sanitized = base
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return sanitized || 'bien-lai-uth';
}

function escapeHtmlText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeBase64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function buildSingleImagePdfBytes(
  jpegBytes,
  imgWidthPx,
  imgHeightPx,
  pageWidthPt = 595,
  pageHeightPt = 842
) {
  const encoder = new TextEncoder();
  const chunks = [];
  let byteLength = 0;
  const offsets = [0];

  const pushStr = (str) => {
    const encoded = encoder.encode(str);
    chunks.push(encoded);
    byteLength += encoded.length;
  };
  const pushBytes = (bytes) => {
    chunks.push(bytes);
    byteLength += bytes.length;
  };

  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  offsets[1] = byteLength;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets[2] = byteLength;
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets[3] = byteLength;
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  offsets[4] = byteLength;
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidthPx} /Height ${imgHeightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  const contentStream = `q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n/Im0 Do\nQ\n`;
  const contentStreamBytes = encoder.encode(contentStream);
  offsets[5] = byteLength;
  pushStr(`5 0 obj\n<< /Length ${contentStreamBytes.length} >>\nstream\n`);
  pushBytes(contentStreamBytes);
  pushStr('endstream\nendobj\n');

  const xrefOffset = byteLength;
  pushStr('xref\n0 6\n0000000000 65535 f \n');
  for (let i = 1; i <= 5; i += 1) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const output = new Uint8Array(byteLength);
  let cursor = 0;
  for (const chunk of chunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  return output;
}

function clipSingleCanvasLine(ctx, text, maxWidth) {
  const str = String(text || '').trim();
  if (!str) return '—';
  if (ctx.measureText(str).width <= maxWidth) return str;
  let clipped = str;
  while (clipped.length > 1 && ctx.measureText(`${clipped}...`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}...`;
}

function wrapCanvasLines(ctx, text, maxWidth, maxLines = 3) {
  const safeMaxLines = Math.max(1, Number(maxLines) || 1);
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['—'];
  if (safeMaxLines === 1) {
    return [clipSingleCanvasLine(ctx, words.join(' '), maxWidth)];
  }
  const lines = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(clipSingleCanvasLine(ctx, current, maxWidth));
      current = words[i];
      if (lines.length === safeMaxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        lines.push(clipSingleCanvasLine(ctx, rest, maxWidth));
        return lines;
      }
    }
  }
  lines.push(clipSingleCanvasLine(ctx, current, maxWidth));
  return lines;
}

const RECEIPT_SANS_FONT =
  'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const RECEIPT_MONO_FONT =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

function triggerReceiptFileDownload(blob, fileName) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const supportsDownloadAttr = typeof link.download !== 'undefined';
  link.href = url;
  link.rel = 'noopener';
  if (supportsDownloadAttr) {
    link.download = fileName;
  } else {
    link.target = '_blank';
  }
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60000);
}

function buildReceiptHtmlFallback(receipt, studentProfile) {
  const fineAmount = Number(receipt.fineAmount) || 0;
  const returnDateText = `${receipt.actualReturnDate || '—'}${
    receipt.actualReturnTime ? ` · ${receipt.actualReturnTime}` : ''
  }`;
  const fineNote =
    receipt.status === 'CANCELLED'
      ? 'Đơn đặt đã được hủy trước khi nhận sách — Không phát sinh phí phạt.'
      : receipt.overdueDays > 0
        ? `Công thức: ${receipt.overdueDays} ngày × 5.000 VNĐ/ngày (${receipt.paymentMethod || 'Đã thanh toán'}).`
        : 'Hoàn trả đúng hạn — Không phát sinh phí phạt (0 × 5.000 VNĐ).';
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<title>Biên lai Thư viện UTH - ${escapeHtmlText(receipt.receiptCode || receipt.orderCode)}</title>
<style>
  body { font-family: Arial, sans-serif; background: #f4f8f7; color: #0f172a; padding: 24px; }
  .card { max-width: 620px; margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 16px; overflow: hidden; }
  .head { background: linear-gradient(90deg, #00383b, #00666b); color: #fff; padding: 20px 24px; }
  .body { padding: 20px 24px; font-size: 13px; line-height: 1.6; }
  .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-bottom: 12px; }
  .row { display: flex; justify-content: space-between; gap: 12px; margin: 4px 0; }
  .fine { background: ${fineAmount > 0 ? '#fffbeb' : '#ecfdf5'}; border-color: ${fineAmount > 0 ? '#fde68a' : '#a7f3d0'}; }
</style>
</head>
<body>
  <div class="card">
    <div class="head">
      <div style="font-size:11px;opacity:.85;">BIÊN LAI THƯ VIỆN UTH · ${escapeHtmlText(receipt.receiptCode || '—')}</div>
      <h1 style="margin:4px 0 0;font-size:18px;">${escapeHtmlText(receipt.orderCode)}</h1>
    </div>
    <div class="body">
      <div class="box">
        <div class="row"><span>Sinh viên thực hiện:</span><strong>${escapeHtmlText(studentProfile.fullName)}</strong></div>
        <div class="row"><span>MSSV:</span><strong>${escapeHtmlText(studentProfile.studentId)}</strong></div>
      </div>
      <div class="box">
        <div><strong>${escapeHtmlText(receipt.title)}</strong></div>
        <div style="color:#475569;">${escapeHtmlText(receipt.code)} · ${escapeHtmlText(receipt.author || '—')}</div>
        <div class="row" style="margin-top:8px;"><span>Ngày mượn: <strong>${escapeHtmlText(receipt.borrowDate)}</strong></span><span>Hạn trả: <strong>${escapeHtmlText(receipt.dueDate)}</strong></span><span>Thực tế trả: <strong>${escapeHtmlText(returnDateText)}</strong></span></div>
      </div>
      <div class="box">
        <div class="row"><span>Điểm tiếp nhận:</span><strong>${escapeHtmlText(receipt.campus)}</strong></div>
        <div class="row"><span>Tình trạng sách:</span><strong>${escapeHtmlText(receipt.bookCondition || 'Đã đối soát')}</strong></div>
        <div class="row"><span>Thủ thư xác nhận:</span><strong>${escapeHtmlText(receipt.librarian || 'Thủ thư trực quầy')}</strong></div>
      </div>
      <div class="box fine">
        <div class="row"><strong>Đối soát phí phạt:</strong><strong>${fineAmount.toLocaleString('vi-VN')} VNĐ</strong></div>
        <div>${escapeHtmlText(fineNote)}</div>
      </div>
      <p style="font-size:11px;color:#64748b;margin:8px 0 0;">Chứng từ điện tử hợp lệ tại hệ thống Thư viện UTH.</p>
    </div>
  </div>
</body>
</html>`;
}

/**
 * LoanHistoryPage - Trang Lịch sử mượn trả & Đối soát tiền phạt cho Mobile/Tablet (TV2)
 * Đồng bộ quy tắc nghiệp vụ UTH (BR02 45 ngày, BR04 phạt 5.000đ/ngày) và bảng màu #00666b.
 */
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
  const [history, setHistory] = useState([]);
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
          const mapped = mapReturnedHistoryItemsFromOrders(data, finesData);
          setHistory(mapped);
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
            setHistory([]);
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

  useRealtimeSync(
    () => {
      fetchHistorySnapshot()
        .then(([data, finesData]) => {
          setDataLoadError(false);
          setHistory(mapReturnedHistoryItemsFromOrders(data, finesData));
          if (Array.isArray(finesData)) {
            const totalUnpaid = finesData
              .filter((f) => f?.status === 'UNPAID')
              .reduce((sum, f) => sum + (Number(f.totalAmount ?? f.amount ?? 0) || 0), 0);
            setUnpaidFineTotal(totalUnpaid);
          }
        })
        .catch(() => {});
    },
    { intervalMs: 15000 }
  );

  const handleRefreshHistory = () => {
    setIsLoading(true);
    fetchHistorySnapshot()
      .then(([data, finesData]) => {
        setDataLoadError(false);
        const mapped = mapReturnedHistoryItemsFromOrders(data);
        setHistory(mapped);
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
        setHistory([]);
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

  const handleDownloadReceiptPdf = (receipt) => {
    if (!receipt) return;
    const fileBaseName = resolveReceiptFileBaseName(receipt);
    const fineAmount = Number(receipt.fineAmount) || 0;
    const returnDateDisplay = `${receipt.actualReturnDate || '—'}${
      receipt.actualReturnTime ? ` · ${receipt.actualReturnTime}` : ''
    }`;
    const fineNote =
      receipt.status === 'CANCELLED'
        ? 'Đơn đặt đã được hủy trước khi nhận sách — Không phát sinh phí phạt.'
        : receipt.overdueDays > 0
          ? `Công thức: ${receipt.overdueDays} ngày × 5.000 VNĐ/ngày (${receipt.paymentMethod || 'Đã thanh toán'}).`
          : 'Hoàn trả đúng hạn — Không phát sinh phí phạt (0 × 5.000 VNĐ).';

    try {
      const pageWidthPt = 595;
      const pageHeightPt = 842;
      const scale = 2;
      const canvas =
        typeof document !== 'undefined' ? document.createElement('canvas') : null;
      const ctx = canvas?.getContext ? canvas.getContext('2d') : null;

      if (canvas && ctx) {
        canvas.width = pageWidthPt * scale;
        canvas.height = pageHeightPt * scale;
        ctx.scale(scale, scale);

        // Nền trắng trang A4
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pageWidthPt, pageHeightPt);

        // Header thương hiệu UTH
        const headerGrad = ctx.createLinearGradient(0, 0, pageWidthPt, 0);
        headerGrad.addColorStop(0, '#00383b');
        headerGrad.addColorStop(1, '#00666b');
        ctx.fillStyle = headerGrad;
        ctx.fillRect(36, 36, pageWidthPt - 72, 102);

        ctx.fillStyle = '#99f6e4';
        ctx.font = `bold 11px ${RECEIPT_SANS_FONT}`;
        ctx.fillText(
          `BIÊN LAI THƯ VIỆN UTH · ${receipt.receiptCode || '—'}`,
          56,
          68
        );

        ctx.fillStyle = '#ffffff';
        ctx.font = `bold 20px ${RECEIPT_SANS_FONT}`;
        ctx.fillText(String(receipt.orderCode || fileBaseName), 56, 98);

        ctx.fillStyle = '#ccfbf1';
        ctx.font = `12px ${RECEIPT_SANS_FONT}`;
        ctx.fillText(
          'Trường Đại học Giao thông Vận tải TP.HCM · Chứng từ mượn trả điện tử',
          56,
          122
        );

        let y = 160;
        const left = 36;
        const contentWidth = pageWidthPt - 72;

        // Khối 1: Sinh viên thực hiện
        ctx.fillStyle = '#f4f8f7';
        ctx.strokeStyle = '#99f6e4';
        ctx.lineWidth = 1;
        ctx.fillRect(left, y, contentWidth, 64);
        ctx.strokeRect(left, y, contentWidth, 64);

        ctx.fillStyle = '#00666b';
        ctx.font = `bold 13px ${RECEIPT_MONO_FONT}`;
        const mssvText = `MSSV: ${studentProfile.studentId || '—'}`;
        const mssvWidth = ctx.measureText(mssvText).width;
        ctx.fillText(mssvText, left + contentWidth - 16 - mssvWidth, y + 38);

        ctx.fillStyle = '#64748b';
        ctx.font = `11px ${RECEIPT_SANS_FONT}`;
        ctx.fillText('Sinh viên thực hiện', left + 16, y + 24);
        ctx.fillStyle = '#0f172a';
        ctx.font = `bold 14px ${RECEIPT_SANS_FONT}`;
        const maxStudentNameWidth = Math.max(120, contentWidth - 48 - mssvWidth);
        const safeStudentName = clipSingleCanvasLine(
          ctx,
          String(studentProfile.fullName || 'Sinh viên UTH'),
          maxStudentNameWidth
        );
        ctx.fillText(safeStudentName, left + 16, y + 46);

        y += 82;

        // Khối 2: Tài liệu mượn trả
        ctx.font = `bold 14px ${RECEIPT_SANS_FONT}`;
        const titleLines = wrapCanvasLines(ctx, receipt.title || 'Giáo trình UTH', contentWidth - 32, 3);
        const docBoxHeight = 120 + (titleLines.length - 1) * 18;
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#e2e8f0';
        ctx.fillRect(left, y, contentWidth, docBoxHeight);
        ctx.strokeRect(left, y, contentWidth, docBoxHeight);

        ctx.fillStyle = '#64748b';
        ctx.font = `11px ${RECEIPT_SANS_FONT}`;
        ctx.fillText('Tài liệu mượn trả', left + 16, y + 22);

        ctx.fillStyle = '#0f172a';
        ctx.font = `bold 14px ${RECEIPT_SANS_FONT}`;
        titleLines.forEach((line, idx) => {
          ctx.fillText(line, left + 16, y + 42 + idx * 18);
        });

        const metaY = y + 42 + titleLines.length * 18;
        ctx.fillStyle = '#475569';
        ctx.font = `12px ${RECEIPT_SANS_FONT}`;
        const safeMetaLine = clipSingleCanvasLine(
          ctx,
          `${receipt.code || '—'} · ${receipt.author || '—'}`,
          contentWidth - 32
        );
        ctx.fillText(safeMetaLine, left + 16, metaY);

        const datesY = metaY + 26;
        const colW = (contentWidth - 32) / 3;
        const dateCols = [
          { label: 'Ngày mượn', value: receipt.borrowDate || '—' },
          { label: 'Hạn trả', value: receipt.dueDate || '—' },
          { label: 'Thực tế trả', value: returnDateDisplay },
        ];
        dateCols.forEach((col, idx) => {
          const x = left + 16 + idx * colW;
          ctx.fillStyle = '#64748b';
          ctx.font = `10px ${RECEIPT_SANS_FONT}`;
          ctx.fillText(col.label, x, datesY);
          ctx.fillStyle = '#0f172a';
          ctx.font = `bold 12px ${RECEIPT_SANS_FONT}`;
          ctx.fillText(String(col.value), x, datesY + 18);
        });

        y += docBoxHeight + 18;

        // Khối 3: Điểm tiếp nhận & thủ thư
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#e2e8f0';
        ctx.fillRect(left, y, contentWidth, 98);
        ctx.strokeRect(left, y, contentWidth, 98);

        const infoRows = [
          ['Điểm tiếp nhận:', receipt.campus || getCampusInfo(receipt.campusCode).name],
          ['Tình trạng sách:', receipt.bookCondition || 'Đã đối soát'],
          ['Thủ thư xác nhận:', receipt.librarian || 'Thủ thư trực quầy'],
        ];
        infoRows.forEach(([label, val], idx) => {
          const rowY = y + 28 + idx * 26;
          ctx.fillStyle = '#64748b';
          ctx.font = `12px ${RECEIPT_SANS_FONT}`;
          ctx.fillText(label, left + 16, rowY);
          ctx.fillStyle = '#0f172a';
          ctx.font = `bold 12px ${RECEIPT_SANS_FONT}`;
          const valLines = wrapCanvasLines(ctx, String(val || '—'), contentWidth - 165, 1);
          const valText = valLines[0];
          const valWidth = ctx.measureText(valText).width;
          ctx.fillText(valText, left + contentWidth - 16 - valWidth, rowY);
        });

        y += 116;

        // Khối 4: Đối soát phí phạt
        ctx.font = `12px ${RECEIPT_SANS_FONT}`;
        const fineNoteLines = wrapCanvasLines(ctx, fineNote, contentWidth - 32, 3);
        const fineBoxHeight = 68 + (fineNoteLines.length - 1) * 16;
        ctx.fillStyle = fineAmount > 0 ? '#fffbeb' : '#ecfdf5';
        ctx.strokeStyle = fineAmount > 0 ? '#fcd34d' : '#6ee7b7';
        ctx.fillRect(left, y, contentWidth, fineBoxHeight);
        ctx.strokeRect(left, y, contentWidth, fineBoxHeight);

        ctx.fillStyle = fineAmount > 0 ? '#78350f' : '#065f46';
        ctx.font = `bold 13px ${RECEIPT_SANS_FONT}`;
        ctx.fillText('Đối soát phí phạt:', left + 16, y + 26);

        const fineValText = `${fineAmount.toLocaleString('vi-VN')} VNĐ`;
        const fineValWidth = ctx.measureText(fineValText).width;
        ctx.fillText(fineValText, left + contentWidth - 16 - fineValWidth, y + 26);

        ctx.font = `12px ${RECEIPT_SANS_FONT}`;
        fineNoteLines.forEach((line, idx) => {
          ctx.fillText(line, left + 16, y + 48 + idx * 16);
        });

        y += fineBoxHeight + 24;

        // Chân trang xác thực
        ctx.fillStyle = '#475569';
        ctx.font = `11px ${RECEIPT_SANS_FONT}`;
        ctx.fillText(
          'Chứng từ điện tử hợp lệ tại hệ thống Thư viện UTH.',
          left + 4,
          y
        );
        ctx.fillStyle = '#94a3b8';
        ctx.font = `10px ${RECEIPT_SANS_FONT}`;
        ctx.fillText(
          `Xuất tệp lúc: ${new Date().toLocaleString('vi-VN')}`,
          left + 4,
          y + 18
        );

        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        const jpegPrefix = 'data:image/jpeg;base64,';
        if (typeof dataUrl === 'string' && dataUrl.startsWith(jpegPrefix)) {
          const jpegBytes = decodeBase64ToUint8Array(dataUrl.slice(jpegPrefix.length));
          const pdfBytes = buildSingleImagePdfBytes(
            jpegBytes,
            canvas.width,
            canvas.height,
            pageWidthPt,
            pageHeightPt
          );
          const pdfBlob = new Blob([pdfBytes], { type: 'application/pdf' });
          const pdfFileName = `${fileBaseName}.pdf`;
          triggerReceiptFileDownload(pdfBlob, pdfFileName);
          onShowToast?.(`Đã tải biên lai ${pdfFileName}!`);
          return;
        }
      }
    } catch {
      // Fallback sang file HTML nếu thiết bị không hỗ trợ Canvas 2D
    }

    const htmlContent = buildReceiptHtmlFallback(receipt, studentProfile);
    const htmlBlob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    const htmlFileName = `${fileBaseName}.html`;
    triggerReceiptFileDownload(htmlBlob, htmlFileName);
    onShowToast?.(`Đã tải biên lai ${htmlFileName}!`);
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
              Tra cứu toàn bộ lịch sử các lượt mượn đã hoàn tất, phiếu hủy đơn và minh bạch công thức phạt 5.000đ/ngày/cuốn theo quy định thư viện.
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
            {unpaidFineTotal > 0 ? 'Cần nộp phạt' : 'Đủ điều kiện mượn'}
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
                Quyền đặt mượn mới đang tạm khóa. Biên lai phạt đã chốt vui lòng thanh toán trực tiếp tại quầy Thủ thư; nếu còn sách quá hạn đang giữ, bạn có thể mở mục Phiếu mượn để quét VietQR đóng phạt trực tuyến.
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
                    ? 'bg-teal-50 text-[#00666b] border border-[#00666b]/40 shadow-sm'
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
                  <div className="flex flex-col items-end gap-0.5 shrink-0">
                    {item.fineAmount > 0 ? (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                          item.finePaid === false
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        <BadgeIcon className="w-3 h-3" />
                        <span>
                          {item.finePaid === false ? 'Chưa đóng phạt' : 'Đã đóng phạt'}
                        </span>
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${badge.badgeClass}`}
                      >
                        <BadgeIcon className="w-3 h-3" />
                        <span>{badge.label}</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                    {item.title}
                  </h3>
                  <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5 min-w-0">
                    {item.code && (
                      <>
                        <span className="font-mono font-semibold text-slate-600 truncate">
                          {item.code}
                        </span>
                        <span className="text-slate-300 shrink-0" aria-hidden="true">
                          •
                        </span>
                      </>
                    )}
                    <span className="inline-flex items-center gap-1 shrink-0 text-slate-600">
                      <MapPin className="w-3 h-3 text-[#00666b] shrink-0" />
                      <span>{getCampusInfo(item.campusCode || item.campus).name}</span>
                    </span>
                  </div>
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
                        ? `Tổng phạt${item.damageFee > 0 ? ` (gồm hư hại ${(Number(item.damageFee) || 0).toLocaleString('vi-VN')} đ)` : ''}`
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
                      <span>Xem chi tiết</span>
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

      {/* Modal Biên lai điện tử & Đối soát phạt BR04 (Portal tránh space-y-6 đẩy lệch) */}
      {selectedReceipt && (() => {
        const receiptModalNode = (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-receipt-title"
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4 select-none font-sans"
        >
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => setSelectedReceipt(null)}
          />
          <div className="relative z-10 w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="bg-gradient-to-r from-[#00383b] to-[#00666b] text-white px-5 py-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] font-mono text-teal-200 block">
                  {selectedReceipt.fineAmount > 0
                    ? `BIÊN LAI THƯ VIỆN UTH · ${selectedReceipt.receiptCode || '—'}`
                    : 'CHI TIẾT MƯỢN TRẢ THƯ VIỆN UTH'}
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
              {selectedReceipt.fineAmount > 0 &&
                Array.isArray(selectedReceipt.fineReceipts) &&
                selectedReceipt.fineReceipts.length > 0 && (
                  <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200/80 space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#00666b] block">
                      {selectedReceipt.fineReceipts.length > 1
                        ? `Các mã biên lai liên quan (${selectedReceipt.fineReceipts.length})`
                        : 'Mã biên lai'}
                    </span>
                    {selectedReceipt.fineReceipts.map((r, rIdx) => (
                      <div
                        key={r.fineId || r.receiptCode || rIdx}
                        className="flex items-start justify-between gap-2 text-[11px] bg-white rounded-lg px-2.5 py-1.5 border border-teal-100"
                      >
                        <div className="min-w-0">
                          <strong className="font-mono text-slate-900 block truncate">
                            {r.receiptCode}
                          </strong>
                          <span className="text-[10px] text-slate-500">
                            {r.lateFee > 0 && r.damageFee > 0
                              ? 'Phí trễ hạn & hư hại'
                              : r.damageFee > 0
                              ? 'Phí hư hại tài liệu'
                              : `Phí trễ hạn${r.overdueDays > 0 ? ` (${r.overdueDays} ngày)` : ''}`}
                            {r.paymentMethodLabel ? ` · ${r.paymentMethodLabel}` : ''}
                          </span>
                        </div>
                        <strong className="text-rose-600 font-mono shrink-0">
                          {(Number(r.totalAmount) || 0).toLocaleString('vi-VN')} đ
                        </strong>
                      </div>
                    ))}
                  </div>
                )}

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
                  <span className="font-semibold text-slate-800 text-right">
                    {selectedReceipt.campusName || getCampusInfo(selectedReceipt.campusCode || selectedReceipt.campus).name}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Tình trạng sách:</span>
                  <span className="font-medium text-slate-700 text-right">{selectedReceipt.bookCondition || 'Đã đối soát'}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Thủ thư tiếp nhận:</span>
                  <span className="font-semibold text-slate-800 text-right">
                    {selectedReceipt.librarian ||
                      `Thủ thư ${selectedReceipt.campusName || getCampusInfo(selectedReceipt.campusCode || selectedReceipt.campus).name}`}
                  </span>
                </div>
              </div>

              <div
                className={`p-3 rounded-xl border space-y-1.5 ${
                  selectedReceipt.fineAmount > 0
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span>Số ngày trễ hạn:</span>
                  <span className="font-mono font-semibold">
                    {selectedReceipt.overdueDays || 0} ngày
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span>Phí trễ hạn:</span>
                  <span className="font-mono font-semibold">
                    {(Number(selectedReceipt.lateFee) || 0).toLocaleString('vi-VN')} VNĐ
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span>Phí hư hại tài liệu:</span>
                  <span className="font-mono font-semibold">
                    {(Number(selectedReceipt.damageFee) || 0).toLocaleString('vi-VN')} VNĐ
                  </span>
                </div>
                <div className="flex items-center justify-between font-bold pt-1.5 border-t border-current/15">
                  <span>Tổng phí phạt đối soát:</span>
                  <span className="font-mono">
                    {(Number(selectedReceipt.fineAmount) || 0).toLocaleString('vi-VN')} VNĐ
                  </span>
                </div>
                <p className="text-[11px] opacity-90">
                  {selectedReceipt.status === 'CANCELLED'
                    ? 'Đơn đặt đã được hủy trước khi nhận sách — Không phát sinh phí phạt.'
                    : selectedReceipt.fineAmount > 0
                    ? `${selectedReceipt.overdueDays > 0 ? `Công thức trễ hạn: ${selectedReceipt.overdueDays} ngày × 5.000 VNĐ/ngày. ` : ''}Thanh toán: ${selectedReceipt.paymentMethod || 'Tiền mặt tại quầy'}.`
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
                className="flex-1 py-2.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Đóng
              </button>
              {selectedReceipt.fineAmount > 0 && (
                <button
                  type="button"
                  onClick={() => handleDownloadReceiptPdf(selectedReceipt)}
                  className="flex-1 py-2.5 rounded-xl bg-[#00666b] hover:bg-[#005458] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>In biên lai</span>
                </button>
              )}
            </div>
          </div>
        </div>
        );

        return typeof document !== 'undefined'
          ? createPortal(receiptModalNode, document.body)
          : receiptModalNode;
      })()}
    </div>
  );
}

