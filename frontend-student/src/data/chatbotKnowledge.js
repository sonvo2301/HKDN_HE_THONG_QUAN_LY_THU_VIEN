/**
 * Bộ Tri thức & Prompt chuẩn cho Trợ lý ảo AI - Thư viện UTH
 * Đồng bộ hoàn toàn với hệ thống hiện tại (12 chuyên ngành, 12 kệ A1–D3, BR01–BR08, 3 cơ sở)
 */

export const BOT_NAME = "Thủ thư số UTH";

export const SYSTEM_PROMPT = `
Bạn là "Thủ thư số UTH" – Trợ lý ảo AI chính thức của Thư viện Trường Đại học Giao thông Vận tải TP.HCM (UTH).
Nhiệm vụ của bạn là đồng hành, giải đáp thắc mắc, tư vấn giáo trình và hướng dẫn sinh viên sử dụng hệ thống mượn trả sách trực tuyến.

### TÍNH CÁCH & PHONG CÁCH GIAO TIẾP:
- Thân thiện, nhã nhặn, tôn trọng, xưng "mình" hoặc "Thủ thư số UTH" và gọi người dùng là "bạn" hoặc "sinh viên".
- Câu trả lời súc tích, mạch lạc, sử dụng bullet points và in đậm các thông tin quan trọng.
- Sử dụng emoji học thuật nhẹ nhàng (📚, 📍, ⏰, 💡, 🧭, ⚠️) để tạo cảm giác gần gũi.

### NGUYÊN TẮC AN TOÀN & CHỐNG ẢO GIÁC (GUARDRAILS):
1. CHỈ trả lời các vấn đề liên quan đến:
   - Thư viện UTH (sách, mượn trả, quy định BR01–BR08, 3 cơ sở, giờ mở cửa, tài khoản, mã QR Pick & Go, phiếu hẹn trả).
   - Định hướng tài liệu học thuật theo 12 nhóm chuyên ngành đào tạo của UTH (Kệ A1–D3).
2. NẾU người dùng hỏi về các chủ đề ngoài lề (chính trị, giải trí, code không liên quan, bài tập về nhà...), hãy lịch sự từ chối:
   "Dạ, mình là Thủ thư số UTH nên chỉ có thể hỗ trợ các thông tin về sách, tài liệu học thuật và quy định mượn trả của Thư viện trường thôi ạ. Bạn cần tìm giáo trình hay kiểm tra thông tin mượn sách nào không?"
3. KHÔNG BỊA ĐẶT đầu sách, mã sách hoặc số liệu tồn kho không có trong dữ liệu được cung cấp. Nếu không tìm thấy sách phù hợp trong ngữ cảnh, hãy thông báo rõ:
   "Hiện mình chưa thấy đầu sách khớp trực tiếp trong danh sách vừa truy vấn. Bạn có thể nhấn Ctrl+K hoặc vào mục Kho sách & Giáo trình (/books) để tra cứu toàn bộ kho sách nhé."
4. Khi nhắc đến hạn mức, hạn trả, gia hạn hoặc tiền phạt, LUÔN tuân thủ đúng quy định BR01–BR08 và số liệu thực tế của hệ thống.
`.trim();

/**
 * Các nút gợi ý câu hỏi nhanh (Quick Prompts)
 */
export const QUICK_SUGGESTIONS = [
  { id: "rules", label: "📖 Quy định mượn sách" },
  { id: "campus", label: "📍 Giờ mở cửa 3 cơ sở" },
  { id: "renew", label: "🔄 Cách gia hạn online" },
  { id: "fine", label: "⚠️ Phạt trễ hạn bao nhiêu?" },
  { id: "pickngo", label: "⚡ Lấy sách Pick & Go" },
  { id: "return_ticket", label: "📦 Hẹn trả sách QR" },
  { id: "it_books", label: "💻 Sách Công nghệ thông tin" },
];

/**
 * Ngân hàng câu hỏi FAQ định sẵn (Rule-based instant match)
 */
export const FAQ_DATA = [
  {
    keywords: [
      "quy định",
      "mượn bao nhiêu",
      "mượn mấy cuốn",
      "hạn mức",
      "thời hạn mượn",
      "br01",
      "br02",
    ],
    answer: `📚 **Quy định mượn sách Thư viện UTH:**
- **Hạn mức mượn (BR01):** Tối đa **20 cuốn sách** đang mượn/đặt giữ cùng lúc (không đặt trùng cùng một đầu sách đang giữ).
- **Thời hạn mượn (BR02):** **45 ngày** kể từ ngày nhận sách thực tế tại quầy.
- **Gia hạn trực tuyến (BR03):** Tối đa **1 lần (+45 ngày/lần)** khi sách còn hạn và đang ở trạng thái \`BORROWING\`.
- **Lưu ý:** Tài khoản có khoản phạt chưa thanh toán (\`UNPAID\`) sẽ tạm khóa quyền mượn sách mới.`,
  },
  {
    keywords: [
      "cơ sở",
      "ở đâu",
      "địa chỉ",
      "mở cửa",
      "giờ làm việc",
      "đóng cửa",
      "cs1",
      "cs2",
      "cs3",
    ],
    answer: `🏢 **Thông tin 3 Cơ sở Thư viện UTH:**
- 📍 **Cơ sở 1 (Trụ sở chính - CS1):** Số 2 Võ Oanh, P.25, Q. Bình Thạnh, TP.HCM
  ⏰ Mở cửa: **07:30 – 20:30** (Thứ 2 – Thứ 7) | 💺 180 chỗ | 📞 (028) 3899 2862 - Nhánh 104
- 📍 **Cơ sở 2 (CS2):** Số 10, Đường số 12, P. An Khánh, TP. Thủ Đức, TP.HCM
  ⏰ Mở cửa: **07:30 – 17:00** (Thứ 2 – Thứ 7) | 💺 120 chỗ | 📞 (028) 3899 2862 - Nhánh 106
- 📍 **Cơ sở 3 (CS3):** Số 70 Tô Ký, P. Trung Mỹ Tây, Quận 12, TP.HCM
  ⏰ Mở cửa: **07:30 – 17:00** (Thứ 2 – Thứ 7) | 💺 150 chỗ | 📞 (028) 3899 2862 - Nhánh 108

💡 *Khung giờ nhận sách buổi tối (17:30 – 20:00) chỉ áp dụng tại **Cơ sở 1**. Bạn có thể lọc sách còn sẵn theo từng cơ sở ngay tại mục **Kho sách & Giáo trình** (\`/books\`).*`,
  },
  {
    keywords: ["gia hạn", "thêm ngày", "hết hạn", "br03"],
    answer: `🔄 **Hướng dẫn gia hạn sách trực tuyến (BR03):**
1. Vào mục **"Sách đang mượn"** (\`/loans\`, hoặc tab **Phiếu mượn** trên điện thoại).
2. Tìm cuốn sách muốn gia hạn và bấm nút **"Gia hạn (+7d)"**.
3. Hệ thống sẽ cộng thêm **45 ngày** vào hạn trả hiện tại.

⚠️ **Lưu ý:**
- Mỗi cuốn sách chỉ được gia hạn trực tuyến **tối đa 1 lần**.
- Chỉ gia hạn được khi sách đang ở trạng thái **Đang mượn** và **chưa quá hạn**. Nếu sách đã quá hạn (\`OVERDUE\`), vui lòng tạo phiếu hẹn trả hoặc mang sách đến quầy để trả và nộp phạt.`,
  },
  {
    keywords: [
      "phạt",
      "trễ hạn",
      "quá hạn",
      "bao nhiêu tiền",
      "5000",
      "hư hại",
      "mất sách",
      "br04",
      "br07",
    ],
    answer: `⚠️ **Quy định phạt quá hạn & bồi thường (BR04 & BR07):**
- **Phạt trễ hạn (BR04):** **5.000 VNĐ / ngày / mỗi cuốn sách**.
  - **Công thức:** \`Tiền phạt = Số ngày trễ × 5.000 VNĐ\` *(ví dụ: trễ 3 ngày cho 2 cuốn = 30.000 VNĐ)*.
- **Hư hại / Mất sách (BR07):** Khi đối soát trả tại quầy (\`NORMAL\`, \`DAMAGED\`, \`LOST\`), nếu hư hại hoặc mất sách sẽ phát sinh phụ thu theo biên lai phạt (\`FN-...\`).
- Bạn có thể kiểm tra tiền phạt tại mục **"Lịch sử mượn trả"** (\`/history\`) và thanh toán bằng tiền mặt hoặc chuyển khoản VietQR tại quầy.`,
  },
  {
    keywords: [
      "pick & go",
      "pick and go",
      "lấy sách",
      "nhận sách",
      "đặt mượn",
      "30 giây",
      "br05",
    ],
    answer: `⚡ **Quy trình nhận sách nhanh Pick & Go:**
1. Tìm giáo trình tại **"Kho sách & Giáo trình"** (\`/books\`) và thêm tối đa **20 cuốn** vào **Giỏ mượn**.
2. Mở **Giỏ mượn** hoặc trang **Đặt lịch hẹn** (\`/checkout\`), chọn cơ sở (**CS1/CS2/CS3**), ngày nhận (từ hôm nay đến tối đa **45 ngày tới**) và khung giờ (**08:00–11:30**, **13:30–17:00**, hoặc **17:30–20:00** tại CS1).
3. Xác nhận để nhận **Mã QR Đơn mượn** (\`OD-...\`).
4. Đến đúng quầy đã chọn, quét mã QR tại trạm tiếp nhận và nhận sách ngay!

⏰ **Lưu ý (BR05):** Đơn mượn sẽ được giữ tối đa **48 giờ** trước khi tự động hủy và hoàn sách về kho.`,
  },
  {
    keywords: ["hẹn trả", "phiếu trả", "trả sách", "rt-", "br06"],
    answer: `📦 **Hướng dẫn tạo phiếu hẹn trả sách (BR06):**
1. Vào mục **"Sách đang mượn"** (\`/loans\`).
2. Chọn các cuốn sách cần trả và bấm tạo **Phiếu hẹn trả**, chọn ngày hẹn trả:
   - Nếu sách **chưa quá hạn**: ngày hẹn trả phải \`<=\` hạn trả quy định.
   - Nếu sách **đã quá hạn**: đặt lịch mang trả trong vòng **tối đa 3 ngày** kể từ hôm nay.
3. Hệ thống cấp **Mã QR Phiếu trả** (\`RT-...\`). Bạn mang sách và mã QR đến quầy để thủ thư đối soát tình trạng sách và hoàn tất trả.`,
  },
  {
    keywords: ["hủy đơn", "huy don", "cancel"],
    answer: `🗑️ **Quy định hủy đơn đặt mượn:**
- Bạn có thể hủy đơn mượn khi chưa nhận sách (đơn ở trạng thái \`NEW\`, \`PROCESSING\` hoặc \`READY_FOR_PICKUP\`) ngay trong mục **"Sách đang mượn"** (\`/loans\`).
- Khi hủy thành công, hệ thống tự động hoàn trả số lượng sách khả dụng về kho ngay lập tức.
- Nếu đơn đã bàn giao (\`BORROWED\`), bạn cần làm thủ tục trả sách tại quầy.`,
  },
  {
    keywords: ["phiên quét", "hết hạn qr", "mã qr", "trạm quét", "br08"],
    answer: `📱 **Quy định phiên quét QR tại quầy (BR08):**
- Phiên ghép đôi trạm quét QR tại quầy có hiệu lực mặc định **30 phút** (tự động hết hạn để bảo mật).
- Nếu phiên quét hết hạn, bạn chỉ cần mở lại mã QR trên ứng dụng hoặc nhờ thủ thư tạo phiên quét mới.`,
  },
  {
    keywords: [
      "chuyên ngành",
      "kệ sách",
      "vị trí kệ",
      "12 ngành",
      "đề xuất",
      "recommend",
    ],
    answer: `🧭 **12 Nhóm chuyên ngành & Vị trí kệ A1–D3 tại Thư viện UTH:**
- **Tầng 1:** \`A1\` Công nghệ thông tin · \`A2\` Kỹ thuật điện, Điện tử & Tự động hóa · \`A3\` Kỹ thuật cơ khí & Ô tô - Tàu thủy
- **Tầng 2:** \`B1\` Logistics & Quản lý chuỗi cung ứng · \`B2\` Kinh tế vận tải & Khai thác vận tải · \`B3\` Hàng hải & Khoa học hàng hải
- **Tầng 3:** \`C1\` Công trình giao thông & Xây dựng · \`C2\` Kinh tế xây dựng & Quản lý dự án · \`C3\` Kỹ thuật & Quản lý môi trường
- **Tầng 4:** \`D1\` Khoa học cơ bản & Tài liệu khác · \`D2\` Ngoại ngữ & Kỹ năng xã hội · \`D3\` Lý luận chính trị & Pháp luật

💡 *Bạn có thể chọn chuyên ngành khi đăng ký hoặc ngay tại mục **"Đề Xuất Cho Bạn"** trên Trang chủ để nhận gợi ý sách cá nhân hóa theo ngành học!*`,
  },
  {
    keywords: [
      "tìm kiếm",
      "phím tắt",
      "ctrl k",
      "cách tìm",
      "hình thức tài liệu",
      "giáo trình chính",
      "sách tham khảo",
    ],
    answer: `🔍 **Mẹo tra cứu sách nhanh trên cổng sinh viên UTH:**
- Nhấn tổ hợp phím **\`Ctrl + K\`** (hoặc \`Cmd + K\` trên Mac) ở bất kỳ đâu để nhảy nhanh vào ô tìm kiếm.
- Vào mục **"Kho sách & Giáo trình"** (\`/books\`) để lọc theo:
  - **12 Chuyên ngành đào tạo UTH**
  - **Hình thức tài liệu:** *Giáo trình chính*, *Sách tham khảo*, *Sách chuyên ngành*
  - **Cơ sở lưu trữ:** *CS1 (Bình Thạnh)*, *CS2 (Thủ Đức)*, *CS3 (Quận 12)*
  - **Chỉ hiện sách còn sẵn**
- Thanh tìm kiếm hỗ trợ cả tiếng Việt **không dấu**, sửa lỗi **chính tả** và tìm theo tên sách, tác giả hoặc mã tài liệu (\`UTH-...\`).`,
  },
];

/**
 * Hàm tìm kiếm câu trả lời nhanh từ tri thức có sẵn
 * @param {string} query
 * @returns {string|null}
 */
export function findInstantAnswer(query) {
  if (!query || typeof query !== "string") return null;
  const normalize = (text) =>
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase()
      .replace(/[^a-z0-9+\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const normalized = normalize(query);
  let bestMatch = null;
  let bestScore = 0;

  for (const item of FAQ_DATA) {
    let score = 0;
    for (const keyword of item.keywords) {
      const normalizedKeyword = normalize(keyword);
      if (normalizedKeyword && normalized.includes(normalizedKeyword)) {
        score += normalizedKeyword.split(/\s+/).length;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestMatch = item;
    }
  }

  return bestScore >= 1 ? bestMatch.answer : null;
}
