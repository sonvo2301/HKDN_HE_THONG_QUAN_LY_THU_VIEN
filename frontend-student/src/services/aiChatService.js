import mockBooks from '../mockPCBooks.json';
import bookApi from './bookApi';
import borrowApi from './borrowApi';
import campusesData from '../data/campusesData';
import { SYSTEM_PROMPT, findInstantAnswer } from '../data/chatbotKnowledge';
import { getAuthenticatedStudent } from '../utils/studentSession';
import { matchBookSmart, removeVietnameseAccents } from './aiSearchService';

/**
 * Service kết nối Chatbot AI với Google Gemini API (Giai đoạn 2)
 * Model: gemini-3.5-flash-lite (tốc độ cao, tối ưu chi phí, hiểu tiếng Việt xuất sắc)
 */

export const GEMINI_API_KEY = import.meta.env.VITE_GEMINI_API_KEY || '';
const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const getGeminiEndpoint = () =>
  `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

async function loadCatalogContextBooks(userMessage = '') {
  try {
    const res = await bookApi.getBooks({ size: 50 });
    if (res && Array.isArray(res.content) && res.content.length > 0 && !res.isFallback) {
      const ranked = rankCatalogBooks(res.content, userMessage);
      return ranked.slice(0, 25);
    }
    const rankedMock = rankCatalogBooks(mockBooks, userMessage);
    return rankedMock.slice(0, 25);
  } catch {
    // Fallback gracefully to bundled catalog when backend is unavailable
  }
  return rankCatalogBooks(mockBooks, userMessage).slice(0, 25);
}

function rankCatalogBooks(catalogBooks, query) {
  return catalogBooks
    .map((book) => {
      const match = matchBookSmart(book, query);
      return { book, match };
    })
    .sort((a, b) => b.match.score - a.match.score)
    .map(({ book }) => book);
}

async function loadPersonalContext() {
  const student = getAuthenticatedStudent();
  if (!student) return null;

  const [loans, fines, eligibility] = await Promise.all([
    borrowApi.getMyLoans(),
    borrowApi.getMyFines(),
    borrowApi.checkStudentBorrowEligibility({ addingCount: 0 }),
  ]);

  return { student, loans, fines, eligibility };
}

function formatDateVi(value) {
  if (!value) return 'chưa rõ';
  const datePart = String(value).slice(0, 10);
  const parts = datePart.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : datePart;
}

function buildPersonalContext(personalContext) {
  if (!personalContext) return '';

  const { student, loans = [], fines = [], eligibility } = personalContext;
  const activeLoans = loans.slice(0, 20).map((loan) => {
    const title = loan.title || loan.bookTitle || 'Tài liệu UTH';
    const dueDate = loan.dueDate || loan.dueTimestamp;
    const renewCount = loan.renewalCount ?? loan.renewCount ?? 0;
    const status = loan.status || 'BORROWING';
    return `- ${title} | Mã: ${loan.code || loan.documentCode || loan.id || '—'} | Hạn: ${formatDateVi(dueDate)} | Trạng thái: ${status} | Đã gia hạn: ${renewCount}/2`;
  });
  const unpaidFines = fines
    .filter((fine) => fine.status === 'UNPAID')
    .slice(0, 10)
    .map((fine) => `- ${Number(fine.totalAmount ?? fine.amount ?? 0).toLocaleString('vi-VN')} đ (${fine.reason || fine.description || 'Tiền phạt trễ hạn'})`);

  return `
3. NGỮ CẢNH CÁ NHÂN CỦA SINH VIÊN ĐANG ĐĂNG NHẬP:
- Họ tên: ${student.fullName || 'Sinh viên UTH'}
- MSSV: ${student.studentId || 'Chưa rõ'}
- Ngành: ${student.major || 'Chưa cập nhật'}
- Số sách đang mượn: ${eligibility?.activeBorrowCount ?? activeLoans.length}/20
- Hạn mức còn lại: ${eligibility?.remainingQuota ?? Math.max(0, 20 - activeLoans.length)} cuốn
- Tình trạng quyền mượn: ${eligibility?.eligible ? 'Đủ điều kiện' : (eligibility?.reason || 'Cần kiểm tra')}
- Sách đang mượn:
${activeLoans.length ? activeLoans.join('\n') : '- Không có sách đang mượn'}
- Khoản phạt chưa thanh toán:
${unpaidFines.length ? unpaidFines.join('\n') : '- Không có nợ phạt'}

Khi sinh viên hỏi về "sách của tôi", "đang mượn", "gia hạn", "hạn trả" hoặc "tiền phạt", hãy dùng đúng dữ liệu cá nhân ở trên. Không bịa số liệu nếu dữ liệu không có.
`.trim();
}

/**
 * Chuẩn bị ngữ cảnh tóm tắt kho sách và cơ sở để đưa vào System Instruction (RAG gọn nhẹ)
 */
function buildLibraryContext(catalogBooks = mockBooks, personalContext = null) {
  const booksSummary = catalogBooks
    .slice(0, 25)
    .map(
      (b) =>
        `- [Mã: ${b.code}] "${b.title}" (Tác giả: ${b.author}, Ngành: ${b.category}, Còn: ${b.availableQuantity}/${b.quantity} cuốn, Vị trí: ${b.location})`
    )
    .join('\n');

  const campusesSummary = campusesData
    .map(
      (c) =>
        `- ${c.name} (${c.code}): ${c.address} | Giờ: ${c.hours} (${c.schedule}) | ĐT: ${c.phone} | ${c.desc}`
    )
    .join('\n');

  const personalSummary = buildPersonalContext(personalContext);

  return `
DƯỚI ĐÂY LÀ DỮ LIỆU THỰC TẾ TRONG HỆ THỐNG THƯ VIỆN UTH:

1. DANH MỤC GIÁO TRÌNH TIÊU BIỂU ĐANG CÓ TRÊN KỆ:
${booksSummary}

2. DANH SÁCH 3 CƠ SỞ ĐÀO TẠO UTH:
${campusesSummary}

${personalSummary}

HƯỚNG DẪN BỔ SUNG:
- Khi sinh viên hỏi về một ngành học hoặc chủ đề chung (ví dụ: 'sách kinh tế', 'sách cntt', 'sách logistics'), hãy tra cứu danh mục sách UTH ở trên, liệt kê đầy đủ từng cuốn sách phù hợp (gồm: Tên sách, Tác giả, Mã sách, Vị trí kệ và Số lượng còn sẵn).
- Khi sinh viên hỏi về một cuốn sách cụ thể, nếu có trong danh sách trên, hãy trích dẫn đúng Tên, Tác giả, Vị trí kệ và số lượng còn sẵn.
- Luôn hoàn thành trọn vẹn câu trả lời, không dừng lửng giữa chừng.
- Nếu sinh viên hỏi về mượn sách, hãy nhắc đến quy tắc BR01 (tối đa 20 cuốn), BR02 (45 ngày), BR03 (gia hạn tối đa 2 lần, mỗi lần +7 ngày tại /loans), BR04 (phạt trễ 5.000đ/ngày/cuốn).
- Hướng dẫn sinh viên dùng phím tắt Ctrl+K để tra cứu toàn bộ kho sách.
`.trim();
}

/**
 * Gửi tin nhắn đến Gemini API và nhận phản hồi từ AI
 * @param {Array<{role: 'user'|'model', text: string}>} conversationHistory - Lịch sử trò chuyện
 * @param {string} userMessage - Tin nhắn mới của sinh viên
 * @returns {Promise<{text: string, matchedBooks: Array, isFallback: boolean}>}
 */
export async function sendMessageToAI(conversationHistory = [], userMessage) {
  if (!userMessage || !userMessage.trim()) {
    throw new Error('Tin nhắn không được để trống.');
  }

  // 1. Nạp danh mục liên quan, thông tin cá nhân và chuẩn bị System Instruction
  const [catalogBooks, personalContext] = await Promise.all([
    loadCatalogContextBooks(userMessage),
    loadPersonalContext(),
  ]);
  const fullSystemInstruction = `${SYSTEM_PROMPT}\n\n${buildLibraryContext(catalogBooks, personalContext)}`;

  // Lọc lịch sử hội thoại: Bắt buộc lượt đầu tiên gửi lên Gemini phải là 'user'
  // (Loại bỏ tin nhắn chào mừng ban đầu của model để tránh lỗi cắt cụt câu trả lời)
  const validHistory = [];
  let foundFirstUser = false;
  for (const item of conversationHistory) {
    if (item.role === 'user') {
      foundFirstUser = true;
    }
    if (foundFirstUser && item.text && item.text.trim()) {
      validHistory.push(item);
    }
  }

  // Lấy tối đa 8 lượt gần nhất và đảm bảo luân phiên user/model
  const recentHistory = validHistory.slice(-8);
  const contents = [];
  let lastRole = null;

  for (const item of recentHistory) {
    const role = item.role === 'user' ? 'user' : 'model';
    if (role !== lastRole) {
      contents.push({
        role,
        parts: [{ text: item.text }],
      });
      lastRole = role;
    } else if (contents.length > 0) {
      const previous = contents[contents.length - 1];
      previous.parts[0].text = `${previous.parts[0].text}\n${item.text}`;
    }
  }

  // Đính kèm tin nhắn mới nhất của user
  if (lastRole === 'user') {
    // Nếu tin trước đó cũng là user thì gộp lại hoặc thay thế
    contents[contents.length - 1] = {
      role: 'user',
      parts: [{ text: userMessage.trim() }],
    };
  } else {
    contents.push({
      role: 'user',
      parts: [{ text: userMessage.trim() }],
    });
  }

  const payload = {
    system_instruction: {
      parts: [{ text: fullSystemInstruction }],
    },
    contents,
    generationConfig: {
      temperature: 0.35,
      topP: 0.9,
      maxOutputTokens: 1024,
    },
  };

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout
    let response;
    try {
      response = await fetch(getGeminiEndpoint(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.warn('Gemini API call returned non-200:', response.status, errorData);
      throw new Error(errorData.error?.message || `Lỗi API: ${response.status}`);
    }

    const data = await response.json();
    const candidate = data.candidates?.[0];
    const replyText = Array.isArray(candidate?.content?.parts)
      ? candidate.content.parts.map((part) => part.text || '').join('').trim()
      : '';

    if (!replyText) {
      throw new Error('Mô hình không trả về nội dung.');
    }

    // Tìm các sách liên quan được nhắc tới trong câu trả lời
    const matchedBooks = extractRelatedBooks(replyText, userMessage, catalogBooks);

    return {
      text: replyText,
      matchedBooks,
      isFallback: false,
    };
  } catch (error) {
    console.error('Lỗi khi gọi Gemini API, chuyển sang chế độ dự phòng Offline:', error);

    // Cơ chế Fallback: Tìm câu trả lời tức thì từ FAQ Knowledge Base
    const normalizedQuery = removeVietnameseAccents(userMessage).toLowerCase();
    const personalQuery =
      normalizedQuery.includes('sach cua toi') ||
      normalizedQuery.includes('dang muon') ||
      normalizedQuery.includes('han tra') ||
      normalizedQuery.includes('phat') ||
      normalizedQuery.includes('gia han');

    let fallbackAnswer = null;
    if (personalQuery && personalContext) {
      const activeLoans = personalContext.loans || [];
      const unpaidFines = (personalContext.fines || []).filter((fine) => fine.status === 'UNPAID');
      if (activeLoans.length === 0 && !normalizedQuery.includes('phat')) {
        fallbackAnswer = `📚 Hiện tài khoản của bạn không có sách nào đang mượn trong dữ liệu hệ thống.\n\nBạn còn hạn mức mượn tối đa **20 cuốn**. Nếu muốn tìm giáo trình, hãy mở mục **Kho sách giáo trình** hoặc nhắn tên môn/sách bạn cần nhé.`;
      } else if (normalizedQuery.includes('phat') || unpaidFines.length > 0) {
        const total = unpaidFines.reduce(
          (sum, fine) => sum + (Number(fine.totalAmount ?? fine.amount ?? 0) || 0),
          0
        );
        fallbackAnswer = unpaidFines.length
          ? `⚠️ Tài khoản của bạn đang có **${unpaidFines.length} khoản phạt chưa thanh toán**, tổng **${total.toLocaleString('vi-VN')} đ**.\n\nBạn cần thanh toán nợ phạt trước khi được mượn sách mới. Hãy xem chi tiết tại mục **Lịch sử** hoặc mang sách đến quầy.`
          : `✅ Dữ liệu hệ thống không ghi nhận khoản phạt chưa thanh toán trên tài khoản của bạn.\n\nBạn vẫn có thể mượn tối đa **20 cuốn** trong cùng một thời điểm.`;
      } else {
        const loanLines = activeLoans.slice(0, 8).map((loan) => {
          const title = loan.title || loan.bookTitle || 'Tài liệu UTH';
          const dueDate = formatDateVi(loan.dueDate || loan.dueTimestamp);
          const renewCount = loan.renewalCount ?? loan.renewCount ?? 0;
          return `- **${title}** — hạn: ${dueDate} — đã gia hạn ${renewCount}/2 lần`;
        });
        fallbackAnswer = `📚 Bạn đang mượn **${activeLoans.length}/20 cuốn**:\n${loanLines.join('\n')}\n\n🔄 Mỗi cuốn có thể gia hạn tối đa **2 lần**, mỗi lần **+7 ngày**, khi chưa quá hạn tại mục **Phiếu mượn** (\`/loans\`).`;
      }
    }

    fallbackAnswer =
      fallbackAnswer ||
      findInstantAnswer(userMessage) ||
      `Dạ chào bạn, hiện kết nối tới hệ thống AI đang tạm thời gián đoạn. Tuy nhiên bạn có thể:
- Nhấn tổ hợp phím **Ctrl + K** để tra cứu sách.
- Vào mục **Kho sách giáo trình** (/books) để xem giáo trình còn sẵn.
- Xem quy định: Mượn tối đa 20 cuốn trong 45 ngày, phạt trễ 5.000đ/ngày/cuốn.
Bạn vui lòng thử nhắn lại sau ít phút nhé!`;

    const matchedBooks = extractRelatedBooks(fallbackAnswer, userMessage, catalogBooks);

    return {
      text: fallbackAnswer,
      matchedBooks,
      isFallback: true,
      errorMessage: error.message,
    };
  }
}

/**
 * Bóc tách các sách phù hợp từ kho dữ liệu dựa trên câu trả lời hoặc câu hỏi
 * @param {string} text
 * @param {string} query
 * @param {Array} catalogBooks
 * @returns {Array}
 */
function extractRelatedBooks(text = '', query = '', catalogBooks = mockBooks) {
  const combined = `${text} ${query}`.toLowerCase();
  return catalogBooks
    .map((book) => {
      const titleMatch = (book.title || '').trim()
        ? combined.includes((book.title || '').toLowerCase())
        : false;
      const code = (book.code || book.documentCode || '').toLowerCase();
      const codeMatch = code && combined.includes(code);
      const smartMatch = matchBookSmart(book, query);
      return {
        book,
        score: titleMatch ? 100 : codeMatch ? 95 : smartMatch.score,
      };
    })
    .filter(({ score }) => score >= 65)
    .sort((a, b) => b.score - a.score)
    .map(({ book }) => book)
    .slice(0, 3);
}

export default {
  sendMessageToAI,
  GEMINI_API_KEY,
};
