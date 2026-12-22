package com.library.controller;

import com.library.common.response.ApiResponse;
import com.library.entity.User;
import com.library.enums.BookCondition;
import com.library.enums.BookCopyStatus;
import com.library.service.BookCopyService;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * Controller quản lý bản sao vật lý (book_copies) và in tem QR dán sách
 */
@RestController
@RequestMapping("/api/book-copies")
@PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
@RequiredArgsConstructor
public class BookCopyController {

    private final BookCopyService bookCopyService;

    @GetMapping("/book/{bookId}")
    public ResponseEntity<ApiResponse<List<Map<String, Object>>>> getCopiesByBook(
            @PathVariable Long bookId,
            @RequestParam(required = false) String campus,
            @RequestParam(required = false) BookCopyStatus status,
            @AuthenticationPrincipal User currentUser
    ) {
        List<Map<String, Object>> copies = bookCopyService.getCopiesByBook(bookId, campus, status, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Danh sách bản sao vật lý của đầu sách", copies));
    }

    @GetMapping("/lookup/{copyCode}")
    public ResponseEntity<ApiResponse<Map<String, Object>>> lookupByCopyCode(
            @PathVariable String copyCode,
            @AuthenticationPrincipal User currentUser
    ) {
        Map<String, Object> copy = bookCopyService.lookupByCopyCode(copyCode, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Thông tin bản sao sách", copy));
    }

    @PutMapping("/{copyId}/condition")
    public ResponseEntity<ApiResponse<Map<String, Object>>> updateCopyCondition(
            @PathVariable Long copyId,
            @RequestBody(required = false) UpdateCopyConditionRequest request,
            @AuthenticationPrincipal User currentUser
    ) {
        BookCondition primary = request != null ? request.getCurrentCondition() : BookCondition.NORMAL;
        List<BookCondition> conditions = request != null ? request.getCurrentConditions() : null;
        String note = request != null ? request.getConditionNote() : null;
        Map<String, Object> updated = bookCopyService.updateCopyCondition(copyId, primary, conditions, note, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Đã cập nhật tình trạng bản sao sách", updated));
    }

    @PostMapping("/qr-labels")
    public ResponseEntity<ApiResponse<List<Map<String, Object>>>> generateQrLabels(
            @RequestBody QrLabelsRequest request,
            @AuthenticationPrincipal User currentUser
    ) {
        List<Long> ids = request != null ? request.getCopyIds() : null;
        List<Map<String, Object>> labels = bookCopyService.generateQrLabels(ids, currentUser);
        return ResponseEntity.ok(ApiResponse.success("Đã tạo dữ liệu tem QR bản sao", labels));
    }

    @Data
    public static class UpdateCopyConditionRequest {
        private BookCondition currentCondition;
        private List<BookCondition> currentConditions;
        private String conditionNote;
    }

    @Data
    public static class QrLabelsRequest {
        private List<Long> copyIds;
    }
}
