package com.library.controller;

import com.library.common.response.ApiResponse;
import com.library.entity.BorrowOrder;
import com.library.entity.User;
import com.library.enums.BorrowOrderStatus;
import com.library.enums.CampusCode;
import com.library.enums.Role;
import com.library.service.BorrowService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * Controller xử lý toàn bộ Quy trình Mượn Sách & Gia Hạn Trực Tuyến (Borrows Flow)
 * Ủy quyền xử lý nghiệp vụ cho BorrowService theo chuẩn kiến trúc 3 tầng
 */
@RestController
@RequestMapping("/api/borrows")
@RequiredArgsConstructor
public class BorrowController {

    private final BorrowService borrowService;

    /**
     * Sinh viên đặt mượn sách trực tuyến (Trừ availableQuantity ngay lập tức và sinh mã QR nhận sách)
     */
    @PostMapping("/create")
    public ResponseEntity<ApiResponse<Map<String, Object>>> createBorrowOrder(
            @AuthenticationPrincipal User currentUser,
            @Valid @RequestBody CreateBorrowRequest request
    ) {
        Map<String, Object> responseData = borrowService.createBorrowOrder(
                currentUser,
                request.getBookIds(),
                request.getPickupDate(),
                request.getPickupCampus(),
                request.getPickupTimeSlot(),
                request.getNote()
        );
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.created("Đặt mượn sách thành công! Vui lòng mang mã QR đến quầy để nhận sách", responseData));
    }

    /**
     * Lấy danh sách các cuốn sách sinh viên đang cầm (để gia hạn hoặc tạo phiếu hẹn trả sớm)
     */
    @GetMapping("/my-loans")
    public ResponseEntity<ApiResponse<List<Map<String, Object>>>> getMyActiveLoans(
            @AuthenticationPrincipal User currentUser
    ) {
        List<Map<String, Object>> result = borrowService.getMyActiveLoans(currentUser);
        return ResponseEntity.ok(ApiResponse.success("Danh sách sách đang mượn của sinh viên", result));
    }

    /**
     * Lấy danh sách lịch sử các đơn mượn của sinh viên đang đăng nhập
     */
    @GetMapping("/my-orders")
    public ResponseEntity<ApiResponse<List<BorrowOrder>>> getMyOrders(
            @AuthenticationPrincipal User currentUser
    ) {
        List<BorrowOrder> orders = borrowService.getMyOrders(currentUser);
        return ResponseEntity.ok(ApiResponse.success("Danh sách đơn mượn của bạn", orders));
    }

    /**
     * Gia hạn sách trực tuyến (+45 ngày, tối đa 1 lần khi sách chưa quá hạn)
     */
    @PostMapping("/{borrowDetailId}/renew")
    public ResponseEntity<ApiResponse<Map<String, Object>>> renewBorrowedBook(
            @PathVariable Long borrowDetailId,
            @AuthenticationPrincipal User currentUser
    ) {
        Map<String, Object> responseData = borrowService.renewBorrowedBook(borrowDetailId, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Gia hạn sách trực tuyến thành công (+45 ngày)", responseData));
    }

    /**
     * Hủy đơn đặt mượn (khi chưa nhận sách) và cộng hoàn lại số lượng khả dụng vào kho
     */
    @PostMapping("/{orderId}/cancel")
    public ResponseEntity<ApiResponse<BorrowOrder>> cancelBorrowOrder(
            @PathVariable Long orderId,
            @AuthenticationPrincipal User currentUser
    ) {
        BorrowOrder savedOrder = borrowService.cancelBorrowOrder(orderId, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Đã hủy đơn mượn và hoàn lại sách vào kho", savedOrder));
    }

    /**
     * Danh sách đơn mượn cho Thủ thư / Admin:
     * - ADMIN: xem tất cả 3 cơ sở (hoặc lọc theo tham số campus)
     * - LIBRARIAN: tự động chỉ trả về đơn mượn của đúng cơ sở mình phụ trách
     */
    @GetMapping
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Page<BorrowOrder>>> getAllBorrowOrders(
            @AuthenticationPrincipal User currentUser,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) BorrowOrderStatus status,
            @RequestParam(required = false) String campus,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "15") int size
    ) {
        String effectiveCampus = campus;
        if (currentUser != null && currentUser.getRole() == Role.LIBRARIAN) {
            effectiveCampus = CampusCode.resolveOrDefault(currentUser.getCampus(), null);
        }
        Page<BorrowOrder> orders = borrowService.getAllBorrowOrders(keyword, status, effectiveCampus, page, size);
        return ResponseEntity.ok(ApiResponse.success("Danh sách đơn mượn", orders));
    }

    /**
     * Tra cứu đơn mượn theo mã đơn / ID khi quét QR.
     * Nếu Thủ thư quét đơn khác cơ sở -> chỉ trả về thông báo sai cơ sở (không trả danh sách sách).
     */
    @GetMapping("/lookup/{codeOrId}")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> lookupOrderForStaff(
            @PathVariable String codeOrId,
            @AuthenticationPrincipal User currentUser
    ) {
        Map<String, Object> result = borrowService.lookupOrderForStaff(codeOrId, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Kết quả tra cứu đơn mượn", result));
    }

    /**
     * Thủ thư cập nhật trạng thái chuẩn bị đơn (NEW -> PROCESSING -> READY_FOR_PICKUP -> BORROWED)
     * có thể kèm xác nhận tình trạng ban đầu của từng cuốn sách
     */
    @PutMapping("/{orderId}/status")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<BorrowOrder>> updateOrderStatus(
            @PathVariable Long orderId,
            @RequestParam BorrowOrderStatus status,
            @RequestBody(required = false) UpdateBorrowConditionsRequest request,
            @AuthenticationPrincipal User currentUser
    ) {
        List<BorrowService.BorrowConditionItem> items = (request != null) ? request.getItems() : null;
        BorrowOrder updated = borrowService.updateOrderStatus(orderId, status, items, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Cập nhật trạng thái đơn mượn thành công", updated));
    }

    /**
     * Thủ thư lưu xác nhận tình trạng ban đầu của từng cuốn sách trong đơn mượn
     */
    @PutMapping("/{orderId}/conditions")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<BorrowOrder>> updateBorrowConditions(
            @PathVariable Long orderId,
            @RequestBody(required = false) UpdateBorrowConditionsRequest request,
            @AuthenticationPrincipal User currentUser
    ) {
        List<BorrowService.BorrowConditionItem> items = (request != null) ? request.getItems() : null;
        BorrowOrder updated = borrowService.updateBorrowConditions(orderId, items, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Đã lưu tình trạng sách lúc mượn", updated));
    }

    /**
     * Tra cứu sinh viên (theo MSSV hoặc mã QR STU|...) và danh sách sách đang mượn cho màn hình Gia hạn tại quầy
     */
    @GetMapping("/desk-renewal/student/{studentCode}")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> lookupStudentForDeskRenewal(
            @PathVariable String studentCode,
            @AuthenticationPrincipal User currentUser
    ) {
        Map<String, Object> data = borrowService.lookupStudentForDeskRenewal(studentCode, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Đã tải danh sách sách đang mượn của sinh viên", data));
    }

    /**
     * Đối chiếu mã QR bản sao sách sinh viên mang lên quầy gia hạn
     */
    @PostMapping("/desk-renewal/verify-copy")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> verifyCopyForDeskRenewal(
            @RequestBody DeskRenewalVerifyCopyRequest request,
            @AuthenticationPrincipal User currentUser
    ) {
        Map<String, Object> data = borrowService.verifyCopyForDeskRenewal(
                request != null ? request.getStudentId() : null,
                request != null ? request.getCopyCode() : null,
                currentUser
        );
        return ResponseEntity.ok(ApiResponse.success("Kết quả đối chiếu bản sách", data));
    }

    /**
     * Xác nhận gia hạn trực tiếp tại quầy (+45 ngày theo hướng 3B, miễn phí gia hạn;
     * thu phí quá hạn nếu có và tự động gỡ sách khỏi phiếu trả đang chờ)
     */
    @PostMapping("/desk-renewal/confirm")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> confirmDeskRenewal(
            @RequestBody DeskRenewalConfirmRequest request,
            @AuthenticationPrincipal User currentUser
    ) {
        Map<String, Object> data = borrowService.confirmDeskRenewal(
                request != null ? request.getStudentId() : null,
                request != null ? request.getItems() : null,
                request != null ? request.getPaymentMethod() : null,
                request != null ? request.getNote() : null,
                currentUser
        );
        return ResponseEntity.ok(ApiResponse.success("Gia hạn sách trực tiếp tại quầy (+45 ngày) thành công", data));
    }

    // ==================== DTO Request Classes ====================

    @Data
    public static class CreateBorrowRequest {
        @NotEmpty(message = "Danh sách sách mượn không được để trống")
        private List<Long> bookIds;

        @NotNull(message = "Ngày hẹn lấy sách không được để trống")
        private LocalDate pickupDate;

        private String pickupCampus;

        private String pickupTimeSlot;

        private String note;
    }

    @Data
    public static class UpdateBorrowConditionsRequest {
        private List<BorrowService.BorrowConditionItem> items;
    }

    @Data
    public static class DeskRenewalVerifyCopyRequest {
        private Long studentId;
        private String copyCode;
    }

    @Data
    public static class DeskRenewalConfirmRequest {
        private Long studentId;
        private List<BorrowService.DeskRenewalItem> items;
        private String paymentMethod;
        private String note;
    }
}
