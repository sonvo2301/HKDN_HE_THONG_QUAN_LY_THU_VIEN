/**
 * Tiện ích chuẩn hóa thông tin 3 cơ sở UTH và kiểm tra tồn kho sách theo từng cơ sở.
 * Dùng chung cho Giỏ mượn sách, Trang đặt lịch và Quy trình bắt buộc trả sách đúng cơ sở.
 */

export const UTH_CAMPUSES = [
  {
    id: 'CS1',
    code: 'CS1',
    shortName: 'Bình Thạnh',
    name: 'Cơ sở 1',
    displayName: 'Cơ sở 1 · Bình Thạnh',
    fullName: 'Cơ sở 1 - Số 2 Võ Oanh, P.25, Q. Bình Thạnh',
    address: 'Số 2 Võ Oanh, P.25, Q. Bình Thạnh, TP.HCM',
    counter: 'Quầy tiếp nhận Pick & Go · Tầng trệt Tòa H1',
    hours: '07:30 – 20:30',
    scheduleHours: '07:30 – 20:30 (Thứ 2 – Thứ 7)',
    badge: 'Quầy trung tâm',
    colorClass: 'bg-teal-600',
    allowsEvening: true,
  },
  {
    id: 'CS2',
    code: 'CS2',
    shortName: 'TP. Thủ Đức',
    name: 'Cơ sở 2',
    displayName: 'Cơ sở 2 · TP. Thủ Đức',
    fullName: 'Cơ sở 2 - Số 10 Đường 12, P. An Khánh, TP. Thủ Đức',
    address: 'Số 10 Đường 12, P. An Khánh, TP. Thủ Đức, TP.HCM',
    counter: 'Quầy Giáo trình & Tài liệu Kỹ thuật · Tòa D',
    hours: '07:30 – 17:00',
    scheduleHours: '07:30 – 17:00 (Thứ 2 – Thứ 6)',
    badge: 'Khuôn viên xanh',
    colorClass: 'bg-blue-600',
    allowsEvening: false,
  },
  {
    id: 'CS3',
    code: 'CS3',
    shortName: 'Quận 12',
    name: 'Cơ sở 3',
    displayName: 'Cơ sở 3 · Quận 12',
    fullName: 'Cơ sở 3 - Số 70 Tô Ký, P. Trung Mỹ Tây, Quận 12',
    address: 'Số 70 Tô Ký, P. Trung Mỹ Tây, Quận 12, TP.HCM',
    counter: 'Phòng đọc số & Bàn giao tài liệu · Tòa đa năng',
    hours: '07:30 – 17:00',
    scheduleHours: '07:30 – 17:00 (Thứ 2 – Thứ 7)',
    badge: 'Phòng đọc số',
    colorClass: 'bg-purple-600',
    allowsEvening: false,
  },
];

export function normalizeCampusCode(input) {
  if (!input) return null;
  const raw = String(input).trim().toUpperCase();
  if (raw === 'CS1' || raw === '1') return 'CS1';
  if (raw === 'CS2' || raw === '2') return 'CS2';
  if (raw === 'CS3' || raw === '3') return 'CS3';

  const ascii = String(input)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

  if (ascii.includes('cs1') || ascii.includes('co so 1') || ascii.includes('vo oanh') || ascii.includes('binh thanh')) {
    return 'CS1';
  }
  if (
    ascii.includes('cs2') ||
    ascii.includes('co so 2') ||
    ascii.includes('thu duc') ||
    ascii.includes('an khanh') ||
    ascii.includes('truong van hai') ||
    ascii.includes('duong 12') ||
    ascii.includes('duong so 12')
  ) {
    return 'CS2';
  }
  if (ascii.includes('cs3') || ascii.includes('co so 3') || ascii.includes('to ky') || ascii.includes('quan 12')) {
    return 'CS3';
  }
  return null;
}

export function getCampusInfo(codeOrText) {
  const code = normalizeCampusCode(codeOrText) || 'CS1';
  return UTH_CAMPUSES.find((c) => c.code === code) || UTH_CAMPUSES[0];
}

export function getBookCampusQty(book, campusCode, liveStockMap = null) {
  const code = normalizeCampusCode(campusCode) || 'CS1';
  const liveRecord = liveStockMap && book?.id !== undefined ? liveStockMap[String(book.id)] : null;
  const fieldMap = { CS1: 'cs1Quantity', CS2: 'cs2Quantity', CS3: 'cs3Quantity' };
  const field = fieldMap[code];

  if (liveRecord && liveRecord[field] !== undefined && liveRecord[field] !== null) {
    return Math.max(0, Number(liveRecord[field]) || 0);
  }

  const hasExplicitCampusFields =
    (book?.cs1Quantity !== undefined && book?.cs1Quantity !== null) ||
    (book?.cs2Quantity !== undefined && book?.cs2Quantity !== null) ||
    (book?.cs3Quantity !== undefined && book?.cs3Quantity !== null);

  if (hasExplicitCampusFields) {
    return Math.max(0, Number(book?.[field]) || 0);
  }

  if (book?.campusStock && book.campusStock[code] !== undefined && book.campusStock[code] !== null) {
    return Math.max(0, Number(book.campusStock[code]) || 0);
  }

  const avail = Math.max(0, Number(book?.availableQuantity ?? 0));
  const base = Math.floor(avail / 3);
  const rem = avail % 3;
  if (code === 'CS1') return base + (rem >= 1 ? 1 : 0);
  if (code === 'CS2') return base + (rem >= 2 ? 1 : 0);
  return base;
}

export function getAvailableCampusesForBook(book, liveStockMap = null) {
  return UTH_CAMPUSES.map((c) => ({
    code: c.code,
    name: c.name,
    shortName: c.shortName,
    qty: getBookCampusQty(book, c.code, liveStockMap),
  })).filter((c) => c.qty > 0);
}

export function evaluateCartForCampus(cartItems = [], campusCode, liveStockMap = null) {
  const code = normalizeCampusCode(campusCode) || 'CS1';
  const availableBooks = [];
  const unavailableBooks = [];
  const availableIdSet = new Set();
  const unavailableIdSet = new Set();

  cartItems.forEach((book) => {
    if (!book) return;
    const qty = getBookCampusQty(book, code, liveStockMap);
    const idKey = String(book.id ?? book.bookId);
    if (qty > 0) {
      availableBooks.push({ ...book, _campusQty: qty });
      availableIdSet.add(idKey);
    } else {
      unavailableBooks.push({
        ...book,
        _campusQty: 0,
        _alternativeCampuses: getAvailableCampusesForBook(book, liveStockMap),
      });
      unavailableIdSet.add(idKey);
    }
  });

  return {
    campusCode: code,
    availableBooks,
    unavailableBooks,
    availableIdSet,
    unavailableIdSet,
  };
}

export function getLocalIsoDate(offsetDays = 0, baseDate = new Date()) {
  const d = new Date(baseDate.getTime());
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const PICKUP_TIME_SLOTS = [
  {
    id: 'morning',
    label: 'Buổi Sáng',
    short: 'Sáng',
    time: '08:00 – 11:30',
    desc: 'Thủ thư soạn từ 07:30',
    badge: 'Đông sinh viên',
    startMinutes: 8 * 60,
    cs1Only: false,
  },
  {
    id: 'afternoon',
    label: 'Buổi Chiều',
    short: 'Chiều',
    time: '13:30 – 17:00',
    desc: 'Lấy trước giờ tan học',
    badge: 'Nhanh nhất',
    startMinutes: 13 * 60 + 30,
    cs1Only: false,
  },
  {
    id: 'evening',
    label: 'Buổi Tối',
    short: 'Tối (CS1)',
    time: '17:30 – 20:00',
    desc: 'Dành cho sinh viên học ca tối (Chỉ CS1)',
    badge: 'Áp dụng CS1',
    startMinutes: 17 * 60 + 30,
    cs1Only: true,
  },
];

export function parseSlotStartMinutes(slotOrTimeStr) {
  if (!slotOrTimeStr) return null;
  if (typeof slotOrTimeStr === 'object' && typeof slotOrTimeStr.startMinutes === 'number') {
    return slotOrTimeStr.startMinutes;
  }
  const text = typeof slotOrTimeStr === 'string' ? slotOrTimeStr : slotOrTimeStr.time || '';
  const match = String(text).match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function getTimeSlotStatus(slot, selectedDateIso, campusCode = 'CS1', nowDate = new Date()) {
  const normalizedCampus = normalizeCampusCode(campusCode) || 'CS1';
  const isEvening =
    typeof slot === 'object'
      ? Boolean(slot?.cs1Only || slot?.id === 'evening')
      : String(slot || '').includes('17:');

  if (isEvening && normalizedCampus !== 'CS1') {
    return { disabled: true, reason: 'CS1_ONLY', label: 'Chỉ CS1' };
  }

  const todayIso = getLocalIsoDate(0, nowDate);
  if (selectedDateIso && selectedDateIso === todayIso) {
    const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
    const startMinutes = parseSlotStartMinutes(slot);
    if (startMinutes !== null && nowMinutes >= startMinutes) {
      return { disabled: true, reason: 'PASSED', label: 'Đã qua ca' };
    }
  }

  return { disabled: false, reason: null, label: '' };
}

export function getFirstAvailableSlot(slots = PICKUP_TIME_SLOTS, selectedDateIso, campusCode = 'CS1', nowDate = new Date()) {
  if (!Array.isArray(slots)) return null;
  return slots.find((slot) => !getTimeSlotStatus(slot, selectedDateIso, campusCode, nowDate).disabled) || null;
}
