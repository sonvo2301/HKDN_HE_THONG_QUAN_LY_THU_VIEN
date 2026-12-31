/**
 * Bảng màu bìa sách 3D cố định theo đúng 12 chuyên ngành đào tạo chuẩn UTH.
 * Đảm bảo mọi trang trên Cổng Sinh viên (PC & Mobile) hiển thị đồng bộ màu sắc
 * cho cùng một chuyên ngành / nhóm tài liệu.
 */

export const MAJOR_COVER_COLORS = [
  {
    category: 'Công nghệ thông tin',
    shelf: 'A1',
    prefixes: ['CNTT', 'IT', 'CSDL'],
    keywords: ['cong nghe thong tin', 'cntt', 'phan mem', 'may tinh', 'tri tue nhan tao', 'lap trinh', 'an toan mang'],
    bg: '#00666B',
    softBg: '#e6f4f4',
    border: '#99d5d8',
    badgeText: '#004d52',
  },
  {
    category: 'Kỹ thuật điện, Điện tử & Tự động hóa',
    shelf: 'A2',
    prefixes: ['DDT', 'DTVT', 'TDH'],
    keywords: ['ky thuat dien', 'dien tu', 'tu dong hoa', 'vien thong', 'vi mach'],
    bg: '#B45309',
    softBg: '#fef3c7',
    border: '#fcd34d',
    badgeText: '#92400e',
  },
  {
    category: 'Kỹ thuật cơ khí & Ô tô - Tàu thủy',
    shelf: 'A3',
    prefixes: ['CK', 'COKHI', 'OTO'],
    keywords: ['co khi', 'o to', 'tau thuy', 'dong luc'],
    bg: '#334155',
    softBg: '#f1f5f9',
    border: '#cbd5e1',
    badgeText: '#1e293b',
  },
  {
    category: 'Logistics & Quản lý chuỗi cung ứng',
    shelf: 'B1',
    prefixes: ['LOG', 'LGC'],
    keywords: ['logistics', 'chuoi cung ung', 'cang bien', 'kho van'],
    bg: '#1D4ED8',
    softBg: '#eff6ff',
    border: '#bfdbfe',
    badgeText: '#1e40af',
  },
  {
    category: 'Kinh tế vận tải & Khai thác vận tải',
    shelf: 'B2',
    prefixes: ['KTVT', 'KT', 'QTVT'],
    keywords: ['kinh te van tai', 'khai thac van tai', 'kinh te', 'quan tri', 'tai chinh', 'ke toan', 'marketing'],
    bg: '#9A3412',
    softBg: '#fff7ed',
    border: '#fdba74',
    badgeText: '#9a3412',
  },
  {
    category: 'Hàng hải & Khoa học hàng hải',
    shelf: 'B3',
    prefixes: ['HH', 'KHHH'],
    keywords: ['hang hai', 'dieu khien tau', 'thuy thu'],
    bg: '#0C4A6E',
    softBg: '#f0f9ff',
    border: '#bae6fd',
    badgeText: '#075985',
  },
  {
    category: 'Công trình giao thông & Xây dựng',
    shelf: 'C1',
    prefixes: ['CT', 'XD', 'CTGT'],
    keywords: ['cong trinh', 'cau duong', 'giao thong', 'ha tang'],
    bg: '#3F6212',
    softBg: '#f7fee7',
    border: '#bef264',
    badgeText: '#3f6212',
  },
  {
    category: 'Kinh tế xây dựng & Quản lý dự án',
    shelf: 'C2',
    prefixes: ['KTXD', 'QLDA'],
    keywords: ['kinh te xay dung', 'quan ly du an', 'du toan', 'dau thau', 'xay dung', 'kien truc'],
    bg: '#4338CA',
    softBg: '#eef2ff',
    border: '#c7d2fe',
    badgeText: '#3730a3',
  },
  {
    category: 'Kỹ thuật & Quản lý môi trường',
    shelf: 'C3',
    prefixes: ['MT', 'QLMT'],
    keywords: ['moi truong', 'cap thoat nuoc', 'ben vung'],
    bg: '#047857',
    softBg: '#ecfdf5',
    border: '#a7f3d0',
    badgeText: '#065f46',
  },
  {
    category: 'Khoa học cơ bản & Tài liệu khác',
    shelf: 'D1',
    prefixes: ['KHCB', 'TOAN'],
    keywords: ['khoa hoc co ban', 'tai lieu khac', 'toan', 'vat ly', 'hoa hoc', 'tong hop'],
    bg: '#6D28D9',
    softBg: '#f5f3ff',
    border: '#ddd6fe',
    badgeText: '#5b21b6',
  },
  {
    category: 'Ngoại ngữ & Kỹ năng xã hội',
    shelf: 'D2',
    prefixes: ['NN', 'TA', 'KN'],
    keywords: ['ngoai ngu', 'tieng anh', 'anh van', 'ky nang xa hoi', 'ky nang mem'],
    bg: '#BE185D',
    softBg: '#fdf2f8',
    border: '#fbcfe8',
    badgeText: '#9d174d',
  },
  {
    category: 'Lý luận chính trị & Pháp luật',
    shelf: 'D3',
    prefixes: ['LLCT', 'PL', 'LUAT'],
    keywords: ['ly luan', 'chinh tri', 'phap luat', 'triet hoc', 'luat', 'mac', 'ho chi minh'],
    bg: '#991B1B',
    softBg: '#fef2f2',
    border: '#fecaca',
    badgeText: '#7f1d1d',
  },
];

// Thứ tự ưu tiên kiểm tra từ khóa cụ thể trước từ khóa rộng (VD: "kinh tế xây dựng" trước "kinh tế" / "xây dựng")
const ORDERED_KEYWORD_LOOKUPS = [
  { shelf: 'C2', keywords: ['kinh te xay dung', 'quan ly du an'] },
  { shelf: 'B3', keywords: ['hang hai', 'dieu khien tau'] },
  { shelf: 'B2', keywords: ['kinh te van tai', 'khai thac van tai'] },
  { shelf: 'C1', keywords: ['cong trinh giao thong', 'cong trinh', 'cau duong'] },
  { shelf: 'A2', keywords: ['ky thuat dien', 'dien tu', 'tu dong hoa', 'vien thong', 'vi mach'] },
  { shelf: 'A3', keywords: ['co khi', 'o to', 'tau thuy', 'dong luc'] },
  { shelf: 'B1', keywords: ['logistics', 'chuoi cung ung', 'cang bien', 'kho van'] },
  { shelf: 'C3', keywords: ['moi truong', 'cap thoat nuoc', 'ben vung'] },
  { shelf: 'A1', keywords: ['cong nghe thong tin', 'cntt', 'phan mem', 'may tinh', 'tri tue nhan tao', 'lap trinh', 'an toan mang'] },
  { shelf: 'D3', keywords: ['ly luan', 'chinh tri', 'phap luat', 'triet hoc', 'luat', 'mac', 'ho chi minh'] },
  { shelf: 'D2', keywords: ['ngoai ngu', 'tieng anh', 'anh van', 'ky nang xa hoi', 'ky nang mem'] },
  { shelf: 'D1', keywords: ['khoa hoc co ban', 'tai lieu khac', 'toan', 'vat ly', 'hoa hoc', 'tong hop'] },
  { shelf: 'B2', keywords: ['kinh te', 'quan tri', 'tai chinh', 'ke toan', 'marketing'] },
  { shelf: 'C2', keywords: ['xay dung', 'kien truc'] },
];

const THEME_BY_SHELF = Object.fromEntries(
  MAJOR_COVER_COLORS.map((item) => [item.shelf, item])
);

const DEFAULT_THEME = MAJOR_COVER_COLORS[0];

function normalizeText(input) {
  if (!input || typeof input !== 'string') return '';
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function extractShelfCode(rawShelf) {
  if (!rawShelf) return '';
  const str = String(rawShelf).trim().toUpperCase();
  if (THEME_BY_SHELF[str]) return str;
  const match = str.match(/\b([A-D][1-3])\b/);
  return match ? match[1] : '';
}

function matchThemeByCode(rawCode) {
  if (!rawCode) return null;
  const upper = String(rawCode).trim().toUpperCase();
  if (!upper) return null;

  const segments = upper.split('-').filter(Boolean);
  for (const seg of segments) {
    const exact = MAJOR_COVER_COLORS.find((m) => m.prefixes.includes(seg));
    if (exact) return exact;
  }
  for (const item of MAJOR_COVER_COLORS) {
    if (item.prefixes.some((p) => upper.startsWith(`${p}-`) || upper.includes(`-${p}-`))) {
      return item;
    }
  }
  return null;
}

/**
 * Trả về bộ màu đầy đủ cho một cuốn sách hoặc chuỗi tên chuyên ngành.
 */
export function getBookMajorTheme(bookOrMeta) {
  if (!bookOrMeta) return DEFAULT_THEME;

  const isString = typeof bookOrMeta === 'string';
  const rawCategory = isString ? bookOrMeta : bookOrMeta.category || '';
  const normCategory = normalizeText(rawCategory);

  // 1. Khớp chính xác theo tên 12 chuyên ngành
  if (normCategory && normCategory !== 'giao trinh uth') {
    const exact = MAJOR_COVER_COLORS.find((item) => normalizeText(item.category) === normCategory);
    if (exact) return exact;

    // Khớp theo từ khóa ưu tiên cụ thể trước
    for (const rule of ORDERED_KEYWORD_LOOKUPS) {
      if (rule.keywords.some((kw) => normCategory.includes(kw))) {
        return THEME_BY_SHELF[rule.shelf] || DEFAULT_THEME;
      }
    }
  }

  if (!isString) {
    // 2. Khớp theo mã kệ sách (A1..D3)
    const shelfCode = extractShelfCode(bookOrMeta.shelfLocation || bookOrMeta.location);
    if (shelfCode && THEME_BY_SHELF[shelfCode]) {
      return THEME_BY_SHELF[shelfCode];
    }

    // 3. Khớp theo tiền tố mã tài liệu (CNTT, DDT, LOG, KTVT, HH, CT, KTXD, MT, KHCB, NN, LLCT...)
    const byCode = matchThemeByCode(bookOrMeta.documentCode || bookOrMeta.code);
    if (byCode) return byCode;
  }

  return DEFAULT_THEME;
}

/**
 * Trả về mã màu hex của bìa sách 3D theo đúng chuyên ngành UTH.
 */
export function getBookCoverColor(bookOrMeta) {
  return getBookMajorTheme(bookOrMeta).bg;
}

export default getBookCoverColor;
