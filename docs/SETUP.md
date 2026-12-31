# Hướng Dẫn Cài Đặt & Biến Môi Trường

## 1. Yêu cầu hệ thống

| Công cụ | Phiên bản | Dùng cho |
| :--- | :--- | :--- |
| Docker Desktop | Mới nhất | Cách 1: Chạy trọn bộ bằng Docker Compose |
| Node.js & npm | 18+ (khuyến nghị LTS) | `frontend-student`, `frontend-admin` |
| Java (JDK) | 17 | `backend-spring` |
| Maven | 3.9+ (hoặc `./mvnw` đi kèm) | `backend-spring` |
| Microsoft SQL Server | 2019 / 2022 + SSMS | Chạy CSDL trực tiếp không dùng Docker |

---

## 2. Cách 1: Chạy toàn bộ bằng Docker Compose

Tại thư mục gốc dự án:

```bash
docker compose up --build
```

Các cổng mặc định:
- **Cổng Sinh viên:** `http://localhost:5173`
- **Cổng Quản trị:** `http://localhost:5174`
- **Backend API:** `http://localhost:8080`
- **SQL Server:** `localhost:1433`

Dừng hệ thống (giữ nguyên dữ liệu CSDL):
```bash
docker compose down
```

Dừng và xóa sạch volume dữ liệu:
```bash
docker compose down -v
```

---

## 3. Cách 2: Chạy từng dịch vụ trực tiếp

### 3.1 Cơ sở dữ liệu (SQL Server)
1. Bật giao thức TCP/IP cổng `1433` trên SQL Server.
   - Trên Windows: chạy `run_enable_sql_tcp.bat` (gọi `enable_sql_tcp.ps1` với quyền Administrator) rồi khởi động lại dịch vụ SQL Server.
2. Khởi tạo `library_db` theo hướng dẫn tại [docs/DATABASE.md](DATABASE.md).

### 3.2 Backend (`backend-spring`)
```bash
cd backend-spring
./mvnw spring-boot:run
```
Trên Windows PowerShell / CMD:
```powershell
cd backend-spring
.\mvnw.cmd spring-boot:run
```
API chạy tại `http://localhost:8080`. Đặc tả Swagger JSON: `http://localhost:8080/swagger.json`.

### 3.3 Cổng Sinh viên (`frontend-student`)
```bash
cd frontend-student
cp .env.example .env.local   # Chỉnh sửa VITE_API_BASE_URL nếu cần
npm install
npm run dev
```
Truy cập tại `http://localhost:5173`.

### 3.4 Cổng Quản trị (`frontend-admin`)
```bash
cd frontend-admin
npm install                  # Hoặc pnpm install (dự án có sẵn pnpm-lock.yaml)
npm run dev -- --port 5174 --host 0.0.0.0
```
Truy cập tại `http://localhost:5174` (chạy song song không đụng cổng `5173` của Cổng Sinh viên).

---

## 4. Cấu hình biến môi trường

### Backend / Docker Compose (tệp `.env` ở thư mục gốc)

| Biến | Mặc định | Ý nghĩa |
| :--- | :--- | :--- |
| `PORT` / `BACKEND_PORT` | `8080` | Cổng HTTP của backend |
| `DB_HOST` | `localhost` (`db` trong Compose) | Địa chỉ máy chủ SQL Server |
| `DB_PORT` | `1433` | Cổng SQL Server |
| `DB_NAME` | `library_db` | Tên cơ sở dữ liệu |
| `DB_USER` | `sa` | Tài khoản SQL Server |
| `DB_PASSWORD` | Tự cấu hình | Mật khẩu SQL Server (nên đổi khi triển khai thật) |
| `JWT_SECRET` | Tự cấu hình | Chuỗi bí mật HMAC-SHA256 (tối thiểu 256-bit, Base64) |
| `CORS_ALLOWED_ORIGINS` | Danh sách localhost / LAN / tunnel | Các origin frontend được phép gọi API |
| `MAIL_HOST` / `MAIL_PORT` | `smtp.gmail.com` / `587` | Máy chủ SMTP gửi email |
| `MAIL_USERNAME` / `MAIL_PASSWORD` | Trống | Tài khoản email (Gmail nên dùng App Password) |
| `APP_STUDENT_URL` | URL cổng sinh viên | Đường dẫn gốc chèn trong email xác thực |
| `SEPAY_API_KEY` | Trống | Khóa xác thực webhook SePay cho VietQR |
| `GEMINI_API_KEY` | Trống | Khóa Google Gemini API (chỉ dùng phía server) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Tên mô hình Gemini |
| `STUDENT_PORT` / `ADMIN_PORT` | `5173` / `5174` | Cổng map ra máy host khi dùng Docker |

### Frontend Sinh viên (`frontend-student/.env.local`)

| Biến | Mặc định | Ý nghĩa |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `http://localhost:8080/api` | URL gốc REST API backend |
| `VITE_ENABLE_OFFLINE_DEMO` | `false` | Cho phép đăng nhập demo cục bộ khi không có backend |
| `VITE_GOOGLE_MAPS_API_KEY` / `VITE_MAP_API_KEY` | Trống | API key Google Maps cho chỉ đường 3 cơ sở |

> Tuyệt đối không đặt khóa `GEMINI_API_KEY` thật vào biến `VITE_*` khi build production vì Vite đóng gói trực tiếp vào mã JavaScript công khai.

---

## 5. Kiểm thử máy quét QR không dây qua mạng LAN
1. Kết nối laptop và điện thoại vào cùng một mạng Wi-Fi (hoặc hotspot điện thoại).
2. Lấy địa chỉ IPv4 của laptop (`ipconfig` trên Windows, `ifconfig`/`ip addr` trên macOS/Linux).
3. Chạy Cổng Quản trị với cờ `--host 0.0.0.0 --port 5174`.
4. Trên laptop mở `http://<LAN-IP>:5174/scan-station`, tạo mã QR ghép đôi và dùng camera điện thoại quét để kết nối.

---

## 6. Xử lý lỗi thường gặp trên Windows PowerShell

- **Lỗi `'node' or 'npm' is not recognized`:** Đóng hẳn và mở lại terminal/IDE để nạp lại `PATH` sau khi cài Node.js. Hoặc chạy tạm trong phiên hiện tại:
  ```powershell
  $env:PATH += ";C:\Program Files\nodejs"
  ```
- **Lỗi `running scripts is disabled` với `npm.ps1`:** Chạy qua `npm.cmd` (ví dụ `npm.cmd run dev`), hoặc cho phép script cục bộ một lần:
  ```powershell
  Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
  ```
- **Không kết nối được SQL Server cổng `1433`:** Chạy `run_enable_sql_tcp.bat` bằng quyền Administrator rồi khởi động lại dịch vụ `MSSQLSERVER`.
