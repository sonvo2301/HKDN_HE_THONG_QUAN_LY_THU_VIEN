/**
 * Service Tìm kiếm Thông minh Bằng AI & Fuzzy Matching (Phương án 1)
 * Thư viện Trường Đại học Giao thông Vận tải TP.HCM (UTH)
 *
 * Khả năng:
 * 1. Chống lỗi gõ tiếng Việt không dấu (Accent-insensitive)
 * 2. Khoan dung lỗi chính tả / gõ nhầm phím (Typo-tolerant Fuzzy Matching qua Damerau-Levenshtein)
 * 3. Tìm kiếm theo ngôn ngữ tự nhiên / Ý định (AI Semantic Query Expansion qua Gemini API)
 * 4. Đồng bộ 12 chuyên ngành đào tạo chuẩn UTH & 12 vị trí kệ A1–D3
 */

export const GEMINI_API_KEY = import.meta.env.VITE_GEMINI_API_KEY || '';
const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const getGeminiEndpoint = () =>
  `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

export const UTH_CATEGORIES = [
  'Công nghệ thông tin',
  'Kỹ thuật điện, Điện tử & Tự động hóa',
  'Kỹ thuật cơ khí & Ô tô - Tàu thủy',
  'Logistics & Quản lý chuỗi cung ứng',
  'Kinh tế vận tải & Khai thác vận tải',
  'Hàng hải & Khoa học hàng hải',
  'Công trình giao thông & Xây dựng',
  'Kinh tế xây dựng & Quản lý dự án',
  'Kỹ thuật & Quản lý môi trường',
  'Khoa học cơ bản & Tài liệu khác',
  'Ngoại ngữ & Kỹ năng xã hội',
  'Lý luận chính trị & Pháp luật',
];

// Tập từ dừng phổ biến trong ngữ cảnh tìm kiếm sách (giữ nguyên cho matchBookSmart)
export const VIETNAMESE_STOP_WORDS = new Set([
  'sach', 'giao', 'trinh', 'tai', 'lieu', 've', 'hoc', 'cho', 'cua', 'nhung',
  'cac', 'va', 'tap', 'mon', 'nguoi', 'moi', 'can', 'tim', 'kiem', 'thu', 'vien',
  'uth', 'co', 'khong', 'giup', 'minh', 'em', 'ban', 'hoi', 'muon', 'doc', 'nao',
  'cuon', 'quyen', 'nhe', 'voi', 'a', 'da', 'xin', 'goi', 'y', 'tu', 'van',
]);

// Từ dừng hội thoại (tránh xóa nhầm 'trinh' trong 'lap trinh' hoặc 'giao' trong 'giao thong')
const CONVERSATION_STOP_WORDS = new Set([
  'sach', 've', 'hoc', 'cho', 'cua', 'nhung', 'cac', 'va', 'tap', 'mon', 'nguoi',
  'moi', 'can', 'tim', 'kiem', 'uth', 'co', 'khong', 'giup', 'minh', 'em', 'ban',
  'hoi', 'muon', 'doc', 'nao', 'cuon', 'quyen', 'nhe', 'voi', 'a', 'da', 'xin',
  'goi', 'y', 'tu', 'van', 'la', 'gi', 'o', 'dau', 'duoc', 'hay', 'xem',
]);

/**
 * Loại bỏ dấu tiếng Việt chuẩn Unicode (NFD)
 * Ví dụ: "Lập trình Python" -> "lap trinh python"
 */
export function removeVietnameseAccents(str) {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/**
 * Tính khoảng cách Damerau-Levenshtein (xử lý cả phép hoán vị 2 ký tự liền kề như 'phyton' <-> 'python')
 */
export function levenshteinDistance(a, b) {
  if (a === b) return 0;
  if (!a) return b.length;
  if (!b) return a.length;

  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,      // Xóa
        dp[i][j - 1] + 1,      // Chèn
        dp[i - 1][j - 1] + cost // Thay thế
      );

      // Hoán vị 2 ký tự liền kề (Transposition: 'hy' <-> 'yh')
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + cost);
      }
    }
  }

  return dp[m][n];
}

/**
 * Kiểm tra xem một từ khóa tìm kiếm (queryToken) có khớp mờ với bất kỳ từ nào trong mục tiêu (targetText)
 * @param {string} queryToken - Từ khóa truy vấn (đã bỏ dấu, lowercase)
 * @param {string} targetText - Văn bản đối chiếu (đã bỏ dấu, lowercase)
 * @returns {boolean}
 */
export function isTokenMatch(queryToken, targetText) {
  if (!queryToken || !targetText) return false;
  
  // 1. Khớp chuỗi con chính xác
  if (targetText.includes(queryToken)) return true;

  // 2. Tách từ trong văn bản để kiểm tra khoảng cách Damerau-Levenshtein (khoan dung sai chính tả)
  const targetWords = targetText.split(/\s+/).filter(Boolean);
  
  for (const word of targetWords) {
    if (word === queryToken) return true;
    if (word.startsWith(queryToken) && queryToken.length >= 3) return true;

    const len = Math.max(queryToken.length, word.length);
    const dist = levenshteinDistance(queryToken, word);

    // Cho phép sai 1 ký tự với từ ngắn 3-4 ký tự
    if (len <= 4 && dist <= 1) {
      return true;
    }
    // Cho phép sai tối đa 2 ký tự với từ >= 5 ký tự (ví dụ: "phyton" vs "python", "logictis" vs "logistics")
    if (len >= 5 && dist <= 2) {
      return true;
    }
  }

  return false;
}

/**
 * Thuật toán so khớp thông minh một cuốn sách với truy vấn tìm kiếm
 * @param {Object} book - Đối tượng sách
 * @param {string} query - Chuỗi tìm kiếm của người dùng
 * @returns {{matched: boolean, score: number}}
 */
export function matchBookSmart(book, query) {
  if (!query || !query.trim()) return { matched: true, score: 100 };

  const rawQuery = query.trim().toLowerCase();
  const cleanQuery = removeVietnameseAccents(rawQuery);
  const queryTokens = cleanQuery.split(/\s+/).filter(Boolean);

  const rawTitle = (book.title || '').toLowerCase();
  const cleanTitle = removeVietnameseAccents(book.title || '');
  const cleanAuthor = removeVietnameseAccents(book.author || '');
  const cleanCode = removeVietnameseAccents(book.documentCode || book.code || '');
  const cleanPublisher = removeVietnameseAccents(book.publisher || '');
  const cleanCategory = removeVietnameseAccents(book.category || '');
  const cleanDocType = removeVietnameseAccents(book.documentType || book.type || '');
  const cleanShelf = removeVietnameseAccents(book.shelfLocation || book.location || '');
  const cleanDesc = removeVietnameseAccents(book.description || '');

  // Cụm văn bản tổng hợp của cuốn sách
  const combinedTarget = `${cleanTitle} ${cleanAuthor} ${cleanCode} ${cleanPublisher} ${cleanCategory} ${cleanDocType} ${cleanShelf} ${cleanDesc}`;

  // Tầng 1: Khớp chính xác cả cụm từ có dấu hoặc không dấu trong Tiêu đề / Mã sách (Điểm cao nhất)
  if (rawTitle.includes(rawQuery) || cleanTitle.includes(cleanQuery)) {
    return { matched: true, score: 95 };
  }
  if (cleanCode && cleanCode.includes(cleanQuery)) {
    return { matched: true, score: 90 };
  }
  if (combinedTarget.includes(cleanQuery)) {
    return { matched: true, score: 85 };
  }

  // Tầng 2: So khớp theo từ khóa mang nghĩa (Lọc bỏ từ dừng như "sách", "giáo trình", "học", "cho")
  const significantTokens = queryTokens.filter((t) => !VIETNAMESE_STOP_WORDS.has(t));
  const tokensToCheck = significantTokens.length > 0 ? significantTokens : queryTokens;

  let matchedTokens = 0;
  for (const token of tokensToCheck) {
    if (isTokenMatch(token, combinedTarget)) {
      matchedTokens++;
    }
  }

  // Khớp 100% các từ khóa mang nghĩa
  if (matchedTokens === tokensToCheck.length) {
    return { matched: true, score: 80 };
  }

  // Khớp >= 60% các từ khóa mang nghĩa nếu câu truy vấn tự nhiên dài
  if (tokensToCheck.length >= 3 && matchedTokens >= Math.ceil(tokensToCheck.length * 0.6)) {
    return { matched: true, score: 65 };
  }

  // Tầng 3: Nếu chỉ gõ 1 từ sai chính tả (ví dụ "phyton")
  if (queryTokens.length === 1 && isTokenMatch(queryTokens[0], combinedTarget)) {
    return { matched: true, score: 70 };
  }

  return { matched: false, score: 0 };
}

/**
 * Chuẩn hóa tên chuyên ngành về đúng 1 trong 12 chuyên ngành chính thức UTH (hoặc 'ALL')
 */
export function normalizeUthCategory(rawCategory) {
  if (!rawCategory || typeof rawCategory !== 'string') return 'ALL';
  const trimmed = rawCategory.trim();
  if (!trimmed || trimmed.toUpperCase() === 'ALL') return 'ALL';

  const clean = removeVietnameseAccents(trimmed);
  const exact = UTH_CATEGORIES.find((cat) => removeVietnameseAccents(cat) === clean);
  if (exact) return exact;

  if (/(kinh te xay dung|quan ly du an|du toan|dau thau)/.test(clean)) return 'Kinh tế xây dựng & Quản lý dự án';
  if (/(hang hai|dieu khien tau|cang bien|tau bien|van tai bien)/.test(clean)) return 'Hàng hải & Khoa học hàng hải';
  if (/(logistics|logictis|chuoi cung ung|supply chain|kho bai|giao nhan)/.test(clean)) return 'Logistics & Quản lý chuỗi cung ứng';
  if (/(kinh te|vi mo|vi\s*mo|khai thac van tai|quan tri|tai chinh|ke toan|marketing)/.test(clean)) return 'Kinh tế vận tải & Khai thác vận tải';
  if (/(cong trinh|cau duong|xay dung|ket cau|be tong|trac dia)/.test(clean)) return 'Công trình giao thông & Xây dựng';
  if (/(cong nghe thong tin|\bcntt\b|lap trinh|phan mem|python|phyton|java|\bweb\b|react|\bsql\b|du lieu|\bai\b|tri tue nhan tao|an toan thong tin|bao mat)/.test(clean)) return 'Công nghệ thông tin';
  if (/(\bdien\b|tu dong hoa|vi mach|\bplc\b|\biot\b|vien thong|dien tu)/.test(clean)) return 'Kỹ thuật điện, Điện tử & Tự động hóa';
  if (/(co khi|o to|tau thuy|dong luc|\bcad\b|catia|che tao may)/.test(clean)) return 'Kỹ thuật cơ khí & Ô tô - Tàu thủy';
  if (/(moi truong|cap thoat nuoc|xu ly nuoc|an toan lao dong|phat trien ben vung)/.test(clean)) return 'Kỹ thuật & Quản lý môi trường';
  if (/(khoa hoc co ban|toan cao cap|giai tich|dai so|vat ly|hoa hoc|xac suat|thong ke)/.test(clean)) return 'Khoa học cơ bản & Tài liệu khác';
  if (/(ngoai ngu|tieng anh|anh van|toeic|ielts|ky nang xa hoi|ky nang mem|giao tiep)/.test(clean)) return 'Ngoại ngữ & Kỹ năng xã hội';
  if (/(ly luan|chinh tri|phap luat|triet hoc|mac|lenin|ho chi minh|\bluat\b)/.test(clean)) return 'Lý luận chính trị & Pháp luật';

  return 'ALL';
}

/**
 * Rút trích từ khóa tìm kiếm sạch (bỏ từ dừng tiếng Việt) phục vụ truy vấn API /api/books
 */
export function extractCleanSearchTerms(query = '') {
  const clean = removeVietnameseAccents(query)
    .replace(/\b(giao trinh|tai lieu|thu vien)\b/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  const tokens = clean.split(' ').filter((t) => t.length >= 2 && !CONVERSATION_STOP_WORDS.has(t));
  return tokens.join(' ').trim();
}

/**
 * Bộ từ điển suy diễn ý định cục bộ đồng bộ 12 chuyên ngành UTH (Fallback Offline Intent Rules)
 */
const INTENT_RULES = [
  {
    pattern: /(\bweb\b|frontend|html|css|javascript|react|lam web|asp\.net|jsp)/i,
    correctedQuery: 'Lập trình Web & Frontend',
    keywords: ['Web', 'HTML', 'JavaScript', 'ASP.NET'],
    category: 'Công nghệ thông tin',
    explanation: 'Tìm kiếm giáo trình Lập trình Web, Frontend và Công nghệ thông tin (Kệ A1)',
  },
  {
    pattern: /(python|phyton|pyton|lap trinh|\bcode\b|giai thuat|cau truc du lieu|\bdsa\b|java|c#|\bsql\b|an toan thong tin|bao mat|\bcntt\b|cong nghe thong tin|\bai\b|tri tue nhan tao|hoc may)/i,
    correctedQuery: 'Lập trình Python & CNTT',
    keywords: ['Lập trình', 'Python', 'Cơ sở dữ liệu', 'An toàn thông tin'],
    category: 'Công nghệ thông tin',
    explanation: 'Tìm kiếm giáo trình Công nghệ thông tin, Lập trình và Hệ thống thông tin (Kệ A1)',
  },
  {
    pattern: /(dien tu|tu dong hoa|ky thuat dien|vi mach|\bplc\b|mach dien|dien cong nghiep|vien thong|\biot\b|revit)/i,
    correctedQuery: 'Kỹ thuật điện & Tự động hóa',
    keywords: ['Kỹ thuật điện', 'Tự động hóa', 'Vi mạch', 'Điện tử'],
    category: 'Kỹ thuật điện, Điện tử & Tự động hóa',
    explanation: 'Tìm kiếm giáo trình Kỹ thuật điện, Điện tử & Tự động hóa (Kệ A2)',
  },
  {
    pattern: /(co khi|o to|tau thuy|dong co|dong luc|catia|\bcad\b|che tao|hyundai)/i,
    correctedQuery: 'Kỹ thuật cơ khí & Ô tô',
    keywords: ['Cơ khí', 'Ô tô', 'Động lực', 'Tàu thủy'],
    category: 'Kỹ thuật cơ khí & Ô tô - Tàu thủy',
    explanation: 'Tìm kiếm giáo trình Kỹ thuật cơ khí & Ô tô - Tàu thủy (Kệ A3)',
  },
  {
    pattern: /(logistics|logictis|kho bai|chuoi cung ung|supply chain|giao nhan|van tai da phuong thuc)/i,
    correctedQuery: 'Logistics & Chuỗi cung ứng',
    keywords: ['Logistics', 'Chuỗi cung ứng', 'Kho vận'],
    category: 'Logistics & Quản lý chuỗi cung ứng',
    explanation: 'Tìm kiếm giáo trình Logistics & Quản lý chuỗi cung ứng (Kệ B1)',
  },
  {
    pattern: /(kinh te van tai|khai thac van tai|kinh te|vi mo|vi\s*mo|ke toan|tai chinh|quan tri|marketing|incoterms)/i,
    correctedQuery: 'Kinh tế vận tải & Quản trị',
    keywords: ['Kinh tế', 'Kinh tế vi mô', 'Kế toán', 'Khai thác vận tải'],
    category: 'Kinh tế vận tải & Khai thác vận tải',
    explanation: 'Tìm kiếm giáo trình Kinh tế vận tải, Quản trị và Tài chính kế toán (Kệ B2)',
  },
  {
    pattern: /(hang hai|cang bien|dieu khien tau|an toan hang hai|van tai bien|thuyen vien)/i,
    correctedQuery: 'Hàng hải & Khai thác Cảng biển',
    keywords: ['Hàng hải', 'Cảng biển', 'Điều khiển tàu'],
    category: 'Hàng hải & Khoa học hàng hải',
    explanation: 'Tìm kiếm giáo trình Hàng hải & Khoa học hàng hải (Kệ B3)',
  },
  {
    pattern: /(cau duong|cong trinh|xay dung|ket cau|be tong|ha tang giao thong|trac dia)/i,
    correctedQuery: 'Công trình giao thông & Xây dựng',
    keywords: ['Cầu đường', 'Công trình', 'Kết cấu', 'Xây dựng'],
    category: 'Công trình giao thông & Xây dựng',
    explanation: 'Tìm kiếm giáo trình Công trình giao thông & Xây dựng (Kệ C1)',
  },
  {
    pattern: /(kinh te xay dung|quan ly du an|du toan|dau thau)/i,
    correctedQuery: 'Kinh tế xây dựng & Quản lý dự án',
    keywords: ['Kinh tế xây dựng', 'Quản lý dự án', 'Dự toán'],
    category: 'Kinh tế xây dựng & Quản lý dự án',
    explanation: 'Tìm kiếm giáo trình Kinh tế xây dựng & Quản lý dự án (Kệ C2)',
  },
  {
    pattern: /(moi truong|cap thoat nuoc|xu ly nuoc|rac thai|ben vung)/i,
    correctedQuery: 'Kỹ thuật & Quản lý môi trường',
    keywords: ['Môi trường', 'Cấp thoát nước', 'Phát triển bền vững'],
    category: 'Kỹ thuật & Quản lý môi trường',
    explanation: 'Tìm kiếm giáo trình Kỹ thuật & Quản lý môi trường (Kệ C3)',
  },
  {
    pattern: /(toan cao cap|giai tich|dai so|vat ly|hoa hoc|xac suat|thong ke|khoa hoc co ban|toan roi rac)/i,
    correctedQuery: 'Toán cao cấp & Khoa học cơ bản',
    keywords: ['Toán', 'Giải tích', 'Vật lý', 'Xác suất'],
    category: 'Khoa học cơ bản & Tài liệu khác',
    explanation: 'Tìm kiếm giáo trình Khoa học cơ bản (Kệ D1)',
  },
  {
    pattern: /(tieng anh|toeic|ielts|ngoai ngu|english|ky nang mem|giao tiep)/i,
    correctedQuery: 'Ngoại ngữ & Kỹ năng xã hội',
    keywords: ['Tiếng Anh', 'Ngoại ngữ', 'Giao tiếp'],
    category: 'Ngoại ngữ & Kỹ năng xã hội',
    explanation: 'Tìm kiếm tài liệu Ngoại ngữ & Kỹ năng xã hội (Kệ D2)',
  },
  {
    pattern: /(triet hoc|mac|lenin|tu tuong ho chi minh|phap luat|\bluat\b|chinh tri)/i,
    correctedQuery: 'Lý luận chính trị & Pháp luật',
    keywords: ['Triết học', 'Pháp luật', 'Chính trị'],
    category: 'Lý luận chính trị & Pháp luật',
    explanation: 'Tìm kiếm tài liệu Lý luận chính trị & Pháp luật (Kệ D3)',
  },
];

/**
 * Phát hiện nhanh ý định tìm kiếm cục bộ (không gọi mạng) dùng cho cả Search & Chatbot RAG
 */
export function detectSearchIntent(userQuery = '') {
  const query = userQuery?.trim();
  if (!query) {
    return { matched: false, correctedQuery: '', keywords: [], category: 'ALL', explanation: '' };
  }
  const normalizedQuery = removeVietnameseAccents(query);
  for (const rule of INTENT_RULES) {
    if (rule.pattern.test(normalizedQuery)) {
      return {
        matched: true,
        correctedQuery: rule.correctedQuery,
        keywords: rule.keywords,
        category: rule.category,
        explanation: rule.explanation,
      };
    }
  }
  return {
    matched: false,
    correctedQuery: query,
    keywords: extractCleanSearchTerms(query).split(' ').filter(Boolean),
    category: normalizeUthCategory(query),
    explanation: '',
  };
}

/**
 * Mở rộng câu truy vấn bằng AI (Gemini hoặc Offline Rules)
 * Phân tích câu hỏi tự nhiên hoặc sửa lỗi chính tả nặng
 *
 * @param {string} userQuery - Câu truy vấn của sinh viên
 * @returns {Promise<{
 *   success: boolean,
 *   originalQuery: string,
 *   correctedQuery: string,
 *   keywords: string[],
 *   category: string,
 *   explanation: string,
 *   isAiGenerated: boolean
 * }>}
 */
// Bộ nhớ đệm In-Memory Cache (LRU tối đa 100 truy vấn) giúp phản hồi tức thì 0ms
// và tiết kiệm hạn mức gọi Google Gemini API
const aiSearchCache = new Map();
const MAX_CACHE_SIZE = 100;

function getCachedResult(key) {
  if (aiSearchCache.has(key)) {
    const val = aiSearchCache.get(key);
    aiSearchCache.delete(key);
    aiSearchCache.set(key, val);
    return val;
  }
  return null;
}

function setCachedResult(key, val) {
  if (aiSearchCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = aiSearchCache.keys().next().value;
    aiSearchCache.delete(oldestKey);
  }
  aiSearchCache.set(key, val);
}

export async function expandQueryWithAI(userQuery) {
  const query = userQuery?.trim();
  if (!query) {
    return {
      success: false,
      originalQuery: '',
      correctedQuery: '',
      keywords: [],
      category: 'ALL',
      explanation: '',
      isAiGenerated: false,
    };
  }

  // 0. Kiểm tra bộ nhớ đệm Cache
  const cacheKey = query.toLowerCase();
  const cached = getCachedResult(cacheKey);
  if (cached) {
    return cached;
  }

  // 1. Thử gọi Google Gemini API nếu có API key
  if (GEMINI_API_KEY && query.length >= 3) {
    try {
      const categoryUnion = [...UTH_CATEGORIES.map((c) => `"${c}"`), '"ALL"'].join(' | ');
      const prompt = `
Bạn là AI chuyên gia Phân tích Ý định Tìm kiếm (Search Intent & Typo Correction) của Thư viện Trường Đại học Giao thông Vận tải TP.HCM (UTH).
Sinh viên đang tìm kiếm với truy vấn: "${query}".

Hãy phân tích và trả về DUY NHẤT một chuỗi JSON hợp lệ (không kèm markdown \`\`\`json):
{
  "correctedQuery": "Từ khóa chuẩn sau khi sửa lỗi chính tả / viết hoa / có dấu (nếu người dùng gõ sai)",
  "keywords": ["từ khóa 1", "từ khóa 2", "từ khóa 3"],
  "category": ${categoryUnion},
  "explanation": "Câu giải thích ngắn gọn 1 câu về ý định tìm kiếm của sinh viên"
}
`.trim();

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000); // 4s timeout

      const response = await fetch(getGeminiEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 250,
          },
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        const data = await response.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleanedJson = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(cleanedJson);

        const aiResult = {
          success: true,
          originalQuery: query,
          correctedQuery: parsed.correctedQuery || query,
          keywords:
            Array.isArray(parsed.keywords) && parsed.keywords.length > 0
              ? parsed.keywords
              : [parsed.correctedQuery || query],
          category: normalizeUthCategory(parsed.category),
          explanation:
            parsed.explanation || `AI đã tối ưu tìm kiếm cho: "${parsed.correctedQuery || query}"`,
          isAiGenerated: true,
        };

        setCachedResult(cacheKey, aiResult);
        return aiResult;
      }
    } catch (err) {
      console.warn('[aiSearchService.expandQueryWithAI] Fallback về bộ quy tắc nội bộ:', err.message);
    }
  }

  // 2. Fallback: Dùng bộ quy tắc nội bộ đồng bộ 12 chuyên ngành UTH
  const localIntent = detectSearchIntent(query);
  if (localIntent.matched) {
    const fallbackResult = {
      success: true,
      originalQuery: query,
      correctedQuery: localIntent.correctedQuery,
      keywords: localIntent.keywords,
      category: localIntent.category,
      explanation: localIntent.explanation,
      isAiGenerated: false,
    };
    setCachedResult(cacheKey, fallbackResult);
    return fallbackResult;
  }

  // Mặc định nếu không trùng quy tắc nào đặc biệt
  const defaultResult = {
    success: false,
    originalQuery: query,
    correctedQuery: query,
    keywords: [query],
    category: localIntent.category || 'ALL',
    explanation: `Tìm kiếm theo từ khóa "${query}"`,
    isAiGenerated: false,
  };
  setCachedResult(cacheKey, defaultResult);
  return defaultResult;
}

export default {
  UTH_CATEGORIES,
  removeVietnameseAccents,
  levenshteinDistance,
  isTokenMatch,
  matchBookSmart,
  normalizeUthCategory,
  extractCleanSearchTerms,
  detectSearchIntent,
  expandQueryWithAI,
};
