# 📖 HƯỚNG DẪN KIỂM THỬ THAO TÁC GIAO DIỆN – MODULE TRẠM QUÉT QR & ĐỐI SOÁT TRẢ SÁCH

Tài liệu hướng dẫn chi tiết từng bước thao tác thực tế trên giao diện người dùng (UI) để kiểm thử đầy đủ các chức năng của **Module Trạm quét mã QR, Bảng đối soát trả sách và Ghép đôi thiết bị không dây**, kèm hình ảnh minh chứng thực tế được lưu tại thư mục `docs/`.

---

## 📌 MỤC LỤC
1. [Tổng quan các tính năng kiểm thử](#1-tổng-quan-các-tính-năng-kiểm-thử)
2. [Chuẩn bị môi trường & Khởi động hệ thống](#2-chuẩn-bị-môi-trường--khởi-động-hệ-thống)
3. [Quy trình kiểm thử thao tác từng bước trên giao diện](#3-quy-trình-kiểm-thử-thao-tác-từng-bước-trên-giao-diện)
   - [Thao tác 1: Khởi động trạm quét quầy thư viện](#thao-tác-1-khởi-động-trạm-quét-quầy-thư-viện)
   - [Thao tác 2: Quét mã QR phiếu trả RT-2026-001 và đối soát sách](#thao-tác-2-quét-mã-qr-phiếu-trả-rt-2026-001-và-đối-soát-sách)
   - [Thao tác 3: Đánh giá tình trạng sách & Tính phụ thu bồi hoàn](#thao-tác-3-đánh-giá-tình-trạng-sách--tính-phụ-thu-bồi-hoàn)
   - [Thao tác 4: Xác nhận hoàn tất trả sách & Nhập lại kho](#thao-tác-4-xác-nhận-hoàn-tất-trả-sách--nhập-lại-kho)
   - [Thao tác 5: Ghép đôi điện thoại di động làm máy quét không dây](#thao-tác-5-ghép-đôi-điện-thoại-di-động-làm-máy-quét-không-dây)
   - [Thao tác 6: Nhập mã thủ công dự phòng khi QR hỏng](#thao-tác-6-nhập-mã-thủ-công-dự-phòng-khi-qr-hỏng)
   - [Thao tác 7: Thử nghiệm mất mạng & Bộ đệm ngoại tuyến (Offline Queue)](#thao-tác-7-thử-nghiệm-mất-mạng--bộ-đệm-ngoại-tuyến-offline-queue)
4. [Bảng đối soát dữ liệu & Kết quả kỳ vọng](#4-bảng-đối-soát-dữ-liệu--kết-quả-kỳ-vọng)

---

## 1. Tổng quan các tính năng kiểm thử

Module cung cấp quy trình khép kín giúp thủ thư tiếp nhận sách trả tại quầy nhanh chóng, chính xác và minh bạch:

| Thành phần giao diện | Tệp mã nguồn | Mục đích chức năng |
|:---|:---|:---|
| **Trạm quét mã QR quầy** | `ScanStationPage.jsx` | Trung tâm điều khiển: camera quét, ghép đôi thiết bị, nhật ký ca trực. |
| **Bảng đối soát trả sách** | `ReturnVerificationView.jsx` | Hiển thị chi tiết sách mượn, phạt trễ hạn (5.000đ/ngày) và phụ thu hư hại. |
| **Hộp thoại ghép đôi điện thoại** | `PairingQrModal.jsx` | Tạo Session Token và mã QR kết nối thời gian thực qua WebSocket. |
| **Tay quét di động trên điện thoại** | `RemoteScannerPage.jsx` | Giao diện di động biến camera smartphone thành máy quét barcode không dây. |
| **Hộp thoại nhập mã thủ công** | `ManualSearchModal.jsx` | Nhập mã phiếu hẹn hoặc MSSV khi camera hoặc mã QR gặp sự cố. |
| **Bộ đệm ngoại tuyến** | `scanApi.js` | Lưu trữ tạm thời các mã đã quét vào `localStorage` khi mất mạng internet. |

---

## 2. Chuẩn bị môi trường & Khởi động hệ thống

### Bước 1: Khởi động Cổng Quản trị Thư viện (Frontend)
Mở cửa sổ PowerShell và chạy lệnh:
```bash
cd E:\tai\HKDN_HE_THONG_QUAN_LY_THU_VIEN\frontend-admin
pnpm run dev -- --port 5174
```
* **Địa chỉ truy cập**: `http://localhost:5174/scan-station`

### Bước 2: Khởi động Backend Spring Boot (Nếu test trực tiếp với CSDL)
Mở một cửa sổ PowerShell thứ hai:
```bash
cd E:\tai\HKDN_HE_THONG_QUAN_LY_THU_VIEN\backend-spring
.\mvnw spring-boot:run
```

### Bước 3: Mở bảng mã QR mẫu phục vụ quét
Mở tệp `docs/qr_demo_assets/demo_qr_printable_sheet.html` trên trình duyệt hoặc điện thoại để sẵn sàng quét thử nghiệm.

---

## 3. Quy trình kiểm thử thao tác từng bước trên giao diện

### Thao tác 1: Khởi động trạm quét quầy thư viện

1. Truy cập vào đường dẫn `http://localhost:5174/scan-station`.
2. Kiểm tra các khu vực chính trên giao diện:
   - **Khung camera trung tâm**: Sẵn sàng quét mã QR trực tiếp qua webcam hoặc tải tệp ảnh.
   - **Thanh công cụ đầu trang**: Nút *Ghép đôi điện thoại* và nút *Nhập mã thủ công*.
   - **Cụm phím tắt thử nghiệm nhanh**: *+ Phiếu trả RT-2026-001* và *+ Đơn mượn ORD-2026-1001*.
   - **Nhật ký ca trực bên phải**: Ghi nhận thời gian và trạng thái của từng lượt quét.

![Giao diện Trạm quét ban đầu](./ui_screenshots/01_tram_quet_initial.png)
*Hình 1: Giao diện trạm quét mã QR tại quầy thư viện UTH.*

---

### Thao tác 2: Quét mã QR phiếu trả RT-2026-001 và đối soát sách

1. **Cách thực hiện**:
   - Nhấn vào nút phím tắt **`+ Phiếu trả RT-2026-001`** ở mục *Thử nghiệm nhanh mã QR mẫu*.
   - *(Hoặc hướng camera máy tính quét ảnh mã QR mẫu bên dưới)*:

   ![Mã QR Phiếu trả RT-2026-001](./qr_demo_assets/01_return_ticket_RT-2026-001.png)
   *Hình 2: Mã QR phiếu hẹn trả sách mẫu RT-2026-001.*

2. **Kết quả quan sát trên màn hình**:
   - Hệ thống hiển thị thông báo toast màu xanh: `Đã nhận diện phiếu trả: RT-2026-001`.
   - Giao diện tự động chuyển sang **Bảng đối soát trả sách (ReturnVerificationView)**:
     * **Thông tin sinh viên**: Bạn đọc *Nguyễn Văn An* (MSSV: `2251120145`, SĐT: `0912345678`).
     * **Sách 1** (*Kỹ thuật lập trình Java nâng cao*): Quá hạn 1 ngày $\rightarrow$ Phí trễ hạn: **`5.000 đ`**.
     * **Sách 2** (*Cơ sở dữ liệu và SQL Server*): Đúng hạn $\rightarrow$ Phí trễ hạn: **`0 đ`**.
     * **Tổng tiền ban đầu**: **`5.000 VNĐ`**.

![Bảng đối soát trả sách](./ui_screenshots/02_bang_doi_soat_return_verification.png)
*Hình 3: Bảng đối soát danh sách sách kèm tính toán tiền phạt quá hạn.*

---

### Thao tác 3: Đánh giá tình trạng sách & Tính phụ thu bồi hoàn

1. **Cách thực hiện**:
   - Tại dòng sách thứ 2 (*Cơ sở dữ liệu và SQL Server*), nhấp vào ô chọn **Tình trạng sách thực tế**.
   - Chuyển từ `Nguyên vẹn (Tốt)` sang **`Rách mép / Bẩn nhẹ`**.

2. **Kết quả quan sát trên màn hình**:
   - Cột **Phí hư hại (đ)** của cuốn sách tự động cập nhật: **`20.000 đ`**.
   - Khu vực tổng kết ở cuối bảng tự động tính toán lại tức thì:
     * *Phí phạt trễ hạn*: `5.000 đ`
     * *Phí sách hư hại / mất*: `20.000 đ`
     * **Tổng tiền phải nộp**: Tự động nhảy từ **`5.000 VNĐ` lên `25.000 VNĐ`**.

![Tính phụ thu hư hại sách](./ui_screenshots/03_tinh_phu_thu_hu_hai_sach.png)
*Hình 4: Hệ thống tự động tính thêm 20.000đ phụ thu hư hại và cập nhật tổng tiền thành 25.000 VNĐ.*

---

### Thao tác 4: Xác nhận hoàn tất trả sách & Nhập lại kho

1. **Cách thực hiện**:
   - Tại mục phương thức thanh toán, chọn **`Tiền mặt tại quầy`** (hoặc *Chuyển khoản QR*).
   - Nhấn nút xanh **`Xác nhận hoàn tất trả sách & Nhập kho`**.

2. **Kết quả quan sát trên màn hình**:
   - Nút hiển thị trạng thái `Đang hoàn tất...` trong giây lát.
   - Bảng đối soát đóng lại, quay về màn hình camera chính.
   - Hiển thị thông báo thành công màu xanh lá:
     **`Hoàn tất nhận trả sách và cập nhật tồn kho thành công!`**.
   - Cột **Nhật ký quét trong ca trực** bên phải xuất hiện bản ghi mới:
     `RT-2026-001 | Đối soát nhận trả sách | Sinh viên tại quầy | ✓ Thành công`.
   - Hệ thống tự động kích hoạt tiến trình cộng lại số lượng khả dụng vào kho và gửi email biên lai.

![Xác nhận hoàn tất thành công](./ui_screenshots/04_xac_nhan_hoan_tat_thanh_cong.png)
*Hình 5: Màn hình ghi nhận hoàn tất trả sách thành công và cập nhật nhật ký ca trực.*

---

### Thao tác 5: Ghép đôi điện thoại di động làm máy quét không dây

1. **Cách thực hiện trên Laptop**:
   - Trên thanh công cụ đầu trang, nhấp nút **`Ghép đôi điện thoại`**.
   - Hộp thoại hiện ra mã QR ghép đôi cùng mã phiên (ví dụ: `SCAN-8A2F9C`).

   ![Mã QR Ghép đôi điện thoại](./qr_demo_assets/05_pairing_qr_sample.png)
   *Hình 6: Mã QR ghép đôi điện thoại không dây với trạm quầy.*

2. **Cách thực hiện trên Điện thoại**:
   - Quét mã QR trên màn hình laptop (hoặc nhấp nút *Mở thử giao diện điện thoại*).
   - Trình duyệt mở trang `RemoteScannerPage`, nhấp **`Kết nối vào trạm quét quầy`**.

3. **Kết quả quan sát**:
   - **Trên Laptop**: Hộp thoại tự động đổi sang màu xanh với thông báo: **"Đã kết nối điện thoại di động thành công!"**.
   - **Trên Điện thoại**: Camera kích hoạt thành tay quét barcode di động. Khi điện thoại quét mã sách hoặc mã phiếu trả, màn hình Laptop lập tức nhận dữ liệu và mở bảng đối soát mà thủ thư không cần chạm vào chuột máy tính.

---

### Thao tác 6: Nhập mã thủ công dự phòng khi QR hỏng

1. **Cách thực hiện**:
   - Trên thanh công cụ trang Trạm quét, nhấp nút **`Nhập mã thủ công`**.
   - Ô tìm kiếm mở ra, nhập mã phiếu: **`RT-2026-001`** (hoặc MSSV `2251120145`).
   - Nhấn nút **`Tìm kiếm & Đối soát`**.
2. **Kết quả quan sát**:
   - Hệ thống mở chính xác bảng đối soát `ReturnVerificationView` giống như khi quét camera thành công, đảm bảo hoạt động nghiệp vụ không bị gián đoạn.

---

### Thao tác 7: Thử nghiệm mất mạng & Bộ đệm ngoại tuyến (Offline Queue)

1. **Cách thực hiện**:
   - Thử ngắt mạng Wifi của máy (hoặc nhấn `F12` $\rightarrow$ thẻ `Network` $\rightarrow$ chọn `Offline`).
   - Nhấn nút quét mã phiếu trả.
2. **Kết quả quan sát**:
   - Xuất hiện thông báo màu vàng: `Mất mạng! Mã RT-2026-001 đã lưu vào bộ nhớ đệm ngoại tuyến (Offline Queue)`.
   - Nhật ký ca trực ghi nhận: `Lưu bộ nhớ đệm ngoại tuyến (Offline)`.
   - Dữ liệu được bảo toàn trong `localStorage` và tự động gửi lên máy chủ ngay khi phát hiện có mạng trở lại.

---

## 4. Bảng đối soát dữ liệu & Kết quả kỳ vọng

| Trường thông tin | Dữ liệu kiểm tra | Kết quả kỳ vọng (Expected Result) | Đạt / Không đạt |
|:---|:---|:---|:---:|
| **Mã phiếu trả** | `RT-2026-001` | Nhận diện đúng mã, trạng thái ban đầu `PENDING_RETURN`. | ✅ ĐẠT |
| **Thông tin sinh viên** | `2251120145` | Hiện tên *Nguyễn Văn An*, SĐT `0912345678`. | ✅ ĐẠT |
| **Phạt trễ hạn sách 1** | Quá hạn 1 ngày | Tự động tính đúng `1 * 5.000đ = 5.000đ`. | ✅ ĐẠT |
| **Phạt trễ hạn sách 2** | Đúng hạn | Phí trễ hạn bằng `0đ`. | ✅ ĐẠT |
| **Phụ thu hư hại** | Chọn `Rách mép / Bẩn nhẹ` | Tự động cộng phụ thu `20.000đ`, tổng tiền thành `25.000đ`. | ✅ ĐẠT |
| **Xác nhận nhập kho** | Bấm hoàn tất trả sách | Hiện thông báo xanh, chuyển trạng thái `COMPLETED`. | ✅ ĐẠT |
| **Ghép đôi di động** | Kết nối qua WebSocket | Laptop hiển thị đã ghép đôi, nhận mã quét từ xa dưới 200ms. | ✅ ĐẠT |
| **Bộ đệm ngoại tuyến** | Quét khi mất mạng | Lưu mã vào hàng đợi `localStorage`, không làm sập ứng dụng. | ✅ ĐẠT |

---

*Tài liệu kiểm thử giao diện hoàn tất, sẵn sàng phục vụ trình chiếu và bảo vệ đồ án.*
