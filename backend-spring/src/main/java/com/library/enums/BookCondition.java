package com.library.enums;

import com.fasterxml.jackson.annotation.JsonCreator;

import java.math.BigDecimal;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Tình trạng sách vật lý khi bàn giao mượn và đối soát tại quầy trả
 */
public enum BookCondition {
    NORMAL(0, BigDecimal.ZERO),                 // Sách nguyên vẹn, tốt (không phụ thu)
    TORN_COVER(1, new BigDecimal("20000")),     // Rách bìa (phụ thu phí sửa chữa)
    DIRTY_PAGE(2, new BigDecimal("30000")),     // Vẽ bẩn / rách trang (phụ thu phí phục hồi)
    WATER_DAMAGED(3, new BigDecimal("50000")),  // Ướt nước / ẩm mốc (phụ thu phí)
    LOST(4, new BigDecimal("120000"));          // Mất sách (bồi thường 100% giá trị sách)

    private final int severityRank;
    private final BigDecimal basePenalty;

    BookCondition(int severityRank, BigDecimal basePenalty) {
        this.severityRank = severityRank;
        this.basePenalty = basePenalty;
    }

    public int getSeverityRank() {
        return severityRank;
    }

    public BigDecimal getBasePenalty() {
        return basePenalty;
    }

    /**
     * Tính phí phụ thu mặc định dựa trên chênh lệch giữa tình trạng lúc trả và tình trạng lúc mượn
     */
    public static BigDecimal calculateDefaultDamageFee(BookCondition borrowCondition, BookCondition returnCondition) {
        BookCondition initial = (borrowCondition != null) ? borrowCondition : NORMAL;
        BookCondition returned = (returnCondition != null) ? returnCondition : NORMAL;
        BigDecimal diff = returned.basePenalty.subtract(initial.basePenalty);
        return diff.compareTo(BigDecimal.ZERO) > 0 ? diff : BigDecimal.ZERO;
    }

    /**
     * Tính phí phụ thu mặc định khi chọn nhiều tình trạng hư hại lúc trả sách (so sánh theo tập hợp với 1 tình trạng lúc mượn).
     */
    public static BigDecimal calculateDefaultDamageFee(BookCondition borrowCondition, Collection<BookCondition> returnConditions) {
        List<BookCondition> borrowList = (borrowCondition != null) ? List.of(borrowCondition) : List.of(NORMAL);
        return calculateSetDiffDamageFee(borrowList, returnConditions);
    }

    /**
     * Tính phí phụ thu theo tập hợp:
     * - Các lỗi đã có lúc mượn (TORN_COVER, DIRTY_PAGE, WATER_DAMAGED) được khấu trừ hoàn toàn (0 đ).
     * - Chỉ tính tiền phạt cho các lỗi phát sinh MỚI chưa từng có lúc mượn, tối đa không vượt quá mức Mất sách đã khấu trừ lỗi sẵn có.
     */
    public static BigDecimal calculateSetDiffDamageFee(
            Collection<BookCondition> borrowConditions,
            Collection<BookCondition> returnConditions) {
        if (returnConditions == null || returnConditions.isEmpty()) {
            return BigDecimal.ZERO;
        }
        Set<BookCondition> initialDamages = (borrowConditions == null ? List.<BookCondition>of() : borrowConditions).stream()
                .filter(c -> c != null && c != NORMAL && c != LOST)
                .collect(Collectors.toSet());
        List<BookCondition> returnedSet = returnConditions.stream()
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        if (returnedSet.isEmpty()) {
            return BigDecimal.ZERO;
        }
        BigDecimal preExisting = initialDamages.stream()
                .map(BookCondition::getBasePenalty)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal maxCap = LOST.basePenalty.subtract(preExisting).max(BigDecimal.ZERO);
        if (returnedSet.contains(LOST)) {
            return maxCap;
        }
        BigDecimal total = returnedSet.stream()
                .filter(c -> c != NORMAL && c != LOST && !initialDamages.contains(c))
                .map(BookCondition::getBasePenalty)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        return total.min(maxCap);
    }

    /**
     * Trả về tình trạng có mức độ nghiêm trọng cao nhất trong danh sách đã chọn
     */
    public static BookCondition getHighestSeverity(Collection<BookCondition> conditions) {
        if (conditions == null || conditions.isEmpty()) {
            return NORMAL;
        }
        return conditions.stream()
                .filter(Objects::nonNull)
                .max(Comparator.comparingInt(BookCondition::getSeverityRank))
                .orElse(NORMAL);
    }

    /**
     * Chuẩn hóa danh sách tình trạng thành chuỗi lưu trữ dạng "TORN_COVER,DIRTY_PAGE"
     */
    public static String toStorageString(Collection<BookCondition> conditions) {
        if (conditions == null || conditions.isEmpty()) {
            return NORMAL.name();
        }
        String joined = conditions.stream()
                .filter(Objects::nonNull)
                .distinct()
                .sorted(Comparator.comparingInt(BookCondition::getSeverityRank))
                .map(Enum::name)
                .collect(Collectors.joining(","));
        return joined.isBlank() ? NORMAL.name() : joined;
    }

    /**
     * Giải mã chuỗi tình trạng đã lưu thành danh sách BookCondition có thứ tự từ nhẹ đến nặng
     */
    public static List<BookCondition> parseStorageString(String raw, BookCondition fallback) {
        BookCondition safeFallback = (fallback != null) ? fallback : NORMAL;
        if (raw == null || raw.isBlank()) {
            return List.of(safeFallback);
        }
        List<BookCondition> parsed = Arrays.stream(raw.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .map(s -> {
                    try {
                        return fromValue(s);
                    } catch (IllegalArgumentException ex) {
                        return null;
                    }
                })
                .filter(Objects::nonNull)
                .distinct()
                .sorted(Comparator.comparingInt(BookCondition::getSeverityRank))
                .toList();
        return parsed.isEmpty() ? List.of(safeFallback) : parsed;
    }

    @JsonCreator
    public static BookCondition fromValue(String value) {
        if (value == null || value.isBlank()) {
            return NORMAL;
        }
        String upper = value.trim().toUpperCase();
        if ("TORN".equals(upper)) {
            return TORN_COVER;
        }
        if ("DAMAGED".equals(upper)) {
            return WATER_DAMAGED;
        }
        return BookCondition.valueOf(upper);
    }
}

