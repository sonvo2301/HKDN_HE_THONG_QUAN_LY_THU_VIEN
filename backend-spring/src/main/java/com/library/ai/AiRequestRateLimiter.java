package com.library.ai;

import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

@Component
public class AiRequestRateLimiter {

    private final ConcurrentHashMap<String, Window> windows = new ConcurrentHashMap<>();

    public boolean allow(String key, int limit, Duration window, long nowMillis) {
        AtomicBoolean allowed = new AtomicBoolean();
        long windowMillis = window.toMillis();

        windows.compute(key, (ignored, current) -> {
            if (current == null || nowMillis - current.startedAtMillis >= windowMillis) {
                allowed.set(true);
                return new Window(nowMillis, 1);
            }
            if (current.requestCount >= limit) {
                return current;
            }
            allowed.set(true);
            return new Window(current.startedAtMillis, current.requestCount + 1);
        });

        if (windows.size() > 10_000) {
            long cutoff = nowMillis - windowMillis * 2;
            windows.entrySet().removeIf(entry -> entry.getValue().startedAtMillis < cutoff);
        }
        return allowed.get();
    }

    private record Window(long startedAtMillis, int requestCount) {
    }
}
