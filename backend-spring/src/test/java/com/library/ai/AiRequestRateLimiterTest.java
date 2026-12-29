package com.library.ai;

import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;

class AiRequestRateLimiterTest {

    @Test
    void enforcesLimitAndStartsANewWindowAfterExpiry() {
        AiRequestRateLimiter limiter = new AiRequestRateLimiter();
        Duration window = Duration.ofMinutes(1);

        assertThat(limiter.allow("chat:127.0.0.1", 2, window, 1_000)).isTrue();
        assertThat(limiter.allow("chat:127.0.0.1", 2, window, 2_000)).isTrue();
        assertThat(limiter.allow("chat:127.0.0.1", 2, window, 3_000)).isFalse();
        assertThat(limiter.allow("chat:127.0.0.1", 2, window, 61_001)).isTrue();
    }
}
