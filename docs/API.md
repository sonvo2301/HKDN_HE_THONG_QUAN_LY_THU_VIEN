# Tài Liệu API & WebSocket

Địa chỉ gốc (local): `http://localhost:8080`  
Đặc tả OpenAPI/Swagger JSON: `GET /swagger.json`

Các endpoint yêu cầu đăng nhập cần gửi kèm header:
```http
Authorization: Bearer <jwt_token>
```

---

## 1. Khuôn phản hồi chuẩn (`ApiResponse<T>`)

Mọi REST endpoint trả về cùng một định dạng JSON:

```json
{
  "success": true,
  "code": 200,
  "message": "Thao tác thành công",
  "data": {},
  "timestamp": "2026-12-31T08:00:00"
}
```

Khi lỗi xảy ra, `"success"` là `false`, kèm mã lỗi HTTP phù hợp và danh sách `"errors"` (nếu là lỗi kiểm tra dữ liệu đầu vào).

### Luồng xác thực JWT
```mermaid
sequenceDiagram
    participant Client as Frontend (Sinh viên / Quản trị)
    participant API as Backend API
    Client->>API: POST /api/auth/login (username, password)
    API-->>Client: Trả JWT Token (hiệu lực 24h)
    Client->>API: Request tiếp theo + Header Authorization: Bearer <token>
    API->>API: Xác thực chữ ký HMAC-SHA256 & vai trò (Role)
    API-->>Client: ApiResponse<T>
```

---

## 2. Xác thực & Tài khoản — `/api/auth`

| Phương thức | Đường dẫn | Mô tả |
| :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Đăng nhập, trả JWT token và thông tin người dùng |
| `POST` | `/api/auth/register` | Đăng ký tài khoản sinh viên mới |
| `GET` | `/api/auth/verify-email` | Xác thực email từ liên kết kích hoạt |
| `GET` | `/api/auth/register/status` | Kiểm tra trạng thái xác thực đăng ký |
| `POST` | `/api/auth/register/resend` | Gửi lại email xác thực |
| `GET` | `/api/auth/me` | Lấy hồ sơ người dùng đang đăng nhập |
| `PATCH` | `/api/auth/me` | Cập nhật thông tin hồ sơ |
| `PATCH` | `/api/auth/me/major` | Cập nhật chuyên ngành sinh viên |
| `POST` | `/api/auth/change-password` | Đổi mật khẩu |

---

## 3. Kho sách & Bản sao vật lý — `/api/books`, `/api/book-copies`

| Phương thức | Đường dẫn | Mô tả |
| :--- | :--- | :--- |
| `GET` | `/api/books` | Tìm kiếm, lọc và phân trang danh mục sách |
| `GET` | `/api/books/recommended` | Lấy danh sách sách đề xuất |
| `GET` | `/api/books/campus-availability` | Kiểm tra tồn kho tại `CS1`, `CS2`, `CS3` |
| `GET` | `/api/books/{id}` | Xem chi tiết đầu sách |
| `GET` | `/api/books/categories` | Danh sách chuyên ngành |
| `GET` | `/api/books/categories/stats` | Thống kê số lượng sách theo ngành |
| `GET` | `/api/books/filter-stats` | Thống kê phục vụ bộ lọc |
| `GET` | `/api/books/shelves` | Danh sách kệ sách (`A1`–`D3`) |
| `PUT` | `/api/books/{id}` | Cập nhật thông tin đầu sách (thủ thư/quản trị) |
| `DELETE` | `/api/books/{id}` | Xóa đầu sách (thủ thư/quản trị) |
| `GET` | `/api/book-copies/book/{bookId}` | Danh sách bản sao vật lý của một đầu sách |
| `GET` | `/api/book-copies/lookup/{copyCode}` | Tra cứu bản sao theo mã vạch / mã QR |
| `PUT` | `/api/book-copies/{copyId}/condition` | Cập nhật tình trạng vật lý bản sao |
| `POST` | `/api/book-copies/qr-labels` | Tạo dữ liệu in nhãn QR cho bản sao |

---

## 4. Đặt mượn & Gia hạn — `/api/borrows`

| Phương thức | Đường dẫn | Mô tả |
| :--- | :--- | :--- |
| `POST` | `/api/borrows/create` | Tạo đơn đặt mượn Pick & Go (kiểm tra nợ phạt, hạn mức, tồn kho) |
| `GET` | `/api/borrows/my-loans` | Danh sách sách sinh viên đang giữ |
| `GET` | `/api/borrows/my-orders` | Danh sách đơn mượn và lịch sử |
| `POST` | `/api/borrows/{borrowDetailId}/renew` | Gia hạn sách hợp lệ (+45 ngày, tối đa 1 lần) |
| `POST` | `/api/borrows/{orderId}/cancel` | Hủy đơn trước khi nhận tại quầy |
| `GET` | `/api/borrows/lookup/{codeOrId}` | Tra cứu đơn theo mã hoặc ID (nhân viên) |
| `PUT` | `/api/borrows/{orderId}/status` | Chuyển trạng thái đơn mượn (nhân viên) |
| `PUT` | `/api/borrows/{orderId}/conditions` | Cập nhật tình trạng bản sách khi bàn giao |
| `GET` | `/api/borrows/desk-renewal/student/{studentCode}` | Lấy danh sách sách đủ điều kiện gia hạn tại quầy |
| `POST` | `/api/borrows/desk-renewal/verify-copy` | Xác minh bản sao vật lý khi gia hạn tại quầy |
| `POST` | `/api/borrows/desk-renewal/confirm` | Xác nhận gia hạn trực tiếp tại quầy |

---

## 5. Trả sách — `/api/returns`

| Phương thức | Đường dẫn | Mô tả |
| :--- | :--- | :--- |
| `POST` | `/api/returns/create-ticket` | Tạo phiếu hẹn trả và sinh mã QR (`RT-...`) |
| `GET` | `/api/returns/my-tickets` | Danh sách phiếu hẹn trả của sinh viên |
| `GET` | `/api/returns/code/{ticketCode}` | Tra cứu phiếu theo mã |
| `POST` | `/api/returns/{ticketId}/complete` | Hoàn tất đối soát trả sách, tính phạt và nhập lại kho |
| `POST` | `/api/returns/{ticketId}/renew-at-desk` | Gia hạn ngay khi sinh viên mang sách đến quầy |
| `POST` | `/api/returns/{ticketId}/cancel` | Hủy phiếu hẹn trả đang chờ |

---

## 6. Vận hành quầy & Tiền phạt — `/api/operations`

| Phương thức | Đường dẫn | Mô tả |
| :--- | :--- | :--- |
| `POST` | `/api/operations/handover` | Quét QR bàn giao sách tại quầy |
| `GET` / `POST` | `/api/operations/verify-return-qr` | Xác minh payload mã QR phiếu trả |
| `GET` | `/api/operations/scan-lookup` | Tra cứu hợp nhất mã đơn / phiếu / sinh viên / bản sao |
| `GET` | `/api/operations/fines` | Danh sách toàn bộ biên lai phạt (nhân viên) |
| `GET` | `/api/operations/fines/my-fines` | Danh sách khoản phạt của sinh viên đang đăng nhập |
| `POST` | `/api/operations/fines/{fineId}/pay` | Đánh dấu đã thanh toán khoản phạt |
| `GET` | `/api/operations/dashboard` | Chỉ số tổng hợp vận hành |
| `POST` | `/api/operations/mail/test` | Gửi email kiểm thử cấu hình SMTP |
| `POST` | `/api/operations/mail/trigger-reminders` | Kích hoạt thủ công lượt gửi email nhắc hạn |

---

## 7. Thanh toán VietQR / SePay — `/api/payments`

| Phương thức | Đường dẫn | Mô tả |
| :--- | :--- | :--- |
| `POST` | `/api/payments/return-ticket/{ticketId}/qr` | Tạo mã VietQR thu phạt cho phiếu trả |
| `GET` | `/api/payments/return-ticket/{ticketId}/status` | Kiểm tra trạng thái thanh toán phiếu trả |
| `POST` | `/api/payments/webhook/sepay` | Callback webhook tự động từ SePay |
| `POST` | `/api/payments/overdue-fine/qr` | Tạo phiên thanh toán nợ phạt quá hạn |
| `GET` | `/api/payments/overdue-fine/{sessionId}/status` | Kiểm tra trạng thái thanh toán nợ phạt |
| `POST` | `/api/payments/overdue-fine/{sessionId}/confirm` | Xác nhận thanh toán nợ phạt |
| `POST` | `/api/payments/online-renewal/qr` | Tạo phiên VietQR gia hạn trực tuyến (10.000đ/cuốn) |
| `GET` | `/api/payments/online-renewal/{sessionId}/status` | Kiểm tra trạng thái phiên gia hạn online |
| `POST` | `/api/payments/online-renewal/{sessionId}/confirm` | Xác nhận thanh toán gia hạn online |
| `POST` | `/api/payments/desk-renewal/qr` | Tạo phiên QR gia hạn tại quầy |
| `GET` | `/api/payments/desk-renewal/{sessionId}/status` | Kiểm tra trạng thái phiên gia hạn tại quầy |
| `POST` | `/api/payments/desk-renewal/{sessionId}/confirm` | Xác nhận phiên gia hạn tại quầy |

---

## 8. Sinh mã QR — `/api/qr`

| Phương thức | Đường dẫn | Mô tả |
| :--- | :--- | :--- |
| `GET` / `POST` | `/api/qr/borrow/base64` | Mã QR đơn mượn dạng Base64 Data URI |
| `GET` | `/api/qr/borrow/image` | Mã QR đơn mượn dạng ảnh PNG |
| `GET` / `POST` | `/api/qr/return-ticket/base64` | Mã QR phiếu trả dạng Base64 |
| `GET` | `/api/qr/return-ticket/image` | Mã QR phiếu trả dạng ảnh PNG |
| `GET` | `/api/qr/return/base64` / `/image` | Alias mã QR phiếu trả |
| `GET` | `/api/qr/my-student-card` | Mã QR thẻ sinh viên (`STU\|...`) |
| `GET` | `/api/qr/image` | Endpoint sinh ảnh QR tổng quát |

---

## 9. Trạm quét từ xa — `/api/scanner` & WebSocket STOMP

### REST API
| Phương thức | Đường dẫn | Mô tả |
| :--- | :--- | :--- |
| `POST` | `/api/scanner/session` | Tạo phiên ghép đôi điện thoại |
| `GET` | `/api/scanner/session/{sessionToken}` | Xem trạng thái phiên quét |
| `GET` | `/api/scanner/session/{sessionToken}/wait` | Long-poll dự phòng nhận mã quét |
| `POST` | `/api/scanner/pair` | Ghép đôi thiết bị di động |
| `POST` | `/api/scanner/scan` | Gửi mã QR/mã vạch vừa quét |
| `POST` | `/api/scanner/disconnect` | Ngắt kết nối thiết bị |

### WebSocket STOMP
- Kênh gửi từ client: `/app/scanner/pair`, `/app/scanner/scan`
- Kênh lắng nghe: `/topic/scanner/{sessionToken}`

---

## 10. Quản trị & Dashboard — `/api/admin` (alias `/api/dashboard`)

| Phương thức | Đường dẫn | Mô tả |
| :--- | :--- | :--- |
| `GET` | `/api/admin` / `/overview` / `/stats` | Thống kê tổng quan Dashboard |
| `GET` / `POST` | `/api/admin/inventory` | Danh sách / thêm mới đầu sách |
| `GET` / `PUT` / `DELETE` | `/api/admin/inventory/{id}` | Xem / cập nhật / xóa đầu sách |
| `GET` | `/api/admin/users` | Danh sách tài khoản sinh viên |
| `PATCH` | `/api/admin/users/{id}/status` | Khóa / mở khóa tài khoản |
| `PATCH` | `/api/admin/users/{id}/role` | Thay đổi vai trò tài khoản |
| `GET` / `POST` | `/api/admin/librarians` | Danh sách / tạo tài khoản thủ thư |
| `PUT` / `DELETE` | `/api/admin/librarians/{id}` | Cập nhật / xóa tài khoản thủ thư |
| `PATCH` | `/api/admin/librarians/{id}/reset-password` | Đặt lại mật khẩu thủ thư |

---

## 11. Trợ lý ảo AI — `/api/ai`

| Phương thức | Đường dẫn | Mô tả |
| :--- | :--- | :--- |
| `POST` | `/api/ai/chat` | Gửi tin nhắn (`message`, `history`, `bookIds`); giới hạn tốc độ theo IP |
| `POST` | `/api/ai/search-intent` | Mở rộng ý định tìm kiếm sách bằng ngôn ngữ tự nhiên |
| `POST` | `/api/ai/feedback` | Ghi nhận đánh giá hữu ích / chưa hữu ích |
| `GET` | `/api/ai/metrics` | Chỉ số sử dụng và phản hồi trợ lý AI |
