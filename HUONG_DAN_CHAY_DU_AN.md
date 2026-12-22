# Hướng dẫn Chạy, Triển khai & Cập nhật Hệ thống Quản lý Thư viện UTH

Tài liệu này là sổ tay đầy đủ cho cả **cách chạy nhanh bằng Docker + Ngrok + Vercel** (dùng hàng ngày để test/demo trên điện thoại & web) lẫn **cách chạy thủ công trên máy cá nhân (SSMS + Maven + Vite)**.

---

## Mục lục nhanh

1. [Checklist 2 bước để bật web online mỗi lần demo (Docker + Ngrok + Vercel)](#1-checklist-2-bước-bật-web-online-mỗi-lần-demo)
2. [Chạy toàn bộ hệ thống bằng Docker Compose (trên máy cá nhân)](#2-chạy-toàn-bộ-hệ-thống-bằng-docker-compose)
3. [Nạp / Sao lưu lại dữ liệu `library_db.bak` vào SQL Server Docker](#3-nạp--cập-nhật-dữ-liệu-library_dbbak-vào-docker)
4. [Quy trình cập nhật khi có code mới](#4-quy-trình-cập-nhật-khi-có-code-mới)
5. [Thiết lập lại từ đầu Vercel &amp; Ngrok (nếu chuyển máy / đổi tài khoản)](#5-thiết-lập-lại-từ-đầu-vercel--ngrok)
6. [Cách chạy thủ công không dùng Docker (SSMS + Maven + Vite)](#6-cách-chạy-thủ-công-không-dùng-docker)
7. [Thông tin cổng dịch vụ &amp; Tài khoản mẫu](#7-thông-tin-cổng-dịch-vụ--tài-khoản-mẫu)
8. [Xử lý nhanh các lỗi thường gặp](#8-xử-lý-nhanh-các-lỗi-thường-gặp)

---

## 1. Checklist 2 bước bật web online mỗi lần demo

> Dành cho trường hợp bạn đã cấu hình xong **Docker + Ngrok + Vercel** và chỉ cần mở lại máy tính vào hôm sau để mọi người vào link Vercel test trực tiếp.

1. **Mở Docker Desktop** → đợi biểu tượng góc dưới bên trái báo màu xanh (**Engine running**).
   - Nếu các container chưa tự bật, mở **CMD** tại thư mục dự án chạy:
     ```cmd
     cd /d D:\HKDN\do_an_nhom\HKDN_HE_THONG_QUAN_LY_THU_VIEN
     docker compose up -d
     ```
2. **Mở 1 cửa sổ CMD riêng** và chạy đường hầm Ngrok trỏ vào Backend cổng `8080`:
   ```cmd
   ngrok http 8080 --url https://cackle-hassle-quotation.ngrok-free.dev
   ```

   - Khi thấy **`Session Status: online`** → **giữ nguyên cửa sổ CMD này mở** (thu nhỏ xuống thanh taskbar, không đóng).

> **Xong!** Cả 2 trang trên Vercel (`uth-library-student` và `uth-library-admin`) sẽ tự kết nối vào Backend & Database Docker trên máy bạn ngay mà **không cần cấu hình hay Redeploy lại Vercel**.

---

## 2. Chạy toàn bộ hệ thống bằng Docker Compose

### Bước 1: Chuẩn bị file `.env` (làm 1 lần duy nhất trên mỗi máy)

Mở **CMD** tại `D:\HKDN\do_an_nhom\HKDN_HE_THONG_QUAN_LY_THU_VIEN`:

```cmd
cd /d D:\HKDN\do_an_nhom\HKDN_HE_THONG_QUAN_LY_THU_VIEN
copy .env.example .env
```

Kiểm tra cổng `1433` xem SQL Server Windows có đang chiếm sẵn không:

```cmd
netstat -ano | findstr :1433
```

- Nếu thấy có dòng `LISTENING` → mở file `.env` và sửa `DB_PORT=1433` thành **`DB_PORT=1434`** *(chỉ đổi cổng ra Windows để khỏi đụng SQL Server cũ; bên trong Docker Backend vẫn nối nội bộ vào `db:1433` bình thường)*.
- Nếu không hiện dòng nào → giữ nguyên `DB_PORT=1433`.

### Bước 2: Khởi động hệ thống

*(Nhớ tắt các cửa sổ Maven/Vite local đang chạy ở cổng `8080`, `5173`, `5174` trước để tránh trùng cổng).*

```cmd
docker compose up --build -d
```

### Các lệnh Docker hay dùng

| Mục đích                                             | Lệnh chạy trong CMD                                                  |
| :------------------------------------------------------ | :--------------------------------------------------------------------- |
| Xem trạng thái các container                         | `docker compose ps`                                                  |
| Xem log Backend theo thời gian thực                   | `docker compose logs -f backend` *(bấm `Ctrl + C` để thoát)* |
| Bật lại container đã build sẵn                     | `docker compose up -d`                                               |
| Tắt tạm (giữ nguyên dữ liệu DB)                   | `docker compose stop`                                                |
| Dừng & xóa container (vẫn giữ volume`mssql_data`) | `docker compose down`                                                |
| Rebuild riêng Backend sau khi sửa code Java           | `docker compose up -d --build backend`                               |

Truy cập local sau khi Docker chạy xong:

- **Cổng Sinh viên:** `http://localhost:5173`
- **Cổng Admin / Thủ thư:** `http://localhost:5174`
- **Backend API:** `http://localhost:8080`
- **SQL Server (Docker):** `localhost,1433` *(hoặc `localhost,1434` nếu đã đổi `DB_PORT` trong `.env`)* — User `sa` / Pass `Library@2026!`.

---

## 3. Nạp / Cập nhật dữ liệu `library_db.bak` vào Docker

### Xuất file `.bak` mới từ SSMS (nếu dữ liệu trên SQL Server Windows vừa thay đổi)

1. Xóa file `.bak` cũ trong `D:\HKDN\do_an_nhom\HKDN_HE_THONG_QUAN_LY_THU_VIEN\database\`.
2. Mở **SSMS** (SQL Server Windows) → chuột phải vào `library_db` → **Tasks → Back Up...**
3. Chọn **Destination** lưu thành `library_db.bak` *(nếu SSMS không ghi trực tiếp vào ổ `D:` được thì lưu vào thư mục Backup mặc định của SSMS rồi copy sang `database\library_db.bak`)*.
4. Trong tab **Media Options**, chọn **Overwrite all existing backup sets** → bấm **OK**.

### Nạp file `database\library_db.bak` vào container SQL Server Docker

Thư mục `database/` đã được gắn sẵn vào `/var/opt/mssql/backup` trong container `uth-library-sqlserver`. Chạy lần lượt 2 lệnh trong **CMD**:

```cmd
docker exec -it uth-library-sqlserver /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P "Library@2026!" -C -Q "ALTER DATABASE [library_db] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; RESTORE DATABASE [library_db] FROM DISK = N'/var/opt/mssql/backup/library_db.bak' WITH REPLACE, MOVE N'library_db' TO N'/var/opt/mssql/data/library_db.mdf', MOVE N'library_db_log' TO N'/var/opt/mssql/data/library_db_log.ldf'; ALTER DATABASE [library_db] SET MULTI_USER;"
docker compose restart backend
```

*(Nếu `DB_PASSWORD` trong `.env` khác `Library@2026!`, nhớ sửa lại giá trị sau `-P`. Nếu báo sai `LogicalName`, chạy lệnh sau để xem đúng 2 tên file logic bên trong `.bak`:)*

```cmd
docker exec -it uth-library-sqlserver /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P "Library@2026!" -C -Q "RESTORE FILELISTONLY FROM DISK = N'/var/opt/mssql/backup/library_db.bak'"
```

---

## 4. Quy trình cập nhật khi có code mới

> **Nguyên tắc vàng:** Mỗi nơi chạy code riêng, nên sửa phần nào thì cập nhật đúng phần đó.

### Tình huống A: Kéo code mới từ nhóm về máy (`git pull`)

```cmd
cd /d D:\HKDN\do_an_nhom\HKDN_HE_THONG_QUAN_LY_THU_VIEN
git pull --rebase origin <ten-nhanh-cua-ban>
```

*(Ví dụ nhánh `feature/tv4-backend-core` hoặc `develop`).*

### Tình huống B: Có thay đổi ở **Backend (`backend-spring/`)**

Docker **không tự biên dịch lại** file `.jar` khi bạn sửa code Java. Bắt buộc chạy lệnh **`--build`**:

```cmd
cd /d D:\HKDN\do_an_nhom\HKDN_HE_THONG_QUAN_LY_THU_VIEN
docker compose up -d --build backend
```

*(Lưu ý: chỉ chạy `docker compose restart backend` sẽ vẫn chạy code cũ — phải dùng `up -d --build backend`).*

### Tình huống C: Có thay đổi ở **Frontend (`frontend-student/` hoặc `frontend-admin/`)**

1. **Cập nhật lên Vercel (web online):**

   - **Nếu bạn sửa code trên máy:** commit và push code lên GitHub (`develop` hoặc đẩy thẳng lên nhánh `develop` của repo Fork):
     ```cmd
     git status
     git add .
     git commit -m "mo ta ngan gon thay doi moi"
     git push origin <ten-nhanh-cua-ban>
     ```

     Sau đó gộp (merge) code vào nhánh `develop` trên repo gốc `vohoangphuc1701/HKDN_HE_THONG_QUAN_LY_THU_VIEN`.
   - **Đồng bộ sang Fork để Vercel tự build lại:**
     - **Cách 1 (trên web GitHub):** vào repo Fork `sonvo2301/HKDN_HE_THONG_QUAN_LY_THU_VIEN` (nhánh `develop`) → bấm nút **Sync fork → Update branch**.
     - **Cách 2 (chạy 1 lệnh trong CMD tại máy):**
       ```cmd
       git push https://github.com/sonvo2301/HKDN_HE_THONG_QUAN_LY_THU_VIEN.git HEAD:develop
       ```

     → Ngay khi `develop` trên repo Fork cập nhật, Vercel tự động nhận và build lại cả 2 trang `uth-library-student` & `uth-library-admin` trong ~1 phút.
2. **Cập nhật bản Frontend chạy local trong Docker (nếu có dùng `localhost:5173` / `5174`):**

   ```cmd
   docker compose up -d --build frontend-student frontend-admin
   ```

### Tình huống D: Có thay đổi ở **Database / thêm bảng, cột mới / file `.bak` mới**

- **Nếu chỉ thêm cột/bảng mới trong Entity Java:** Hibernate (`ddl-auto: update`) tự thêm cột khi bạn `docker compose up -d --build backend`.
- **Nếu có dữ liệu mẫu mới trong `database/library_db.bak`:** chạy lại bước **Restore `.bak` + `docker compose restart backend`** ở [Mục 3](#3-nạp--cập-nhật-dữ-liệu-library_dbbak-vào-docker).

### Tình huống E: Thay đổi biến môi trường (`.env` hoặc `VITE_API_URL`)

- Đổi `.env` trên máy (ví dụ đổi `CORS_ALLOWED_ORIGINS`, `DB_PORT`, `SEPAY_API_KEY`): chạy lại `docker compose up -d` để Docker nạp biến mới.
- Đổi domain Ngrok mới trên Vercel: vào từng Project trên Vercel → **Settings → Environments** (hoặc **Environment Variables**) sửa lại `VITE_API_URL` → vào tab **Deployments** → bấm `...` → **Redeploy** *(vì Vite nhúng `VITE_*` vào code lúc build nên sửa biến xong bắt buộc phải Redeploy)*.

---

## 5. Thiết lập lại từ đầu Vercel & Ngrok

### A. Thiết lập Ngrok Free Static Domain (1 lần trên mỗi máy)

1. Đăng ký tài khoản tại `https://ngrok.com`, lấy **Authtoken** và tạo 1 **Static Domain** miễn phí (ví dụ `cackle-hassle-quotation.ngrok-free.dev`).
2. Cài đặt và gắn token trong CMD:
   ```cmd
   winget install Ngrok.Ngrok
   ngrok config add-authtoken <AUTHTOKEN_THAT_CUA_BAN>
   ```
3. Chạy endpoint trỏ vào cổng `8080`:
   ```cmd
   ngrok http 8080 --url https://cackle-hassle-quotation.ngrok-free.dev
   ```

### B. Deploy 2 Frontend lên Vercel

1. Vào GitHub Fork repo về tài khoản cá nhân (lưu ý **bỏ tick `Copy the main branch only`** để copy cả nhánh `develop`), đặt `develop` làm **Default branch**.
2. Vào `https://vercel.com/new` → **Import** repo đó 2 lần (2 Project riêng):
   - **Project Sinh viên (`uth-library-student`):** chọn `Import single project →` tại **`frontend-student`**.
   - **Project Admin (`uth-library-admin`):** chọn `Import single project →` tại **`frontend-admin`**.
3. Với **cả 2 Project**, cấu hình giống nhau:
   - **Build and Deployment → Install Command**: bật **Override** → nhập `npm install` *(tránh lỗi `pnpm-lock.yaml` bị lệch)*.
   - **Environment Variables**: thêm biến **`VITE_API_URL`** = `https://cackle-hassle-quotation.ngrok-free.dev/api`.
4. Cả 2 thư mục đều đã có sẵn `vercel.json` để tránh lỗi **404** khi F5 các trang con (`/loans`, `/login`, `/orders`...).

---

## 6. Cách chạy thủ công không dùng Docker

*(Dành cho thành viên muốn chạy trực tiếp bằng SSMS, Java/Maven và Node.js trên Windows mà không cài Docker).*

### Bước 1: Khôi phục Database (`library_db`) trên SSMS

- **Cách 1 (Khuyên dùng):** Copy `database/library_db.bak` vào `C:\Program Files\Microsoft SQL Server\MSSQL16.MSSQLSERVER\MSSQL\Backup\`, mở SSMS → chuột phải **Databases → Restore Database...** → chọn file `.bak` → tab **Files** tích **Relocate all files to folder** → tab **Options** tích **Overwrite (WITH REPLACE)** & **Close existing connections** → **OK**.
- **Cách 2:** Mở `database/schema.sql` trong SSMS và bấm **Execute (F5)**.
- Đảm bảo đã bật **TCP/IP cổng `1433`** trong *SQL Server Configuration Manager* và bật chế độ **SQL Server and Windows Authentication mode** cho tài khoản `sa / 123456`.

### Bước 2: Chạy Backend Spring Boot (cổng `8080`)

```cmd
cd backend-spring
mvn spring-boot:run
```

*(Nếu SQL Server trên máy dùng mật khẩu khác `123456`, set biến môi trường `DB_USER` và `DB_PASSWORD` trước khi chạy).*

### Bước 3: Chạy 2 Frontend Vite

```cmd
:: Cửa sổ 1 - Sinh viên (cổng 5173)
cd frontend-student
npm install
npm run dev

:: Cửa sổ 2 - Admin (cổng 5174)
cd frontend-admin
npm install
npm run dev
```

---

## 7. Thông tin cổng dịch vụ & Tài khoản mẫu

| Thành phần                         | Chạy Local / Docker                | Deploy Online                                       |
| :----------------------------------- | :---------------------------------- | :-------------------------------------------------- |
| **SQL Server**                 | `localhost,1433` (hoặc `1434`) | Container`uth-library-sqlserver` (`library_db`) |
| **Backend Spring Boot**        | `http://localhost:8080`           | `https://cackle-hassle-quotation.ngrok-free.dev`  |
| **Frontend Sinh viên**        | `http://localhost:5173`           | Link Vercel`uth-library-student`                  |
| **Frontend Admin / Thủ thư** | `http://localhost:5174`           | Link Vercel`uth-library-admin`                    |

### Tài khoản mặc định (khi dùng seed mẫu)

| Vai trò                               | Tên đăng nhập | Mật khẩu mặc định | Trang đăng nhập |
| :------------------------------------- | :---------------- | :--------------------- | :----------------- |
| **Quản trị viên (`ADMIN`)** | `admin`         | `123456`             | Trang Admin        |
| **Thủ thư (`LIBRARIAN`)**    | `librarian`     | `123456`             | Trang Admin        |
| **Sinh viên (`STUDENT`)**     | `sv2026`        | `123456`             | Trang Sinh viên   |

*(Nếu restore từ `library_db.bak`, tài khoản theo dữ liệu trong file `.bak`; có thể reset nhanh mật khẩu Admin/Thủ thư về `123456` bằng lệnh ở Mục 8).*

---

## 8. Xử lý nhanh các lỗi thường gặp

1. **Đăng nhập Vercel báo `"Tên đăng nhập hoặc mật khẩu không chính xác"` + F12 báo lỗi đỏ `CORS` hoặc `ERR_NGROK_3200`:**

   - Kiểm tra cửa sổ CMD chạy `ngrok http 8080 --url ...` có đang bật không (`ERR_NGROK_3200` nghĩa là Ngrok đang tắt).
   - Kiểm tra bằng `curl`:
     ```cmd
     curl -i -X OPTIONS -H "Origin: https://uth-library-admin.vercel.app" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type,ngrok-skip-browser-warning" https://cackle-hassle-quotation.ngrok-free.dev/api/auth/login
     ```
   - Nếu mới sửa CORS/Backend mà chưa rebuild Docker, chạy: `docker compose up -d --build backend`.
2. **Vercel báo lỗi build `ERR_PNPM_OUTDATED_LOCKFILE`:**

   - Vào Project trên Vercel → **Settings → Build and Deployment → Install Command** → bật **Override** → nhập `npm install` → **Save** → **Redeploy**.
3. **Docker báo lỗi `port is already allocated` ở cổng `1433`:**

   - SQL Server Windows đang chạy trên `1433` → đổi `DB_PORT=1434` trong file `.env` rồi chạy lại `docker compose up -d`.
4. **Quên mật khẩu Admin / Thủ thư trong Docker SQL Server:**

   - Chạy lệnh reset về `123456` (`AuthService` sẽ tự động mã hóa lại BCrypt ở lần đăng nhập đầu tiên):
     ```cmd
     docker exec -it uth-library-sqlserver /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P "Library@2026!" -C -d library_db -Q "UPDATE dbo.users SET password = '123456', status = 'ACTIVE' WHERE role IN ('ADMIN','LIBRARIAN')"
     ```
5. **PowerShell bị tự tắt hoặc `cd D:\...` trong CMD không chuyển thư mục:**

   - Dùng **Command Prompt (`cmd`)** và thêm cờ `/d` khi chuyển sang ổ D: `cd /d D:\HKDN\do_an_nhom\HKDN_HE_THONG_QUAN_LY_THU_VIEN`.
6. **`git push` bị `rejected (fetch first)`:**

   - Chạy `git pull --rebase origin <ten-nhanh>` rồi mới `git push origin <ten-nhanh>`.
