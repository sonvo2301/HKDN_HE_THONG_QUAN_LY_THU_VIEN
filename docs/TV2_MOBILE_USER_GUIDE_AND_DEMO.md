# Hướng Dẫn Sử Dụng & Kịch Bản Demo Phiên Bản Mobile / Tablet (TV2)

**Hệ thống:** Thư viện Số Trường Đại học Giao thông Vận tải TP.HCM (UTH Digital Library)  
**Phạm vi tài liệu:** Giao diện Di động & Máy tính bảng (`MobileApp` & các trang/thành phần TV2 trên `frontend-student`)  
**Phiên bản kiến trúc:** Responsive Dual-Layout (tự động nhận diện thiết bị qua `useMediaQuery`, đồng bộ URL Router với Desktop `TV3` và kết nối REST API với Backend Spring Boot `8081`).

---

## 1. Tổng Quan Kiến Trúc Mobile / Tablet (TV2)

Phân hệ **TV2 Mobile & Tablet** được thiết kế tối ưu cho thao tác một tay (thumb-friendly ergonomics), kết nối mạng di động không ổn định và tra cứu nhanh tại quầy **Pick & Go** của 3 cơ sở UTH:

- **Tự động chuyển đổi thiết bị qua `useMediaQuery`:**
  - Không gian ứng dụng chính (`App.jsx`) và các trang xác thực (`LoginPage.jsx`, `RegisterPage.jsx`) sử dụng breakpoint `(min-width: 768px)` — màn hình `< 768px` hiển thị `MobileApp.jsx` & `AuthPageMobile.jsx`, còn `>= 768px` hiển thị `DesktopApp.jsx` (`TV3`).
  - Các wrapper trang độc lập (`BookListPage.jsx`, `CheckoutSchedulePage.jsx`, `ActiveLoansPage.jsx`) sử dụng breakpoint `< 1024px` để phục vụ cả máy tính bảng khi truy cập trực tiếp.
- **Đồng bộ URL Routing hoàn chỉnh:** Hỗ trợ đầy đủ các đường dẫn `/`, `/catalog`, `/books/:id`, `/checkout`, `/loans`, `/history`, `/login`, `/register` thông qua `react-router-dom` (`useLocation`, `useNavigate`).
- **Tối ưu thao tác di động (Ergonomics):**
  - Thanh công cụ đỉnh trang gọn gàng tích hợp nút **Thông báo nhắc hạn**, **Menu tiện ích ☰** (lối tắt chuyển mục & QR Pick & Go), **Giỏ mượn** có huy hiệu đếm và **Avatar Tài khoản**, kết hợp thanh điều hướng đáy **`<BottomNavMobile />`** (5 tab ngón cái: *Trang chủ*, *Danh mục*, *Phiếu mượn*, *Lịch sử*, *Tài khoản*, tự động ẩn khi mở modal/drawer/chi tiết/đặt lịch).
  - Tự động ẩn nút nổi `ChatBotWidget` khi mở các Bottom Sheet/Drawer (`CartDrawerMobile`, `FilterModalMobile`, chi tiết sách/phiếu) để tránh chồng lấn giao diện.
  - Tailwind CSS `v3.4.17` tối ưu mượt mà trên màn hình nhỏ (`375×667`, `486×800`) lẫn Tablet (`768×1024`).
- **Zero-Crash & Khả năng hoạt động Ngoại tuyến (Offline Fallback):**
  - Tự động lắng nghe sự kiện `offline` / `online` trên trình duyệt và hiển thị dải cảnh báo ngoại tuyến an toàn (`"Đang ở chế độ ngoại tuyến — Dữ liệu hiển thị từ bộ nhớ dự phòng an toàn."`).
  - Khi Backend Spring Boot chưa khởi chạy hoặc mất mạng tạm thời, giao diện tự chuyển về dữ liệu dự phòng `mockPCBooks` / `localStorage` kèm khung xương tải trang (`BookCardSkeleton`, `LoanCardSkeleton`) mà không văng lỗi.

---

## 2. Khởi Chạy Nhanh & Lệnh Kiểm Thử (Quick Start & Verification)

### 2.1. Chạy ứng dụng & giả lập Mobile trên DevTools

```bash
cd frontend-student
npm install
npm run dev
```

Mở trình duyệt tại địa chỉ Vite dev server (`http://localhost:5173`), nhấn **F12** -> bật **Toggle Device Toolbar** (`Ctrl+Shift+M`) và chọn một trong các khung hình chuẩn:
- **Điện thoại nhỏ:** `375 × 667` (iPhone SE)
- **Điện thoại phổ thông:** `486 × 800`
- **Máy tính bảng (Tablet):** `768 × 1024` (iPad Mini / Portrait)

### 2.2. Bộ lệnh kiểm tra chất lượng mã nguồn TV2

```bash
cd frontend-student

# 1. Kiểm tra Lint & React Compiler Rules (yêu cầu 0 warnings, 0 errors)
npx oxlint src/pages/MobileApp.jsx src/pages/HomePage.jsx src/pages/BookListPageMobile.jsx src/pages/BookDetailPageMobile.jsx src/pages/CheckoutSchedulePageMobile.jsx src/pages/LoanHistoryPage.jsx src/pages/AuthPageMobile.jsx src/components/responsive/CartDrawerMobile.jsx src/components/responsive/FilterModalMobile.jsx src/components/responsive/LoansCardListMobile.jsx src/components/responsive/LoanCardSkeleton.jsx src/components/layout/BottomNavMobile.jsx src/components/common/BookCardSkeleton.jsx

# 2. Kiểm tra build đóng gói Production (Vite / Rolldown)
npm run build

# 3. Chạy Unit Test (Vitest khi môi trường đã cài đặt vitest)
npx vitest run
```

### 2.3. Danh sách 9 tệp Unit Test thuộc phân hệ TV2 (`frontend-student/src/test/`)

1. `AuthPageMobile.test.jsx` — Đăng nhập nhanh tài khoản Demo, gợi ý email `@ut.edu.vn`, kiểm tra khớp mật khẩu đăng ký.
2. `HomePage.test.jsx` — Shimmer Skeleton & fallback ngoại tuyến, gửi form Hero Search, chip từ khóa nhanh và tab đề xuất chuyên ngành.
3. `BookListPageMobile.test.jsx` — Tải danh mục sách, tìm kiếm từ khóa/tác giả/mã sách, xóa bộ lọc.
4. `BookDetailPageMobile.test.jsx` — Đồng bộ `bookApi.getBookById`, chuyển 4 tab nội dung, `Thêm giỏ mượn`, `Mượn ngay`, Bookmark `localStorage`, Share API & Clipboard fallback.
5. `CartDrawerMobile.test.jsx` — Giỏ mượn 2 bước (Bottom Sheet), hoàn tác (`Undo`) sau khi xóa sách, kiểm tra điều kiện mượn & gửi đơn.
6. `CheckoutSchedulePageMobile.test.jsx` — Đếm số lượng giỏ, chọn cơ sở nhận sách, xác nhận đơn & hiển thị trạng thái chuẩn Backend (`NEW` cho đơn mượn mới, `PENDING_RETURN` cho phiếu hẹn trả).
7. `LoansCardListMobile.test.jsx` — Nạp phiếu đang mượn/quá hạn, gia hạn trực tuyến **BR03 (+45 ngày)** qua `RenewBooksModal`, thanh toán phạt quá hạn `OverdueFineQrModal`, hủy đơn/phiếu hẹn trả và lập phiếu hẹn trả **BR06**.
8. `LoanHistoryPage.test.jsx` — Thống kê lịch sử mượn trả, bộ lọc trạng thái, mở Biên nhận Điện tử **BR04** và in hóa đơn.
9. `MobileApp.test.jsx` — Shell điều hướng tích hợp `<BottomNavMobile />` và Menu công cụ Header, mở Ngăn kéo Tài khoản & bật **Thẻ Thư Viện Số QR** (nạp từ `paymentApi.getMyStudentCardQr()`) + **Huy hiệu Bạn đọc UTH**, mở Giỏ mượn từ Header và banner Ngoại tuyến/Trực tuyến.

---

## 3. Hướng Dẫn Sử Dụng Chi Tiết 7 Màn Hình Chính (TV2)

### Màn hình 1: Trang Chủ & Cổng Khám Phá (`HomePage.jsx`)
- **Dải Hero & Chọn Cơ sở:** Cho phép chọn nhanh 1 trong 3 cơ sở UTH để xem giờ mở cửa, cập nhật động tổng số đầu sách (`getCategoryStats()`), nhập từ khóa giáo trình vào thanh tìm kiếm chính (`"Tìm sách, tác giả hay giáo trình..."`) hoặc chạm các **Chip Từ Khóa Nhanh** (`Lập trình`, `Kinh tế vi mô`, `Kỹ thuật điện`, `Hàng hải`, `Xây dựng cầu đường`).
- **Khám phá 12 chuyên ngành & Sách vừa xem gần đây (`Recently Viewed`):** Hiển thị đầy đủ **12 chuyên ngành chuẩn UTH** đồng bộ từ DB và xem lại tối đa **5 đầu sách vừa mở** gần nhất được lưu tự động.
- **Tiêu điểm, Đề xuất & Combo Giáo trình Học phần UTH:** Hiển thị ấn bản nổi bật kèm thanh `RecommendationControls` cá nhân hóa theo ngành sinh viên và cụm **Combo Học phần** cho phép bấm **"Mượn trọn bộ"** 1 chạm (tự giới hạn tối đa 20 cuốn theo **BR01**).
- **Hệ thống 3 cơ sở Thư viện UTH:** Hiển thị thông tin giờ mở cửa, sức chứa và nút 1 chạm **Xem sách tại CS1/CS2/CS3**, **Chỉ đường Google Maps** và **Gọi quầy**.

### Màn hình 2: Vỏ Điều Hướng, BottomNavMobile, Thẻ QR Sinh Viên & Sách Đã Lưu (`MobileApp.jsx` & `BottomNavMobile.jsx`)
- **Thanh công cụ Header & `<BottomNavMobile />`:** Header giữ các nút Logo về Trang chủ, **Thông báo nhắc hạn trả** (tổng hợp sách sắp đến hạn, quá hạn, `GRACE_24H` và tiền phạt `UNPAID`), nút **Thanh điều hướng ☰**, nút **Giỏ mượn sách** và **Avatar Tài khoản**. Thanh đáy `<BottomNavMobile />` cố định 5 nút chuyển tab nhanh và đồng bộ mở `Account Drawer` ngoài (không trùng 2 drawer).
- **Ngăn kéo Tài khoản (`Account Drawer`):**
  - Hiển thị đồng bộ số dư tiền phạt từ Backend, **Huy hiệu Bạn đọc gương mẫu UTH**, nút bật **Thẻ QR** gọi `paymentApi.getMyStudentCardQr()` hiển thị **Thẻ Thư Viện Số UTH** và **Quick Counter Pass** mở nhanh đơn chờ nhận.
  - Danh sách **Sách quan tâm đã lưu** (`uth_mobile_bookmarks`) kèm nút **Chia sẻ (`Share Reading List`)**, cài đặt thông tin tài khoản và nút đăng xuất an toàn.
- **Nút Lên đầu trang (`Back-to-Top`):** Tự xuất hiện khi cuộn xuống vượt `280px`.

### Màn hình 3: Danh Mục Sách 2.000 Đầu Sách & Bộ Lọc Bottom Sheet (`BookListPageMobile.jsx` & `FilterModalMobile.jsx`)
- **Truy vấn động, Voice Search (`vi-VN`) & AI gợi ý:** Truy vấn trực tiếp toàn bộ kho sách trên Backend theo từ khóa (hỗ trợ nhập bằng giọng nói tiếng Việt qua `SpeechRecognition`), chuyên ngành, hình thức tài liệu và cơ sở; lưu tối đa **5 từ khóa tìm kiếm gần đây** kèm nút **Xóa hết** 1 chạm.
- **Dải chip lọc nhanh 3 cơ sở 1 chạm & Bộ lọc mở rộng (`FilterModalMobile`):** Chọn nhanh `CS1` / `CS2` / `CS3` ngay ngoài danh sách hoặc mở Bottom Sheet lọc đầy đủ 12 chuyên ngành, Hình thức tài liệu (`documentType`), Cơ sở UTH (`getFilterStats()`), Trạng thái còn sách (`Available`) và Sắp xếp.
- **Phân trang kiểu Mobile (`Load More`):** Hiển thị từng đợt giúp cuộn mượt, tiết kiệm bộ nhớ thiết bị.

### Màn hình 4: Chi Tiết Giáo Trình & Bìa Sách 3D (`BookDetailPageMobile.jsx`)
- **Trưng bày bìa 3D & Chỉ số 3 cơ sở UTH:** Hiển thị gáy sách 3D, mã tài liệu, **Hình thức tài liệu** và lưới tồn kho thực tế **`CS1 · CS2 · CS3`**.
- **Công cụ tiêu đề:** Nút **Bookmark** (lưu vào `uth_mobile_bookmarks`) và nút **Chia sẻ** (ưu tiên Web Share API gốc trên điện thoại, tự chuyển sang sao chép liên kết vào Clipboard nếu trình duyệt desktop/giả lập không hỗ trợ).
- **4 Tab thông tin:** `Tổng quan` (tóm tắt & thông số hình thức tài liệu/chuyên ngành/trang/ngôn ngữ/lượt mượn), `Mục lục` (chương bài giảng), `Bản sao` (tồn kho 3 cơ sở tích hợp **Sơ đồ kệ sách trực quan Shelf Map** 12 dãy kệ `A1–D3` phát sáng) và `Đánh giá`.
- **Thanh hành động dính đáy:** Hai nút lớn dễ bấm gồm `Thêm giỏ mượn` (`Đã trong giỏ`) và `Mượn ngay`.

### Màn hình 5: Giỏ Mượn Thông Minh & Đặt Lịch Nhận Sách (`CartDrawerMobile.jsx` & `CheckoutSchedulePageMobile.jsx`)
- **Giỏ mượn Bottom Sheet 2 bước (`CartDrawerMobile`):**
  - **Bước 1:** Rà soát tối đa **20 cuốn/giỏ** (**BR01**), hỗ trợ **vuốt trái xóa sách (`Swipe-to-Remove`)** hoặc chạm thùng rác kèm thanh thông báo **Hoàn tác (`Undo`)** ngay lập tức.
  - **Bước 2:** Kiểm tra điều kiện mượn qua `borrowApi.checkStudentBorrowEligibility()`, tự tính độ sẵn có tại từng cơ sở để gợi ý **`Khuyên dùng` (`Smart Campus Availability`)** và cảnh báo đổi cơ sở 1 chạm nếu thiếu bản sao.
- **Trang Checkout chuyên biệt (`CheckoutSchedulePageMobile`):** Gợi ý cơ sở đủ sách nhất (**`Khuyên dùng · Đủ X/Y cuốn`**), khóa ngày hẹn trả không vượt `min(dueDate)` (**BR06**), hiển thị sẵn **khung Mã QR quét quầy** (ưu tiên `qrCodeBase64` từ Backend, phóng to chống lóa), sao chép mã và tải **lịch nhắc `.ics`** về điện thoại.

### Màn hình 6: Quản Lý Phiếu Mượn & Gia Hạn (`LoansCardListMobile.jsx`)
- **Hiển thị dạng thẻ trực quan & đồng bộ trạng thái Backend:** Phân tách rõ trạng thái đơn chờ (`NEW` — *Đơn mới*, `PROCESSING` — *Đang gom sách*, `READY_FOR_PICKUP` — *Sẵn sàng nhận*), *Đang mượn*, *Sắp đến hạn*, *Ân hạn 24h (`GRACE_24H`)* và *Quá hạn*, kèm nút **Lưu lịch (`.ics`)** 1 chạm. Sinh viên chỉ được hủy đơn chờ nhận (`NEW`/`PROCESSING`/`READY_FOR_PICKUP`) hoặc hủy phiếu hẹn trả (`PENDING_RETURN`), không có thao tác xóa sách đang mượn/quá hạn phía client.
- **Gia hạn trực tuyến (BR03):** Thống nhất sử dụng `<RenewBooksModal />` để gia hạn **+45 ngày/lần** (tối đa **2 lần/cuốn**, hỗ trợ gia hạn online qua VietQR `10.000đ/cuốn` hoặc gia hạn miễn phí tại quầy).
- **Hủy đơn / Phiếu hẹn trả an toàn 2 chạm:** Hạn chế bấm nhầm khi hủy đơn đặt mượn hoặc phiếu hẹn trả `PENDING_RETURN`.
- **Đặt lịch hẹn trả (BR06) & Thanh toán phạt quá hạn (BR01):** Modal hẹn trả tại chỗ tính dự toán phí phạt hợp nhất (`computeConsolidatedReturnFinePreview`), khóa ngày hẹn trả hợp lệ theo cơ sở và tích hợp `<OverdueFineQrModal />` thanh toán phạt quá hạn qua VietQR.
- **Quick Counter Pass (`MobileApp.jsx`):** Trong Ngăn Tài khoản (ngay dưới Thẻ Thư viện Số QR) có lối tắt 1 chạm mở ngay mã QR đơn chờ nhận mới nhất khi đến quầy Pick & Go (`< 30 giây`).

### Màn hình 7: Lịch Sử Mượn Trả & Xác Thực Mobile (`LoanHistoryPage.jsx` & `AuthPageMobile.jsx`)
- **Lịch sử & Biên nhận Điện tử (BR04):** Tra cứu toàn bộ lượt mượn đã hoàn tất, tiền phạt trễ hạn (5.000đ/ngày/cuốn), mở **Biên nhận Điện tử** chi tiết và hỗ trợ **Chia sẻ / Sao chép** 1 chạm hoặc in/lưu.
- **Đăng nhập / Đăng ký Mobile (`AuthPageMobile`):** Hỗ trợ đăng nhập nhanh bằng tài khoản Demo 1 chạm, tự động gợi ý đuôi email sinh viên `@ut.edu.vn` và kiểm tra độ khớp mật khẩu theo thời gian thực.

---

## 4. Kịch Bản Demo Nghiệm Thu Mobile / Tablet (5 Phân Cảnh)

| Phân cảnh | Thời lượng | Màn hình & Thao tác thực hiện trên thiết bị `375×667` / `768×1024` | Kết quả kỳ vọng & Chỉ số KPI chứng minh |
| :--- | :---: | :--- | :--- |
| **Cảnh 1: Đăng nhập & Mở Thẻ QR** | 45s | Mở `/login` trên khung Mobile -> chọn tài khoản Demo 1 chạm -> nhấn **Đăng nhập thư viện** -> vào tab `Tài khoản` nhấn **Thẻ QR**. | Vào `MobileApp` mượt mà; hiển thị **Thẻ Thư Viện Số UTH** sẵn sàng quét nhận sách `< 30 giây` tại quầy. |
| **Cảnh 2: Tra cứu AI & Xem Chi tiết 3D** | 60s | Tại `HomePage`, nhấn chip `Trí tuệ nhân tạo` -> sang `BookListPageMobile` mở **Bộ lọc** -> chạm 1 cuốn để mở `BookDetailPageMobile`, chuyển tab `Bản sao` và bấm **Bookmark**. | Lọc tức thì; xem tồn kho từng cơ sở, chuyển tab không giật lag; lưu bookmark thành công. |
| **Cảnh 3: Giỏ Mượn & Đặt Lịch Pick & Go** | 60s | Bấm **Mượn ngay** -> `CartDrawerMobile` mở từ đáy (ẩn BottomNav) -> thử xóa 1 cuốn rồi bấm **Hoàn tác** -> chuyển Bước 2 chọn cơ sở & gửi đơn. | Tự kiểm tra hạn mức **BR01**, khôi phục sách chỉ bằng 1 chạm **Undo**, sinh đơn mới trạng thái `NEW` kèm mã QR. |
| **Cảnh 4: Gia hạn BR03 & Lịch sử BR04** | 60s | Mở tab `Phiếu mượn` (`LoansCardListMobile`) -> bấm **Gia hạn** mở `RenewBooksModal` (+45 ngày) -> chuyển tab `Lịch sử` (`LoanHistoryPage`) mở **Biên nhận Điện tử**. | Gia hạn cộng **+45 ngày** (BR03); biên nhận hiển thị minh bạch **100%** chi phí/phạt quá hạn (BR04). |
| **Cảnh 5: Chịu lỗi Ngoại tuyến (Offline)** | 30s | Trên DevTools Network chọn **Offline** -> quan sát dải banner vàng/cảnh báo ngoại tuyến & chuyển tab xem dữ liệu fallback -> bật lại **Online**. | Không crash (`Zero-Crash`), giữ nguyên khả năng duyệt sách dự phòng và tự báo toast khôi phục mạng. |

---

## 5. Bảng Đối Chiếu Tuân Thủ Nghiệp Vụ (BR01 – BR08) trên TV2 Mobile

| Mã quy định | Mô tả nghiệp vụ chuẩn UTH | Cách hiện thực & kiểm soát trên giao diện Mobile / Tablet (TV2) |
| :---: | :--- | :--- |
| **BR01** | Giới hạn tối đa **20 cuốn/giỏ & lượt mượn**, không vi phạm/nợ phạt chưa thanh toán. | `CartDrawerMobile` hiển thị bộ đếm `X/20`, chặn thêm vượt hạn mức và gọi `borrowApi.checkStudentBorrowEligibility()` trước khi xác nhận đơn. |
| **BR02** | Thời hạn mượn tiêu chuẩn **45 ngày** cho mỗi giáo trình chính quy. | Hiển thị rõ thông số **45 ngày** tại bảng quy định trong `BookDetailPageMobile` và trên từng thẻ phiếu mượn. |
| **BR03** | Gia hạn trực tuyến **+45 ngày/lần**, tối đa **2 lần/cuốn** trước hạn trả (hoặc trong ân hạn 24h). | `LoansCardListMobile` dùng chung `RenewBooksModal` tính lượt gia hạn còn lại, hỗ trợ VietQR online (`10.000đ/cuốn`) hoặc tại quầy miễn phí, cập nhật `newDueDate` từ Backend. |
| **BR04** | Phí trễ hạn **5.000đ/ngày/cuốn** & minh bạch **100%** lịch sử biên nhận. | Cảnh báo tiền phạt hiển thị tại Bell Notification (`MobileApp`), chi tiết trong `BookDetailPageMobile`, `LoansCardListMobile` (`OverdueFineQrModal`) và **Biên nhận Điện tử** (`LoanHistoryPage`). |
| **BR05** | Đơn **Pick & Go** khởi tạo ở trạng thái `NEW`, sẵn sàng tại quầy (`READY_FOR_PICKUP`) với mã QR để nhận sách `< 30 giây`. | Cung cấp **Thẻ Thư Viện Số QR** ngay tại Ngăn Tài khoản và tạo đơn mới ở trạng thái chuẩn `NEW` sau khi đặt lịch thành công. |
| **BR06** | Đặt lịch hẹn trả sách (`PENDING_RETURN`) trước để thủ thư chuẩn bị tiếp nhận. | `LoansCardListMobile` & `CheckoutSchedulePageMobile` tạo phiếu hẹn trả `PENDING_RETURN` kèm dự toán tiền phạt hợp nhất và ràng buộc ngày trả hợp lệ. |
| **BR07** | Hủy đơn đặt mượn trước khi lấy sách, tránh thao tác nhầm. | Cơ chế xác nhận **hủy đơn 2 chạm** trên `LoansCardListMobile` giúp giảm sai sót trên màn hình cảm ứng nhỏ. |
| **BR08** | Hỗ trợ tra cứu, định hướng học phần & giải đáp quy định 24/7. | Tích hợp `ChatBotWidget` tự động né/ẩn khi mở Drawer/Bottom Sheet và dải trạng thái giờ mở cửa 3 cơ sở UTH trên `HomePage`. |
