/**
 * Bộ tri thức và FAQ cho Trợ lý ảo AI - Thư viện UTH
 * Đồng bộ hoàn toàn với hệ thống hiện tại (12 chuyên ngành, 12 kệ A1–D3, BR01–BR08, 3 cơ sở)
 */

export const BOT_NAME = 'Thủ thư số UTH';

/**
 * Các nút gợi ý câu hỏi nhanh (Quick Prompts)
 */
export const QUICK_SUGGESTIONS = [
  { id: 'rules', label: '📖 Quy định mượn sách' },
  { id: 'campus', label: '📍 Giờ mở cửa 3 cơ sở' },
  { id: 'renew', label: '🔄 Cách gia hạn online' },
  { id: 'fine', label: '⚠️ Phạt trễ hạn bao nhiêu?' },
  { id: 'pickngo', label: '⚡ Lấy sách Pick & Go' },
  { id: 'return_ticket', label: '📦 Hẹn trả sách QR' },
  { id: 'it_books', label: '💻 Sách Công nghệ thông tin' },
];

/**
 * Ngân hàng câu hỏi FAQ định sẵn (Rule-based instant match)
 */
export const FAQ_DATA = [
  {
    keywords: ['quy định', 'mượn bao nhiêu', 'mượn mấy cuốn', 'hạn mức', 'thời hạn mượn', 'br01', 'br02'],
    answer: `📚 **Quy định mượn sách:**
- Tối đa **20 cuốn** cùng lúc (không mượn trùng 1 đầu sách).
- Thời hạn: **45 ngày** kể từ khi nhận sách.
- Gia hạn: tối đa **1 lần (+45 ngày)** khi chưa quá hạn.
- Tài khoản còn nợ phạt sẽ tạm khóa mượn mới.`,
  },
  {
    keywords: [
      'lấy sách ở cơ sở',
      'mượn ở cơ sở',
      'cơ sở khác',
      'khác cơ sở',
      'liên cơ sở',
      'chuyển sách',
      'luân chuyển',
      'trả khác cơ sở',
      'mượn cs1 trả cs3',
      'mượn cs1 trả cs2',
    ],
    answer: `Chào bạn! Nếu bạn đang ở một cơ sở (ví dụ **CS1**) mà muốn lấy sách đang còn ở cơ sở khác (ví dụ **CS3 – Quận 12**) thì **hoàn toàn được** nha, nhưng thư viện hiện **chưa có dịch vụ tự động luân chuyển sách giữa các cơ sở**.

Cách làm rất đơn giản:
- Khi đặt mượn **Pick & Go** (\`/checkout\`), bạn chọn cơ sở nhận là đúng cơ sở đang còn sách (ví dụ **CS3**) rồi đến trực tiếp cơ sở đó nhận sách.
- Lưu ý nhỏ: **mượn ở cơ sở nào thì bắt buộc phải trả về đúng cơ sở đó** (không trả chéo cơ sở và không gộp sách từ nhiều cơ sở vào chung 1 phiếu hẹn trả).`,
  },
  {
    keywords: ['cơ sở', 'ở đâu', 'địa chỉ', 'mở cửa', 'giờ làm việc', 'đóng cửa', 'cs1', 'cs2', 'cs3'],
    answer: `🏢 **3 Cơ sở Thư viện UTH (Thứ 2 – Thứ 7):**
- **CS1 (Bình Thạnh):** Số 2 Võ Oanh · **07:30 – 20:30** · (028) 3899 2862 (104)
- **CS2 (Thủ Đức):** Số 10 Đường số 12, An Khánh · **07:30 – 17:00** · (028) 3899 2862 (106)
- **CS3 (Quận 12):** Số 70 Tô Ký · **07:30 – 17:00** · (028) 3899 2862 (108)

💡 Ca nhận sách buổi tối (17:30 – 20:00) chỉ có ở **CS1**.
📧 Email hỗ trợ: **thuvienuth@gmail.com**`,
  },
  {
    keywords: ['gia hạn', 'thêm ngày', 'hết hạn', 'br03'],
    answer: `🔄 **Cách gia hạn sách:**
1. Vào **Sách đang mượn** (\`/loans\`).
2. Bấm **Gia hạn** ở cuốn sách cần thêm thời gian (+45 ngày).

⚠️ Chỉ gia hạn tối đa **1 lần** và khi sách **chưa quá hạn**.`,
  },
  {
    keywords: ['phạt', 'trễ hạn', 'quá hạn', 'bao nhiêu tiền', '5000', 'hư hại', 'mất sách', 'br04', 'br07'],
    answer: `⚠️ **Phí phạt quá hạn & hư hại:**
- Trễ hạn: **5.000 VNĐ / ngày / cuốn**.
- Hư hại hoặc mất sách: thu theo biên lai tại quầy.
- Xem và đóng phạt tại **Lịch sử mượn trả** (\`/history\`).`,
  },
  {
    keywords: ['pick & go', 'pick and go', 'lấy sách', 'nhận sách', 'đặt mượn', '30 giây', 'br05'],
    answer: `⚡ **Nhận sách nhanh Pick & Go:**
1. Thêm sách vào **Giỏ mượn** (tối đa **20 cuốn**).
2. Vào \`/checkout\`, chọn cơ sở, ngày và giờ hẹn nhận.
3. Lưu **mã QR** rồi đến quầy quét để nhận sách.

⏰ Đơn được giữ tối đa **48 giờ**.`,
  },
  {
    keywords: ['hẹn trả', 'phiếu trả', 'trả sách', 'rt-', 'br06'],
    answer: `📦 **Cách hẹn trả sách:**
1. Vào **Sách đang mượn** (\`/loans\`), chọn sách cần trả.
2. Chọn ngày hẹn trả:
   - Chưa quá hạn: không quá ngày hạn trả.
   - Đã quá hạn: trong vòng **tối đa 3 ngày**.
3. Mang sách và mã QR (\`RT-...\`) đến quầy để trả.`,
  },
  {
    keywords: ['hủy đơn', 'huy don', 'cancel'],
    answer: `🗑️ **Hủy đơn mượn:**
- Hủy được khi chưa nhận sách ngay tại **Sách đang mượn** (\`/loans\`).
- Sách sẽ tự cộng lại vào kho ngay sau khi hủy.
- Đã nhận sách rồi thì mang ra quầy làm thủ tục trả.`,
  },
  {
    keywords: ['phiên quét', 'hết hạn qr', 'mã qr', 'trạm quét', 'br08'],
    answer: `📱 **Phiên quét QR tại quầy:**
- Mỗi phiên có hiệu lực **30 phút**.
- Hết hạn thì mở lại mã QR hoặc nhờ thủ thư tạo phiên mới.`,
  },
  {
    keywords: ['chuyên ngành', 'kệ sách', 'vị trí kệ', '12 ngành', 'đề xuất', 'recommend'],
    answer: `🧭 **Sơ đồ 12 kệ sách A1–D3:**
- **Tầng 1:** \`A1\` CNTT · \`A2\` Điện - ĐT · \`A3\` Cơ khí - Ô tô
- **Tầng 2:** \`B1\` Logistics · \`B2\` KT Vận tải · \`B3\` Hàng hải
- **Tầng 3:** \`C1\` Xây dựng · \`C2\` KT Xây dựng · \`C3\` Môi trường
- **Tầng 4:** \`D1\` KH Cơ bản · \`D2\` Ngoại ngữ · \`D3\` Chính trị - Luật`,
  },
  {
    keywords: ['tìm kiếm', 'phím tắt', 'ctrl k', 'cách tìm', 'hình thức tài liệu', 'giáo trình chính', 'sách tham khảo'],
    answer: `🔍 **Tìm sách nhanh:**
- Gõ tên sách, tác giả hoặc mã sách vào ô tìm kiếm (hỗ trợ không dấu).
- Vào **Kho sách** (\`/books\`) để lọc theo ngành, loại tài liệu, cơ sở (CS1–CS3) và sách còn sẵn.`,
  },
];

/**
 * Hàm tìm kiếm câu trả lời nhanh từ tri thức có sẵn
 * @param {string} query
 * @returns {string|null}
 */
export function matchInstantAnswer(query) {
  if (!query || typeof query !== 'string') return null;
  const normalize = (text) =>
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9+\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const normalizedQuery = ` ${normalize(query)} `;
  const scores = FAQ_DATA.map((item, index) => {
    let score = 0;
    for (const keyword of item.keywords) {
      const normalizedKeyword = normalize(keyword);
      if (!normalizedKeyword || !normalizedQuery.includes(` ${normalizedKeyword} `)) {
        continue;
      }
      if (/^br0[1-8]$/.test(normalizedKeyword)) {
        score += 8;
        continue;
      }
      const wordCount = normalizedKeyword.split(/\s+/).length;
      const isGenericKeyword = ['ma qr', 'sach', 'tai lieu'].includes(normalizedKeyword);
      score += isGenericKeyword
        ? 0.5
        : wordCount * 2 + Math.min(normalizedKeyword.length, 24) / 24;
    }
    return { item, index, score };
  })
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score);

  if (scores.length === 0) return null;
  const [best, second] = scores;
  if (second && best.score - second.score < 0.25) {
    return { ambiguous: true, answer: null, intentIds: [best.index, second.index] };
  }
  return {
    ambiguous: false,
    answer: best.item.answer,
    intentId: best.index,
    confidence: best.score,
  };
}

export function findInstantAnswer(query) {
  const match = matchInstantAnswer(query);
  return match && !match.ambiguous ? match.answer : null;
}
