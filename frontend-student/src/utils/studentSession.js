import { normalizeCampusCode, getCampusInfo } from './campusStock';

/**
 * Tiện ích quản lý phiên sinh viên, giỏ mượn đồng bộ giữa Mobile (TV2) & Desktop (TV3),
 * và chuyển đổi (mapper) dữ liệu từ Backend Spring Boot (TV4) sang giao diện UI.
 */

export const CART_STORAGE_KEY = 'uth_library_cart';
const LEGACY_CART_KEY = 'uth_library_cart_tv3';

export const DEFAULT_STUDENT_PROFILE = {
  id: null,
  username: '',
  studentId: '',
  fullName: 'Sinh viên',
  name: 'Sinh viên',
  initials: 'SV',
  email: '',
  major: '',
  cardStatus: 'Chưa đăng nhập',
  role: 'STUDENT',
};

const COVER_PALETTE = ['#0f4c81', '#065f46', '#991b1b', '#0e7490', '#4c1d95', '#0f766e'];

/**
 * Lấy chữ cái viết tắt từ họ tên sinh viên (vd: "Nguyễn Văn A" -> "VA")
 */
export function getInitials(fullName = '') {
  const parts = String(fullName).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return DEFAULT_STUDENT_PROFILE.initials;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[parts.length - 2][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Đọc hồ sơ sinh viên đã lưu, hoặc hồ sơ khách khi chưa đăng nhập.
 */
export function getStoredStudentProfile() {
  try {
    const raw = localStorage.getItem('user');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && (parsed.fullName || parsed.name || parsed.username)) {
        const fullName = parsed.fullName || parsed.name || parsed.username;
        const studentId = parsed.studentId || parsed.username || DEFAULT_STUDENT_PROFILE.studentId;
        return {
          ...DEFAULT_STUDENT_PROFILE,
          ...parsed,
          studentId,
          fullName,
          name: fullName,
          initials: getInitials(fullName),
          email: parsed.email || `${studentId}@ut.edu.vn`,
        };
      }
    }
  } catch (err) {
    console.warn('[studentSession] Không thể đọc thông tin user từ localStorage:', err);
  }
  return DEFAULT_STUDENT_PROFILE;
}

export function hasValidAuthToken() {
  try {
    if (typeof window === 'undefined') return false;
    return Boolean(localStorage.getItem('token') || localStorage.getItem('accessToken'));
  } catch {
    return false;
  }
}

/**
 * Đọc thông tin sinh viên đang thực sự đăng nhập (trả về null nếu chưa đăng nhập; không gán major giả)
 */
export function getAuthenticatedStudent() {
  try {
    if (!hasValidAuthToken()) return null;
    const raw = localStorage.getItem('user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !(parsed.fullName || parsed.name || parsed.username || parsed.id)) {
      return null;
    }
    const fullName = parsed.fullName || parsed.name || parsed.username || '';
    const studentId = parsed.studentId || parsed.username || '';
    const cleanMajor =
      typeof parsed.major === 'string' && parsed.major.trim() ? parsed.major.trim() : null;
    return {
      ...parsed,
      studentId,
      fullName,
      name: fullName,
      initials: getInitials(fullName),
      major: cleanMajor,
    };
  } catch (err) {
    console.warn('[studentSession] Không thể đọc thông tin xác thực:', err);
    return null;
  }
}

/**
 * Lưu phiên đăng nhập (JWT token & thông tin user)
 */
export function saveAuthSession(token, user) {
  try {
    if (token) {
      localStorage.setItem('token', token);
      localStorage.setItem('accessToken', token);
    }
    if (user) {
      const normalized = {
        ...user,
        studentId: user.studentId || user.username,
        name: user.fullName || user.name || user.username,
        major: typeof user.major === 'string' && user.major.trim() ? user.major.trim() : null,
      };
      localStorage.setItem('user', JSON.stringify(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('uth-auth-changed'));
    }
  } catch (err) {
    console.warn('[studentSession] Không thể lưu phiên đăng nhập:', err);
  }
}

/**
 * Xóa phiên đăng nhập khi đăng xuất
 */
export function clearAuthSession() {
  try {
    localStorage.removeItem('token');
    localStorage.removeItem('accessToken');
    localStorage.removeItem('user');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('uth-auth-changed'));
    }
  } catch (err) {
    console.warn('[studentSession] Không thể xóa phiên đăng nhập:', err);
  }
}

/**
 * Đọc giỏ mượn từ localStorage (tương thích cả key cũ uth_library_cart_tv3)
 */
export function loadCartItems(fallbackItems = [], legacyDefaultBookIds = []) {
  try {
    const saved = localStorage.getItem(CART_STORAGE_KEY) || localStorage.getItem(LEGACY_CART_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const legacyIds = new Set(legacyDefaultBookIds.map(String));
        const storedIds = parsed.map((item) => String(item?.id ?? item?.bookId ?? ''));
        const containsOnlyLegacyDefaults =
          legacyIds.size > 0 &&
          storedIds.length === legacyIds.size &&
          new Set(storedIds).size === legacyIds.size &&
          storedIds.every((id) => legacyIds.has(id));

        if (containsOnlyLegacyDefaults) {
          saveCartItems([]);
          return [];
        }
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[studentSession] Lỗi đọc giỏ mượn từ localStorage:', err);
  }
  return fallbackItems;
}

/**
 * Lưu giỏ mượn vào localStorage dùng chung giữa Mobile & Desktop
 */
export function saveCartItems(items) {
  try {
    const serialized = JSON.stringify(Array.isArray(items) ? items : []);
    localStorage.setItem(CART_STORAGE_KEY, serialized);
    localStorage.setItem(LEGACY_CART_KEY, serialized);
  } catch (err) {
    console.warn('[studentSession] Lỗi ghi giỏ mượn vào localStorage:', err);
  }
}

function toIsoDateTimeString(value) {
  if (!value) return null;
  if (Array.isArray(value)) {
    const [y, m, d, hh = 0, mm = 0, ss = 0] = value;
    if (!y || !m || !d) return null;
    const pad = (n) => String(n).padStart(2, '0');
    return `${y}-${pad(m)}-${pad(d)}T${pad(hh)}:${pad(mm)}:${pad(ss)}`;
  }
  return String(value);
}

function formatIsoDateVi(dateStr) {
  const iso = toIsoDateTimeString(dateStr);
  if (!iso) return '—';
  const str = iso.slice(0, 10);
  const parts = str.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatIsoTimeHm(value) {
  const iso = toIsoDateTimeString(value);
  if (!iso) return null;
  const match = iso.match(/[T ](\d{2}:\d{2})/);
  return match ? match[1] : null;
}

function parseIsoTimestamp(value) {
  const iso = toIsoDateTimeString(value);
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

const LOAN_CATEGORY_BY_SHELF = {
  A1: 'Công nghệ thông tin',
  A2: 'Kỹ thuật điện, Điện tử & Tự động hóa',
  A3: 'Kỹ thuật cơ khí & Ô tô - Tàu thủy',
  B1: 'Logistics & Quản lý chuỗi cung ứng',
  B2: 'Kinh tế vận tải & Khai thác vận tải',
  B3: 'Hàng hải & Khoa học hàng hải',
  C1: 'Công trình giao thông & Xây dựng',
  C2: 'Kinh tế xây dựng & Quản lý dự án',
  C3: 'Kỹ thuật & Quản lý môi trường',
  D1: 'Khoa học cơ bản & Tài liệu khác',
  D2: 'Ngoại ngữ & Kỹ năng xã hội',
  D3: 'Lý luận chính trị & Pháp luật',
};

const LOAN_CATEGORY_BY_PREFIX = [
  ['KTXD', 'Kinh tế xây dựng & Quản lý dự án'],
  ['KTVT', 'Kinh tế vận tải & Khai thác vận tải'],
  ['KHCB', 'Khoa học cơ bản & Tài liệu khác'],
  ['LLCT', 'Lý luận chính trị & Pháp luật'],
  ['COKHI', 'Kỹ thuật cơ khí & Ô tô - Tàu thủy'],
  ['CNTT', 'Công nghệ thông tin'],
  ['DDT', 'Kỹ thuật điện, Điện tử & Tự động hóa'],
  ['LOG', 'Logistics & Quản lý chuỗi cung ứng'],
  ['CK', 'Kỹ thuật cơ khí & Ô tô - Tàu thủy'],
  ['KT', 'Kinh tế vận tải & Khai thác vận tải'],
  ['HH', 'Hàng hải & Khoa học hàng hải'],
  ['CT', 'Công trình giao thông & Xây dựng'],
  ['XD', 'Công trình giao thông & Xây dựng'],
  ['MT', 'Kỹ thuật & Quản lý môi trường'],
  ['NN', 'Ngoại ngữ & Kỹ năng xã hội'],
  ['PL', 'Lý luận chính trị & Pháp luật'],
];

/**
 * Suy luận tên chuyên ngành chuẩn UTH khi API thiếu category hoặc trả mặc định "GIÁO TRÌNH UTH"
 */
export function resolveLoanCategory(rawCategory, shelfLocation, code) {
  const cleaned = rawCategory ? String(rawCategory).trim() : '';
  if (cleaned && cleaned.toUpperCase() !== 'GIÁO TRÌNH UTH') {
    return cleaned;
  }

  const shelfKey = shelfLocation ? String(shelfLocation).trim().toUpperCase() : '';
  if (shelfKey && LOAN_CATEGORY_BY_SHELF[shelfKey]) {
    return LOAN_CATEGORY_BY_SHELF[shelfKey];
  }

  const upperCode = code ? String(code).trim().toUpperCase() : '';
  if (upperCode) {
    const segments = upperCode.split('-').filter(Boolean);
    for (const seg of segments) {
      for (const [prefix, label] of LOAN_CATEGORY_BY_PREFIX) {
        if (seg === prefix) return label;
      }
    }
    for (const [prefix, label] of LOAN_CATEGORY_BY_PREFIX) {
      if (upperCode.includes(`-${prefix}-`) || upperCode.startsWith(`${prefix}-`)) {
        return label;
      }
    }
  }

  return 'Tài liệu chuyên ngành UTH';
}

/**
 * Chuẩn hóa bản ghi sách đang mượn từ API /api/borrows/my-loans sang định dạng UI TV2 & TV3
 */
export function mapLoanFromApi(raw) {
  if (!raw) return null;
  if (raw.copyBarcode && raw.daysLeft !== undefined && raw.borrowDate?.includes('/')) {
    return raw; // Đã ở định dạng UI mẫu
  }

  const id = raw.borrowDetailId ?? raw.id;
  const dueIso = raw.dueDate ? String(raw.dueDate).slice(0, 10) : null;
  const borrowIso = raw.borrowDate ? String(raw.borrowDate).slice(0, 10) : null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dueObj = dueIso ? new Date(dueIso) : new Date(Date.now() + 45 * 86400000);
  dueObj.setHours(0, 0, 0, 0);

  const daysLeft = Math.round((dueObj.getTime() - today.getTime()) / 86400000);
  const renewCount = raw.renewalCount ?? raw.renewCount ?? 0;

  const overdueGraceUntilIso = toIsoDateTimeString(raw.overdueGraceUntil);
  const overdueGraceUntilTs = overdueGraceUntilIso ? Date.parse(overdueGraceUntilIso) : 0;
  const overdueGraceActive =
    Boolean(raw.overdueGraceActive) &&
    (!overdueGraceUntilTs || overdueGraceUntilTs > Date.now());
  const overdueGraceExpired =
    Boolean(raw.overdueGraceExpired) ||
    (Boolean(overdueGraceUntilTs) && overdueGraceUntilTs <= Date.now());

  let status = 'NORMAL';
  if (raw.status === 'RETURNED') {
    status = 'RETURNED';
  } else if (raw.status === 'LOST') {
    status = 'LOST';
  } else if (overdueGraceActive) {
    status = 'GRACE_24H';
  } else if (raw.activelyOverdue || raw.status === 'OVERDUE' || daysLeft < 0) {
    status = 'OVERDUE';
  } else if (daysLeft <= 3) {
    status = 'WARNING';
  }

  const rawUnpaidDays = Number(raw.unpaidOverdueDays);
  const overdueDays =
    status === 'RETURNED' || status === 'LOST' || overdueGraceActive
      ? 0
      : Number.isFinite(rawUnpaidDays) && rawUnpaidDays >= 0
      ? rawUnpaidDays
      : daysLeft < 0
      ? Math.abs(daysLeft)
      : 0;
  const totalDurationDays = 45 + renewCount * 7;
  const elapsedDays = Math.max(0, totalDurationDays - Math.max(0, daysLeft));
  const stripCopySuffix = (val) =>
    val ? String(val).trim().replace(/-BC\d+$/i, '') : '';
  const normalizeShelfCode = (val) => {
    if (!val) return '—';
    const str = String(val).trim();
    const match = str.match(/\b([A-D]\d)\b/i);
    if (match) return match[1].toUpperCase();
    if (/^[A-Z]\d+$/i.test(str)) return str.toUpperCase();
    return '—';
  };
  const code =
    stripCopySuffix(raw.documentCode) ||
    stripCopySuffix(raw.code) ||
    stripCopySuffix(raw.copyCode) ||
    `UTH-BK-${raw.bookId || id}`;
  const actualReturnIso = raw.actualReturnDate ? String(raw.actualReturnDate).slice(0, 10) : null;
  const campusCode = normalizeCampusCode(raw.pickupCampus || raw.campusCode || raw.campus) || 'CS1';
  const campusInfo = getCampusInfo(campusCode);

  const fineAmount =
    status === 'RETURNED' || status === 'LOST' || overdueGraceActive
      ? 0
      : raw.fineAmount !== undefined && raw.fineAmount !== null
      ? Number(raw.fineAmount) || 0
      : overdueDays * 5000;

  const normalizedShelf = normalizeShelfCode(raw.shelfLocation);
  const resolvedCategory = resolveLoanCategory(raw.category, normalizedShelf, code);

  return {
    id,
    borrowDetailId: id,
    bookId: raw.bookId || id,
    orderCode: raw.orderCode || `OD-UTH-${id}`,
    orderStatus: raw.orderStatus || null,
    title: raw.title || 'Tài liệu thư viện UTH',
    code,
    author: raw.author || 'Giảng viên UTH',
    category: resolvedCategory,
    publisher: raw.publisher || 'NXB Giao thông Vận tải',
    publishYear: raw.publishYear || 2024,
    borrowDate: formatIsoDateVi(borrowIso),
    dueDate: formatIsoDateVi(dueIso),
    dueDateIso: dueIso,
    actualReturnDate: actualReturnIso ? formatIsoDateVi(actualReturnIso) : null,
    dueTimestamp: dueObj.getTime(),
    totalDurationDays,
    elapsedDays,
    renewCount,
    daysLeft,
    overdueDays,
    status,
    fineAmount,
    finePaidUntilDate: raw.finePaidUntilDate ? String(raw.finePaidUntilDate).slice(0, 10) : null,
    overdueFinePaidAt: toIsoDateTimeString(raw.overdueFinePaidAt),
    overdueGraceUntil: overdueGraceUntilIso,
    overdueGraceUntilTs,
    overdueGraceActive,
    overdueGraceExpired,
    activelyOverdue: Boolean(raw.activelyOverdue) || (status === 'OVERDUE' && !overdueGraceActive),
    blockedByOverdue: Boolean(raw.blockedByOverdue),
    campusCode,
    campus: campusInfo.fullName,
    shelfLocation: normalizedShelf,
    callNumber: raw.callNumber || code,
    coverBg: raw.coverBg || COVER_PALETTE[Number(id || 0) % COVER_PALETTE.length],
    copyCode: raw.copyCode || null,
    copyBarcode: raw.copyCode || raw.copyBarcode || `UTH-BC-${id}`,
    librarian: raw.librarian || 'Thủ thư trực quầy UTH',
    canRenew:
      status === 'RETURNED' || status === 'LOST' || raw.blockedByOverdue
        ? false
        : (raw.canRenew ?? ((status !== 'OVERDUE' || overdueGraceActive) && renewCount < 2)),
  };
}

/**
 * Chuẩn hóa bản ghi đơn hàng từ API /api/borrows/my-orders sang định dạng lịch sử UI TV2 & TV3
 */
export function mapOrderHistoryFromApi(order) {
  if (!order) return null;
  if (order.actualReturnDate && order.title && order.orderCode) {
    return order; // Đã ở định dạng UI mẫu
  }

  const details = Array.isArray(order.borrowDetails) ? order.borrowDetails : [];
  const firstDetail = details[0] || {};
  const book = firstDetail.book || {};
  const returnedDetailsCount = details.filter(
    (d) => d.status === 'RETURNED' || d.status === 'LOST'
  ).length;

  const statusMap = {
    CANCELLED: 'CANCELLED',
    RETURNED: firstDetail.status === 'OVERDUE' ? 'LATE' : 'ON_TIME',
    NEW: 'IN_PROGRESS',
    PROCESSING: 'IN_PROGRESS',
    READY_FOR_PICKUP: 'IN_PROGRESS',
    BORROWED: 'IN_PROGRESS',
  };
  const uiStatus = statusMap[order.status] || 'ON_TIME';
  const partialNote =
    order.status !== 'RETURNED' && order.status !== 'CANCELLED' && returnedDetailsCount > 0
      ? `Đã trả thành công ${returnedDetailsCount}/${details.length} cuốn (các cuốn còn lại đang mượn).`
      : null;

  return {
    id: `ORD-${order.id}`,
    bookId: book.id || firstDetail.bookId || null,
    orderCode: order.orderCode || `OD-${order.id}`,
    receiptCode: uiStatus === 'CANCELLED' ? '—' : `BL-UTH-${order.id}`,
    title:
      details.length > 1
        ? `${book.title || 'Giáo trình UTH'} (+${details.length - 1} cuốn)`
        : book.title || order.title || 'Đơn mượn tài liệu UTH',
    code: book.documentCode || book.code || `UTH-${order.id}`,
    author: book.author || 'Thư viện UTH',
    category: book.category || 'GIÁO TRÌNH UTH',
    semester: 'HK1 (2026 - 2027)',
    borrowDate: formatIsoDateVi(order.actualPickupDate || order.pickupDate || order.createdAt),
    dueDate: uiStatus === 'CANCELLED' ? '—' : formatIsoDateVi(firstDetail.dueDate),
    actualReturnDate:
      uiStatus === 'CANCELLED' ? '—' : formatIsoDateVi(firstDetail.actualReturnDate || order.updatedAt),
    campusCode: normalizeCampusCode(order.pickupCampus || order.campusCode || order.note) || 'CS1',
    campus: getCampusInfo(order.pickupCampus || order.campusCode || order.note).fullName,
    deskCounter: getCampusInfo(order.pickupCampus || order.campusCode || order.note).counter,
    librarian: 'Thủ thư trực quầy UTH',
    overdueDays: 0,
    fineAmount: 0,
    finePaid: true,
    status: uiStatus,
    bookCondition: 'Đã đối soát tại quầy',
    note: partialNote || order.note || 'Giao dịch được đồng bộ từ hệ thống thư viện UTH.',
  };
}

/**
 * Tách từng cuốn sách đã trả (RETURNED/LOST) từ các đơn mượn của sinh viên thành danh sách lịch sử riêng,
 * kể cả khi đơn cha vẫn còn sách khác đang mượn, và sắp xếp cuốn trả gần nhất lên đầu.
 */
export function mapReturnedHistoryItemsFromOrders(orders = []) {
  if (!Array.isArray(orders)) return [];

  const items = [];

  orders.forEach((order) => {
    if (!order) return;

    if (
      order.actualReturnDate &&
      order.title &&
      order.orderCode &&
      !Array.isArray(order.borrowDetails)
    ) {
      items.push({
        ...order,
        isReturnedBook: order.status !== 'CANCELLED',
        sortTimestamp: order.sortTimestamp || 0,
      });
      return;
    }

    if (order.status === 'CANCELLED') {
      const cancelledRecord = mapOrderHistoryFromApi(order);
      if (cancelledRecord) {
        items.push({
          ...cancelledRecord,
          isReturnedBook: false,
          sortTimestamp: parseIsoTimestamp(order.updatedAt || order.createdAt),
        });
      }
      return;
    }

    const details = Array.isArray(order.borrowDetails) ? order.borrowDetails : [];
    if (order.status === 'RETURNED' && details.length === 0) {
      const fallbackRecord = mapOrderHistoryFromApi(order);
      if (fallbackRecord) {
        items.push({
          ...fallbackRecord,
          isReturnedBook: true,
          sortTimestamp: parseIsoTimestamp(order.updatedAt || order.createdAt),
        });
      }
      return;
    }

    details.forEach((detail, idx) => {
      if (!detail) return;
      const isReturnedItem =
        detail.status === 'RETURNED' ||
        detail.status === 'LOST' ||
        order.status === 'RETURNED';
      if (!isReturnedItem) return;

      const book = detail.book || {};
      const actualRaw =
        detail.actualReturnDate || detail.updatedAt || order.updatedAt || order.createdAt;
      const dueIsoRaw = toIsoDateTimeString(detail.dueDate);
      const actualIsoRaw = toIsoDateTimeString(actualRaw);

      let overdueDays = 0;
      if (dueIsoRaw && actualIsoRaw) {
        const dueDateOnly = new Date(dueIsoRaw.slice(0, 10));
        const actualDateOnly = new Date(actualIsoRaw.slice(0, 10));
        if (
          !Number.isNaN(dueDateOnly.getTime()) &&
          !Number.isNaN(actualDateOnly.getTime()) &&
          actualDateOnly > dueDateOnly
        ) {
          overdueDays = Math.round(
            (actualDateOnly.getTime() - dueDateOnly.getTime()) / 86400000
          );
        }
      }

      const itemStatus =
        detail.status === 'LOST' ? 'LATE' : overdueDays > 0 ? 'LATE' : 'ON_TIME';
      const isPartialOrder = order.status !== 'RETURNED';

      items.push({
        id: `BD-${detail.id || `${order.id}-${idx}`}`,
        borrowDetailId: detail.id || null,
        bookId: book.id || detail.bookId || null,
        orderCode: order.orderCode || `OD-${order.id}`,
        receiptCode: `BL-UTH-${order.id}-${detail.id || idx + 1}`,
        title: book.title || order.title || 'Tài liệu thư viện UTH',
        code: book.documentCode || book.code || `UTH-${book.id || order.id}`,
        author: book.author || 'Thư viện UTH',
        category: book.category || 'GIÁO TRÌNH UTH',
        semester: 'HK1 (2026 - 2027)',
        borrowDate: formatIsoDateVi(
          order.actualPickupDate || order.pickupDate || detail.createdAt || order.createdAt
        ),
        dueDate: formatIsoDateVi(detail.dueDate),
        actualReturnDate: formatIsoDateVi(actualRaw),
        actualReturnTime: formatIsoTimeHm(actualRaw),
        campusCode: normalizeCampusCode(order.pickupCampus || order.campusCode || order.note) || 'CS1',
        campus: getCampusInfo(order.pickupCampus || order.campusCode || order.note).fullName,
        deskCounter: getCampusInfo(order.pickupCampus || order.campusCode || order.note).counter,
        librarian: 'Thủ thư trực quầy UTH',
        overdueDays,
        fineAmount: overdueDays * 5000,
        finePaid: true,
        status: itemStatus,
        bookCondition:
          detail.status === 'LOST' ? 'Báo mất / Đã đối soát' : 'Đã đối soát tại quầy',
        note: isPartialOrder
          ? 'Đã trả lẻ thành công tại quầy (các sách khác cùng đơn đang tiếp tục mượn).'
          : 'Hoàn tất trả sách và đối soát tại quầy thư viện UTH.',
        isReturnedBook: true,
        sortTimestamp: parseIsoTimestamp(actualRaw),
      });
    });
  });

  return items.sort((a, b) => {
    if (Boolean(a.isReturnedBook) !== Boolean(b.isReturnedBook)) {
      return a.isReturnedBook ? -1 : 1;
    }
    if (b.sortTimestamp !== a.sortTimestamp) {
      return b.sortTimestamp - a.sortTimestamp;
    }
    return Number(b.borrowDetailId || 0) - Number(a.borrowDetailId || 0);
  });
}
