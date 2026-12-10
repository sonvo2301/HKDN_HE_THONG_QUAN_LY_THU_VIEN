package com.library.enums;

import lombok.Getter;

import java.text.Normalizer;
import java.util.Locale;

/**
 * Danh mục 3 cơ sở thư viện UTH (CS1, CS2, CS3) dùng thống nhất cho
 * kiểm tra tồn kho khi mượn và bắt buộc trả đúng cơ sở đã mượn.
 */
@Getter
public enum CampusCode {
    CS1("CS1", "Cơ sở 1 (Bình Thạnh)", "Cơ sở 1 - Số 2 Võ Oanh, P.25, Q. Bình Thạnh"),
    CS2("CS2", "Cơ sở 2 (Thủ Đức)", "Cơ sở 2 - Số 10 Đường số 12, P. An Khánh, TP. Thủ Đức"),
    CS3("CS3", "Cơ sở 3 (Quận 12)", "Cơ sở 3 - Số 70 Tô Ký, P. Trung Mỹ Tây, Quận 12");

    private final String code;
    private final String label;
    private final String fullAddress;

    CampusCode(String code, String label, String fullAddress) {
        this.code = code;
        this.label = label;
        this.fullAddress = fullAddress;
    }

    /**
     * Phân giải mã hoặc mô tả cơ sở (CS1/CS2/CS3, "Cơ sở 1", địa chỉ...) về enum CampusCode.
     */
    public static CampusCode fromValue(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.trim().toUpperCase(Locale.ROOT);
        if (trimmed.equals("CS1") || trimmed.equals("1")) return CS1;
        if (trimmed.equals("CS2") || trimmed.equals("2")) return CS2;
        if (trimmed.equals("CS3") || trimmed.equals("3")) return CS3;

        String normalized = normalizeText(raw);
        if (normalized.contains("cs1") || normalized.contains("co so 1")
                || normalized.contains("vo oanh") || normalized.contains("binh thanh")) {
            return CS1;
        }
        if (normalized.contains("cs2") || normalized.contains("co so 2")
                || normalized.contains("thu duc") || normalized.contains("an khanh")
                || normalized.contains("truong van hai") || normalized.contains("duong 12")
                || normalized.contains("duong so 12")) {
            return CS2;
        }
        if (normalized.contains("cs3") || normalized.contains("co so 3")
                || normalized.contains("to ky") || normalized.contains("quan 12")) {
            return CS3;
        }
        return null;
    }

    public static String normalize(String raw) {
        CampusCode parsed = fromValue(raw);
        return parsed != null ? parsed.name() : null;
    }

    public static String resolveOrDefault(String campus, String fallbackNote) {
        String normalized = normalize(campus);
        if (normalized != null) {
            return normalized;
        }
        String fromNote = normalize(fallbackNote);
        return fromNote != null ? fromNote : CS1.name();
    }

    public static String getLabel(String code) {
        CampusCode parsed = fromValue(code);
        return parsed != null ? parsed.getLabel() : CS1.getLabel();
    }

    public static String getFullAddress(String code) {
        CampusCode parsed = fromValue(code);
        return parsed != null ? parsed.getFullAddress() : CS1.getFullAddress();
    }

    private static String normalizeText(String input) {
        String decomposed = Normalizer.normalize(input.trim(), Normalizer.Form.NFD);
        return decomposed
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(Locale.ROOT);
    }
}
