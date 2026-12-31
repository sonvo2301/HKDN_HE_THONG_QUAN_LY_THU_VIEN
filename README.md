# Hệ Thống Quản Lý Thư Viện UTH

Hệ thống quản lý mượn trả sách trực tuyến, đặt lịch **Pick & Go**, vận hành quầy bằng **mã QR** và quản trị kho tài liệu dành cho **Trường Đại học Giao thông Vận tải TP.HCM (UTH)**.

Sinh viên tra cứu giáo trình, thêm sách vào giỏ mượn, chọn cơ sở và khung giờ hẹn lấy (`CS1`, `CS2`, `CS3`), sau đó mang **mã QR đơn mượn** đến quầy để nhận sách nhanh. Thủ thư tiếp nhận đơn, kiểm tra từng bản sao vật lý (`book_copies`), đối soát tình trạng sách khi trả, thu phí phạt quá hạn/hư hại (tiền mặt hoặc chuyển khoản VietQR qua SePay) và theo dõi toàn bộ hoạt động trên cổng quản trị.

---

## Sơ đồ tổng quan hệ thống

```mermaid
flowchart LR
    Student["Cổng Sinh viên (React :5173)"] -->|"REST API + JWT"| Backend["Backend Spring Boot 3 (:8080)"]
    Admin["Cổng Quản trị (React :5174)"] -->|"REST API + JWT"| Backend
    Admin <-->|"WebSocket STOMP"| Backend
    Phone["Điện thoại quét QR từ xa"] -->|"WebSocket / REST"| Backend
    Backend -->|"JPA / JDBC"| DB[("SQL Server 2022 - library_db")]
    Backend -->|"SMTP"| Mail["Dịch vụ Email"]
    Backend -->|"HTTPS"| Gemini["Gemini AI API"]
    SePay["SePay Webhook"] -->|"POST /api/payments/webhook/sepay"| Backend
```

---

## Tính năng chính

### Cổng Sinh viên (`frontend-student`)
- Đăng ký, xác thực email và đăng nhập bằng JWT (tài khoản email `@ut.edu.vn`).
- Tra cứu thông minh không dấu tiếng Việt, lọc theo chuyên ngành/cơ sở/trạng thái còn sách và gợi ý giáo trình.
- Giỏ mượn & đặt lịch **Pick & Go** liên thông 3 cơ sở (`CS1` Bình Thạnh, `CS2` Thủ Đức, `CS3` Quận 12).
- Theo dõi sách đang mượn, **gia hạn trực tuyến qua VietQR (SePay)** và **gia hạn trực tiếp tại quầy bằng QR sinh viên**.
- Tạo phiếu hẹn trả kèm mã QR, xem lịch sử mượn trả, theo dõi nợ phạt và xuất biên lai PDF/HTML.
- Trợ lý ảo AI hỗ trợ tra cứu sách và giải đáp quy định thư viện (gọi Gemini qua backend).
- Giao diện đáp ứng đầy đủ trên máy tính, máy tính bảng và điện thoại.

### Cổng Thủ thư & Quản trị (`frontend-admin`)
- Bảng điều khiển thống kê lưu lượng mượn trả, sách quá hạn và doanh thu phạt.
- Quản lý đầu sách, bản sao vật lý (`book_copies`) và in nhãn QR cho từng bản sách.
- Quy trình xử lý đơn mượn (`NEW` → `PROCESSING` → `READY_FOR_PICKUP` → `BORROWED` → `RETURNED`).
- Trạm quét quầy hỗ trợ webcam (`html5-qrcode`) và ghép đôi điện thoại làm máy quét không dây qua WebSocket STOMP.
- Đối soát trả sách, ghi nhận hư hại, tự động tính phí trễ hạn/bồi hoàn và xác nhận thanh toán.
- Quản lý tài khoản sinh viên/thủ thư, phân quyền, đặt lại mật khẩu và nhật ký thao tác.

### Máy chủ Backend (`backend-spring`)
- Spring Boot 3.2.5 REST API + WebSocket STOMP + Spring Security (JWT HMAC-SHA256).
- Sinh mã QR động (`Base64` và `PNG`) bằng ZXing.
- Gửi email xác thực, biên nhận mượn/trả và nhắc hạn tự động hàng ngày qua Spring Mail.
- Tiếp nhận webhook SePay để tự động đối soát thanh toán VietQR.
- Proxy Gemini AI phía máy chủ có giới hạn tốc độ và xác thực dữ liệu sách từ CSDL.

---

## Công nghệ sử dụng

| Tầng | Công nghệ |
| :--- | :--- |
| **Giao diện Sinh viên** | React 18, Vite 6, Tailwind CSS 3, React Router 7, Axios, Lucide Icons, Vitest |
| **Giao diện Quản trị** | React 18, Vite 6, React Router 7, Axios, `html5-qrcode`, Recharts, Chart.js, Vitest |
| **Backend API** | Java 17, Spring Boot 3.2.5, Spring Data JPA, Spring Security (JWT), WebSocket STOMP, Spring Mail, ZXing 3.5.3, Lombok |
| **Cơ sở dữ liệu** | Microsoft SQL Server 2022 (`library_db`) |
| **Hạ tầng & Đóng gói** | Docker, Docker Compose, Nginx, cấu hình triển khai Vercel |

---

## Cấu trúc thư mục

```text
HKDN_HE_THONG_QUAN_LY_THU_VIEN/
├── backend-spring/          # Backend Spring Boot 3 (API, WebSocket, Mail, QR, AI)
├── frontend-student/        # Cổng thông tin dành cho sinh viên (Responsive)
├── frontend-admin/          # Cổng vận hành dành cho thủ thư & quản trị viên
├── database/                # Script schema.sql, dữ liệu mẫu 2.000 sách, backup .bak
├── docs/                    # Bộ tài liệu kỹ thuật & sơ đồ hệ thống
│   ├── ARCHITECTURE.md      # Kiến trúc, Use Case, sơ đồ tuần tự & trạng thái
│   ├── DATABASE.md          # ERD chi tiết 8 bảng & hướng dẫn khởi tạo CSDL
│   ├── API.md               # Tài liệu REST API & WebSocket STOMP
│   ├── SETUP.md             # Hướng dẫn cài đặt Docker/local & biến môi trường
│   └── TESTING.md           # Hướng dẫn kiểm thử tự động & checklist QA
├── docker-compose.yml       # Điều phối toàn bộ hệ thống bằng Docker Compose
├── enable_sql_tcp.ps1       # Script bật TCP/IP SQL Server trên Windows
├── run_enable_sql_tcp.bat   # Tệp chạy nhanh enable_sql_tcp.ps1
├── LICENSE                  # Giấy phép mã nguồn
└── README.md                # Tổng quan dự án
```

---

## Khởi chạy nhanh

### Cách 1: Dùng Docker Compose (Khuyến nghị)

```bash
docker compose up --build
```

Địa chỉ truy cập sau khi khởi động:
- Cổng Sinh viên: `http://localhost:5173`
- Cổng Quản trị: `http://localhost:5174`
- Backend API: `http://localhost:8080`
- SQL Server: `localhost:1433`

### Cách 2: Chạy trực tiếp trên máy cá nhân

Xem hướng dẫn chi tiết tại [docs/SETUP.md](docs/SETUP.md).

---

## Mục lục tài liệu

- [Kiến trúc hệ thống, Use Case & Sơ đồ nghiệp vụ](docs/ARCHITECTURE.md)
- [Thiết kế cơ sở dữ liệu & Sơ đồ ERD](docs/DATABASE.md)
- [Tài liệu API & WebSocket](docs/API.md)
- [Hướng dẫn cài đặt & Biến môi trường](docs/SETUP.md)
- [Hướng dẫn kiểm thử & QA](docs/TESTING.md)

---

## Giấy phép

Xem chi tiết tại tệp [LICENSE](LICENSE).
