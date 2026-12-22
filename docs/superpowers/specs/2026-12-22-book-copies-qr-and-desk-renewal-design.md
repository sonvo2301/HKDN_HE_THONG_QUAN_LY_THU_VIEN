# Thiết kế tính năng: Quản lý Bản sao Vật lý (QR từng cuốn), Tách bước Soạn/Bàn giao, và Gia hạn Trực tiếp tại Quầy

**Ngày:** 2026-12-22  
**Dự án:** Hệ thống Quản lý Thư viện UTH (`HKDN_HE_THONG_QUAN_LY_THU_VIEN`)  
**Trạng thái:** Đã phê duyệt (cập nhật theo chỉnh sửa ô mã bản sao & hướng 3B)

---

## 1. Mục tiêu và Lý do (Intent & Why)

Hiện tại hệ thống mới quản lý sách ở cấp **đầu sách** (`books` với `total_quantity`, `available_quantity`, `cs1/cs2/cs3_quantity`) và chi tiết mượn (`borrow_details`) chỉ lưu `book_id`. Điều này gây ra 3 hạn chế thực tế khi vận hành thư viện và demo quét QR trực tiếp:
1. Không phân biệt được sinh viên đang cầm **bản vật lý số mấy** (ví dụ đầu sách có 5 bản, sinh viên mượn bản #3 nhưng mang bản #2 đến gia hạn hoặc trả thì hệ thống không phát hiện được).
2. Tình trạng sách vật lý (ví dụ bản #2 bị rách bìa sẵn) không gắn với từng bản sao nên thủ thư phải chọn lại bằng tay ở mỗi lượt mượn, dễ nhầm lẫn hoặc chọn nhầm ngay từ lúc mới soạn sách.
3. Luồng gia hạn trực tiếp tại quầy hiện đang mượn tạm luồng "tạo phiếu hẹn trả", gây rườm rà cho sinh viên thay vì chỉ cần cầm sách lên quầy đưa mã sinh viên để thủ thư quét kiểm tra từng cuốn.

**Mục tiêu cốt lõi:** Khép kín vòng đời của từng bản sao vật lý cho toàn bộ **10.355 đầu sách** hiện có:
`Kho sách (Sinh mã & In tem QR)` → `Bàn giao (Quét QR bản sách, tự nạp & cập nhật tình trạng)` → `Gia hạn trực tiếp tại quầy (Quét SV + Quét đúng bản sách lên DS chờ gia hạn)` → `Trả sách (Quét đúng bản sách + Đối soát tình trạng & lưu đè tình trạng mới nhất lên bản sao cho lần mượn sau)`.

---

## 2. Phạm vi: Goals, Non-Goals, Anti-Goals

### Goals (Phải đạt)
- Toàn bộ **10.355 đầu sách** hiện có trong CSDL đều được sinh sẵn bản sao vật lý (`book_copies`) với mã QR duy nhất theo từng cơ sở (`CS1`, `CS2`, `CS3`) và lưu tình trạng hiện tại của riêng từng bản.
- Thủ thư có thể xem danh sách bản sao của bất kỳ đầu sách nào trong `Kho sách`, chỉnh tình trạng sẵn có của từng bản, và **in tem QR** để dán lên sách thật test quét trực tiếp.
- Ở `Luồng đơn mượn`:
  - Trạng thái **Chờ soạn**: ẩn cột tình trạng & ghi chú, chỉ hiển thị thông tin cần thiết để đi gom sách trên kệ, và bắt buộc bấm **Soạn xong** trước khi sang bước Bàn giao.
  - Trạng thái **Bàn giao**: không điền sẵn `Nguyên vẹn, tốt`; đặt cột **Mã bản sao** (1 ô input trống) ngay bên cạnh cột **Tên đầu sách** — không dùng nút quét/chọn; khi quét QR bản sách thì tự động điền vào ô của đúng đầu sách đó, hoặc nếu QR không hoạt động thì thủ thư tự gõ thủ công vào ô; cả quét QR lẫn nhập thủ công sau khi hợp lệ đều tự động tải ra tình trạng đã lưu của bản sao đó; nếu thực tế khác thì cho phép chỉnh trực tiếp và lưu đè lại lên bản sao khi xác nhận bàn giao.
- **Gia hạn Online**: giữ nguyên luồng hiện tại (tối đa 2 lần, +45 ngày/lần, phí 10.000đ/cuốn qua VietQR MB Bank + SePay), áp dụng thống nhất **Hướng 3B** (cộng dồn `hạn trả cũ + 45 ngày` khi chưa quá hạn, `hôm nay + 45 ngày` nếu đã quá hạn; giữ nguyên ngày mượn ban đầu).
- **Gia hạn trực tiếp tại quầy**:
  - Phía sinh viên: bỏ yêu cầu tạo phiếu trả; chỉ thông báo cầm sách cần gia hạn lên thư viện kèm hiển thị **mã QR thẻ sinh viên (MSSV)** để thủ thư quét.
  - Phía thủ thư: có màn hình riêng **Gia hạn tại quầy** (`/desk-renewal`) cho phép quét mã SV hoặc nhập MSSV → quét QR từng cuốn sách sinh viên mang lên để đối chiếu đúng bản đã mượn (sai bản báo lỗi đỏ ngay) và thêm vào **Danh sách sách chờ gia hạn** → hiển thị cột **Trạng thái hạn (`Hợp lệ` / `Trễ hạn`)** và phí quá hạn (không đối soát hư hại ở bước gia hạn) → cảnh báo nếu sách đang nằm trong 1 phiếu trả (`RT-...`), có **nút Xóa** để bỏ khỏi DS chờ gia hạn nếu SV muốn trả cuốn đó, còn nếu xác nhận gia hạn thì **tự động gỡ cuốn sách khỏi phiếu trả đã tạo** → nếu có phí quá hạn thì bắt thanh toán (Tiền mặt / VietQR SePay) rồi mới hoàn tất gia hạn (+45 ngày theo hướng 3B).
- **Luồng đơn trả** (Phương án A đã chọn): đối chiếu quét QR đúng bản sách sinh viên đã mượn (sai bản báo lỗi ngay), đối soát tình trạng vật lý thực tế, và khi hoàn tất trả sách thì tự động cập nhật tình trạng mới nhất ngược lại vào bản sao (`book_copies`) để lần mượn sau tự hiển thị.

### Non-Goals (Không làm trong đợt này)
- Không thay đổi cấu trúc thanh toán **Gia hạn Online** (vẫn 10.000đ/cuốn, SePay VietQR, tối đa 2 lần).
- Không xây dựng hệ thống in mã vạch 1D vật lý chuyên dụng (sử dụng QR Code 2D chuẩn ZXing để tương thích trực tiếp với tay quét điện thoại `/scanner-remote` và camera/Bluetooth hiện có).
- Không bắt buộc in hàng loạt cả 50.000+ tem cùng 1 lúc (in theo từng đầu sách hoặc các bản sao được chọn).

### Anti-Goals (Những lỗi tuyệt đối tránh)
- Không làm chậm khởi động Backend hoặc treo SQL Server khi sinh bản sao cho 10.355 đầu sách (dùng 1 lệnh T-SQL tập hợp, không dùng vòng lặp Hibernate save từng dòng).
- Không làm kẹt hoặc lỗi các đơn đã mượn trước đây vốn chưa có `book_copy_id` (tương thích ngược với dữ liệu cũ).
- Khi đang mở modal Bàn giao, Trả sách hoặc màn hình Gia hạn tại quầy mà thủ thư quét QR bản sách bằng tay quét điện thoại, **không được nhảy trang** làm mất màn hình đang thao tác.
- Thủ thư cơ sở (`librarian1/2/3`) không được bàn giao, gia hạn hoặc nhận trả bản sao/đơn thuộc cơ sở khác (`ADMIN` thao tác được toàn hệ thống).
- Không để tồn tại lối tắt bàn giao hoặc hoàn tất trả bỏ qua bước quét kiểm tra bản sao.

---

## 3. Ràng buộc hệ thống (Constraints)

- **Backend**: Java Spring Boot, JPA/Hibernate (`ddl-auto: update`), Microsoft SQL Server (`library_db`), ZXing QR (`QrCodeUtil`), SePay VietQR (`PaymentService`).
- **Frontend**: `frontend-admin` (React + Vite, deploy trên Vercel) và `frontend-student` (React + Vite, deploy trên Vercel).
- **Quét QR tại quầy**: Hoạt động đồng thời với 3 cách nhập: (1) Tay quét điện thoại ghép đôi `/scanner-remote` (long-polling/WebSocket qua `useGlobalQrScanner`), (2) Máy quét Bluetooth HID, (3) Nhập tay hoặc chọn dự phòng.
- **Quy mô dữ liệu**: ~10.355 đầu sách (`books`) → bảng `book_copies` khoảng 30.000–100.000 dòng, có index cho `copy_code` (UNIQUE) và `(book_id, campus, status)`.
- **Độ nhất quán tồn kho**: `InventoryManagementPage.jsx` gọi `/api/admin/inventory` (`DashboardService`), còn `/api/books` gọi `BookService` — cả 2 service phải cùng gọi chung `BookCopyService` khi thêm/sửa/nhập kho sách để đồng bộ `books` và `book_copies`.

---

## 4. Các phương án kiến trúc đã cân nhắc (Approaches)

### Phương án 1 (Đã chọn): Bảng `book_copies` sinh sẵn hàng loạt bằng SQL + Mục `Gia hạn tại quầy` riêng
- Sinh sẵn toàn bộ bản sao cho cả 10.355 đầu sách bằng 1 lệnh T-SQL tập hợp (set-based) trong `ApplicationRunner` khi khởi động Backend (idempotent, chạy ~1–2 giây).
- Tách `Gia hạn tại quầy` thành 1 mục riêng trên Sidebar Admin (`/desk-renewal`), tách biệt với `Trạm quét QR` và `Luồng đơn trả`.
- **Ưu điểm**: Toàn bộ 10.355 đầu sách có mã riêng lưu sẵn trong DB ngay lập tức để tra cứu/in tem; thao tác quầy rõ ràng, ít nhầm lẫn khi đông sinh viên; tận dụng trọn vẹn tay quét điện thoại đã có.
- **Đánh đổi**: Thêm 1 bảng DB, 1 controller/service mới và 1 trang mới ở Admin.

### Phương án 2 (Loại bỏ): Sinh bản sao lười (lazy) + Gộp Gia hạn trực tiếp vào `Trạm quét QR`
- Chỉ sinh bản sao khi mở sách hoặc khi bàn giao → **không thỏa** yêu cầu toàn bộ 10.355 đầu sách đều có sẵn mã lưu trong DB ngay từ đầu.
- Gộp vào `Trạm quét QR` khiến giao diện ghép đôi thiết bị + nhật ký quét + đối chiếu gia hạn bị chồng chéo, dễ rối thao tác.

---

## 5. Thiết kế chi tiết (Detailed Design)

### 5.1. Cơ sở dữ liệu & Entity

#### Bảng mới `dbo.book_copies` (`BookCopy.java`)
| Cột | Kiểu SQL Server | Ràng buộc / Ghi chú |
|---|---|---|
| `id` | `BIGINT IDENTITY(1,1)` | PK |
| `book_id` | `BIGINT NOT NULL` | FK → `books(id)` ON DELETE CASCADE |
| `copy_code` | `VARCHAR(60) NOT NULL` | **UNIQUE**, định dạng `BC-{bookId}-{campus}-{copyNumber3Digits}` (VD: `BC-105-CS1-001`, `BC-105-CS2-004`). Nếu `copy_number >= 1000` giữ đủ chữ số. |
| `copy_number` | `INT NOT NULL` | Số thứ tự bản sao của đầu sách đó (`1, 2, 3, ...`), duy nhất trong cùng `book_id`. |
| `campus` | `VARCHAR(10) NOT NULL` | `'CS1'`, `'CS2'`, hoặc `'CS3'`. |
| `status` | `VARCHAR(20) NOT NULL` | Enum `BookCopyStatus`: **`'AVAILABLE'`**, **`'BORROWED'`**, **`'LOST'`** *(đề xuất kỹ thuật: không dùng trạng thái `DAMAGED` vì sách rách bìa/bẩn trang vẫn lưu thông và mang tình trạng đã lưu ở `current_condition`/`current_conditions`)*. |
| `current_condition` | `VARCHAR(30) NOT NULL` | Enum `BookCondition`: `'NORMAL'`, `'TORN_COVER'`, `'DIRTY_PAGE'`, `'WATER_DAMAGED'` (mặc định `'NORMAL'`). |
| `current_conditions` | `VARCHAR(120) NULL` | Lưu danh sách đa tình trạng (VD: `'TORN_COVER,DIRTY_PAGE'`), dùng chung logic `BookCondition.parseStorageString`. |
| `condition_note` | `NVARCHAR(500) NULL` | Ghi chú hiện trạng vật lý mới nhất của riêng bản sao này. |
| `created_at` | `DATETIME NOT NULL` | Mặc định `GETDATE()`. |
| `updated_at` | `DATETIME NULL` | Tự cập nhật khi thay đổi trạng thái/tình trạng. |

**Indexes:**
- `UQ_book_copies_copy_code` (`copy_code`)
- `IDX_book_copies_book_campus_status` (`book_id`, `campus`, `status`)
- `IDX_book_copies_book_number` (`book_id`, `copy_number`)

#### Cập nhật bảng `dbo.borrow_details` (`BorrowDetail.java`)
- Thêm cột `book_copy_id BIGINT NULL`, FK → `book_copies(id)` + index `IDX_borrow_detail_book_copy`.
- Cho phép `NULL` vì: (1) Đơn ở trạng thái `NEW / PROCESSING / READY_FOR_PICKUP` chưa bàn giao; (2) Tương thích ngược với đơn cũ đã mượn trước khi bật tính năng này.
- Khi serialize JSON `BorrowDetail` / DTO đơn mượn / khoản mượn, bổ sung `bookCopyId`, `copyCode`, `copyNumber`, `copyCampus`, `copyCurrentConditions`, `copyConditionNote`.

#### Cơ chế tự động sinh bản sao cho 10.355 đầu sách (`BookCopyBootstrap.java`) *(đề xuất kỹ thuật đã chốt)*
- Chạy qua `ApplicationRunner` khi Spring Boot khởi động bằng `JdbcTemplate` (T-SQL tập hợp với bảng số CTE `E1..E4`, không gặp giới hạn `MAXRECURSION`).
- Chỉ sinh cho các `book_id` **chưa có bản ghi nào** trong `dbo.book_copies` (idempotent).
- **Phân bổ đúng cơ sở khi có đơn cũ đang mượn/chờ lấy**:
  - Tính `active_cs1`, `active_cs2`, `active_cs3` = số `borrow_details` chưa trả (`status IN ('BORROWING', 'OVERDUE')`) thuộc các `borrow_orders` có `status IN ('NEW', 'PROCESSING', 'READY_FOR_PICKUP', 'BORROWED')` nhóm theo `(book_id, pickup_campus)`.
  - Với mỗi đầu sách:
    - Số bản cần sinh ở mỗi cơ sở = `csX_quantity + active_csX`.
    - Nếu tổng 3 cơ sở vẫn nhỏ hơn `total_quantity`, cộng phần chênh lệch dư vào `CS1`.
    - Toàn bộ bản sao mới khởi tạo mang `status = 'AVAILABLE'` (các đơn cũ vẫn giữ `book_copy_id = NULL` để tương thích ngược, và khi đơn cũ trả lại kho thì cơ sở đó luôn có sẵn bản sao cho lượt mượn tiếp theo — không bị kẹt 0 bản sao ở `CS2`/`CS3`).
- **Đồng bộ khi Thêm sách / Sửa sách / Nhập kho (`DashboardService` & `BookService`)** *(đề xuất kỹ thuật đã chốt)*:
  - Bổ sung chọn cơ sở nhập kho (`CS1`/`CS2`/`CS3` hoặc chia đều cho Admin; Thủ thư cơ sở tự động nhập vào đúng cơ sở mình) trong modal Thêm sách, Sửa sách, và Nhập kho nhanh trên `InventoryManagementPage.jsx`.
  - Khi thêm sách mới hoặc tăng số lượng tại cơ sở nào → tự sinh thêm số bản sao `AVAILABLE` tương ứng ở cơ sở đó với `copy_number` tiếp nối `MAX(copy_number) + 1`.
  - Khi giảm số lượng ở Sửa sách → chỉ cho phép xóa các bản sao `AVAILABLE` dư chưa từng gắn lịch sử mượn (hoặc đánh dấu giảm hợp lệ), và **chặn** nếu giảm thấp hơn số bản đang `BORROWED`.

---

### 5.2. Định dạng mã QR mới & Định tuyến Quét toàn cục

Mở rộng [qrScanParser.js](file:///d:/HKDN/do_an_nhom/HKDN_HE_THONG_QUAN_LY_THU_VIEN/frontend-admin/src/utils/qrScanParser.js), [MobileScanCompanion.jsx](file:///d:/HKDN/do_an_nhom/HKDN_HE_THONG_QUAN_LY_THU_VIEN/frontend-admin/src/components/scanner/MobileScanCompanion.jsx), [useGlobalQrScanner.js](file:///d:/HKDN/do_an_nhom/HKDN_HE_THONG_QUAN_LY_THU_VIEN/frontend-admin/src/hooks/useGlobalQrScanner.js), và [AdminLayout.jsx](file:///d:/HKDN/do_an_nhom/HKDN_HE_THONG_QUAN_LY_THU_VIEN/frontend-admin/src/components/AdminLayout.jsx):

1. **Mã bản sao sách (`BOOK_COPY`)**:
   - Nội dung QR in trên tem: `BC-{bookId}-{campus}-{copyNumber}` (VD: `BC-42-CS1-002`).
   - Regex nhận diện: `/BC-\d+-CS[123]-\d+/i`.
   - **Định tuyến khi quét**: Không `navigate()` sang trang khác! Phát sự kiện cục bộ `socketClient.publishLocal('/topic/book-copy-scan', { copyCode, raw, source, nonce })`.
   - Các màn hình đang mở (`OrderWorkflowPage` modal Bàn giao, `ReturnWorkflowPage` modal Nhận trả, `DeskRenewalPage`) đăng ký lắng nghe `/topic/book-copy-scan` và nhận ngay mã bản sao vào đúng nghiệp vụ đang mở.
   - Nếu không có màn hình đối soát nào đang mở: hiện toast hướng dẫn nhanh kèm mã vừa quét.

2. **Mã QR Sinh viên (`STUDENT_CARD`)**:
   - Nội dung QR hiển thị bên Web Sinh viên: `STU|{username}` (VD: `STU|225112014512`).
   - Regex nhận diện: `/^(?:STU|STUDENT)\|([A-Z0-9._-]+)$/i`.
   - **Định tuyến khi quét**: Tự động mở/cập nhật `/desk-renewal` với `state: { scannedStudentCode: username, scanNonce }` để tải ngay thông tin sinh viên đó.

---

### 5.3. Kho sách: Quản lý Bản sao & In tem QR

#### Backend (`BookCopyController` — `/api/book-copies`)
- `GET /api/book-copies/book/{bookId}` *(LIBRARIAN, ADMIN)*: Trả danh sách toàn bộ bản sao của đầu sách (lọc được theo `campus`, `status`). Với bản đang `BORROWED`, đính kèm tên/MSSV người đang mượn & mã đơn.
- `GET /api/book-copies/lookup/{copyCode}` *(LIBRARIAN, ADMIN)*: Tra cứu chi tiết 1 bản sao theo `copyCode` (kèm thông tin đầu sách, tình trạng đã lưu, trạng thái).
- `PUT /api/book-copies/{copyId}/condition` *(LIBRARIAN, ADMIN)*: Cập nhật tình trạng hiện tại (`currentCondition`, `currentConditions`, `conditionNote`) của riêng bản sao đó (Thủ thư chỉ sửa được bản thuộc cơ sở mình; Admin sửa được tất cả).
- `POST /api/book-copies/qr-labels` *(LIBRARIAN, ADMIN)*: Nhận `{ copyIds: [...] }` (tối đa 100 tem/lần), dùng `QrService` (ZXing) trả về danh sách `{ copyId, copyCode, copyNumber, campus, bookTitle, documentCode, shelfLocation, currentConditions, conditionNote, qrDataUri }`.

#### Frontend (`InventoryManagementPage.jsx` + `BookCopiesModal.jsx`)
- Trên mỗi dòng đầu sách ở `Kho sách`, thêm nút **"Bản sao & QR"**.
- Mở `BookCopiesModal`:
  - Lọc theo cơ sở (`CS1`, `CS2`, `CS3` — Thủ thư mặc định cơ sở mình, Admin xem tất cả) và trạng thái (`Sẵn sàng`, `Đang mượn`, `Báo mất`).
  - Bảng bản sao: Checkbox chọn in | `Mã bản sao (BC-...)` | `Bản #N` | `Cơ sở` | `Trạng thái` | `Tình trạng đã lưu` (chỉnh trực tiếp bằng `ReturnConditionMultiSelect` + ghi chú + nút Lưu) | `In 1 tem`.
  - Nút **"In tem QR đã chọn (N)"** → mở khung xem trước bản in chuẩn `@media print` (lưới tem nhãn gọn gàng gồm ảnh QR, mã `BC-...`, `#Bản N · CS1`, tên sách, vị trí kệ, tình trạng hiện tại) với nút **In ngay** (`window.print()`).

---

### 5.4. Luồng Đơn mượn: Tách Chờ soạn vs Bàn giao ([OrderWorkflowPage.jsx](file:///d:/HKDN/do_an_nhom/HKDN_HE_THONG_QUAN_LY_THU_VIEN/frontend-admin/src/pages/OrderWorkflowPage.jsx))

#### A. Trạng thái Chờ soạn (`NEW`, `PENDING`, `PROCESSING`)
- Trong modal Chi tiết đơn:
  - **Ẩn** hướng dẫn xác nhận tình trạng, **ẩn** cột `Tình trạng lúc mượn`, **ẩn** cột `Ghi chú ban đầu`, **ẩn** nút `Lưu tình trạng`, và **ẩn** nút `Xác nhận bàn giao sách` (bắt buộc đi đúng 2 bước Soạn xong → Bàn giao).
  - Chỉ hiển thị bảng thông tin cần thiết để đi lấy sách: `Tên đầu sách (Mã tài liệu · Tác giả)`, `Vị trí kệ`, `Cơ sở`.
  - Nút hành động chính: **Xác nhận đã soạn xong** (chuyển sang `READY_FOR_PICKUP`).

#### B. Trạng thái Sẵn sàng lấy sách / Bàn giao (`READY_FOR_PICKUP`)
- Thứ tự các cột bảng bàn giao: `Tên đầu sách` | **`Mã bản sao`** *(đặt ngay cạnh Tên đầu sách)* | `Vị trí kệ` | `Tình trạng lúc mượn` | `Ghi chú ban đầu`.
- **Trước khi quét / nhập mã bản sao**:
  - Ô **Mã bản sao** là **1 ô input trống** (`placeholder="Quét QR hoặc nhập mã bản sao..."`), **không cần nút quét/chọn hay dropdown**.
  - Ô **Tình trạng lúc mượn** và **Ghi chú ban đầu** để **trống / mờ** (*"Nhập hoặc quét mã bản sao để tải tình trạng"*), **KHÔNG hiển thị sẵn `Nguyên vẹn, tốt`**.
- **Khi quét QR bản sách HOẶC tự gõ thủ công mã bản sao vào ô (Enter / rời ô / gõ đủ mã)**:
  - Quét QR bằng tay quét điện thoại hoặc Bluetooth → hệ thống tự động tìm dòng đầu sách khớp `book_id` chưa có mã bản sao và **tự động điền `copyCode` vào ô input đó**.
  - Nếu QR không hoạt động → thủ thư tự gõ thủ công mã bản sao (`BC-...`) trực tiếp vào ô input của dòng sách đó (bấm Enter hoặc rời ô sẽ tự tra cứu).
  - Cả 2 cách đều gọi cùng logic kiểm tra `/api/book-copies/lookup/{copyCode}`: đúng `book_id` của dòng đó, đúng `pickupCampus`, `status == AVAILABLE`, chưa bị trùng với dòng khác trong cùng đơn. Sai bất kỳ điều kiện nào → báo lỗi rõ lý do ngay dưới ô / bằng toast và giữ trạng thái chưa hợp lệ.
  - Khi hợp lệ → lưu `bookCopyId` & `copyCode` (kèm nhãn nhỏ `Bản #2`), đồng thời **tự động mở và điền `Tình trạng lúc mượn` + `Ghi chú ban đầu` đúng theo tình trạng đã lưu trước đó trong `book_copies`**.
  - Nếu thực tế cuốn sách có tình trạng khác → thủ thư chọn lại trực tiếp bằng `ReturnConditionMultiSelect` và sửa ghi chú ngay trên dòng đó.
  - Nếu thủ thư xóa trắng ô mã bản sao → tự gỡ `bookCopyId` và đưa ô tình trạng về trống ban đầu.
- **Khi bấm `Xác nhận bàn giao sách` (`PUT /api/borrows/{orderId}/status?status=BORROWED`)**:
  - Backend yêu cầu mọi `BorrowDetail` trong đơn đều có `bookCopyId` hợp lệ (`AVAILABLE`, đúng `book_id`, đúng `pickupCampus`, không trùng giữa các dòng).
  - Trong 1 transaction:
    1. Gắn `borrowDetail.setBookCopy(copy)` và lưu `borrowCondition`, `borrowConditions`, `borrowConditionNote`.
    2. Đặt `copy.setStatus(BookCopyStatus.BORROWED)`.
    3. **Lưu đè tình trạng xác nhận lúc bàn giao** (`currentCondition`, `currentConditions`, `conditionNote`) ngược lại vào `book_copies`.
    4. Chuyển đơn sang `BORROWED`, đặt `actualPickupDate`, `dueDate = today + 45 ngày`.
- **Trạng thái Đang mượn (`BORROWED`)**: Hiển thị thêm huy hiệu `Bản #N (BC-...)` ngay dưới tên sách.
- **Đóng lối tắt bỏ qua quét QR** *(đề xuất kỹ thuật đã chốt)*: `ManualSearchModal` / `ScanStationPage` mở thẳng modal chi tiết đơn trên `/orders` thay vì gọi API chuyển thẳng sang `BORROWED` không có bản sao.

---

### 5.5. Gia hạn Trực tiếp tại Quầy & Quy tắc Hạn trả mới (+45 ngày)

#### A. Quy tắc tính Hạn trả mới (Thống nhất Hướng 3B cho cả Online & Tại quầy)
- Cập nhật trong `BorrowService` (gia hạn online & gia hạn trực tiếp):
  - **Giữ nguyên `createdAt` (ngày mượn ban đầu)** — không ghi đè thành hôm nay.
  - **Hạn trả mới**: `oldDueDate.isBefore(today) ? today.plusDays(45) : oldDueDate.plusDays(45)` (cộng dồn +45 ngày vào hạn trả cũ khi gia hạn sớm để sinh viên không mất ngày còn dư; nếu sách đã quá hạn thì tính +45 ngày kể từ hôm nay).

#### B. Phía Sinh viên (`RenewBooksModal.jsx` + `QrController.java`)
- **Tab 1 — Gia hạn Online (10.000đ/cuốn)**: Giữ nguyên luồng hiện tại (áp dụng hướng 3B: cộng dồn +45 ngày từ hạn trả cũ, giữ nguyên ngày mượn ban đầu).
- **Tab 2 — Gia hạn trực tiếp tại quầy**:
  - **Bỏ** toàn bộ hướng dẫn và nút "Tạo phiếu trả sách".
  - Hiển thị thông báo ngắn gọn:
    1. Sinh viên cầm trực tiếp các cuốn sách muốn gia hạn đến quầy thư viện đúng cơ sở đã mượn.
    2. Đưa **mã QR sinh viên** bên dưới (hoặc đọc MSSV) cho thủ thư tra cứu.
    3. Thủ thư quét mã QR trên từng cuốn sách mang lên để xác nhận đúng bản đã mượn và thực hiện gia hạn miễn phí (+45 ngày cộng dồn từ hạn trả cũ, tối đa 2 lần; nếu cuốn nào đang trễ hạn thì thanh toán phí trễ hạn rồi gia hạn).
  - Hiển thị **QR Sinh viên** (`STU|{username}` lấy từ endpoint mới `GET /api/qr/my-student-card`) kèm MSSV và Họ tên rõ ràng.

#### C. Phía Thủ thư — Trang mới `Gia hạn tại quầy` (`/desk-renewal`, `DeskRenewalPage.jsx`)
- Thêm mục **Gia hạn tại quầy** vào [Sidebar.jsx](file:///d:/HKDN/do_an_nhom/HKDN_HE_THONG_QUAN_LY_THU_VIEN/frontend-admin/src/components/Sidebar.jsx) và [App.jsx](file:///d:/HKDN/do_an_nhom/HKDN_HE_THONG_QUAN_LY_THU_VIEN/frontend-admin/src/App.jsx) (`LIBRARIAN` và `ADMIN`).
- **Bước 1 — Nhập MSSV hoặc Quét QR Sinh viên (`STU|...`)**:
  - Gọi `GET /api/borrows/desk-renewal/student/{studentCode}` (tự lọc sách đang mượn theo cơ sở của Thủ thư; nếu sinh viên có sách ở cơ sở khác thì hiện ghi chú số lượng đang mượn ở cơ sở khác).
  - Hiển thị thẻ thông tin sinh viên (Họ tên, MSSV, Chuyên ngành, Tổng số sách đang mượn tại cơ sở hiện tại).
- **Bước 2 — Quét QR từng cuốn sách để đưa lên "Danh sách sách chờ gia hạn"**:
  - Thanh quét/nhập mã bản sao (`BC-...`, tự nhận từ `/topic/book-copy-scan` của tay quét điện thoại / Bluetooth):
    - **Đúng bản sao sinh viên đang mượn** (`scannedCopy.id == borrowDetail.bookCopy.id`):
      - Nếu chưa hết lượt gia hạn (`renewalCount < 2`) → **thêm ngay vào bảng "Danh sách sách chờ gia hạn"** (nếu đã có trong danh sách thì báo *"Cuốn này đã có trong danh sách chờ gia hạn"*).
      - Nếu đã đạt tối đa `2/2` lượt → báo lỗi đỏ *"Cuốn sách này đã đạt giới hạn gia hạn tối đa (2/2 lần)"*.
    - **Sai bản sao** (cùng đầu sách sinh viên đang mượn, nhưng khác bản, VD mượn Bản #3 mà đưa Bản #2) → **báo lỗi đỏ nổi bật ngay**:
      > *"Sai bản sách! Sinh viên đang mượn Bản #3 (`BC-...-003`), nhưng bạn vừa quét Bản #2 (`BC-...-002`). Không thể gia hạn cuốn này!"*
    - **Bản sách không thuộc sinh viên này / sai cơ sở**: báo lỗi đỏ rõ lý do.
  - **Cấu trúc bảng "Danh sách sách chờ gia hạn"** (chỉ chứa những cuốn đã quét đúng mã hoặc thêm từ đơn cũ chưa có mã bản):
    - `Tên sách & Mã bản sao` (`Bản #3 · BC-...`)
    - `Lượt gia hạn` (`0/2 → 1/2` hoặc `1/2 → 2/2`)
    - `Hạn trả cũ → Hạn trả mới` (`oldDueDate → oldDueDate + 45d`, hoặc `today + 45d` nếu đang trễ hạn)
    - **Cột `Trạng thái hạn`**:
      - Huy hiệu xanh **`Hợp lệ`** (0 đ) nếu chưa quá hạn (hoặc đang trong 24h ân hạn đã đóng phạt).
      - Huy hiệu đỏ **`Trễ hạn X ngày · Phí Y đ`** nếu đã quá hạn (mức phạt quá hạn hiện hành: 5.000đ/ngày/cuốn).
    - **Cảnh báo Phiếu trả đang chờ (nếu có)**: Nếu cuốn sách đang nằm trong 1 phiếu trả `PENDING_RETURN` (`RT-...`), hiển thị nhãn cảnh báo vàng ngay trên dòng đó:
      > *"Đang nằm trong phiếu hẹn trả `RT-...`. Nếu gia hạn, cuốn này sẽ tự động được gỡ khỏi phiếu trả; nếu SV muốn trả cuốn này, bấm Xóa khỏi DS gia hạn."*
    - **Cột `Thao tác`**: Nút **`Xóa`** để gỡ cuốn sách khỏi danh sách đang chờ gia hạn (dùng khi sinh viên đổi ý muốn trả cuốn đó hoặc quét thừa).
  - **KHÔNG hiển thị cột kiểm tra tình trạng hư hại sách** ở màn hình gia hạn (tình trạng sách chỉ đối soát khi trả).
  - *Tương thích đơn cũ*: Dưới danh sách chờ gia hạn có khu vực gọn (thu gọn được) hiển thị các cuốn sinh viên đang mượn tại cơ sở hiện tại — riêng những đơn cũ chưa có `book_copy_id` có nút **`+ Thêm`** để thủ thư đưa vào danh sách chờ gia hạn mà không bị kẹt.
- **Bước 3 — Thanh toán phí quá hạn (nếu có) & Xác nhận Gia hạn**:
  - Tổng phí cần thu = tổng phí quá hạn của các cuốn nằm trong **Danh sách sách chờ gia hạn** (phí gia hạn tại quầy = `0 đ`).
  - **Nếu tổng phí = 0 đ**: Bấm **"Xác nhận gia hạn (N cuốn · +45 ngày)"** → hoàn tất ngay.
  - **Nếu tổng phí > 0 đ**: Chọn phương thức thanh toán **Tiền mặt (`CASH`)** hoặc **Chuyển khoản VietQR SePay (`TRANSFER`)** (tái sử dụng `VietQrPaymentBox` + phiên QR `UTHDESKRENEW...`), chỉ hoàn tất gia hạn sau khi xác nhận đã thu đủ phí quá hạn (lập biên lai `Fine` trạng thái `PAID`).
- **Xử lý Backend khi xác nhận (`POST /api/borrows/desk-renewal/confirm`)**:
  - Kiểm tra lại trên server: đúng cơ sở, chưa quá 2 lần gia hạn, khớp `scannedCopyCode == detail.bookCopy.copyCode` (với đơn có gắn `bookCopy`).
  - Nếu cuốn sách đang nằm trong một `ReturnTicket` trạng thái `PENDING_RETURN`:
    - **Tự động xóa `ReturnDetail` của cuốn sách đó khỏi `ReturnTicket`**.
    - Nếu `ReturnTicket` sau khi gỡ không còn `ReturnDetail` nào nữa → tự động chuyển `ReturnTicket.status = CANCELLED` với ghi chú *"Tự động hủy do sinh viên đã chuyển sang gia hạn trực tiếp tại quầy"*.
  - Cập nhật cho từng cuốn trong danh sách:
    - Giữ nguyên `createdAt` (ngày mượn ban đầu).
    - `dueDate = oldDueDate.isBefore(today) ? today.plusDays(45) : oldDueDate.plusDays(45)` (hướng 3B).
    - `renewalCount = renewalCount + 1`.
    - `status = BORROWING`, xóa cờ quá hạn cũ (`overdueFinePaidAt`, `overdueGraceUntil`, `finePaidUntilDate`).
- **Backend APIs cho Gia hạn tại quầy**:
  - `GET /api/borrows/desk-renewal/student/{studentCode}` *(LIBRARIAN, ADMIN)*
  - `POST /api/borrows/desk-renewal/verify-copy` *(LIBRARIAN, ADMIN)*
  - `POST /api/borrows/desk-renewal/confirm` *(LIBRARIAN, ADMIN)*
  - `POST /api/payments/desk-renewal/qr`, `GET /api/payments/desk-renewal/{sessionId}/status`, `POST /api/payments/desk-renewal/{sessionId}/confirm` *(LIBRARIAN, ADMIN)*

---

### 5.6. Luồng Đơn trả: Đối chiếu đúng Bản sao & Cập nhật Tình trạng ngược lại Kho ([ReturnWorkflowPage.jsx](file:///d:/HKDN/do_an_nhom/HKDN_HE_THONG_QUAN_LY_THU_VIEN/frontend-admin/src/pages/ReturnWorkflowPage.jsx))

- Trong modal đối soát nhận trả (`PENDING_RETURN`):
  - Mỗi dòng sách hiển thị mã bản sao sinh viên đã mượn (VD: `Bản #3 · BC-42-CS1-003`) nếu đơn có gắn `bookCopy`.
  - Bổ sung thanh **"Quét QR đối chiếu bản sách trả"** ngay đầu bảng (tự nhận từ `/topic/book-copy-scan` + ô nhập mã thủ công):
    - Quét đúng bản sao đã mượn → đánh dấu dòng đó **Đã khớp bản #3** (huy hiệu xanh).
    - Quét nhầm bản khác cùng đầu sách (VD Bản #2 thay vì Bản #3) → báo lỗi đỏ ngay (**"Sai bản sách! Sinh viên mượn Bản #3, đang trả Bản #2"**).
    - Nếu chọn tình trạng **Mất sách (`LOST`)** → tự bỏ qua yêu cầu quét QR bản sao.
    - Nếu **đơn cũ (`bookCopy == null`)** → không chặn hoàn tất trả sách.
  - Nút **Xác nhận nhận trả** chỉ mở khi tất cả sách có gắn `bookCopy` (và không phải `LOST`) đã được quét khớp bản sao.
  - **Gọn giao diện**: Bỏ nút "Gia hạn trực tiếp" trong modal phiếu trả (toàn bộ gia hạn trực tiếp đã chuyển về trang **Gia hạn tại quầy** riêng).
  - **Đóng lối tắt**: `ReturnVerificationView` / `ManualSearchModal` điều hướng mở thẳng modal trên `/returns` thay vì hoàn tất trả không qua quét bản sao.
- **Backend (`ReturnService.completeReturnTicket`)**:
  - Nhận `scannedCopyCode` cho từng item; xác thực trên server nếu `borrowDetail.getBookCopy() != null` và `condition != LOST` thì `scannedCopyCode` phải khớp `borrowDetail.getBookCopy().getCopyCode()`.
  - Khi hoàn tất trả sách:
    - Nếu `condition == LOST`: đặt `bookCopy.setStatus(BookCopyStatus.LOST)`.
    - Ngược lại: đặt `bookCopy.setStatus(BookCopyStatus.AVAILABLE)` và **cập nhật `currentCondition`, `currentConditions`, `conditionNote` của `bookCopy` theo đúng tình trạng thực tế thủ thư vừa đối soát lúc trả**.
    - Lần mượn tiếp theo khi thủ thư quét mã bản sao này lúc bàn giao, hệ thống sẽ tự động hiện đúng tình trạng mới nhất vừa lưu!

---

## 6. Những phần để lại cho bước Lập kế hoạch & Triển khai (Left to the Builder)

- Chi tiết bố cục CSS/Responsive của `BookCopiesModal`, thẻ QR sinh viên trong `RenewBooksModal`, và trang `DeskRenewalPage` (đồng bộ giao diện hiện có).
- Định dạng lưới in tem QR (`@media print` — chia cột gọn trên khổ A4, tránh cắt ngang tem khi sang trang).
- Chi tiết truy vấn T-SQL CTE trong `BookCopyBootstrap` đảm bảo tương thích SQL Server 2022 và chạy dưới 3 giây cho 10.355 đầu sách.
- Cập nhật câu thông báo lỗi tiếng Việt rõ ràng và toast feedback.
