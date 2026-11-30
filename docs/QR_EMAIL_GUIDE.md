# 📱 HƯỚNG DẪN DEMO QUÉT MÃ QR & HỆ THỐNG EMAIL THÔNG BÁO

Tài liệu chuẩn bị kịch bản và dữ liệu mẫu phục vụ trình diễn (demo) thực tế giữa **Điện thoại di động** và **Laptop trạm quầy thư viện** trong buổi báo cáo bảo vệ đồ án.

---

## 📌 MỤC LỤC
1. [Kiến trúc & Luồng hoạt động hệ thống](#1-kiến-trúc--luồng-hoạt-động-hệ-thống)
2. [Danh mục tệp ảnh mã QR mẫu (Physical QR Demo Assets)](#2-danh-mục-tệp-ảnh-mã-qr-mẫu-physical-qr-demo-assets)
3. [Chuẩn bị môi trường & Kết nối mạng LAN / Wifi](#3-chuẩn-bị-môi-trường--kết-nối-mạng-lan--wifi)
4. [Các kịch bản demo mẫu khi bảo vệ đồ án](#4-các-kịch-bản-demo-mẫu-khi-bảo-vệ-đồ-án)
5. [Cơ chế gửi Email tự động đồng bộ](#5-cơ-chế-gửi-email-tự-động-đồng-bộ)
6. [Quy trình xử lý sự cố & Ngoại lệ ngoại tuyến](#6-quy-trình-xử-lý-sự-cố--ngoại-lệ-ngoại-tuyến)

---

## 1. Kiến trúc & Luồng hoạt động hệ thống

Hệ thống hỗ trợ 2 chế độ quét linh hoạt:
- **Chế độ 1**: Quét trực tiếp bằng Webcam/Camera của Laptop tại trạm quầy qua thư viện HTML5 QR Code.
- **Chế độ 2 (Không dây)**: Ghép đôi điện thoại thông minh qua WebSocket STOMP. Điện thoại đóng vai trò như một máy quét mã vạch di động cầm tay, truyền dữ liệu quét tức thì về màn hình Laptop của thủ thư với độ trễ dưới 200ms.

```mermaid
sequenceDiagram
    autonumber
    actor SinhVien as Sinh viên bạn đọc
    actor ThuThu as Thủ thư tại quầy
    participant Phone as Điện thoại (Remote Scanner)
    participant Laptop as Laptop Quầy (Admin Portal)
    participant Backend as Backend Spring Boot / WebSocket
    participant MailServer as Dịch vụ Email (SMTP)

    Note over ThuThu, Laptop: 1. Ghép đôi thiết bị không dây
    Laptop->>Backend: Khởi tạo phiên quét (Session Token: SCAN-8A2F9C)
    Laptop-->>Laptop: Hiển thị mã QR ghép đôi
    Phone->>Laptop: Camera điện thoại quét mã QR ghép đôi
    Phone->>Backend: Ghép đôi thiết bị (pairDevice)
    Backend-->>Laptop: WebSocket báo DEVICE_PAIRED (Laptop hiện kết nối thành công)

    Note over SinhVien, Laptop: 2. Đối soát & Trả sách tại quầy
    SinhVien->>Phone: Đưa mã QR phiếu trả (RT-2026-001) trước camera điện thoại
    Phone->>Backend: Gửi mã quét qua WebSocket (/topic/scanner/SCAN-8A2F9C)
    Backend-->>Laptop: Truyền mã tức thì lên màn hình quầy
    Laptop->>Laptop: Tự động mở bảng đối soát ReturnVerificationView
    ThuThu->>Laptop: Đánh giá sách (Hư hại/Quá hạn) & Xác nhận hoàn tất
    Laptop->>Backend: Hoàn tất trả sách, tăng số lượng tồn kho
    Backend->>MailServer: Gửi email biên nhận trả sách & phí phạt cho sinh viên
```

---

## 2. Danh mục tệp ảnh mã QR mẫu (Physical QR Demo Assets)

Tất cả các mã QR phục vụ quét thực tế đã được kết xuất sẵn dưới dạng ảnh thẻ sắc nét tại thư mục [docs/qr_demo_assets/](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/docs/qr_demo_assets/):

| STT | Tên tệp ảnh | Nội dung mã hóa | Mục đích kiểm thử | Kịch bản áp dụng |
|:---:|:---|:---|:---|:---|
| **01** | [01_return_ticket_RT-2026-001.png](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/docs/qr_demo_assets/01_return_ticket_RT-2026-001.png) | `RT-2026-001` | Phiếu hẹn trả sách (rút gọn) | Mở bảng đối soát trả sách, tính tiền phạt quá hạn 1 ngày (+5.000đ). |
| **02** | [02_return_ticket_full_RT-2026-001.png](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/docs/qr_demo_assets/02_return_ticket_full_RT-2026-001.png) | `RETURN\|RT-2026-001\|2251120145\|1772670000000` | Phiếu trả chuẩn ZXing backend | Kiểm tra khả năng giải mã chuỗi định dạng đầy đủ kèm MSSV. |
| **03** | [03_borrow_order_ORD-2026-1001.png](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/docs/qr_demo_assets/03_borrow_order_ORD-2026-1001.png) | `ORD-2026-1001` | Đơn mượn sách đã sẵn sàng | Quét nhận diện đơn mượn và bàn giao sách cho sinh viên tại quầy. |
| **04** | [04_borrow_order_full_ORD-2026-1001.png](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/docs/qr_demo_assets/04_borrow_order_full_ORD-2026-1001.png) | `BORROW\|ORD-2026-1001\|2251120145\|1772670000000` | Đơn mượn chuẩn ZXing backend | Bàn giao sách theo chuẩn tích hợp chuỗi mã hóa ZXing. |
| **05** | [05_pairing_qr_sample.png](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/docs/qr_demo_assets/05_pairing_qr_sample.png) | `http://192.168.1.100:5173/scanner-remote?session=SCAN-8A2F9C` | Ghép đôi điện thoại | Điện thoại quét để tự động kết nối vào trạm quầy không dây. |
| **06** | [06_student_card_qr.png](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/docs/qr_demo_assets/06_student_card_qr.png) | `STU-2251120145` | Thẻ sinh viên điện tử | Quét kiểm tra thông tin bạn đọc và lịch sử mượn trả. |
| **07** | [07_book_barcode_sample.png](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/docs/qr_demo_assets/07_book_barcode_sample.png) | `UTH-CSDL-0205` | Mã vạch sách vật lý trên kệ | Quét kiểm tra vị trí lưu kho (Kệ B-02-03) và tồn kho. |

> [!TIP]
> **Tài liệu in A4 sẵn sàng**: Bạn có thể mở trực tiếp trang [demo_qr_printable_sheet.html](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/docs/qr_demo_assets/demo_qr_printable_sheet.html) trên trình duyệt, nhấn nút **"In danh sách mã (A4) / Lưu PDF"** để in ra giấy hoặc mở trên một màn hình thứ hai để phục vụ ban giám khảo quét thử nghiệm.

---

## 3. Chuẩn bị môi trường & Kết nối mạng LAN / Wifi

Để điện thoại di động có thể kết nối không dây tới Laptop trong phòng bảo vệ:

### Bước 1: Kết nối cùng một mạng Wifi
- Đảm bảo Laptop và Điện thoại thông minh đang cùng kết nối vào một mạng Wifi (hoặc Laptop phát Wifi Hotspot từ điện thoại).

### Bước 2: Lấy địa chỉ IP nội bộ của Laptop
Mở PowerShell / Command Prompt trên Laptop và gõ:
```bash
ipconfig
```
Tìm dòng `IPv4 Address` thuộc card mạng Wifi (Ví dụ: `192.168.1.105`).

### Bước 3: Khởi chạy máy chủ phát ra mạng nội bộ
Tại thư mục `frontend-admin`:
```bash
pnpm run dev -- --host 0.0.0.0 --port 5173
```
Khi này, giao diện trạm quét có thể truy cập từ điện thoại qua địa chỉ:
`http://192.168.1.105:5173/scan-station`

---

## 4. Các kịch bản demo mẫu khi bảo vệ đồ án

### Kịch bản 1: Sinh viên nhận sách mượn tại quầy (Borrow Handover)
1. **Thao tác**: Sinh viên xuất trình mã QR đơn mượn [03_borrow_order_ORD-2026-1001.png](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/docs/qr_demo_assets/03_borrow_order_ORD-2026-1001.png).
2. **Hệ thống phản hồi**:
   - Laptop nhận diện mã `ORD-2026-1001`.
   - Hiển thị thẻ sinh viên **Nguyễn Văn An** (MSSV: `2251120145`) cùng 2 cuốn sách cần bàn giao.
   - Hiển thị vị trí kệ sách cần lấy: `Kệ A-01-01` và `Kệ B-02-03`.
3. **Kết thúc**: Thủ thư bấm **"Xác nhận bàn giao sách"** $\rightarrow$ Trạng thái chuyển thành `BORROWED` (Đang mượn).

---

### Kịch bản 2: Sinh viên trả sách đúng hạn & Nhập kho tự động
1. **Thao tác**: Quét mã QR phiếu trả [01_return_ticket_RT-2026-001.png](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/docs/qr_demo_assets/01_return_ticket_RT-2026-001.png).
2. **Hệ thống phản hồi**:
   - Mở giao diện đối soát [ReturnVerificationView.jsx](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/frontend-admin/src/components/scanner/ReturnVerificationView.jsx).
   - Liệt kê 2 cuốn sách kèm thông tin hạn trả gốc.
   - Cuốn 1: Quá hạn 1 ngày $\rightarrow$ Phí phạt `5.000 đ`.
   - Cuốn 2: Đúng hạn $\rightarrow$ Phí phạt `0 đ`.
   - Tổng tiền ban đầu: `5.000 VNĐ`.
3. **Kết thúc**: Bấm **"Xác nhận hoàn tất trả sách & Nhập kho"** $\rightarrow$ Hệ thống cộng lại số lượng khả dụng trong kho và lưu vào lịch sử ca trực.

---

### Kịch bản 3: Xử lý sách hư hại & Tính phụ thu bồi hoàn tại quầy
1. **Thao tác**: Tiếp tục trên phiếu trả `RT-2026-001`.
2. **Đánh giá thực tế**:
   - Thủ thư kiểm tra cuốn thứ 2 phát hiện bị rách góc bìa.
   - Tại dòng sách thứ 2, chọn tình trạng: **"Rách mép / Bẩn nhẹ"**.
3. **Hệ thống phản hồi tức thì**:
   - Phí hư hại tự động cộng thêm: `+20.000 đ`.
   - Tổng tiền phải nộp tự động nhảy từ **`5.000 VNĐ` lên `25.000 VNĐ`**.
4. **Thu tiền & In biên nhận**:
   - Chọn phương thức thanh toán: **"Tiền mặt tại quầy"**.
   - Bấm **"Xác nhận & Hoàn tất"** $\rightarrow$ Hệ thống cho phép in biên nhận thu tiền phạt và gửi thông báo điện tử.

---

### Kịch bản 4: Ghép đôi điện thoại làm máy quét không dây (Wireless Companion)
1. **Trên Laptop**: Bấm nút **"Ghép đôi điện thoại"** trên thanh công cụ của trang Trạm quét.
2. **Màn hình Laptop**: Hiển thị hộp thoại chứa mã QR ghép đôi cùng mã phiên (ví dụ: `SCAN-8A2F9C`).
3. **Trên Điện thoại**:
   - Mở camera hoặc quét mã QR ghép đôi trên màn hình Laptop.
   - Trình duyệt điện thoại tự động chuyển tới trang `RemoteScannerPage`.
4. **Kết quả**:
   - Laptop thông báo: **"Đã kết nối điện thoại di động thành công!"**.
   - Cầm điện thoại đi lại trong phòng, hướng camera vào bất kỳ mã QR mẫu nào $\rightarrow$ Màn hình Laptop lập tức phản hồi và mở đơn tương ứng.

---

## 5. Cơ chế gửi Email tự động đồng bộ

Hệ thống tích hợp dịch vụ gửi mail nền [EmailService.java](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/backend-spring/src/main/java/com/library/service/EmailService.java) qua giao thức SMTP (cấu hình tại [MailConfig.java](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/backend-spring/src/main/java/com/library/config/MailConfig.java)):

1. **Email xác nhận mượn sách**: Gửi sau khi quét hoàn tất bàn giao, đính kèm danh sách sách, ngày hết hạn và mã QR phiếu trả điện tử dạng Base64/PNG.
2. **Email biên lai thu phạt**: Gửi ngay khi hoàn tất thu phí trả sách hư hại hoặc quá hạn, liệt kê chi tiết từng khoản phụ thu và người thu.
3. **Email nhắc hạn tự động**: Bộ lập lịch [ReminderScheduler.java](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/backend-spring/src/main/java/com/library/service/ReminderScheduler.java) quét định kỳ mỗi ngày lúc 07:00 sáng để gửi email nhắc nhở những bạn đọc có sách sắp đến hạn trong vòng 2 ngày.

---

## 6. Quy trình xử lý sự cố & Ngoại lệ ngoại tuyến

Trong quá trình bảo vệ nếu xảy ra sự cố kỹ thuật ngoài ý muốn:

| Tình huống sự cố | Cơ chế xử lý dự phòng | Thao tác thực hiện |
|:---|:---|:---|
| **Mất kết nối mạng (Offline)** | Bộ nhớ đệm ngoại tuyến `localStorage` (Offline Queue) | Hệ thống tự động lưu các mã đã quét vào hàng đợi ngoại tuyến. Khi mạng phục hồi, bấm **"Đồng bộ hàng đợi"** để đẩy dữ liệu lên máy chủ. |
| **Mã QR bị mờ / Camera hỏng** | Hộp thoại nhập mã thủ công [ManualSearchModal.jsx](file:///e:/tai/HKDN_HE_THONG_QUAN_LY_THU_VIEN/frontend-admin/src/components/scanner/ManualSearchModal.jsx) | Nhấn nút **"Nhập mã thủ công"** trên thanh tiêu đề, gõ trực tiếp mã `RT-2026-001` hoặc MSSV `2251120145` để mở dữ liệu đối soát. |
| **Mạng Wifi hội đồng bảo vệ chặn cổng WebSocket** | Cơ chế Polling tự động dự phòng | Hệ thống tự động chuyển sang cơ chế kiểm tra định kỳ (HTTP Polling) mỗi 2.5 giây, đảm bảo việc kết nối giữa điện thoại và laptop không bị gián đoạn. |

---

*Tài liệu được chuẩn bị đầy đủ phục vụ buổi báo cáo nghiệm thu và bảo vệ đồ án.*
