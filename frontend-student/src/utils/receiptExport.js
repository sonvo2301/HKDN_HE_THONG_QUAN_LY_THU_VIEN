import { getCampusInfo } from './campusStock';

const RECEIPT_SANS_FONT =
  'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const RECEIPT_MONO_FONT =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export function resolveReceiptFileBaseName(receipt) {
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

export function escapeHtmlText(value) {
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

export function triggerReceiptFileDownload(blob, fileName) {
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

export function buildReceiptHtmlFallback(receipt, studentProfile) {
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
 * Xuất biên lai mượn trả dưới dạng PDF (Canvas -> JPEG -> PDF 1.4),
 * tự động fallback sang HTML nếu thiết bị không hỗ trợ Canvas 2D.
 * Trả về tên tệp đã tải để caller hiển thị toast.
 */
export function downloadReceiptPdfFile(receipt, studentProfile) {
  if (!receipt) return null;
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
        return pdfFileName;
      }
    }
  } catch {
    // Fallback sang file HTML nếu thiết bị không hỗ trợ Canvas 2D
  }

  const htmlContent = buildReceiptHtmlFallback(receipt, studentProfile);
  const htmlBlob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
  const htmlFileName = `${fileBaseName}.html`;
  triggerReceiptFileDownload(htmlBlob, htmlFileName);
  return htmlFileName;
}
