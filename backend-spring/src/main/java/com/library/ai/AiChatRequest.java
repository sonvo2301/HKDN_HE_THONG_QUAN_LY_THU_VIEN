package com.library.ai;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.util.List;

public record AiChatRequest(
        @NotBlank @Size(max = 1200) String message,
        @Size(max = 8) List<@NotNull @Valid ChatTurn> history,
        @Size(max = 12) List<@NotNull @Positive Long> bookIds
) {
    public record ChatTurn(
            @NotBlank @Pattern(regexp = "user|model") String role,
            @NotBlank @Size(max = 1200) String text
    ) {
    }
}
