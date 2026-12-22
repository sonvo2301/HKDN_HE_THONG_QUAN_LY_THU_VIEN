package com.library.controller;

import com.library.common.response.ApiResponse;
import com.library.entity.ReturnTicket;
import com.library.entity.User;
import com.library.enums.CampusCode;
import com.library.enums.ReturnTicketStatus;
import com.library.enums.Role;
import com.library.service.ReturnService;
import com.library.service.ReturnService.ReturnItemInspection;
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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Controller xử lý Quy trình Hẹn Trả Sách Sớm & Đối Soát Nhận Trả Tại Quầy (ReturnTicket Flow)
 * Ủy quyền xử lý nghiệp vụ cho ReturnService theo chuẩn kiến trúc 3 tầng
 */
@RestController
@RequestMapping("/api/returns")
@RequiredArgsConstructor
public class ReturnController {

    private final ReturnService returnService;

    /**
     * Sinh viên tạo phiếu hẹn trả sách kèm mã QR (Validate scheduledReturnDate <= dueDate)
     */
    @PostMapping("/create-ticket")
    public ResponseEntity<ApiResponse<Map<String, Object>>> createReturnTicket(
            @AuthenticationPrincipal User currentUser,
            @Valid @RequestBody CreateReturnTicketRequest request
    ) {
        Map<String, Object> responseData = returnService.createReturnTicket(
                currentUser,
                request.getBorrowDetailIds(),
                request.getScheduledReturnDate(),
                request.getReturnCampus()
        );
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.created("Tạo phiếu hẹn trả sách thành công! Vui lòng đưa mã QR tại quầy", responseData));
    }

    /**
     * Sinh viên xem danh sách các phiếu hẹn trả sách của mình
     */
    @GetMapping("/my-tickets")
    public ResponseEntity<ApiResponse<List<ReturnTicket>>> getMyReturnTickets(
            @AuthenticationPrincipal User currentUser
    ) {
        List<ReturnTicket> tickets = returnService.getMyReturnTickets(currentUser);
        return ResponseEntity.ok(ApiResponse.success("Danh sách phiếu hẹn trả của bạn", tickets));
    }

    /**
     * Thủ thư / Admin tra cứu phiếu hẹn trả theo mã phiếu (ticketCode) khi quét QR tại quầy.
     * Nếu tài khoản là LIBRARIAN và phiếu trả thuộc cơ sở khác -> chỉ trả về thông báo sai cơ sở,
     * KHÔNG trả về danh sách sách trong phiếu.
     */
    @GetMapping("/code/{ticketCode}")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Object>> getReturnTicketByCode(
            @PathVariable String ticketCode,
            @AuthenticationPrincipal User currentUser
    ) {
        ReturnTicket ticket = returnService.getReturnTicketByCode(ticketCode);
        if (currentUser != null && currentUser.getRole() == Role.LIBRARIAN) {
            String librarianCampus = CampusCode.resolveOrDefault(currentUser.getCampus(), null);
            String ticketCampus = CampusCode.resolveOrDefault(ticket.getReturnCampus(), null);
            if (!librarianCampus.equalsIgnoreCase(ticketCampus)) {
                Map<String, Object> mismatch = new LinkedHashMap<>();
                mismatch.put("campusMismatch", true);
                mismatch.put("ticketCode", ticket.getTicketCode());
                mismatch.put("returnCampus", ticketCampus);
                mismatch.put("returnCampusLabel", CampusCode.getFullAddress(ticketCampus));
                mismatch.put("librarianCampus", librarianCampus);
                mismatch.put("librarianCampusLabel", CampusCode.getFullAddress(librarianCampus));
                mismatch.put("message", String.format(
                        "Sai cơ sở! Tài khoản của bạn thuộc %s, nhưng phiếu trả %s thuộc %s.",
                        CampusCode.getFullAddress(librarianCampus),
                        ticket.getTicketCode(),
                        CampusCode.getFullAddress(ticketCampus)));
                return ResponseEntity.ok(ApiResponse.success("Phiếu trả không thuộc cơ sở của bạn", mismatch));
            }
        }
        return ResponseEntity.ok(ApiResponse.success("Thông tin phiếu hẹn trả", ticket));
    }

    /**
     * Danh sách phiếu hẹn trả:
     * - ADMIN: xem tất cả 3 cơ sở (hoặc lọc theo tham số campus)
     * - LIBRARIAN: tự động chỉ trả về phiếu hẹn trả của đúng cơ sở mình phụ trách
     */
    @GetMapping
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Page<ReturnTicket>>> getAllReturnTickets(
            @AuthenticationPrincipal User currentUser,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) ReturnTicketStatus status,
            @RequestParam(required = false) String campus,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "15") int size
    ) {
        String effectiveCampus = campus;
        if (currentUser != null && currentUser.getRole() == Role.LIBRARIAN) {
            effectiveCampus = CampusCode.resolveOrDefault(currentUser.getCampus(), null);
        }
        Page<ReturnTicket> tickets = returnService.getAllReturnTickets(keyword, status, effectiveCampus, page, size);
        return ResponseEntity.ok(ApiResponse.success("Danh sách phiếu hẹn trả", tickets));
    }

    /**
     * Thủ thư đối soát tình trạng sách vật lý, hoàn tất nhận trả sách tại quầy & cập nhật tồn kho
     */
    @PostMapping("/{ticketId}/complete")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> completeReturnTicket(
            @PathVariable Long ticketId,
            @RequestBody(required = false) CompleteReturnRequest request
    ) {
        List<ReturnItemInspection> items = (request != null) ? request.getItems() : null;
        String librarianNote = (request != null) ? request.getLibrarianNote() : null;
        String paymentMethod = (request != null) ? request.getPaymentMethod() : null;
        String stationCampus = (request != null) ? request.getStationCampus() : null;
        Boolean includeAccountFines = (request != null) ? request.getIncludeAccountFines() : null;
        List<Long> settledFineIds = (request != null) ? request.getSettledFineIds() : null;
        List<Long> settledBorrowDetailIds = (request != null) ? request.getSettledBorrowDetailIds() : null;

        Map<String, Object> responseData = returnService.completeReturnTicket(
                ticketId,
                items,
                librarianNote,
                paymentMethod,
                stationCampus,
                includeAccountFines,
                settledFineIds,
                settledBorrowDetailIds
        );
        return ResponseEntity.ok(ApiResponse.success("Hoàn tất nhận trả sách và đối soát thành công", responseData));
    }

    /**
     * Thủ thư đối soát tình trạng sách vật lý tại quầy và thực hiện GIA HẠN TRỰC TIẾP (+45 ngày, tối đa 2 lần).
     * Nếu có phát sinh phí (quá hạn / hư hại / nợ tài khoản) thì bắt buộc thanh toán trước rồi gia hạn.
     */
    @PostMapping("/{ticketId}/renew-at-desk")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> renewAtDeskFromReturnTicket(
            @PathVariable Long ticketId,
            @RequestBody(required = false) CompleteReturnRequest request
    ) {
        List<ReturnItemInspection> items = (request != null) ? request.getItems() : null;
        String librarianNote = (request != null) ? request.getLibrarianNote() : null;
        String paymentMethod = (request != null) ? request.getPaymentMethod() : null;
        String stationCampus = (request != null) ? request.getStationCampus() : null;
        Boolean includeAccountFines = (request != null) ? request.getIncludeAccountFines() : null;
        List<Long> settledFineIds = (request != null) ? request.getSettledFineIds() : null;
        List<Long> settledBorrowDetailIds = (request != null) ? request.getSettledBorrowDetailIds() : null;

        Map<String, Object> responseData = returnService.renewAtDeskFromReturnTicket(
                ticketId,
                items,
                librarianNote,
                paymentMethod,
                stationCampus,
                includeAccountFines,
                settledFineIds,
                settledBorrowDetailIds
        );
        return ResponseEntity.ok(ApiResponse.success("Gia hạn sách trực tiếp tại quầy (+45 ngày) thành công", responseData));
    }

    /**
     * Hủy phiếu hẹn trả khi đang ở trạng thái PENDING_RETURN
     */
    @PostMapping("/{ticketId}/cancel")
    public ResponseEntity<ApiResponse<ReturnTicket>> cancelReturnTicket(
            @PathVariable Long ticketId,
            @AuthenticationPrincipal User currentUser
    ) {
        ReturnTicket saved = returnService.cancelReturnTicket(ticketId, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Đã hủy phiếu hẹn trả sách", saved));
    }

    // ==================== DTO Request Classes ====================

    @Data
    public static class CreateReturnTicketRequest {
        @NotEmpty(message = "Vui lòng chọn ít nhất 1 cuốn sách cần hẹn trả")
        private List<Long> borrowDetailIds;

        @NotNull(message = "Ngày hẹn trả không được để trống")
        private LocalDate scheduledReturnDate;

        private String returnCampus;
    }

    @Data
    public static class CompleteReturnRequest {
        private List<ReturnItemInspection> items;
        private String librarianNote;
        private String paymentMethod;
        private String stationCampus;
        private Boolean includeAccountFines;
        private List<Long> settledFineIds;
        private List<Long> settledBorrowDetailIds;
        private String actionType;
    }
}
