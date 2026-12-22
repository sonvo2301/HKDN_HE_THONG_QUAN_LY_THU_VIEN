package com.library.controller;

import com.library.common.response.ApiResponse;
import com.library.controller.ReturnController.CompleteReturnRequest;
import com.library.entity.User;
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
            @RequestBody(required = false) CompleteReturnRequest request
    ) {
        List<ReturnItemInspection> items = (request != null) ? request.getItems() : null;
        String librarianNote = (request != null) ? request.getLibrarianNote() : null;
        String stationCampus = (request != null) ? request.getStationCampus() : null;
        Boolean includeAccountFines = (request != null) ? request.getIncludeAccountFines() : null;
        List<Long> settledFineIds = (request != null) ? request.getSettledFineIds() : null;
        List<Long> settledBorrowDetailIds = (request != null) ? request.getSettledBorrowDetailIds() : null;

        Map<String, Object> data = paymentService.createReturnTicketQr(
                ticketId,
                items,
                librarianNote,
                stationCampus,
                includeAccountFines,
                settledFineIds,
                settledBorrowDetailIds
        );
        return ResponseEntity.ok(ApiResponse.success("Đã tạo mã QR chuyển khoản Techcombank", data));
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

    @Data
    public static class OverdueFineQrRequest {
        private List<Long> borrowDetailIds;
    }
}
