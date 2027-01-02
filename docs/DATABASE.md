# Thiết Kế Cơ Sở Dữ Liệu (SQL Server)

Tên cơ sở dữ liệu: **`library_db`** (Microsoft SQL Server 2019 / 2022).

---

## 1. Danh sách tệp trong `database/`

| Tệp | Mục đích |
| :--- | :--- |
| `schema.sql` | Script T-SQL khởi tạo `library_db`, 8 bảng lõi, ràng buộc, chỉ mục và dữ liệu khởi đầu |
| `seed_uth_2000_books.sql` | Script nạp bộ dữ liệu mở rộng (~2.000 đầu sách UTH) |
| `ImportUthBooks.java` | Tiện ích Java chuyển đổi / nhập danh mục sách |
| `library_db.bak` | Bản sao lưu đầy đủ CSDL (được mount vào Docker tại `/var/opt/mssql/backup`) |

---

## 2. Sơ đồ quan hệ thực thể (ERD)

Sơ đồ dưới đây khớp trực tiếp với 8 JPA entity lõi trong `backend-spring/src/main/java/com/library/entity/` cùng bảng phụ `ai_chat_feedback` trong `backend-spring/src/main/java/com/library/ai/`:

```mermaid
erDiagram
    users ||--o{ borrow_orders : "dat_muon"
    users ||--o{ return_tickets : "tao_phieu_tra"
    users ||--o{ fines : "phat_sinh_phat"
    books ||--o{ book_copies : "co_ban_sao"
    books ||--o{ borrow_details : "duoc_muon"
    book_copies ||--o{ borrow_details : "gan_ban_sao"
    borrow_orders ||--|{ borrow_details : "chua_chi_tiet"
    borrow_details ||--o{ return_details : "doi_soat_tra"
    return_tickets ||--|{ return_details : "gom_sach_tra"
    borrow_details ||--o{ fines : "phat_theo_sach"
    return_tickets ||--o{ fines : "phat_theo_phieu"

    users {
        bigint id PK
        varchar username UK
        varchar password
        nvarchar full_name
        varchar email UK
        varchar phone
        nvarchar major
        varchar campus
        varchar role
        varchar status
        datetime created_at
        datetime updated_at
    }

    books {
        bigint id PK
        nvarchar title
        nvarchar author
        nvarchar category
        varchar document_code
        nvarchar document_type
        varchar shelf_location
        nvarchar publisher
        int publish_year
        nvarchar description
        varchar cover_image
        int total_quantity
        int available_quantity
        int cs1_quantity
        int cs2_quantity
        int cs3_quantity
        datetime created_at
        datetime updated_at
    }

    book_copies {
        bigint id PK
        bigint book_id FK
        varchar copy_code UK
        int copy_number
        varchar campus
        varchar status
        varchar current_condition
        varchar current_conditions
        nvarchar condition_note
        datetime created_at
        datetime updated_at
    }

    borrow_orders {
        bigint id PK
        varchar order_code UK
        bigint user_id FK
        date pickup_date
        datetime actual_pickup_date
        datetime cancelled_at
        varchar pickup_campus
        varchar status
        nvarchar note
        datetime created_at
        datetime updated_at
    }

    borrow_details {
        bigint id PK
        bigint borrow_order_id FK
        bigint book_id FK
        bigint book_copy_id FK
        date due_date
        datetime actual_return_date
        int renewal_count
        varchar status
        varchar borrow_condition
        varchar borrow_conditions
        nvarchar borrow_condition_note
        datetime overdue_fine_paid_at
        datetime overdue_grace_until
        date fine_paid_until_date
        datetime created_at
        datetime updated_at
    }

    return_tickets {
        bigint id PK
        varchar ticket_code UK
        bigint user_id FK
        date scheduled_return_date
        datetime actual_return_date
        varchar return_campus
        varchar status
        nvarchar librarian_note
        datetime created_at
        datetime updated_at
    }

    return_details {
        bigint id PK
        bigint return_ticket_id FK
        bigint borrow_detail_id FK
        varchar book_condition
        varchar book_conditions
        decimal damage_fee
        nvarchar note
        datetime created_at
    }

    fines {
        bigint id PK
        varchar fine_code UK
        bigint user_id FK
        bigint borrow_detail_id FK
        bigint return_ticket_id FK
        int overdue_days
        decimal late_fee
        decimal damage_fee
        decimal total_amount
        varchar status
        datetime payment_date
        varchar payment_method
        nvarchar note
        datetime created_at
        datetime updated_at
    }

    ai_chat_feedback {
        varchar request_id PK
        bit helpful
        varchar source
        datetime created_at
    }
```

---

## 3. Sơ đồ vòng đời bản sao vật lý (`book_copies`)

Đồng bộ đúng 3 giá trị của `BookCopyStatus` (`AVAILABLE`, `BORROWED`, `LOST`) trong `database/schema.sql` và `backend-spring/src/main/java/com/library/enums/BookCopyStatus.java`:

```mermaid
stateDiagram-v2
    [*] --> AVAILABLE : "Nhập kho & sinh mã QR"
    AVAILABLE --> BORROWED : "Gán khi bàn giao tại quầy"
    BORROWED --> AVAILABLE : "Trả sách (cập nhật current_condition)"
    BORROWED --> LOST : "Báo mất sách (ngừng lưu thông)"
    AVAILABLE --> LOST : "Kiểm kê xác nhận thất lạc"
    LOST --> [*]
```

> Lưu ý: Bản sao bị hư hại nhẹ khi trả (rách bìa, bẩn trang, ướt nước) vẫn quay về trạng thái `AVAILABLE` kèm cập nhật `current_condition` / `current_conditions` và `condition_note`.

---

## 4. Mô tả chi tiết các bảng

1. **`dbo.users`**: Tài khoản `STUDENT`, `LIBRARIAN`, `ADMIN`; lưu mật khẩu BCrypt, chuyên ngành, cơ sở và trạng thái (`ACTIVE` / `LOCKED`).
2. **`dbo.books`**: Đầu sách học thuật, mã tài liệu, vị trí kệ (`A1`–`D3`), tổng số lượng, tồn kho khả dụng và phân bổ theo 3 cơ sở (`cs1_quantity`, `cs2_quantity`, `cs3_quantity`).
3. **`dbo.book_copies`**: Từng cuốn sách vật lý kèm mã vạch/QR duy nhất (`copy_code`), cơ sở lưu trữ, tình trạng vật lý hiện tại và ghi chú hư hại.
4. **`dbo.borrow_orders`**: Đơn đặt mượn trực tuyến (`order_code`), cơ sở hẹn nhận, ngày nhận dự kiến/thực tế và trạng thái xử lý.
5. **`dbo.borrow_details`**: Từng cuốn trong đơn mượn, liên kết trực tiếp `book_copy_id`, hạn trả, số lần gia hạn (`renewal_count`), tình trạng lúc mượn và mốc ân hạn đóng phạt (`overdue_grace_until`).
6. **`dbo.return_tickets`**: Phiếu hẹn trả sách kèm mã QR (`ticket_code`), cơ sở trả, ngày hẹn trả/thực tế trả và ghi chú thủ thư.
7. **`dbo.return_details`**: Chi tiết đối soát tình trạng vật lý khi trả (`NORMAL`, `TORN_COVER`, `DIRTY_PAGE`, `WATER_DAMAGED`, `LOST`) và phí bồi thường hư hại.
8. **`dbo.fines`**: Biên lai phạt quá hạn / hư hại (`fine_code`), tách bạch `late_fee`, `damage_fee`, `total_amount`, trạng thái thanh toán (`UNPAID` / `PAID`) và phương thức (`CASH` / `TRANSFER`).
9. **`dbo.ai_chat_feedback`**: Bảng phụ độc lập (không khóa ngoại) lưu đánh giá hữu ích / chưa hữu ích (`helpful`) và nguồn phản hồi (`source`) cho Trợ lý ảo AI.

### Danh mục 12 vị trí kệ (`ShelfLocation`)
| Khu vực | Tầng | Nhóm tài liệu |
| :--- | :---: | :--- |
| `A1` / `A2` / `A3` | Tầng 1 | CNTT · Điện–Điện tử & Tự động hóa · Cơ khí & Ô tô–Tàu thủy |
| `B1` / `B2` / `B3` | Tầng 2 | Logistics · Kinh tế vận tải · Hàng hải |
| `C1` / `C2` / `C3` | Tầng 3 | Công trình giao thông & Xây dựng · Kinh tế xây dựng · Môi trường |
| `D1` / `D2` / `D3` | Tầng 4 | Khoa học cơ bản · Ngoại ngữ & Kỹ năng · Lý luận chính trị & Pháp luật |

> Hibernate được cấu hình `ddl-auto: update`, tự động đồng bộ các cột/bảng bổ sung khi `backend-spring` khởi chạy.

---

## 5. Hướng dẫn khởi tạo CSDL

### Qua SQL Server Management Studio (SSMS)
1. Mở `database/schema.sql` và nhấn **Execute (`F5`)**.
2. *(Tùy chọn)* Chạy tiếp `database/seed_uth_2000_books.sql` để nạp đầy đủ ~2.000 đầu sách.
3. *(Cách khác)* Khôi phục trực tiếp `database/library_db.bak` qua **Databases → Restore Database → Device**.

### Qua Docker Compose
`docker-compose.yml` tự động khởi động SQL Server, chạy container `db-init` để tạo `library_db` nếu chưa tồn tại và mount `./database` vào `/var/opt/mssql/backup`.

Lệnh khôi phục bản `.bak` trong container đang chạy:
```bash
docker exec -it uth-library-sqlserver /opt/mssql-tools18/bin/sqlcmd \
  -S localhost -U sa -P "$DB_PASSWORD" -C \
  -Q "RESTORE DATABASE [library_db] FROM DISK = '/var/opt/mssql/backup/library_db.bak' WITH REPLACE"
```
*(Nếu image cũ không có `mssql-tools18`, đổi thành `/opt/mssql-tools/bin/sqlcmd` và bỏ cờ `-C`.)*
