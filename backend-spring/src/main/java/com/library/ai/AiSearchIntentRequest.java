package com.library.ai;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AiSearchIntentRequest(
        @NotBlank @Size(max = 200) String query
) {
}
