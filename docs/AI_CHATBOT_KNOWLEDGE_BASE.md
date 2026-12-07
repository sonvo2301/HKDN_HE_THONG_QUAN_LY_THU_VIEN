# 🧠 BỘ TRI THỨC & HỆ THỐNG PROMPT CHO CHATBOT AI THƯ VIỆN UTH
## ĐỒNG BỘ HOÀN CHỈNH VỚI HỆ THỐNG HIỆN TẠI (NHÁNH `develop`)

> **Dự án:** Hệ thống Quản lý Mượn trả Sách Trực tuyến Thư viện ĐH Giao thông Vận tải TP.HCM (UTH)  
> **Tên trợ lý ảo:** Thủ thư số UTH (UTH Library AI Assistant)  
> **Phiên bản:** 2.0.0  
> **Ngôn ngữ:** Tiếng Việt (chính), Tiếng Anh (hỗ trợ)  

---

## 1. 🎭 ĐỊNH DANH & SYSTEM PROMPT CHUẨN (PERSONA & SYSTEM PROMPT)

```markdown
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
```

---

## 2. 📋 QUY TẮC NGHIỆP VỤ CỐT LÕI (CORE BUSINESS RULES - BR01 ĐẾN BR08)

| Mã BR | Tên quy tắc | Nội dung chi tiết | Giải đáp của Chatbot khi sinh viên hỏi |
| :---: | :--- | :--- | :--- |
| **BR01** | Hạn mức mượn & Khóa nợ phạt | Mỗi sinh viên được mượn/đặt giữ tối đa **20 cuốn sách** cùng lúc; không đặt trùng cùng đầu sách đang giữ. | Nếu đang giữ đủ 20 cuốn hoặc có khoản phạt chưa đóng (`UNPAID`), hệ thống chặn đặt mượn mới. |
| **BR02** | Thời hạn mượn tiêu chuẩn | **45 ngày** tính từ thời điểm sinh viên nhận sách thực tế tại quầy. | Sinh viên có 45 ngày để đọc và nghiên cứu tài liệu. |
| **BR03** | Gia hạn trực tuyến | Được gia hạn tối đa **2 lần**, mỗi lần tăng thêm **7 ngày**. | Thao tác tại mục **"Sách đang mượn"** (`/loans`, hoặc tab **Phiếu mượn** trên Mobile). Chỉ gia hạn được khi sách đang `BORROWING` và **chưa quá hạn**. |
| **BR04** | Tiền phạt trễ hạn | **5.000 VNĐ / ngày / cuốn sách**. | Công thức: $\text{Tiền phạt} = \text{Số ngày trễ} \times 5.000\text{ đ}$. Thanh toán tại quầy bằng tiền mặt (`CASH`) hoặc chuyển khoản (`TRANSFER`/VietQR). |
| **BR05** | Thời gian giữ đơn Pick & Go | **48 giờ** đối với đơn mượn chờ nhận (`OD-...`). | Sau 48 giờ nếu sinh viên không đến quét QR nhận sách, đơn sẽ tự động hủy và hoàn sách về kho. |
| **BR06** | Ràng buộc phiếu hẹn trả | Phiếu hẹn trả (`RT-...`) có hiệu lực đến ngày hẹn. | Chưa quá hạn: ngày hẹn `<=` hạn trả quy định. Đã quá hạn: hẹn trả trong vòng **tối đa 3 ngày** kể từ hôm nay. |
| **BR07** | Bồi thường hư hại / mất sách | Đối soát tình trạng sách khi trả (`NORMAL`, `DAMAGED`, `LOST`). | Nếu hư hại hoặc mất sách, thủ thư lập biên lai phạt (`FN-...`) kèm phụ thu hư hại. |
| **BR08** | Phiên quét mã QR | Phiên ghép đôi trạm quét tại quầy mặc định hết hạn sau **30 phút**. | Mở lại màn hình QR trên ứng dụng hoặc tạo phiên quét mới tại quầy nếu hết hạn. |

---

## 3. 🏢 THÔNG TIN 3 CƠ SỞ ĐÀO TẠO UTH (CAMPUSES INFO)

| Đặc điểm | Cơ sở 1 (Trụ sở chính) | Cơ sở 2 | Cơ sở 3 |
| :--- | :--- | :--- | :--- |
| **Mã cơ sở** | `CS1` | `CS2` | `CS3` |
| **Địa chỉ** | Số 2, Đường Võ Oanh, P.25, Q. Bình Thạnh, TP.HCM | Số 10, Đường số 12, P. An Khánh, TP. Thủ Đức, TP.HCM | Số 70, Đường Tô Ký, P. Trung Mỹ Tây, Quận 12, TP.HCM |
| **Tọa độ GPS** | `10.8047, 106.7167` | `10.7921, 106.7319` | `10.8655, 106.6186` |
| **Giờ mở cửa** | **07:30 – 20:30** (Thứ 2 – Thứ 7) | **07:30 – 17:00** (Thứ 2 – Thứ 7) | **07:30 – 17:00** (Thứ 2 – Thứ 7) |
| **Quy mô** | 180 chỗ ngồi, 4 tầng máy lạnh | 120 chỗ ngồi, khuôn viên nhìn Landmark 81 | 150 chỗ ngồi, giảng đường đa năng |
| **Điện thoại** | (028) 3899 2862 - Nhánh 104 | (028) 3899 2862 - Nhánh 106 | (028) 3899 2862 - Nhánh 108 |

---

## 4. 🗂️ 12 NHÓM CHUYÊN NGÀNH, VỊ TRÍ KỆ A1–D3 & HÌNH THỨC TÀI LIỆU

### 4.1. Ánh xạ 12 chuyên ngành và 12 vị trí kệ (`ShelfLocation`)
- **Tầng 1:**
  - `A1` (`CNTT`): **Công nghệ thông tin**
  - `A2` (`DDT`): **Kỹ thuật điện, Điện tử & Tự động hóa**
  - `A3` (`CK`): **Kỹ thuật cơ khí & Ô tô - Tàu thủy**
- **Tầng 2:**
  - `B1` (`LOG`): **Logistics & Quản lý chuỗi cung ứng**
  - `B2` (`KTVT`): **Kinh tế vận tải & Khai thác vận tải**
  - `B3` (`HH`): **Hàng hải & Khoa học hàng hải**
- **Tầng 3:**
  - `C1` (`CT`): **Công trình giao thông & Xây dựng**
  - `C2` (`KTXD`): **Kinh tế xây dựng & Quản lý dự án**
  - `C3` (`MT`): **Kỹ thuật & Quản lý môi trường**
- **Tầng 4:**
  - `D1` (`KHCB`): **Khoa học cơ bản & Tài liệu khác**
  - `D2` (`NN`): **Ngoại ngữ & Kỹ năng xã hội**
  - `D3` (`LLCT`): **Lý luận chính trị & Pháp luật**

### 4.2. 3 Hình thức tài liệu (`documentType`)
1. `Giáo trình chính`
2. `Sách tham khảo`
3. `Sách chuyên ngành`

---

## 5. 🧭 HƯỚNG DẪN THAO TÁC CỔNG SINH VIÊN (WEB FEATURES)

- **Tìm kiếm sách nhanh:** Nhấn tổ hợp phím **`Ctrl + K`** (hoặc `Cmd + K`) ở bất kỳ đâu để nhảy vào thanh tìm kiếm. Hỗ trợ tiếng Việt không dấu, sửa lỗi chính tả và suy diễn ý định 12 chuyên ngành.
- **Đề Xuất Cho Bạn (Trang chủ `/`):** Tự động gợi ý giáo trình theo chuyên ngành sinh viên đã chọn khi đăng ký (`/register`) hoặc cập nhật trực tiếp; hỗ trợ khám phá chủ đề khác.
- **Kho sách & Giáo trình (`/books` trên PC · tab `Danh mục` trên Mobile):** Lọc theo *Chỉ hiện sách còn sẵn*, *12 Chuyên ngành đào tạo*, *3 Hình thức tài liệu* và *3 Cơ sở lưu trữ (CS1/CS2/CS3)*.
- **Đặt mượn Pick & Go (`/checkout`):**
  1. Thêm sách vào **Giỏ mượn** (tối đa 20 cuốn).
  2. Chọn Cơ sở (`CS1`/`CS2`/`CS3`), Ngày nhận (từ hôm nay đến tối đa **7 ngày tới**) và Khung giờ (`08:00–11:30`, `13:30–17:00`, hoặc `17:30–20:00` chỉ áp dụng CS1).
  3. Xác nhận để nhận **Mã QR Đơn mượn** (`OD-yyyyMMdd-xxxx`).
- **Sách đang mượn (`/loans` trên PC · tab `Phiếu mượn` trên Mobile):** Gia hạn trực tuyến (`Gia hạn (+7d)`), hủy đơn chờ nhận (`NEW`/`PROCESSING`/`READY_FOR_PICKUP`), hoặc tạo **Phiếu hẹn trả QR** (`RT-yyyyMMdd-xxxx`).
- **Lịch sử mượn trả (`/history`):** Theo dõi lịch sử mượn trả, đối soát nợ phạt (`UNPAID`/`PAID`) và in biên nhận.

---

## 6. 🔌 DỮ LIỆU THỰC TẾ ĐƯỢC NẠP VÀO NGỮ CẢNH CHATBOT (RAG)

1. **`bookApi.getBooks({ search, category, size })` & `bookApi.getFilterStats()` & `bookApi.getRecommendedBooks()`**
   - Truy vấn trực tiếp trên kho sách thực tế (2.000+ đầu sách), kèm tồn kho theo 3 cơ sở (`cs1Quantity`, `cs2Quantity`, `cs3Quantity`), hình thức tài liệu (`documentType`) và vị trí kệ (`shelfLocation`).
2. **`campusesData`**
   - Địa chỉ, hotline, giờ mở cửa của CS1, CS2, CS3.
3. **`borrowApi.getMyLoans()`, `borrowApi.getMyOrders()`, `borrowApi.getMyFines()`, `borrowApi.checkStudentBorrowEligibility()`, `returnApi.getMyReturnTickets()`**
   - Ngữ cảnh cá nhân của sinh viên đang đăng nhập: hạn mức `X/20`, sách đang mượn, đơn Pick & Go đang chờ nhận, phiếu hẹn trả đang chờ đối soát, khoản phạt `UNPAID` và gợi ý theo `major`.
