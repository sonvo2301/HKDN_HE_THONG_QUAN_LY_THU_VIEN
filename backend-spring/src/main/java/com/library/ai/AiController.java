package com.library.ai;

import com.library.common.response.ApiResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;

@RestController
@RequestMapping("/api/ai")
@RequiredArgsConstructor
public class AiController {

    private final AiService aiService;
    private final AiRequestRateLimiter rateLimiter;

    @PostMapping("/chat")
    public ResponseEntity<ApiResponse<AiChatResult>> chat(
            @Valid @RequestBody AiChatRequest request,
            HttpServletRequest servletRequest
    ) {
        if (!rateLimiter.allow("chat:" + servletRequest.getRemoteAddr(), 15, Duration.ofMinutes(1),
                System.currentTimeMillis())) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .body(ApiResponse.error(429, "Bạn gửi yêu cầu quá nhanh. Vui lòng thử lại sau một phút."));
        }
        return ResponseEntity.ok(ApiResponse.success("Đã xử lý câu hỏi", aiService.chat(request)));
    }

    @PostMapping("/search-intent")
    public ResponseEntity<ApiResponse<AiSearchIntentResult>> expandSearchIntent(
            @Valid @RequestBody AiSearchIntentRequest request,
            HttpServletRequest servletRequest
    ) {
        if (!rateLimiter.allow("search:" + servletRequest.getRemoteAddr(), 30, Duration.ofMinutes(1),
                System.currentTimeMillis())) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .body(ApiResponse.error(429, "Bạn tìm kiếm quá nhanh. Vui lòng thử lại sau một phút."));
        }
        return ResponseEntity.ok(ApiResponse.success(
                "Đã phân tích ý định tìm kiếm",
                aiService.expandSearchIntent(request)
        ));
    }

    @PostMapping("/feedback")
    public ResponseEntity<ApiResponse<Void>> submitFeedback(
            @Valid @RequestBody AiFeedbackRequest request,
            HttpServletRequest servletRequest
    ) {
        if (!rateLimiter.allow("feedback:" + servletRequest.getRemoteAddr(), 30, Duration.ofMinutes(1),
                System.currentTimeMillis())) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .body(ApiResponse.error(429, "Bạn gửi phản hồi quá nhanh."));
        }
        aiService.submitFeedback(request);
        return ResponseEntity.ok(ApiResponse.success("Cảm ơn phản hồi của bạn", null));
    }

    @GetMapping("/metrics")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<AiFeedbackMetrics>> getFeedbackMetrics() {
        return ResponseEntity.ok(ApiResponse.success(
                "Thống kê phản hồi chatbot trong 30 ngày gần nhất",
                aiService.getFeedbackMetrics()
        ));
    }
}
