package com.library.ai;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record AiFeedbackRequest(
        @NotBlank @Size(max = 36) @Pattern(regexp = "[A-Za-z0-9_-]{1,36}") String requestId,
        @NotNull Boolean helpful,
        @NotBlank @Pattern(regexp = "ai|instant|personal|fallback|guardrail") String source
) {
}
