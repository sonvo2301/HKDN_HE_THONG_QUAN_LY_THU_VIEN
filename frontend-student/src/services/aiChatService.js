import mockBooks from "../mockPCBooks.json";
import bookApi from "./bookApi";
import borrowApi from "./borrowApi";
import returnApi from "./returnApi";
import campusesData from "../data/campusesData";
import { SYSTEM_PROMPT, findInstantAnswer } from "../data/chatbotKnowledge";
import { getAuthenticatedStudent } from "../utils/studentSession";
import {
  detectSearchIntent,
  extractCleanSearchTerms,
  matchBookSmart,
  normalizeUthCategory,
  removeVietnameseAccents,
} from "./aiSearchService";

/**
 * Service kết nối Chatbot AI với Google Gemini API & Dữ liệu thực tế Thư viện UTH
 */

export const GEMINI_API_KEY = import.meta.env.VITE_GEMINI_API_KEY || '';
export const GEMINI_MODEL = import.meta.env.VITE_GEMINI_MODEL || 'gemini-2.0-flash-lite';
const getGeminiEndpoint = () =>
  `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

const SHELF_GUIDE = [
  "Tầng 1: A1 (Công nghệ thông tin) · A2 (Kỹ thuật điện, Điện tử & Tự động hóa) · A3 (Kỹ thuật cơ khí & Ô tô - Tàu thủy)",
  "Tầng 2: B1 (Logistics & Quản lý chuỗi cung ứng) · B2 (Kinh tế vận tải & Khai thác vận tải) · B3 (Hàng hải & Khoa học hàng hải)",
  "Tầng 3: C1 (Công trình giao thông & Xây dựng) · C2 (Kinh tế xây dựng & Quản lý dự án) · C3 (Kỹ thuật & Quản lý môi trường)",
  "Tầng 4: D1 (Khoa học cơ bản & Tài liệu khác) · D2 (Ngoại ngữ & Kỹ năng xã hội) · D3 (Lý luận chính trị & Pháp luật)",
];

let cachedFilterStats = null;
let cachedFilterStatsAt = 0;
const STATS_CACHE_TTL_MS = 60_000;

export function clearChatServiceCache() {
  cachedFilterStats = null;
  cachedFilterStatsAt = 0;
}

async function loadFilterStatsSafe() {
  const now = Date.now();
  if (cachedFilterStats && now - cachedFilterStatsAt < STATS_CACHE_TTL_MS) {
    return cachedFilterStats;
  }
  if (typeof bookApi?.getFilterStats !== "function") {
    return null;
  }
  try {
    const stats = await bookApi.getFilterStats();
    if (
      stats &&
      Array.isArray(stats.categories) &&
      stats.categories.length > 0
    ) {
      cachedFilterStats = stats;
      cachedFilterStatsAt = now;
      return stats;
    }
  } catch {
    // Bỏ qua nếu backend chưa sẵn sàng
  }
  return null;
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

async function loadPersonalContext() {
  const student = getAuthenticatedStudent();
  if (!student) return null;

  let loans;
  let orders;
  let fines;
  let eligibility;
  let returnTickets;
  let recommended;
  try {
    [loans, orders, fines, eligibility, returnTickets, recommended] =
      await Promise.all([
        borrowApi.getMyLoans(),
        borrowApi.getMyOrders(),
        borrowApi.getMyFines(),
        borrowApi.checkStudentBorrowEligibility({ addingCount: 0 }),
        returnApi.getMyReturnTickets(),
        typeof bookApi?.getRecommendedBooks === "function"
          ? bookApi.getRecommendedBooks({ size: 4 }).catch(() => null)
          : Promise.resolve(null),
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
    recommended: Array.isArray(recommended?.content) ? recommended.content : [],
  };
}

function formatDateVi(value) {
  if (!value) return "chưa rõ";
  const datePart = String(value).slice(0, 10);
  const parts = datePart.split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : datePart;
}

function buildPersonalContext(personalContext) {
  if (!personalContext) return "";
  if (personalContext.dataUnavailable) {
    return `DỮ LIỆU TÀI KHOẢN CÁ NHÂN CỦA ${personalContext.student.fullName || "sinh viên"} HIỆN CHƯA TẢI ĐƯỢC. Không suy đoán rằng sinh viên không có sách đang mượn, đơn chờ, hay khoản phạt; hãy thông báo dữ liệu chưa khả dụng và đề nghị thử lại sau.`;
  }

  const {
    student,
    loans = [],
    orders = [],
    fines = [],
    eligibility,
    returnTickets = [],
    recommended = [],
  } = personalContext;

  const activeLoans = loans.slice(0, 20).map((loan) => {
    const title = loan.title || loan.bookTitle || "Tài liệu UTH";
    const dueDate = loan.dueDate || loan.dueTimestamp;
    const renewCount = loan.renewalCount ?? loan.renewCount ?? 0;
    const status = loan.status || "BORROWING";
    const refCode =
      loan.code ||
      loan.documentCode ||
      loan.orderCode ||
      loan.borrowDetailId ||
      loan.id ||
      "—";
    const renewHint =
      loan.canRenew === false
        ? "Không thể gia hạn online"
        : `Đã gia hạn: ${renewCount}/2`;
    return `- ${title} | Mã: ${refCode} | Hạn: ${formatDateVi(dueDate)} | Trạng thái: ${status} | ${renewHint}`;
  });

  const pendingOrders = orders
    .filter((o) => ["NEW", "PROCESSING", "READY_FOR_PICKUP"].includes(o.status))
    .slice(0, 10)
    .map(
      (o) =>
        `- Đơn ${o.orderCode || o.id} | Trạng thái: ${o.status} | Ngày hẹn lấy: ${formatDateVi(o.pickupDate)}${o.note ? ` | Ghi chú: ${o.note}` : ""}`,
    );

  const pendingReturns = returnTickets
    .filter((t) => t.status === "PENDING_RETURN")
    .slice(0, 10)
    .map(
      (t) =>
        `- Phiếu trả ${t.ticketCode || t.id} | Ngày hẹn trả: ${formatDateVi(t.scheduledReturnDate)} | Trạng thái: ${t.status}`,
    );

  const unpaidFines = fines
    .filter((fine) => fine.status === "UNPAID")
    .slice(0, 10)
    .map(
      (fine) =>
        `- ${fine.fineCode ? `[${fine.fineCode}] ` : ""}${Number(fine.totalAmount ?? fine.amount ?? 0).toLocaleString("vi-VN")} đ (${fine.note || fine.reason || fine.description || "Tiền phạt trễ hạn"})`,
    );

  const recLines = recommended
    .slice(0, 4)
    .map(
      (b) =>
        `- "${b.title}" (${b.category || "UTH"}, ${formatShelfDisplay(b)}, Còn ${b.availableQuantity ?? 0} cuốn)`,
    );

  return `
4. NGỮ CẢNH CÁ NHÂN CỦA SINH VIÊN ĐANG ĐĂNG NHẬP:
- Họ tên: ${student.fullName || "Sinh viên UTH"}
- MSSV: ${student.studentId || "Chưa rõ"}
- Chuyên ngành: ${student.major || "Chưa cập nhật"}
- Số sách đang mượn/giữ: ${eligibility?.activeBorrowCount ?? activeLoans.length}/20
- Hạn mức còn lại: ${eligibility?.remainingQuota ?? Math.max(0, 20 - activeLoans.length)} cuốn
- Tình trạng quyền mượn: ${eligibility?.eligible ? "Đủ điều kiện" : eligibility?.reason || "Cần kiểm tra"}
- Sách đang mượn:
${activeLoans.length ? activeLoans.join("\n") : "- Không có sách đang mượn"}
- Đơn đặt mượn Pick & Go đang chờ xử lý:
${pendingOrders.length ? pendingOrders.join("\n") : "- Không có đơn chờ nhận"}
- Phiếu hẹn trả sách đang chờ đối soát:
${pendingReturns.length ? pendingReturns.join("\n") : "- Không có phiếu hẹn trả đang chờ"}
- Khoản phạt chưa thanh toán:
${unpaidFines.length ? unpaidFines.join("\n") : "- Không có nợ phạt"}
${recLines.length ? `- Gợi ý sách theo chuyên ngành của sinh viên:\n${recLines.join("\n")}` : ""}

Khi sinh viên hỏi về "sách của tôi", "đang mượn", "đơn đặt", "phiếu trả", "gia hạn", "hạn trả" hoặc "tiền phạt", hãy dùng đúng dữ liệu cá nhân ở trên. Không bịa số liệu nếu dữ liệu không có.
`.trim();
}

/**
 * Chuẩn bị ngữ cảnh tóm tắt kho sách, thống kê và 3 cơ sở để đưa vào System Instruction
 */
function buildLibraryContext(
  catalogBooks = mockBooks,
  personalContext = null,
  filterStats = null,
) {
  const booksSummary = catalogBooks
    .slice(0, 25)
    .map((b) => {
      const code = b.code || b.documentCode || `UTH-${b.id}`;
      const docType = b.documentType || b.type || "Giáo trình chính";
      const total = b.totalQuantity ?? b.quantity ?? b.availableQuantity ?? 0;
      const avail = b.availableQuantity ?? 0;
      return `- [Mã: ${code}] "${b.title}" | Tác giả: ${b.author} | Ngành: ${b.category} | Loại: ${docType} | ${formatShelfDisplay(b)} | Còn: ${avail}/${total} cuốn (${formatCampusStockSummary(b)})`;
    })
    .join("\n");

  const campusesSummary = campusesData
    .map(
      (c) =>
        `- ${c.name} (${c.code}): ${c.address} | Giờ: ${c.hours} (${c.schedule}) | ĐT: ${c.phone} | ${c.desc}`,
    )
    .join("\n");

  let statsSummary =
    "Kho thư viện UTH có 12 nhóm chuyên ngành (Kệ A1–D3) và 3 hình thức tài liệu (Giáo trình chính, Sách tham khảo, Sách chuyên ngành).";
  if (filterStats) {
    const catStats = (filterStats.categories || [])
      .map((c) => `${c.category} (${c.count ?? "?"} đầu sách)`)
      .join(", ");
    const docTypes = (filterStats.documentTypes || [])
      .map(
        (t) =>
          `${t.label || t.key}${t.count !== undefined ? ` (${t.count})` : ""}`,
      )
      .join(", ");
    const campusStats = (filterStats.campuses || [])
      .map(
        (c) =>
          `${c.label || c.key}${c.count !== undefined ? ` (${c.count} đầu sách còn sẵn)` : ""}`,
      )
      .join(", ");
    statsSummary = [
      filterStats.totalBooks
        ? `- Tổng số đầu sách trên hệ thống: ${filterStats.totalBooks} đầu sách`
        : null,
      catStats ? `- Phân bổ chuyên ngành: ${catStats}` : null,
      docTypes ? `- Hình thức tài liệu: ${docTypes}` : null,
      campusStats ? `- Tồn kho theo cơ sở: ${campusStats}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  }

  const personalSummary = buildPersonalContext(personalContext);

  return `
DƯỚI ĐÂY LÀ DỮ LIỆU THỰC TẾ TRONG HỆ THỐNG THƯ VIỆN UTH:

1. TỔNG QUAN KHO SÁCH & SƠ ĐỒ 12 KỆ A1–D3:
${statsSummary}
${SHELF_GUIDE.map((s) => `- ${s}`).join("\n")}

2. DANH MỤC TÀI LIỆU PHÙ HỢP TRONG KHO:
${booksSummary || "- Chưa có dữ liệu sách phù hợp truy vấn"}

3. DANH SÁCH 3 CƠ SỞ ĐÀO TẠO UTH:
${campusesSummary}

${personalSummary}

HƯỚNG DẪN BỔ SUNG:
- Khi sinh viên hỏi về một ngành học hoặc chủ đề, hãy tra cứu danh mục sách UTH ở mục 2, liệt kê rõ Tên sách, Tác giả, Mã sách, Hình thức tài liệu, Vị trí kệ và Số lượng còn sẵn (kèm CS1/CS2/CS3 nếu có).
- Luôn hoàn thành trọn vẹn câu trả lời, không dừng lửng giữa chừng.
- Tuân thủ đúng quy định: BR01 (tối đa 20 cuốn, khóa mượn nếu có nợ phạt UNPAID), BR02 (45 ngày), BR03 (gia hạn tối đa 1 lần, mỗi lần +45 ngày tại mục Sách đang mượn /loans), BR04 (phạt trễ 5.000đ/ngày/cuốn), BR05 (giữ đơn Pick & Go 48 giờ), BR06 (hẹn trả RT-...), BR07 (đối soát hư hại/mất sách), BR08 (phiên QR 30 phút).
- Hướng dẫn sinh viên dùng phím tắt Ctrl+K hoặc vào mục Kho sách & Giáo trình (/books) để lọc theo 12 chuyên ngành, hình thức tài liệu và 3 cơ sở.
`.trim();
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
    return `- **${title}** — hạn: ${dueDate} — đã gia hạn ${renewCount}/1 lần`;
  });

  const unpaidWarning =
    unpaidFines.length > 0
      ? `\n\n⚠️ Bạn đang có **${unpaidFines.length} khoản phạt chưa thanh toán** (\`UNPAID\`), hãy kiểm tra tại mục **Lịch sử mượn trả** (\`/history\`).`
      : "";

  return `📚 Bạn đang mượn **${loans.length}/20 cuốn**:\n${loanLines.join("\n")}\n\n🔄 Mỗi cuốn chưa quá hạn có thể gia hạn tối đa **1 lần**, mỗi lần **+45 ngày** tại mục **Sách đang mượn** (\`/loans\`).${unpaidWarning}`;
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
 * Gửi tin nhắn đến Gemini API và nhận phản hồi từ AI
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
    const instantAnswer = findInstantAnswer(userMessage);
    if (instantAnswer) {
      return {
        text: instantAnswer,
        matchedBooks: [],
        isFallback: false,
        source: 'instant',
      };
    }
  }

  if (flags.isOutOfScope) {
    return {
      text: `Dạ, mình là **Thủ thư số UTH** nên chỉ hỗ trợ tra cứu sách, quy định thư viện và thông tin tài khoản sinh viên liên quan đến thư viện ạ. Bạn cần tìm giáo trình, kiểm tra đơn mượn hoặc xem quy định BR01–BR08 không?`,
      matchedBooks: [],
      isFallback: false,
      source: 'guardrail',
    };
  }

  const personalContext = await loadPersonalContext();
  const [catalogBooks, filterStats] = await Promise.all([
    loadCatalogContextBooks(
      userMessage,
      personalContext?.student?.major || null,
    ),
    loadFilterStatsSafe(),
  ]);

  const fullSystemInstruction = `${SYSTEM_PROMPT}\n\n${buildLibraryContext(
    catalogBooks,
    personalContext,
    filterStats,
  )}`;

  // Lọc lịch sử hội thoại: Bắt buộc lượt đầu tiên gửi lên Gemini phải là 'user'
  const validHistory = [];
  let foundFirstUser = false;
  for (const item of conversationHistory) {
    if (item.role === "user") {
      foundFirstUser = true;
    }
    if (foundFirstUser && item.text && item.text.trim()) {
      validHistory.push(item);
    }
  }

  const recentHistory = validHistory.slice(-8);
  const contents = [];
  let lastRole = null;

  for (const item of recentHistory) {
    const role = item.role === "user" ? "user" : "model";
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

  if (lastRole === "user") {
    contents[contents.length - 1] = {
      role: "user",
      parts: [{ text: userMessage.trim() }],
    };
  } else {
    contents.push({
      role: "user",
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
    if (!GEMINI_API_KEY) {
      throw new Error("Chưa cấu hình VITE_GEMINI_API_KEY");
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    let response;
    try {
      response = await fetch(getGeminiEndpoint(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.warn(
        "Gemini API call returned non-200:",
        response.status,
        errorData,
      );
      throw new Error(
        errorData.error?.message || `Lỗi API: ${response.status}`,
      );
    }

    const data = await response.json();
    const candidate = data.candidates?.[0];
    const replyText = Array.isArray(candidate?.content?.parts)
      ? candidate.content.parts
          .map((part) => part.text || "")
          .join("")
          .trim()
      : "";

    if (!replyText) {
      throw new Error("Mô hình không trả về nội dung.");
    }

    const matchedBooks = extractRelatedBooks(
      replyText,
      userMessage,
      catalogBooks,
    );

    return {
      text: replyText,
      matchedBooks,
      isFallback: false,
      source: 'gemini',
    };
  } catch (error) {
    console.warn("Chuyển sang chế độ trợ lý cục bộ (Fallback):", error.message);

    const flags = classifyQuery(userMessage);
    let fallbackAnswer = null;

    if (flags.isPersonalAccountQuery) {
      fallbackAnswer = buildOfflinePersonalAnswer(personalContext, flags);
    }

    if (!fallbackAnswer) {
      fallbackAnswer = findInstantAnswer(userMessage);
    }

    if (!fallbackAnswer && flags.isBookQuery) {
      fallbackAnswer = buildOfflineBookSearchAnswer(
        userMessage,
        catalogBooks,
        personalContext,
      );
    }

    if (!fallbackAnswer) {
      fallbackAnswer = `Dạ chào bạn, hiện kết nối tới Gemini AI đang tạm thời gián đoạn. Tuy nhiên bạn vẫn có thể:
- Nhấn tổ hợp phím **Ctrl + K** để tra cứu nhanh toàn bộ kho sách.
- Vào mục **Kho sách & Giáo trình** (\`/books\`) để lọc theo **12 chuyên ngành**, **3 hình thức tài liệu** và **3 cơ sở (CS1/CS2/CS3)**.
- Xem quy định: Mượn tối đa **20 cuốn** trong **45 ngày** (BR01–BR02), gia hạn **1 lần (+45 ngày)** (BR03), phạt trễ **5.000đ/ngày/cuốn** (BR04).`;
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
      errorMessage: error.message,
      source: 'fallback',
    };
  }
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

export default {
  sendMessageToAI,
  clearChatServiceCache,
  GEMINI_API_KEY,
};
