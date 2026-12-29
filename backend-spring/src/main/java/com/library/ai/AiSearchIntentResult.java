package com.library.ai;

import java.util.List;

public record AiSearchIntentResult(
        boolean success,
        String originalQuery,
        String correctedQuery,
        List<String> keywords,
        String category,
        String explanation,
        boolean aiGenerated
) {
}
