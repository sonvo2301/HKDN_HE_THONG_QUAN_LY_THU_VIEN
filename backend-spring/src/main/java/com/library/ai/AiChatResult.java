package com.library.ai;

import java.time.LocalDateTime;
import java.util.List;

public record AiChatResult(
        String requestId,
        String text,
        List<BookReference> matchedBooks,
        String source,
        String intent,
        LocalDateTime generatedAt
) {
    public record BookReference(
            Long id,
            String title,
            String author,
            String code,
            String category,
            String documentType,
            String shelfLocation,
            Integer availableQuantity,
            Integer totalQuantity,
            Integer cs1Quantity,
            Integer cs2Quantity,
            Integer cs3Quantity
    ) {
    }
}
