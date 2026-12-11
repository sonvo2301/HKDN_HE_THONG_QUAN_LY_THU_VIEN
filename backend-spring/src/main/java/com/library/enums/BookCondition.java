package com.library.enums;

import com.fasterxml.jackson.annotation.JsonCreator;

import java.math.BigDecimal;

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

