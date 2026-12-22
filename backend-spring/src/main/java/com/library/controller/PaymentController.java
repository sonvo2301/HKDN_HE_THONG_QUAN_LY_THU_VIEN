package com.library.controller;

import com.library.common.response.ApiResponse;
import com.library.controller.ReturnController.CompleteReturnRequest;
import com.library.entity.User;
import com.library.enums.CampusCode;
import com.library.enums.Role;
import com.library.service.BorrowService;
import com.library.service.PaymentService;
import com.library.service.ReturnService.ReturnItemInspection;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * Controller xử lý thanh toán tiền phạt qua VietQR Techcombank và Webhook SePay
 */
@RestController
@RequestMapping("/api/payments")
@RequiredArgsConstructor
public class PaymentController {

    private final PaymentService paymentService;

    /**
     * Tạo mã QR chuyển khoản Techcombank tự điền sẵn số tiền & nội dung cho phiếu trả sách
     */
    @PostMapping("/return-ticket/{ticketId}/qr")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> createReturnTicketQr(
            @PathVariable Long ticketId,
            @RequestBody(required = false) CompleteReturnRequest request,
            @AuthenticationPrincipal User currentUser
    ) {
        List<ReturnItemInspection> items = (request != null) ? request.getItems() : null;
        String librarianNote = (request != null) ? request.getLibrarianNote() : null;
        String stationCampus = (currentUser != null && currentUser.getRole() == Role.LIBRARIAN)
                ? CampusCode.resolveOrDefault(currentUser.getCampus(), null)
                : ((request != null) ? request.getStationCampus() : null);
        Boolean includeAccountFines = (request != null) ? request.getIncludeAccountFines() : null;
        List<Long> settledFineIds = (request != null) ? request.getSettledFineIds() : null;
        List<Long> settledBorrowDetailIds = (request != null) ? request.getSettledBorrowDetailIds() : null;
        String actionType = (request != null) ? request.getActionType() : null;

        Map<String, Object> data = paymentService.createReturnTicketQr(
                ticketId,
                items,
                librarianNote,
                stationCampus,
                includeAccountFines,
                settledFineIds,
                settledBorrowDetailIds,
                actionType
        );
        return ResponseEntity.ok(ApiResponse.success("Đã tạo mã QR chuyển khoản MB Bank", data));
    }

    /**
     * Kiểm tra trạng thái thanh toán QR của phiếu trả sách
     */
    @GetMapping("/return-ticket/{ticketId}/status")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getReturnTicketPaymentStatus(
            @PathVariable Long ticketId
    ) {
        Map<String, Object> status = paymentService.getReturnTicketPaymentStatus(ticketId);
        return ResponseEntity.ok(ApiResponse.success("Trạng thái thanh toán phiếu trả", status));
    }

    /**
     * Webhook nhận biến động số dư từ SePay (cấu hình Apikey trong SEPAY_API_KEY)
     */
    @PostMapping("/webhook/sepay")
    public ResponseEntity<Map<String, Object>> handleSepayWebhook(
            @RequestBody(required = false) Map<String, Object> payload,
            @RequestHeader(value = "Authorization", required = false) String authorizationHeader
    ) {
        Map<String, Object> result = paymentService.handleSepayWebhook(payload, authorizationHeader);
        return ResponseEntity.ok(result);
    }

    /**
     * Sinh viên tạo mã QR chuyển khoản Techcombank đóng phạt sách quá hạn trực tuyến (mở ân hạn 24h)
     */
    @PostMapping("/overdue-fine/qr")
    @PreAuthorize("hasAnyRole('STUDENT', 'LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> createOverdueFineQr(
            @AuthenticationPrincipal User currentUser,
            @RequestBody(required = false) OverdueFineQrRequest request
    ) {
        List<Long> ids = (request != null) ? request.getBorrowDetailIds() : null;
        Map<String, Object> data = paymentService.createOverdueFineQr(currentUser, ids);
        return ResponseEntity.ok(ApiResponse.success("Đã tạo mã QR thanh toán phạt quá hạn", data));
    }

    /**
     * Kiểm tra trạng thái phiên thanh toán QR phạt quá hạn của sinh viên
     */
    @GetMapping("/overdue-fine/{sessionId}/status")
    @PreAuthorize("hasAnyRole('STUDENT', 'LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getOverdueFinePaymentStatus(
            @PathVariable String sessionId,
            @AuthenticationPrincipal User currentUser
    ) {
        Map<String, Object> status = paymentService.getOverdueFinePaymentStatus(sessionId, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Trạng thái thanh toán phạt quá hạn", status));
    }

    /**
     * Xác nhận thủ công hoàn tất chuyển khoản (chỉ bật khi chưa cấu hình SePay webhook key để test/demo)
     */
    @PostMapping("/overdue-fine/{sessionId}/confirm")
    @PreAuthorize("hasAnyRole('STUDENT', 'LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> confirmOverdueFinePayment(
            @PathVariable String sessionId,
            @AuthenticationPrincipal User currentUser
    ) {
        Map<String, Object> data = paymentService.confirmOverdueFinePaymentManually(sessionId, currentUser);
        return ResponseEntity.ok(ApiResponse.success(
                "Thanh toán phạt thành công! Bạn có 24 giờ để gia hạn hoặc tạo lịch hẹn trả sách.",
                data
        ));
    }

    /**
     * Sinh viên tạo mã QR chuyển khoản MB Bank gia hạn sách online (+45 ngày, phí 10.000đ/cuốn)
     */
    @PostMapping("/online-renewal/qr")
    @PreAuthorize("hasAnyRole('STUDENT', 'LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> createOnlineRenewalQr(
            @AuthenticationPrincipal User currentUser,
            @RequestBody(required = false) OverdueFineQrRequest request
    ) {
        List<Long> ids = (request != null) ? request.getBorrowDetailIds() : null;
        Map<String, Object> data = paymentService.createOnlineRenewalQr(currentUser, ids);
        return ResponseEntity.ok(ApiResponse.success("Đã tạo mã QR thanh toán gia hạn online", data));
    }

    /**
     * Kiểm tra trạng thái phiên thanh toán QR gia hạn online (SePay tự cập nhật PAID)
     */
    @GetMapping("/online-renewal/{sessionId}/status")
    @PreAuthorize("hasAnyRole('STUDENT', 'LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getOnlineRenewalStatus(
            @PathVariable String sessionId,
            @AuthenticationPrincipal User currentUser
    ) {
        Map<String, Object> status = paymentService.getOnlineRenewalStatus(sessionId, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Trạng thái thanh toán gia hạn online", status));
    }

    /**
     * Xác nhận thủ công gia hạn online (chỉ dùng khi chưa gắn SEPAY_API_KEY để test/demo)
     */
    @PostMapping("/online-renewal/{sessionId}/confirm")
    @PreAuthorize("hasAnyRole('STUDENT', 'LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> confirmOnlineRenewal(
            @PathVariable String sessionId,
            @AuthenticationPrincipal User currentUser
    ) {
        Map<String, Object> data = paymentService.confirmOnlineRenewalManually(sessionId, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Thanh toán & gia hạn sách (+45 ngày) thành công!", data));
    }

    /**
     * Thủ thư tạo mã QR VietQR thu phí quá hạn khi gia hạn trực tiếp tại quầy
     */
    @PostMapping("/desk-renewal/qr")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> createDeskRenewalQr(
            @RequestBody DeskRenewalQrRequest request,
            @AuthenticationPrincipal User currentUser
    ) {
        Map<String, Object> data = paymentService.createDeskRenewalQr(
                request != null ? request.getStudentId() : null,
                request != null ? request.getItems() : null,
                request != null ? request.getNote() : null,
                currentUser
        );
        return ResponseEntity.ok(ApiResponse.success("Đã tạo mã QR thu phí quá hạn gia hạn tại quầy", data));
    }

    /**
     * Kiểm tra trạng thái thanh toán QR gia hạn tại quầy
     */
    @GetMapping("/desk-renewal/{sessionId}/status")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getDeskRenewalStatus(
            @PathVariable String sessionId
    ) {
        Map<String, Object> status = paymentService.getDeskRenewalStatus(sessionId);
        return ResponseEntity.ok(ApiResponse.success("Trạng thái thanh toán gia hạn tại quầy", status));
    }

    /**
     * Xác nhận thủ công thanh toán chuyển khoản gia hạn tại quầy (thủ thư)
     */
    @PostMapping("/desk-renewal/{sessionId}/confirm")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> confirmDeskRenewal(
            @PathVariable String sessionId,
            @AuthenticationPrincipal User currentUser
    ) {
        Map<String, Object> data = paymentService.confirmDeskRenewalManually(sessionId, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Đã xác nhận thanh toán & gia hạn tại quầy thành công!", data));
    }

    @Data
    public static class OverdueFineQrRequest {
        private List<Long> borrowDetailIds;
    }

    @Data
    public static class DeskRenewalQrRequest {
        private Long studentId;
        private List<BorrowService.DeskRenewalItem> items;
        private String note;
    }
}
