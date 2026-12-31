# `database/`

Tài nguyên cơ sở dữ liệu Microsoft SQL Server cho **`library_db`**:

- `schema.sql` — Khởi tạo 8 bảng lõi, ràng buộc, chỉ mục và dữ liệu ban đầu.
- `seed_uth_2000_books.sql` — Bộ dữ liệu mở rộng (~2.000 đầu sách UTH).
- `ImportUthBooks.java` — Tiện ích Java nhập danh mục sách.
- `library_db.bak` — Bản sao lưu đầy đủ CSDL.

Xem sơ đồ ERD chi tiết và hướng dẫn khởi tạo qua SSMS / Docker tại [docs/DATABASE.md](../docs/DATABASE.md).
