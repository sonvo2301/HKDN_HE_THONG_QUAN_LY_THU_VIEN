import mockBooks from "../mockPCBooks.json";
import axiosClient from "./axiosClient";
import bookApi from "./bookApi";
import borrowApi from "./borrowApi";
import returnApi from "./returnApi";
import {
  findInstantAnswer,
  matchInstantAnswer,
} from "../data/chatbotKnowledge";
import { getAuthenticatedStudent } from "../utils/studentSession";
import {
  detectSearchIntent,
  extractCleanSearchTerms,
  matchBookSmart,
  normalizeUthCategory,
  removeVietnameseAccents,
} from "./aiSearchService";

/**
 * Service kết nối chatbot với API AI và dữ liệu Thư viện UTH.
 */

const createRequestId = () =>
  globalThis.crypto?.randomUUID?.() ||
  `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function rankCatalogBooks(catalogBooks, query) {
  return catalogBooks
    .map((book) => {
      const match = matchBookSmart(book, query);
      return { book, match };
    })
    .sort((a, b) => b.match.score - a.match.score)
    .map(({ book }) => book);
}

function filterMockCatalog(query, category) {
  let pool = [...mockBooks];
  if (category && category !== "ALL") {
    const targetNorm = normalizeUthCategory(category);
    const byCat = pool.filter((b) => {
      const bookCatNorm = normalizeUthCategory(b.category);
      return (
        String(b.category || "").toLowerCase() === category.toLowerCase() ||
        (targetNorm !== "ALL" && bookCatNorm === targetNorm)
      );
    });
    if (byCat.length > 0) pool = byCat;
  }
  return rankCatalogBooks(pool, query).slice(0, 25);
}

function formatCampusStockSummary(book) {
  const cs1 = book.cs1Quantity ?? book.campusStock?.CS1;
  const cs2 = book.cs2Quantity ?? book.campusStock?.CS2;
  const cs3 = book.cs3Quantity ?? book.campusStock?.CS3;
  if (cs1 !== undefined || cs2 !== undefined || cs3 !== undefined) {
    return `CS1: ${cs1 ?? 0}, CS2: ${cs2 ?? 0}, CS3: ${cs3 ?? 0}`;
  }
  return book.campus || book.campusCode || "CS1";
}

function formatShelfDisplay(book) {
  const shelf = book.shelfLocation || book.location || "A1";
  return String(shelf).toLowerCase().includes("kệ") ? shelf : `Kệ ${shelf}`;
}

async function loadCatalogContextBooks(userMessage = "", studentMajor = null) {
  const intent = detectSearchIntent(userMessage);
  const cleanTerms = extractCleanSearchTerms(userMessage);
  const normalizedMsg = removeVietnameseAccents(userMessage);
  const wantsRecommendation = /(goi y|de xuat|nen doc|chuyen nganh)/.test(
    normalizedMsg,
  );

  const detectedCategory = intent.category !== "ALL" ? intent.category : null;
  const categoryKeyword = detectedCategory
    ? removeVietnameseAccents(detectedCategory)
    : "";
  // Tránh truyền tên ngành làm search string khi đã lọc theo category (tránh 0 kết quả ở LIKE title/author)
  const effectiveSearch =
    cleanTerms && (!categoryKeyword || !categoryKeyword.includes(cleanTerms))
      ? cleanTerms
      : undefined;

  try {
    // 1. Nếu sinh viên xin gợi ý sách -> ưu tiên gọi /api/books/recommended
    if (
      wantsRecommendation &&
      typeof bookApi?.getRecommendedBooks === "function"
    ) {
      const recRes = await bookApi.getRecommendedBooks({
        category: detectedCategory || studentMajor || undefined,
        size: 8,
      });
      if (
        recRes &&
        Array.isArray(recRes.content) &&
        recRes.content.length > 0 &&
        !recRes.isFallback
      ) {
        return recRes.content;
      }
    }

    // 2. Truy vấn trực tiếp backend theo search + category
    if (effectiveSearch || detectedCategory) {
      const res = await bookApi.getBooks({
        search: effectiveSearch,
        category: detectedCategory || "ALL",
        size: 25,
      });
      if (
        res &&
        Array.isArray(res.content) &&
        res.content.length > 0 &&
        !res.isFallback
      ) {
        return rankCatalogBooks(res.content, cleanTerms || userMessage).slice(
          0,
          25,
        );
      }

      // Retry nới lỏng: chỉ theo chuyên ngành hoặc từ khóa đầu tiên nếu kết hợp quá chặt
      if (res && !res.isFallback && res.content?.length === 0) {
        if (detectedCategory) {
          const catRes = await bookApi.getBooks({
            category: detectedCategory,
            size: 25,
          });
          if (
            catRes &&
            Array.isArray(catRes.content) &&
            catRes.content.length > 0 &&
            !catRes.isFallback
          ) {
            return rankCatalogBooks(
              catRes.content,
              cleanTerms || userMessage,
            ).slice(0, 25);
          }
        }
        if (intent.keywords?.length > 0) {
          const kwRes = await bookApi.getBooks({
            search: intent.keywords[0],
            size: 25,
          });
          if (
            kwRes &&
            Array.isArray(kwRes.content) &&
            kwRes.content.length > 0 &&
            !kwRes.isFallback
          ) {
            return rankCatalogBooks(kwRes.content, userMessage).slice(0, 25);
          }
        }
      }
    }

    // 3. Truy vấn chung khi không có từ khóa sách cụ thể
    const defaultRes = await bookApi.getBooks({ size: 25 });
    if (
      defaultRes &&
      Array.isArray(defaultRes.content) &&
      defaultRes.content.length > 0 &&
      !defaultRes.isFallback
    ) {
      return rankCatalogBooks(defaultRes.content, userMessage).slice(0, 25);
    }
  } catch {
    // Fallback gracefully to bundled catalog when backend is unavailable
  }

  return filterMockCatalog(cleanTerms || userMessage, detectedCategory);
}

async function loadPersonalContext(flags) {
  const student = getAuthenticatedStudent();
  if (!student) return null;

  const needsLoans = !flags.isFineQuery && !flags.isOrderQuery && !flags.isReturnTicketQuery;
  const needsFines = flags.isFineQuery || needsLoans;
  const needsEligibility = flags.isFineQuery || needsLoans;
  let loans;
  let orders;
  let fines;
  let eligibility;
  let returnTickets;
  try {
    [loans, orders, fines, eligibility, returnTickets] = await Promise.all([
      needsLoans ? borrowApi.getMyLoans() : Promise.resolve([]),
      flags.isOrderQuery ? borrowApi.getMyOrders() : Promise.resolve([]),
      needsFines ? borrowApi.getMyFines() : Promise.resolve([]),
      needsEligibility
        ? borrowApi.checkStudentBorrowEligibility({ addingCount: 0 })
        : Promise.resolve(null),
      flags.isReturnTicketQuery ? returnApi.getMyReturnTickets() : Promise.resolve([]),
    ]);
  } catch {
    return { student, dataUnavailable: true };
  }

  return {
    student,
    loans: Array.isArray(loans) ? loans : [],
    orders: Array.isArray(orders) ? orders : [],
    fines: Array.isArray(fines) ? fines : [],
    eligibility,
    returnTickets: Array.isArray(returnTickets) ? returnTickets : [],
  };
}

function formatDateVi(value) {
  if (!value) return "chưa rõ";
  const datePart = String(value).slice(0, 10);
  const parts = datePart.split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : datePart;
}

function classifyQuery(userMessage = "") {
  const normalized = removeVietnameseAccents(userMessage).toLowerCase();
  const hasPossessivePersonal =
    /\b(cua toi|cua minh|cua em|tai khoan|ho so)\b/.test(normalized);
  const isGeneralPolicy =
    /(quy dinh|cach|huong dan|bao nhieu|cong thuc|br0[1-8]|tai sao|la gi)/.test(
      normalized,
    ) && !hasPossessivePersonal;

  const isPersonalAccountQuery =
    !isGeneralPolicy &&
    (/(sach cua toi|sach cua minh|sach cua em|dang muon|han tra|don muon|don dat|phieu tra|phieu hen tra|no phat|bi phat|gia han|han muc|quyen muon)/.test(
      normalized,
    ) ||
      (hasPossessivePersonal &&
        /(phieu|don|muon|tra|phat|han|sach)/.test(normalized)));

  const isFineQuery = /(phat|no phat|tien phat|bi phat)/.test(normalized);
  const isOrderQuery =
    /(don muon|don dat|pick & go|pick and go|ma qr nhan)/.test(normalized);
  const isReturnTicketQuery = /(phieu tra|phieu hen tra|hen tra|rt-)/.test(
    normalized,
  );
  const isBookQuery =
    /(sach|giao trinh|tai lieu|tim|goi y|de xuat|ke |chuyen nganh|tham khao)/.test(
      normalized,
    ) || detectSearchIntent(userMessage).matched;
  const clearlyOutsideLibrary =
    /(thoi tiet|tin tuc|du doan bong da|dich vien|dich tieng|viet code|lap trinh|chinh tri|giai tri|truyen cuoi|phim|ca si|keo bong da|datetime|ngay mai co mua)/.test(
      normalized
    );
  const isOutOfScope =
    clearlyOutsideLibrary &&
    !/(sach|giao trinh|tai lieu|thu vien|lop|nganh|hoc thuat)/.test(normalized);

  return {
    normalized,
    isPersonalAccountQuery,
    isFineQuery,
    isOrderQuery,
    isReturnTicketQuery,
    isBookQuery,
    isOutOfScope,
  };
}

function buildOfflinePersonalAnswer(personalContext, flags) {
  if (!personalContext) {
    return `🔐 Để mình kiểm tra sách đang mượn, đơn đặt Pick & Go, phiếu hẹn trả hoặc tiền phạt trên tài khoản của bạn, vui lòng **đăng nhập tài khoản sinh viên UTH** tại trang **Đăng nhập** (\`/login\`) trước nhé!`;
  }
  if (personalContext.dataUnavailable) {
    return "⚠️ Hiện chưa thể tải dữ liệu tài khoản của bạn. Mình không thể xác nhận sách đang mượn, đơn chờ hay khoản phạt; vui lòng thử lại sau.";
  }

  const {
    loans = [],
    orders = [],
    fines = [],
    eligibility,
    returnTickets = [],
  } = personalContext;
  const unpaidFines = fines.filter((fine) => fine.status === "UNPAID");
  const pendingOrders = orders.filter((o) =>
    ["NEW", "PROCESSING", "READY_FOR_PICKUP"].includes(o.status),
  );
  const pendingReturns = returnTickets.filter(
    (t) => t.status === "PENDING_RETURN",
  );

  if (flags.isFineQuery) {
    const total = unpaidFines.reduce(
      (sum, fine) => sum + (Number(fine.totalAmount ?? fine.amount ?? 0) || 0),
      0,
    );
    return unpaidFines.length
      ? `⚠️ Tài khoản của bạn đang có **${unpaidFines.length} khoản phạt chưa thanh toán**, tổng **${total.toLocaleString("vi-VN")} đ**.\n\nBạn cần thanh toán nợ phạt tại quầy (tiền mặt hoặc VietQR) để mở khóa quyền mượn sách mới (BR01). Chi tiết xem tại mục **Lịch sử mượn trả** (\`/history\`).`
      : `✅ Tài khoản của bạn hiện **không có khoản phạt chưa thanh toán**.\n\nBạn còn hạn mức mượn **${eligibility?.remainingQuota ?? Math.max(0, 20 - loans.length)}/20 cuốn** (BR01).`;
  }

  if (flags.isOrderQuery) {
    if (pendingOrders.length === 0) {
      return `⚡ Hiện tài khoản của bạn không có đơn đặt mượn Pick & Go nào đang chờ nhận.\n\nBạn có thể thêm giáo trình vào **Giỏ mượn** và hẹn lịch tại \`/checkout\` (hạn mức tối đa **20 cuốn**).`;
    }
    const orderLines = pendingOrders
      .slice(0, 6)
      .map(
        (o) =>
          `- **${o.orderCode || `OD-${o.id}`}** — Trạng thái: \`${o.status}\` — Ngày hẹn: ${formatDateVi(o.pickupDate)}`,
      );
    return `⚡ **Đơn đặt mượn Pick & Go đang chờ của bạn:**\n${orderLines.join("\n")}\n\n⏰ Lưu ý (BR05): Đơn sẵn sàng được giữ tại quầy tối đa **48 giờ**.`;
  }

  if (flags.isReturnTicketQuery) {
    if (pendingReturns.length === 0) {
      return `📦 Hiện bạn không có phiếu hẹn trả sách nào đang chờ đối soát.\n\nĐể tạo phiếu trả (\`RT-...\`), hãy vào mục **Sách đang mượn** (\`/loans\`), chọn sách và đặt ngày hẹn trả (BR06).`;
    }
    const ticketLines = pendingReturns
      .slice(0, 6)
      .map(
        (t) =>
          `- **${t.ticketCode || `RT-${t.id}`}** — Ngày hẹn trả: ${formatDateVi(t.scheduledReturnDate)} — Trạng thái: \`${t.status}\``,
      );
    return `📦 **Phiếu hẹn trả sách đang chờ của bạn:**\n${ticketLines.join("\n")}\n\nHãy mang sách và mã QR đến quầy để thủ thư đối soát hoàn tất trả.`;
  }

  if (loans.length === 0) {
    const unpaidNotice =
      unpaidFines.length > 0
        ? `\n\n⚠️ Lưu ý: Bạn đang có **${unpaidFines.length} khoản phạt chưa thanh toán**, vui lòng hoàn tất tại \`/history\` trước khi đặt mượn mới.`
        : "";
    return `📚 Hiện tài khoản của bạn không có sách nào đang mượn.\n\nBạn còn hạn mức mượn tối đa **20 cuốn** trong **45 ngày** (BR01–BR02).${unpaidNotice}`;
  }

  const loanLines = loans.slice(0, 8).map((loan) => {
    const title = loan.title || loan.bookTitle || "Tài liệu UTH";
    const dueDate = formatDateVi(loan.dueDate || loan.dueTimestamp);
    const renewCount = loan.renewalCount ?? loan.renewCount ?? 0;
    return `- **${title}** — hạn: ${dueDate} — đã gia hạn ${renewCount}/2 lần`;
  });

  const unpaidWarning =
    unpaidFines.length > 0
      ? `\n\n⚠️ Bạn đang có **${unpaidFines.length} khoản phạt chưa thanh toán** (\`UNPAID\`), hãy kiểm tra tại mục **Lịch sử mượn trả** (\`/history\`).`
      : "";

  return `📚 Bạn đang mượn **${loans.length}/20 cuốn**:\n${loanLines.join("\n")}\n\n🔄 Mỗi cuốn chưa quá hạn có thể gia hạn tối đa **2 lần**, mỗi lần **+7 ngày** tại mục **Sách đang mượn** (\`/loans\`).${unpaidWarning}`;
}

function buildOfflineBookSearchAnswer(
  userMessage,
  catalogBooks,
  personalContext,
) {
  const cleanTerms = extractCleanSearchTerms(userMessage);
  const intent = detectSearchIntent(userMessage);
  const normalizedMsg = removeVietnameseAccents(userMessage);
  const wantsRecommendation = /(goi y|de xuat|nen doc)/.test(normalizedMsg);

  let matches = catalogBooks.filter((book) => {
    if (intent.category !== "ALL") {
      const catNorm = normalizeUthCategory(book.category);
      if (
        catNorm === intent.category ||
        String(book.category || "").toLowerCase() ===
          intent.category.toLowerCase()
      ) {
        return true;
      }
    }
    return matchBookSmart(book, cleanTerms || userMessage).matched;
  });

  if (
    matches.length === 0 &&
    wantsRecommendation &&
    personalContext?.recommended?.length > 0
  ) {
    matches = personalContext.recommended;
  }

  if (matches.length === 0) {
    return null;
  }

  const topBooks = matches.slice(0, 5);
  const lines = topBooks.map((b) => {
    const code = b.code || b.documentCode || `UTH-${b.id}`;
    const docType = b.documentType || b.type || "Giáo trình chính";
    const avail = b.availableQuantity ?? 0;
    return `- **${b.title}** (${b.author}) · Mã: \`${code}\` · ${docType} · ${formatShelfDisplay(b)} · Còn **${avail} cuốn** (${formatCampusStockSummary(b)})`;
  });

  const heading =
    intent.category !== "ALL"
      ? `📚 **Tài liệu phù hợp ngành ${intent.category}:**`
      : `📚 **Kết quả tra cứu trong kho sách UTH:**`;

  return `${heading}\n${lines.join("\n")}\n\n💡 Bấm vào thẻ sách gợi ý bên dưới để xem chi tiết hoặc nhấn **Ctrl + K** để tìm thêm trong **Kho sách & Giáo trình** (\`/books\`).`;
}

/**
 * Gửi tin nhắn đến backend AI API và nhận phản hồi
 * @param {Array<{role: 'user'|'model', text: string}>} conversationHistory - Lịch sử trò chuyện
 * @param {string} userMessage - Tin nhắn mới của sinh viên
 * @returns {Promise<{text: string, matchedBooks: Array, isFallback: boolean}>}
 */
export async function sendMessageToAI(conversationHistory = [], userMessage) {
  if (!userMessage || !userMessage.trim()) {
    throw new Error("Tin nhắn không được để trống.");
  }

  const flags = classifyQuery(userMessage);

  // Câu hỏi FAQ chung được trả lời tức thì, không cần gọi Gemini và không phụ thuộc API key.
  if (!flags.isPersonalAccountQuery) {
    const instantMatch = matchInstantAnswer(userMessage);
    if (instantMatch?.ambiguous) {
      return {
        text: "Mình thấy câu hỏi có thể thuộc nhiều chủ đề. Bạn muốn hỏi về quy định mượn, tiền phạt, gia hạn, Pick & Go hay phiếu hẹn trả?",
        matchedBooks: [],
        isFallback: false,
        source: 'instant',
        requestId: createRequestId(),
      };
    }
    if (instantMatch?.answer) {
      return {
        text: instantMatch.answer,
        matchedBooks: [],
        isFallback: false,
        source: 'instant',
        requestId: createRequestId(),
      };
    }
  }

  if (flags.isOutOfScope) {
    return {
      text: `Dạ, mình là **Thủ thư số UTH** nên chỉ hỗ trợ tra cứu sách, quy định thư viện và thông tin tài khoản sinh viên liên quan đến thư viện ạ. Bạn cần tìm giáo trình, kiểm tra đơn mượn hoặc xem quy định BR01–BR08 không?`,
      matchedBooks: [],
      isFallback: false,
      source: 'guardrail',
      requestId: createRequestId(),
    };
  }

  if (flags.isPersonalAccountQuery) {
    const personalContext = await loadPersonalContext(flags);
    return {
      text: buildOfflinePersonalAnswer(personalContext, flags),
      matchedBooks: [],
      isFallback: Boolean(personalContext?.dataUnavailable),
      isPrivate: true,
      source: 'personal',
      requestId: createRequestId(),
    };
  }

  const studentMajor = getAuthenticatedStudent()?.major || null;
  const catalogBooks = await loadCatalogContextBooks(userMessage, studentMajor);
  const matchedBooks = extractRelatedBooks("", userMessage, catalogBooks);
  const history = conversationHistory
    .filter((item) => !item.isPrivate && item.text?.trim())
    .slice(-8)
    .map(({ role, text }) => ({ role, text }));

  try {
    const response = await axiosClient.post('/ai/chat', {
      message: userMessage.trim(),
      history,
      bookIds: matchedBooks.slice(0, 8).map((book) => book.id),
    });
    const result = response?.data ?? response;
    if (!result?.text) {
      throw new Error('Máy chủ AI không trả về nội dung.');
    }
    return {
      ...result,
      text: appendVerifiedBookDetails(result.text, result.matchedBooks),
      isFallback: false,
    };
  } catch (error) {
    console.warn("Chuyển sang chế độ trợ lý cục bộ (Fallback):", error?.message || error);
    let fallbackAnswer = null;

    fallbackAnswer = findInstantAnswer(userMessage);

    if (!fallbackAnswer && flags.isBookQuery) {
      fallbackAnswer = buildOfflineBookSearchAnswer(
        userMessage,
        catalogBooks,
      );
    }

    if (!fallbackAnswer) {
      fallbackAnswer = `Dạ chào bạn, hiện kết nối tới Gemini AI đang tạm thời gián đoạn. Tuy nhiên bạn vẫn có thể:
- Nhấn tổ hợp phím **Ctrl + K** để tra cứu nhanh toàn bộ kho sách.
- Vào mục **Kho sách & Giáo trình** (\`/books\`) để lọc theo **12 chuyên ngành**, **3 hình thức tài liệu** và **3 cơ sở (CS1/CS2/CS3)**.
- Xem quy định: Mượn tối đa **20 cuốn** trong **45 ngày** (BR01–BR02), gia hạn **2 lần (+7 ngày/lần)** (BR03), phạt trễ **5.000đ/ngày/cuốn** (BR04).`;
    }

    const matchedBooks = extractRelatedBooks(
      fallbackAnswer,
      userMessage,
      catalogBooks,
    );

    return {
      text: fallbackAnswer,
      matchedBooks,
      isFallback: true,
      errorMessage: error?.message || 'Dịch vụ AI hiện không khả dụng.',
      source: 'fallback',
      requestId: createRequestId(),
    };
  }
}

export async function submitChatFeedback({ requestId, helpful, source }) {
  const response = await axiosClient.post('/ai/feedback', {
    requestId,
    helpful,
    source,
  });
  return response?.data ?? response;
}

/**
 * Bóc tách các sách phù hợp từ kho dữ liệu dựa trên câu trả lời hoặc câu hỏi
 */
function extractRelatedBooks(text = "", query = "", catalogBooks = mockBooks) {
  const combined = `${text} ${query}`.toLowerCase();
  const cleanTerms = extractCleanSearchTerms(query);
  const flags = classifyQuery(query);
  const intent = detectSearchIntent(query);

  return catalogBooks
    .map((book) => {
      const title = (book.title || "").trim();
      const titleMatch = title ? combined.includes(title.toLowerCase()) : false;
      const code = (book.code || book.documentCode || "").toLowerCase();
      const codeMatch = code && combined.includes(code);
      const smartMatch = matchBookSmart(book, cleanTerms || query);
      const catMatch =
        flags.isBookQuery &&
        intent.category !== "ALL" &&
        normalizeUthCategory(book.category) === intent.category
          ? 72
          : 0;

      const score = titleMatch
        ? 100
        : codeMatch
          ? 95
          : Math.max(smartMatch.score, catMatch);
      return { book, score };
    })
    .filter(({ score }) => score >= 65)
    .sort((a, b) => b.score - a.score)
    .map(({ book }) => book)
    .slice(0, 3);
}

function appendVerifiedBookDetails(text, books = []) {
  const details = books.slice(0, 4).map((book) => {
    const code = book.code || book.documentCode || `UTH-${book.id}`;
    const docType = book.documentType || book.type || "Tài liệu";
    const available = book.availableQuantity ?? 0;
    return `- **${book.title}** · Mã: \`${code}\` · ${docType} · ${formatShelfDisplay(book)} · Còn ${available} cuốn (${formatCampusStockSummary(book)})`;
  });

  return details.length
    ? `${text}\n\n📚 **Thông tin danh mục đã xác minh:**\n${details.join("\n")}`
    : text;
}

export default {
  sendMessageToAI,
  submitChatFeedback,
};
