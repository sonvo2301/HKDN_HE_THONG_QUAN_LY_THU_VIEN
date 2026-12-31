# Hướng Dẫn Kiểm Thử & QA

## 1. Các bộ kiểm thử tự động

| Phân hệ | Công cụ | Số tệp test | Thư mục |
| :--- | :--- | :---: | :--- |
| `backend-spring` | JUnit 5 / Spring Boot Test | 7 | `backend-spring/src/test/` |
| `frontend-student` | Vitest + React Testing Library + jsdom | 25 | `frontend-student/src/test/` |
| `frontend-admin` | Vitest + React Testing Library + jsdom | 17 | `frontend-admin/src/test/` |

### Chạy test Backend
```bash
cd backend-spring
./mvnw test
```
Windows: `.\mvnw.cmd test`

### Chạy test & build Cổng Sinh viên
```bash
cd frontend-student
npm test
npm run build
```
*(Trên PowerShell chặn `npm.ps1`, dùng `npm.cmd`.)*

### Chạy test & build Cổng Quản trị
```bash
cd frontend-admin
npm test
npm run build
```

---

## 2. Ghi chú baseline hiện tại (`frontend-student`)

Khi chạy kiểm thử sau đợt tối ưu cấu trúc:
- `npm run build` hoàn thành sạch, không lỗi biên dịch.
- Một số test cũ cần cập nhật lại theo nghiệp vụ hiện hành: `studentSession.test.js` (còn kỳ vọng giới hạn gia hạn cũ), `LoansTableViewPC.test.jsx` (còn kỳ vọng dữ liệu mẫu cứng trước đây), `LoansCardListMobile.test.jsx` (nhãn/fallback tab gia hạn tại quầy sau khi hợp nhất `RenewBooksModal`), và `BookListPageMobile.jsx` đang thiếu import `MapPin` từ `lucide-react`.

---

## 3. Quy trình kiểm thử E2E thủ công

```mermaid
flowchart LR
    A["1. Đăng ký / Đăng nhập"] --> B["2. Tìm sách & Đặt lịch Pick & Go"]
    B --> C["3. Duyệt & Quét QR bàn giao"]
    C --> D["4. Gia hạn Online / Tại quầy"]
    D --> E["5. Hẹn trả QR & Đối soát thu phạt"]
    E --> F["6. Kiểm tra lịch sử, biên lai & email"]
```

### Checklist chi tiết

#### Đặt mượn & Bàn giao (`Pick & Go`)
1. Đăng nhập tài khoản sinh viên (`@ut.edu.vn`).
2. Tìm kiếm sách (thử không dấu), lọc theo cơ sở/ngành/còn sách, thêm vào giỏ mượn.
3. Chọn cơ sở (`CS1`/`CS2`/`CS3`), ngày và khung giờ nhận → xác nhận sinh mã QR đơn mượn (`OD-...`).
4. Trên Cổng Quản trị, chuyển trạng thái đơn sang `READY_FOR_PICKUP`, quét QR tại trạm quét và xác nhận bàn giao → đơn chuyển sang `BORROWED`.

#### Gia hạn sách
1. **Trực tuyến:** Vào Sách đang mượn → Gia hạn → tab Online → chọn sách hợp lệ → tạo mã VietQR (10.000đ/cuốn) → xác nhận trạng thái cập nhật `+45 ngày`.
2. **Tại quầy:** Chuyển tab Tại quầy → kiểm tra mã QR thẻ sinh viên (`STU|...`) hiển thị đúng → đối soát bằng tính năng gia hạn tại quầy trên Cổng Quản trị.

#### Trả sách & Tính phí phạt
1. Tạo phiếu hẹn trả từ các cuốn cùng cơ sở → xác nhận sinh mã QR phiếu trả (`RT-...`).
2. Quét mã QR phiếu trả tại trạm quét (webcam hoặc điện thoại ghép đôi qua WebSocket).
3. Kiểm tra cả 2 trường hợp: **trả đúng hạn nguyên vẹn** và **trả trễ / hư hại** → xác nhận cộng đúng phí trễ (`5.000đ/ngày`) và phí hư hại.
4. Hoàn tất đối soát → kiểm tra tồn kho được hoàn lại, lưu lịch sử và gửi email biên nhận.

#### Trợ lý ảo AI
1. Hỏi các quy định chung (giờ mở cửa, hạn mức 20 cuốn, thời hạn 45 ngày, vị trí 12 kệ sách).
2. Tìm sách theo chủ đề (vd: Python, Logistics) → xác nhận kết quả lấy từ kho sách thực tế.
3. Bấm đánh giá hữu ích / chưa hữu ích → xác nhận `/api/ai/feedback` trả thành công.
