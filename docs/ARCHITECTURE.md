# Kiến Trúc Hệ Thống & Sơ Đồ Nghiệp Vụ

Tài liệu mô tả kiến trúc tổng thể, sơ đồ Use Case, cấu trúc mô-đun, quy tắc nghiệp vụ, sơ đồ trạng thái và sơ đồ tuần tự cho **Hệ thống Quản lý Thư viện UTH**.

---

## 1. Kiến trúc tổng thể

```mermaid
flowchart TB
    subgraph Client["Tầng Giao diện (React 18 + Vite 6)"]
        SV["Cổng Sinh viên (frontend-student :5173)"]
        AD["Cổng Quản trị (frontend-admin :5174)"]
        RM["Máy quét QR từ xa (Trình duyệt điện thoại)"]
    end

    subgraph Server["Tầng Máy chủ (backend-spring :8080)"]
        SEC["Spring Security + JWT Filter"]
        CTRL["REST Controllers & AI Controller"]
        WS["WebSocket STOMP Broker"]
        SVC["Service Layer (Nghiệp vụ, QR, Mail, Thanh toán)"]
        SCH["Scheduler (08:00 nhắc hạn • 08:30 quá hạn & hủy 48h)"]
        REPO["Spring Data JPA Repositories"]
    end

    subgraph External["Tầng Dữ liệu & Dịch vụ ngoài"]
        DB[("SQL Server 2022 - library_db :1433")]
        SMTP["SMTP Mail Server"]
        GEM["Google Gemini API"]
        SEPAY["SePay VietQR Webhook"]
    end

    SV -->|"HTTPS / REST + JWT"| SEC
    AD -->|"HTTPS / REST + JWT"| SEC
    AD <-->|"WebSocket STOMP"| WS
    RM -->|"WebSocket / REST"| WS
    SEC --> CTRL
    CTRL --> SVC
    WS --> SVC
    SCH --> SVC
    SVC --> REPO
    REPO --> DB
    SVC --> SMTP
    SVC --> GEM
    SEPAY -->|"POST /api/payments/webhook/sepay"| CTRL
```

---

## 2. Sơ đồ Use Case

```mermaid
flowchart LR
    SV(["Sinh viên"])
    TT(["Thủ thư"])
    QT(["Quản trị viên"])
    HT(["Hệ thống tự động"])

    subgraph UC_AUTH["Xác thực & Tài khoản"]
        UC1["Đăng ký / Xác thực email"]
        UC2["Đăng nhập JWT"]
        UC3["Cập nhật hồ sơ & Đổi mật khẩu"]
    end

    subgraph UC_SV["Nghiệp vụ Sinh viên"]
        UC4["Tra cứu, lọc & xem gợi ý sách"]
        UC5["Quản lý giỏ mượn & Đặt lịch Pick & Go"]
        UC6["Xem sách đang mượn & Hủy đơn chờ"]
        UC7["Gia hạn trực tuyến (VietQR / SePay)"]
        UC8["Tạo phiếu hẹn trả QR"]
        UC9["Xem lịch sử, nợ phạt & Xuất biên lai"]
        UC10["Chat với trợ lý ảo AI"]
    end

    subgraph UC_TT["Nghiệp vụ Quầy & Kho"]
        UC11["Quản lý đầu sách & Bản sao QR"]
        UC12["Duyệt & chuẩn bị đơn mượn"]
        UC13["Quét QR bàn giao sách"]
        UC14["Ghép đôi điện thoại quét không dây"]
        UC15["Đối soát trả sách & Đánh giá hư hại"]
        UC16["Gia hạn trực tiếp tại quầy"]
        UC17["Thu tiền phạt & Đối soát biên lai"]
    end

    subgraph UC_QT["Quản trị Hệ thống"]
        UC18["Xem Dashboard thống kê"]
        UC19["Quản lý tài khoản sinh viên"]
        UC20["Quản lý thủ thư & Phân quyền"]
        UC21["Theo dõi nhật ký hoạt động"]
    end

    subgraph UC_SYS["Tác vụ tự động"]
        UC22["Gửi email xác thực & biên nhận"]
        UC23["Nhắc hạn trả sách (08:00 AM)"]
        UC24["Quét quá hạn, hủy đơn quá 48h & phiếu trả (08:30 AM)"]
        UC25["Xử lý webhook thanh toán SePay"]
    end

    SV --> UC1
    SV --> UC2
    SV --> UC3
    SV --> UC4
    SV --> UC5
    SV --> UC6
    SV --> UC7
    SV --> UC8
    SV --> UC9
    SV --> UC10

    TT --> UC2
    TT --> UC11
    TT --> UC12
    TT --> UC13
    TT --> UC14
    TT --> UC15
    TT --> UC16
    TT --> UC17
    TT --> UC18
    TT --> UC19

    QT --> UC2
    QT --> UC18
    QT --> UC19
    QT --> UC20
    QT --> UC21

    HT --> UC22
    HT --> UC23
    HT --> UC24
    HT --> UC25
```

---

## 3. Phân chia trách nhiệm theo mô-đun

### Backend (`backend-spring/src/main/java/com/library/`)
| Gói (Package) | Vai trò |
| :--- | :--- |
| `ai/` | Controller trợ lý AI, tích hợp Gemini, giới hạn tần suất (rate limit), feedback và thống kê |
| `common/` | Khuôn phản hồi chuẩn `ApiResponse<T>` và xử lý ngoại lệ dùng chung |
| `config/` | Cấu hình Spring Security, bộ lọc JWT, CORS, WebSocket STOMP, Mail, thanh toán |
| `controller/` | Các controller REST & STOMP cho xác thực, sách, bản sao, mượn, trả, quầy, thanh toán, QR, quản trị |
| `entity/` | 8 thực thể JPA ánh xạ trực tiếp với SQL Server |
| `enums/` | Các enum trạng thái đơn, trạng thái sách, tình trạng vật lý, cơ sở, vai trò, vị trí kệ |
| `repository/` | Truy vấn Spring Data JPA và khóa giao dịch (`PESSIMISTIC_WRITE`) |
| `service/` | Logic nghiệp vụ lõi, sinh QR ZXing, gửi email, lịch nhắc hạn, xử lý webhook SePay |
| `util/` | Các tiện ích dùng chung |

### Frontend Sinh viên (`frontend-student/src/`)
| Đường dẫn | Vai trò |
| :--- | :--- |
| `App.jsx`, `main.jsx` | Định tuyến, `ErrorBoundary`, lazy-loading và bảo vệ đường dẫn cần đăng nhập |
| `constants/libraryConfig.js` | Nguồn cấu hình duy nhất: `BREAKPOINTS`, `LIBRARY_POLICY`, `APP_EVENTS`, `STORAGE_KEYS` |
| `hooks/` | Hook dùng chung: `useMediaQuery`, `useRecommendations`, `useLibraryChat`, `useOnlineRenewal` |
| `services/` | `axiosClient` và các module gọi API (`authApi`, `bookApi`, `borrowApi`, `returnApi`, `paymentApi`, `aiChatService`, `aiSearchService`) |
| `utils/` | Module đơn trách nhiệm: `storage`, `appEvents`, `logger`, `authSession`, `cartStorage`, `bookmarksStorage`, `loanMappers`, `campusStock`, `receiptExport`, `chatbotHelpers`, `studentSession` (barrel) |
| `components/` | Thành phần giao diện chung, layout điều hướng, modal (`RenewBooksModal`, `ReturnQrModal`, `OverdueFineQrModal`, `ReturnScheduleModal`) |
| `pages/` | Các trang chính: Trang chủ, Danh mục, Chi tiết sách, Đặt lịch, Đang mượn, Lịch sử, Hồ sơ, Đăng nhập/Đăng ký |
| `data/` | Dữ liệu tĩnh (`campusesData`, `chatbotKnowledge`, `mockLoans`) |

### Frontend Quản trị (`frontend-admin/src/`)
| Đường dẫn | Vai trò |
| :--- | :--- |
| `api/`, `services/` | Kết nối REST API và WebSocket STOMP cho trạm quét |
| `components/` | Card thống kê, bộ quét QR webcam, modal ghép đôi thiết bị, modal đối soát trả sách |
| `pages/` | Dashboard, Kho sách & bản sao, Luồng đơn mượn, Trạm quét, Máy quét từ xa, Theo dõi phạt, Người dùng, Nhật ký |
| `hooks/`, `utils/` | Hook và tiện ích dùng chung |

---

## 4. Quy tắc nghiệp vụ chính thức

Các quy tắc được tập trung tại `frontend-student/src/constants/libraryConfig.js` và kiểm soát chặt chẽ ở backend:

| Quy tắc | Giá trị | Ghi chú |
| :--- | :--- | :--- |
| Hạn mức mượn đồng thời | **20 cuốn / sinh viên** | Không cho mượn trùng 1 đầu sách đang giữ |
| Thời hạn mượn tiêu chuẩn | **45 ngày** | Tính từ lúc thủ thư bàn giao tại quầy |
| Giới hạn gia hạn trực tuyến | **1 lần / bản sách** | Cộng thêm **+45 ngày** từ hạn cũ; khóa nếu đã quá hạn |
| Phí gia hạn trực tuyến | **10.000 VNĐ / cuốn** | Thanh toán qua VietQR (MB Bank + SePay webhook) |
| Phí phạt trả trễ hạn | **5.000 VNĐ / cuốn / ngày** | Nợ phạt `UNPAID` hoặc còn sách quá hạn sẽ khóa đặt mượn mới |
| Thời gian giữ đơn tại quầy | **48 giờ** | Đơn quá hạn nhận sẽ bị hủy |
| Thời hạn phiên quét QR | **30 phút** | Áp dụng cho QR đơn/phiếu và ghép đôi thiết bị |
| Quy tắc cơ sở trả sách | **Cùng cơ sở đã mượn** | Không gộp sách từ nhiều cơ sở vào cùng 1 phiếu hẹn trả |

### Bảng phí bồi thường hư hại & mất sách (`BookCondition`)
| Mã tình trạng | Mức độ | Phí bồi thường | Trạng thái bản sao sau trả |
| :--- | :--- | :---: | :--- |
| `NORMAL` | Nguyên vẹn, tốt | **0 VNĐ** | `AVAILABLE` |
| `TORN_COVER` | Rách bìa | **20.000 VNĐ** | `AVAILABLE` (cập nhật `current_condition`) |
| `DIRTY_PAGE` | Vẽ bẩn / rách trang | **30.000 VNĐ** | `AVAILABLE` (cập nhật `current_condition`) |
| `WATER_DAMAGED` | Ướt nước / ẩm mốc | **50.000 VNĐ** | `AVAILABLE` (cập nhật `current_condition`) |
| `LOST` | Mất sách (100% giá trị) | **120.000 VNĐ** | `LOST` (không cộng lại tồn kho) |

### Danh sách 3 cơ sở UTH
| Mã | Địa chỉ | Giờ mở cửa (T2 – T7) | Ca tối (17:30 – 20:00) |
| :--- | :--- | :--- | :--- |
| `CS1` | Số 2 Võ Oanh, P.25, Q. Bình Thạnh | 07:30 – 20:30 | Có |
| `CS2` | Số 10 Đường số 12, P. An Khánh, TP. Thủ Đức | 07:30 – 17:00 | Không |
| `CS3` | Số 70 Tô Ký, P. Trung Mỹ Tây, Quận 12 | 07:30 – 17:00 | Không |

---

## 5. Sơ đồ trạng thái (State Diagrams)

### 5.1 Vòng đời Đơn mượn (`BorrowOrderStatus`)
```mermaid
stateDiagram-v2
    [*] --> NEW : "Sinh viên đặt mượn"
    NEW --> PROCESSING : "Thủ thư tiếp nhận"
    NEW --> CANCELLED : "Hủy trước khi lấy"
    PROCESSING --> READY_FOR_PICKUP : "Soạn xong sách"
    PROCESSING --> CANCELLED : "Hủy đơn"
    READY_FOR_PICKUP --> BORROWED : "Quét QR bàn giao"
    READY_FOR_PICKUP --> CANCELLED : "Quá hạn giữ 48h"
    BORROWED --> RETURNED : "Trả đủ các cuốn"
    RETURNED --> [*]
    CANCELLED --> [*]
```

### 5.2 Vòng đời Chi tiết sách mượn (`BorrowDetailStatus`)
```mermaid
stateDiagram-v2
    [*] --> BORROWING : "Bàn giao tại quầy"
    BORROWING --> BORROWING : "Gia hạn (+45 ngày, tối đa 1 lần)"
    BORROWING --> OVERDUE : "Quá hạn trả"
    BORROWING --> RETURNED : "Trả đúng hạn"
    BORROWING --> LOST : "Báo mất"
    OVERDUE --> RETURNED : "Trả trễ & xử lý phạt"
    OVERDUE --> LOST : "Báo mất & bồi thường"
    RETURNED --> [*]
    LOST --> [*]
```

### 5.3 Vòng đời Phiếu hẹn trả (`ReturnTicketStatus`)
```mermaid
stateDiagram-v2
    [*] --> PENDING_RETURN : "Tạo phiếu hẹn trả QR"
    PENDING_RETURN --> COMPLETED : "Đối soát & hoàn tất trả"
    PENDING_RETURN --> CANCELLED : "Hủy phiếu hẹn"
    COMPLETED --> [*]
    CANCELLED --> [*]
```

### 5.4 Vòng đời Bản sao vật lý (`BookCopyStatus`)
```mermaid
stateDiagram-v2
    [*] --> AVAILABLE : "Nhập kho & sinh mã QR"
    AVAILABLE --> BORROWED : "Gán khi bàn giao tại quầy"
    BORROWED --> AVAILABLE : "Trả sách (cập nhật current_condition)"
    BORROWED --> LOST : "Báo mất (ngừng lưu thông)"
    AVAILABLE --> LOST : "Kiểm kê xác nhận thất lạc"
    LOST --> [*]
```

---

## 5B. Sơ đồ luồng nghiệp vụ (Flowcharts)

### Đặt mượn sách Pick & Go & Quét QR bàn giao
```mermaid
flowchart TD
    START(["Bắt đầu: Truy cập Cổng Sinh viên"]) --> AUTH{"Đã đăng nhập JWT?"}
    AUTH -- "Chưa" --> LOGIN["Đăng nhập / Đăng ký & xác thực email"]
    LOGIN --> SEARCH["Tra cứu sách & kiểm tra vị trí kệ (A1–D3)"]
    AUTH -- "Rồi" --> SEARCH
    SEARCH --> STOCK{"Còn available_quantity > 0?"}
    STOCK -- "Hết sách" --> OUT["Thông báo hết sách / gợi ý cơ sở khác"]
    OUT --> SEARCH
    STOCK -- "Còn sách" --> CART["Thêm giỏ mượn, chọn cơ sở & lịch hẹn"]
    CART --> CHECK{"Đủ điều kiện? (Không nợ, ≤ 20 cuốn, không trùng)"}
    CHECK -- "Không đủ" --> REJECT["Từ chối tạo đơn & nêu lý do"]
    REJECT --> END(["Kết thúc"])
    CHECK -- "Hợp lệ" --> CREATE["Tạo đơn NEW & trừ tạm tồn kho"]
    CREATE --> PREP["Thủ thư gom sách (PROCESSING)"]
    PREP --> CANCEL{"SV chủ động hủy đơn?"}
    CANCEL -- "Có" --> CANCELEXEC["CANCELLED & hoàn kho"]
    CANCELEXEC --> END
    CANCEL -- "Không" --> READY["Sẵn sàng lấy (READY_FOR_PICKUP) & sinh QR"]
    READY --> WAIT48{"Sinh viên đến nhận trong 48h?"}
    WAIT48 -- "Quá 48h" --> AUTO["Scheduler 08:30 AM tự hủy & hoàn kho"]
    AUTO --> END
    WAIT48 -- "Đúng hẹn" --> SCAN{"Thủ thư quét QR thành công?"}
    SCAN -- "Lỗi QR" --> MANUAL["Nhập tay mã SV / SĐT / mã đơn"]
    SCAN -- "OK" --> HANDOVER["Gán book_copy_id, BORROWED & hạn +45 ngày"]
    MANUAL --> HANDOVER
    HANDOVER --> END
```

### Trả sách, Đối soát tình trạng & Xử lý phạt
```mermaid
flowchart TD
    START(["Bắt đầu: Tạo phiếu hẹn trả (ReturnTicket)"]) --> QR["Chọn sách cùng cơ sở & nhận mã QR (RT-...)"]
    QR --> LOOP["Quét QR & lấy cuốn tiếp theo (ReturnDetail)"]
    LOOP --> OD{"Quá hạn due_date?"}
    OD -- "Quá hạn" --> LATE["late_fee = số ngày trễ × 5.000đ"]
    OD -- "Đúng hạn" --> NOLATE["late_fee = 0đ"]
    LATE --> COND{"Tình trạng vật lý"}
    NOLATE --> COND
    COND -- "NORMAL" --> F0["damage_fee = 0đ"]
    COND -- "Hư hại (20k / 30k / 50k)" --> FD["Tính damage_fee & cập nhật current_condition"]
    COND -- "LOST" --> FL["damage_fee = 120.000đ"]
    F0 --> ISLOST{"Là MẤT (LOST)?"}
    FD --> ISLOST
    FL --> ISLOST
    ISLOST -- "Có" --> LOST["BorrowDetail = LOST, BookCopy = LOST (không cộng kho)"]
    ISLOST -- "Không" --> RET["BorrowDetail = RETURNED, BookCopy = AVAILABLE (+tồn kho)"]
    LOST --> MORE{"Còn cuốn khác?"}
    RET --> MORE
    MORE -- "Còn" --> LOOP
    MORE -- "Hết" --> FINE{"Tổng phạt > 0?"}
    FINE -- "Có" --> PAY["Tạo Fine (UNPAID) → Thu CASH/VietQR → PAID"]
    PAY --> DONE["ReturnTicket = COMPLETED; hết sách → BorrowOrder = RETURNED"]
    FINE -- "Không" --> DONE
    DONE --> MAIL["Gửi email biên nhận trả sách"]
    MAIL --> END(["Kết thúc"])
```

---

## 5C. Sơ đồ lớp thực thể miền nghiệp vụ (Class Diagram)

```mermaid
classDiagram
    direction LR
    class User {
      +Long id
      +String username
      +String fullName
      +String email
      +String phone
      +String major
      +String campus
      +Role role
      +UserStatus status
    }
    class Book {
      +Long id
      +String title
      +String author
      +String category
      +String documentCode
      +ShelfLocation shelfLocation
      +Integer totalQuantity
      +Integer availableQuantity
      +Integer cs1Quantity
      +Integer cs2Quantity
      +Integer cs3Quantity
    }
    class BookCopy {
      +Long id
      +String copyCode
      +Integer copyNumber
      +String campus
      +BookCopyStatus status
      +BookCondition currentCondition
      +String conditionNote
    }
    class BorrowOrder {
      +Long id
      +String orderCode
      +LocalDate pickupDate
      +LocalDateTime actualPickupDate
      +LocalDateTime cancelledAt
      +CampusCode pickupCampus
      +BorrowOrderStatus status
    }
    class BorrowDetail {
      +Long id
      +LocalDate dueDate
      +LocalDateTime actualReturnDate
      +Integer renewalCount
      +BorrowDetailStatus status
      +BookCondition borrowCondition
      +LocalDateTime overdueGraceUntil
    }
    class ReturnTicket {
      +Long id
      +String ticketCode
      +LocalDate scheduledReturnDate
      +LocalDateTime actualReturnDate
      +CampusCode returnCampus
      +ReturnTicketStatus status
      +String librarianNote
    }
    class ReturnDetail {
      +Long id
      +BookCondition bookCondition
      +String bookConditions
      +BigDecimal damageFee
      +String note
    }
    class Fine {
      +Long id
      +String fineCode
      +Integer overdueDays
      +BigDecimal lateFee
      +BigDecimal damageFee
      +BigDecimal totalAmount
      +FineStatus status
      +LocalDateTime paymentDate
      +PaymentMethod paymentMethod
    }
    User "1" --> "0..*" BorrowOrder : places
    User "1" --> "0..*" ReturnTicket : schedules
    User "1" --> "0..*" Fine : incurs
    Book "1" *-- "1..*" BookCopy : hasCopies
    Book "1" --> "0..*" BorrowDetail : referencedBy
    BookCopy "0..1" --> "0..*" BorrowDetail : assignedTo
    BorrowOrder "1" *-- "1..*" BorrowDetail : contains
    ReturnTicket "1" *-- "1..*" ReturnDetail : includes
    BorrowDetail "1" --> "0..*" ReturnDetail : checkedBy
    ReturnTicket "0..1" --> "0..*" Fine : generates
    BorrowDetail "0..1" --> "0..*" Fine : generates
```

---

## 6. Sơ đồ tuần tự (Sequence Diagrams)

### 6.1 Đăng ký & Xác thực email
```mermaid
sequenceDiagram
    actor SV as Sinh viên
    participant FE as Cổng Sinh viên
    participant API as AuthController
    participant DB as SQL Server
    participant Mail as Spring Mail

    SV->>FE: Nhập thông tin đăng ký (@ut.edu.vn)
    FE->>API: POST /api/auth/register
    API->>DB: Lưu tài khoản chờ xác thực (BCrypt)
    API->>Mail: Gửi liên kết xác thực email
    Mail-->>SV: Nhận email xác thực
    SV->>API: GET /api/auth/verify-email?token=...
    API->>DB: Kích hoạt tài khoản (ACTIVE)
    SV->>FE: Đăng nhập
    FE->>API: POST /api/auth/login
    API-->>FE: Trả JWT token + thông tin user
```

### 6.2 Đặt mượn Pick & Go & Bàn giao tại quầy
```mermaid
sequenceDiagram
    actor SV as Sinh viên
    participant FE as Cổng Sinh viên
    actor TT as Thủ thư
    participant AD as Cổng Quản trị
    participant API as Backend Spring Boot
    participant DB as SQL Server

    SV->>FE: Chọn sách, cơ sở, ngày & khung giờ
    FE->>API: POST /api/borrows/create (JWT)
    API->>DB: Kiểm tra nợ phạt, hạn mức (<= 20) & khóa tồn kho
    DB-->>API: Kết quả kiểm tra điều kiện
    alt Không đủ điều kiện hoặc hết sách
        API-->>FE: 400 BadRequest (nêu rõ lý do)
        FE-->>SV: Hiển thị thông báo từ chối
    else Hợp lệ
        API->>DB: Trừ tồn kho khả dụng & INSERT borrow_orders (NEW)
        API-->>FE: Trả orderCode (OD-...) + ảnh QR Base64
        TT->>AD: Chuyển đơn sang PROCESSING -> READY_FOR_PICKUP
        AD->>API: PUT /api/borrows/{orderId}/status
        SV->>TT: Xuất trình mã QR đơn mượn
        TT->>AD: Quét QR đơn mượn
        AD->>API: POST /api/operations/handover
        API->>DB: Cập nhật BORROWED, gán book_copy_id & dueDate = +45 ngày
        API-->>AD: Hoàn tất bàn giao
    end
```

### 6.3 Gia hạn trực tuyến qua VietQR (SePay)
```mermaid
sequenceDiagram
    actor SV as Sinh viên
    participant FE as Cổng Sinh viên
    participant API as PaymentController
    participant SePay as SePay Webhook
    participant DB as SQL Server

    SV->>FE: Chọn sách hợp lệ & bấm gia hạn online
    FE->>API: POST /api/payments/online-renewal/qr
    API-->>FE: Trả sessionId + mã VietQR (10.000đ/cuốn)
    loop Kiểm tra mỗi 2.5 giây
        FE->>API: GET /api/payments/online-renewal/{sessionId}/status
        API-->>FE: PENDING hoặc PAID
    end
    SV->>SePay: Chuyển khoản qua app ngân hàng
    SePay->>API: POST /api/payments/webhook/sepay
    API->>DB: Xác nhận thanh toán, renewalCount + 1, dueDate + 45 ngày
    FE->>API: GET /status -> PAID
    FE-->>SV: Hiển thị hạn trả mới & phát sự kiện đồng bộ
```

### 6.4 Hẹn trả sách, đối soát & thu phạt
```mermaid
sequenceDiagram
    actor SV as Sinh viên
    participant FE as Cổng Sinh viên
    actor TT as Thủ thư
    participant AD as Cổng Quản trị
    participant API as ReturnController
    participant DB as SQL Server
    participant Mail as Spring Mail

    SV->>FE: Chọn các cuốn cùng cơ sở & ngày hẹn trả
    FE->>API: POST /api/returns/create-ticket
    API->>DB: Tạo ReturnTicket (PENDING_RETURN)
    API-->>FE: Trả ticketCode (RT-...) + QR Base64
    SV->>TT: Xuất trình mã QR phiếu trả tại quầy
    TT->>AD: Quét mã QR -> Mở bảng đối soát
    TT->>AD: Đánh giá tình trạng vật lý từng bản sách
    AD->>API: POST /api/returns/{ticketId}/complete
    API->>DB: UPDATE return_details (book_condition, damage_fee)
    alt Sách bị MẤT (LOST)
        API->>DB: UPDATE borrow_details = LOST, book_copies = LOST (không cộng kho)
    else Sách còn trả về kho
        API->>DB: UPDATE borrow_details = RETURNED, book_copies = AVAILABLE (+available_quantity)
    end
    API->>DB: UPDATE return_tickets = COMPLETED; hết sách -> borrow_orders = RETURNED
    opt Có phát sinh phạt (late_fee + damage_fee > 0)
        API->>DB: INSERT fines (status = UNPAID)
        API-->>AD: Trả biên lai phạt + mã VietQR thanh toán
        TT->>AD: Xác nhận thu phạt (CASH hoặc VietQR)
        AD->>API: POST /api/operations/fines/{fineId}/pay
        API->>DB: UPDATE fines SET status = PAID, payment_date = GETDATE()
    end
    API->>Mail: Gửi email biên nhận trả sách
    API-->>AD: Trả kết quả COMPLETED & tổng tiền phạt
```

### 6.5 Ghép đôi điện thoại làm máy quét QR không dây
```mermaid
sequenceDiagram
    actor TT as Thủ thư
    participant AD as Trạm quét (Máy tính)
    participant API as Backend + STOMP
    participant Phone as Trình duyệt điện thoại

    TT->>AD: Bấm Ghép đôi điện thoại
    AD->>API: POST /api/scanner/session
    API-->>AD: sessionToken + Mã QR ghép đôi
    Phone->>AD: Quét mã QR ghép đôi
    Phone->>API: POST /api/scanner/pair (hoặc STOMP /app/scanner/pair)
    API-->>AD: Thông báo DEVICE_PAIRED qua /topic/scanner/{token}
    TT->>Phone: Quét mã đơn/phiếu/sách
    Phone->>API: Gửi mã qua STOMP /app/scanner/scan
    API-->>AD: Chuyển tiếp mã quét theo thời gian thực
```

### 6.6 Trợ lý ảo AI (`POST /api/ai/chat`)
```mermaid
sequenceDiagram
    actor SV as Sinh viên
    participant FE as Cổng Sinh viên
    participant API as AiController
    participant DB as SQL Server
    participant Gem as Gemini API

    SV->>FE: Nhập câu hỏi về sách / quy định
    FE->>API: POST /api/ai/chat (message, history, bookIds)
    API->>API: Kiểm tra giới hạn tốc độ (15 req/phút/IP)
    API->>DB: Xác minh danh sách bookIds thực tế trong kho
    API->>Gem: Gửi prompt hệ thống + ngữ cảnh đã xác minh
    Gem-->>API: Câu trả lời tự nhiên
    API-->>FE: Trả nội dung + sách gợi ý + requestId
```

---

## 7. Bảo mật hệ thống
- Xác thực JWT không trạng thái (HMAC-SHA256, thời hạn 24 giờ, cấu hình qua `JWT_SECRET`).
- Mật khẩu băm bằng BCrypt.
- Phân quyền theo 3 vai trò: `STUDENT`, `LIBRARIAN`, `ADMIN`.
- Kiểm soát nguồn gốc truy cập bằng `CORS_ALLOWED_ORIGINS`.
- Khóa `GEMINI_API_KEY` chỉ đặt phía backend, không đưa vào biến `VITE_*` trên bản build công khai.
- Endpoint công khai `/api/ai/chat` có rate limit theo địa chỉ client và chỉ nạp dữ liệu sách tồn tại thật từ CSDL.
- Phía frontend sinh viên gom sự kiện đồng bộ qua `utils/appEvents.js`, thao tác lưu trữ an toàn qua `utils/storage.js`, ghi log chỉ ở môi trường dev qua `utils/logger.js` và bọc `ErrorBoundary` chống trắng màn hình.
