# Hướng dẫn Cài đặt & Chạy Hệ thống Quản lý Thư viện UTH

Tài liệu này hướng dẫn từng bước cho các thành viên trong nhóm từ khâu **lấy mã nguồn, khôi phục Database SQL Server, chạy Backend Spring Boot** cho đến **khởi chạy 2 ứng dụng Frontend (Sinh viên & Thủ thư/Admin)**.

---

## 1. Lấy mã nguồn từ Git

## 2. Khôi phục Database (`library_db`) trên SQL Server (SSMS)

Bạn có thể chọn **1 trong 2 cách** dưới đây (khuyên dùng **Cách 1** nếu muốn có toàn bộ dữ liệu mẫu mới nhất ).

### Cách 1: Restore từ file `.ba` (Khuyên dùng)

1. Vào thư mục `database/` trong dự án, tìm file backup `.bak` (ví dụ: `database/library_db.bak`).
2. Copy file `.bak` sang thư mục Backup mặc định của SQL Server (ví dụ: `C:\Program Files\Microsoft SQL Server\MSSQL16.MSSQLSERVER\MSSQL\Backup\`) để tránh lỗi SQL Server không có quyền đọc trực tiếp từ ổ `D:\`.
3. Mở **SQL Server Management Studio (SSMS)** → đăng nhập vào SQL Server local.
4. Chuột phải vào mục **Databases** → chọn **Restore Database...**
5. Ở mục **Source**: chọn **Device** → bấm nút `...` → **Add** → chọn file `library_db.bak` → bấm **OK**.
6. Ở mục **Destination**: kiểm tra tên Database là `library_db`.
7. Chuyển sang tab **Files** (menu bên trái) → tích chọn **Relocate all files to folder** *(tránh lỗi sai đường dẫn ổ đĩa giữa các máy)*.
8. Chuyển sang tab **Options** (menu bên trái):
   - Tích **Overwrite the existing database (WITH REPLACE)** (nếu máy đã từng có `library_db`).
   - Tích **Close existing connections to destination database**.
9. Bấm **OK** để hoàn tất khôi phục.

### Cách 2: Tạo mới bằng script `database/schema.sql` (Khi không dùng `.bak`)

1. Mở file `database/schema.sql` trong **SSMS**.
2. Bấm **Execute (F5)** để tạo database `library_db`, đầy đủ bảng và dữ liệu khởi tạo ban đầu.

### Bật TCP/IP cổng `1433` & tài khoản `sa` (nếu Backend báo lỗi kết nối DB)

Mặc định Backend kết nối bằng tài khoản `sa` / mật khẩu `123456` qua cổng `1433` (cấu hình trong `backend-spring/src/main/resources/application.yml`):

1. Mở **SQL Server Configuration Manager** → **SQL Server Network Configuration** → **Protocols for MSSQLSERVER** → bật **Enabled** cho **TCP/IP**.
2. Chuột phải **TCP/IP** → **Properties** → tab **IP Addresses** → kéo xuống **IPAll**, đặt **TCP Port = `1433`** (để trống *TCP Dynamic Ports*).
3. Trong **SSMS**, đảm bảo đã bật **SQL Server and Windows Authentication mode** (Chuột phải tên Server → **Properties** → **Security**), bật Login `sa` (đặt mật khẩu `123456` hoặc dùng biến môi trường ở Bước 4), sau đó **Restart** dịch vụ SQL Server.

---

## 3. Chạy Backend (Spring Boot — cổng `8080`)

Mở Terminal tại thư mục `backend-spring`:

```bash
cd backend-spring
```

### Tùy chỉnh thông số kết nối DB (nếu tài khoản SQL Server trên máy bạn khác `sa / 123456`)

Backend hỗ trợ ghi đè cấu hình trực tiếp qua **biến môi trường** mà không cần sửa file `application.yml` chung của nhóm:

| Biến môi trường | Mặc định    | Ý nghĩa                                                                                     |
| ------------------- | -------------- | --------------------------------------------------------------------------------------------- |
| `DB_HOST`         | `localhost`  | Địa chỉ SQL Server                                                                         |
| `DB_PORT`         | `1433`       | Cổng SQL Server                                                                              |
| `DB_NAME`         | `library_db` | Tên database                                                                                 |
| `DB_USER`         | `sa`         | Tài khoản đăng nhập DB                                                                   |
| `DB_PASSWORD`     | `123456`     | Mật khẩu DB                                                                                 |
| `PORT`            | `8080`       | Cổng chạy Backend                                                                           |
| `SEPAY_API_KEY`   | *(rỗng)*    | Khóa webhook SePay (để rỗng khi chạy demo local để bật nút xác nhận QR thủ công) |

Ví dụ đặt biến môi trường trên PowerShell trước khi chạy (chỉ cần nếu DB máy bạn dùng mật khẩu khác):

```powershell
$env:DB_USER="sa"
$env:DB_PASSWORD="mat_khau_cua_ban"
```

## Khởi chạy Backend

- **Cách A — Bằng Maven CLI:**
  ```bash
  mvn spring-boot:run
  ```
- **Cách B — Bằng IDE (IntelliJ IDEA / VS Code):**
  Mở thư mục `backend-spring`, đợi Maven tải xong dependencies và chạy class `LibraryManagementApplication` (`src/main/java/com/library/LibraryManagementApplication.java`).

Khi thấy log khởi động thành công trên cổng `8080` (`Tomcat started on port 8080`), Backend đã sẵn sàng tại `http://localhost:8080`.

> **Lưu ý:** Khi chạy lần đầu, Hibernate (`ddl-auto: update`) sẽ tự động đồng bộ/bổ sung các cột mới còn thiếu vào bảng (nếu file backup cũ hơn phiên bản code mới).

---

## 4. Chạy Frontend Sinh viên (`frontend-student` — cổng `5173`)

Mở **Terminal mới** tại thư mục `frontend-student`:

```bash
cd frontend-student
npm install
npm run dev
```

Truy cập cổng Sinh viên trên trình duyệt:

- **URL:** `http://localhost:5173`
- Mặc định gọi API về `http://localhost:8080/api` (có thể đổi qua biến `VITE_API_BASE_URL` trong file `.env.local` nếu cần).

---

## 5. Chạy Frontend Thủ thư / Admin (`frontend-admin` — cổng `5174`)

Mở **Terminal mới** tại thư mục `frontend-admin`:

```bash
cd frontend-admin
npm install
npm run dev
```

Truy cập cổng Quản trị / Thủ thư trên trình duyệt:

- **URL:** `http://localhost:5174`
- Mặc định gọi API về `http://localhost:8080/api` (có thể đổi qua biến `VITE_API_URL` trong file `.env.local` nếu cần).

---

## 6. Tổng hợp cổng dịch vụ & Tài khoản mẫu

### Các dịch vụ khi chạy đồng thời

| Thành phần               | Thư mục             | Địa chỉ truy cập                |
| -------------------------- | --------------------- | ----------------------------------- |
| SQL Server                 | `database/`         | `localhost:1433` (`library_db`) |
| Backend Spring Boot        | `backend-spring/`   | `http://localhost:8080`           |
| Frontend Sinh viên        | `frontend-student/` | `http://localhost:5173`           |
| Frontend Thủ thư / Admin | `frontend-admin/`   | `http://localhost:5174`           |

### Tài khoản mẫu (nếu tạo từ `schema.sql` hoặc dùng DB mẫu)

| Vai trò                               | Tên đăng nhập | Ghi chú                                   |
| -------------------------------------- | ----------------- | ------------------------------------------ |
| **Quản trị viên (`ADMIN`)** | `admin`         | Đăng nhập tại`http://localhost:5174` |
| **Thủ thư (`LIBRARIAN`)**    | `librarian`     | Đăng nhập tại`http://localhost:5174` |
| **Sinh viên (`STUDENT`)**     | `sv2026`        | Đăng nhập tại`http://localhost:5173` |

*(Mật khẩu theo dữ liệu bạn đã thiết lập trong file `.bak`; nếu tạo mới từ seed, hãy đăng ký thêm tài khoản sinh viên mới trên giao diện `/register` hoặc cập nhật mật khẩu BCrypt trong bảng `users`.)*

---

## 7. Xử lý nhanh một số lỗi thường gặp

1. **`The TCP/IP connection to the host localhost, port 1433 has failed`**
   - Chưa bật **TCP/IP** port `1433` hoặc dịch vụ SQL Server đang tắt → kiểm tra lại **SQL Server Configuration Manager** và restart SQL Server.
2. **`Login failed for user 'sa'`**
   - Chưa bật chế độ **SQL Server and Windows Authentication mode** hoặc sai mật khẩu `sa` → bật Mixed Mode và đặt đúng `DB_USER` / `DB_PASSWORD`.
3. **SSMS báo lỗi `Access is denied` hoặc `Cannot open backup device` khi Restore `.bak`**
   - File `.bak` đang nằm trong thư mục người dùng / ổ `D:\` → copy file `.bak` vào thư mục `Backup` của SQL Server trong `C:\Program Files\Microsoft SQL Server\...\MSSQL\Backup\` rồi chọn lại.
4. **Lỗi CORS trên trình duyệt**
   - Đảm bảo mở đúng 2 cổng mặc định `http://localhost:5173` và `http://localhost:5174` (đã cấu hình trong `app.cors.allowed-origins` của `application.yml`).
5. **Chạy `npm install` bị thiếu quyền hoặc lỗi cache**
   - Đảm bảo đang dùng Node.js 18+ và mở terminal ở đúng từng thư mục (`frontend-student` / `frontend-admin`), không chạy ở thư mục gốc.
