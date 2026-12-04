package com.library.enums;

import lombok.Getter;

import java.text.Normalizer;
import java.util.Locale;

/**
 * Vị trí kệ sách trong thư viện (ShelfLocation)
 * Ánh xạ 1-1 với 12 nhóm tài liệu UTH để sinh viên dễ tìm và tự động gợi ý kệ theo chuyên ngành.
 */
@Getter
public enum ShelfLocation {
    A1("CNTT", "Công nghệ thông tin", "Kệ A1 - Tầng 1 (Công nghệ thông tin)"),
    A2("DDT", "Kỹ thuật điện, Điện tử & Tự động hóa", "Kệ A2 - Tầng 1 (Kỹ thuật điện, Điện tử & Tự động hóa)"),
    A3("CK", "Kỹ thuật cơ khí & Ô tô - Tàu thủy", "Kệ A3 - Tầng 1 (Kỹ thuật cơ khí & Ô tô - Tàu thủy)"),
    B1("LOG", "Logistics & Quản lý chuỗi cung ứng", "Kệ B1 - Tầng 2 (Logistics & Quản lý chuỗi cung ứng)"),
    B2("KTVT", "Kinh tế vận tải & Khai thác vận tải", "Kệ B2 - Tầng 2 (Kinh tế vận tải & Khai thác vận tải)"),
    B3("HH", "Hàng hải & Khoa học hàng hải", "Kệ B3 - Tầng 2 (Hàng hải & Khoa học hàng hải)"),
    C1("CT", "Công trình giao thông & Xây dựng", "Kệ C1 - Tầng 3 (Công trình giao thông & Xây dựng)"),
    C2("KTXD", "Kinh tế xây dựng & Quản lý dự án", "Kệ C2 - Tầng 3 (Kinh tế xây dựng & Quản lý dự án)"),
    C3("MT", "Kỹ thuật & Quản lý môi trường", "Kệ C3 - Tầng 3 (Kỹ thuật & Quản lý môi trường)"),
    D1("KHCB", "Khoa học cơ bản & Tài liệu khác", "Kệ D1 - Tầng 4 (Khoa học cơ bản & Tài liệu khác)"),
    D2("NN", "Ngoại ngữ & Kỹ năng xã hội", "Kệ D2 - Tầng 4 (Ngoại ngữ & Kỹ năng xã hội)"),
    D3("LLCT", "Lý luận chính trị & Pháp luật", "Kệ D3 - Tầng 4 (Lý luận chính trị & Pháp luật)");

    private final String groupCode;
    private final String categoryName;
    private final String description;

    ShelfLocation(String groupCode, String categoryName, String description) {
        this.groupCode = groupCode;
        this.categoryName = categoryName;
        this.description = description;
    }

    /**
     * Tra cứu vị trí kệ theo mã nhóm tài liệu trong Excel (CNTT, LOG, KTVT, ...).
     */
    public static ShelfLocation fromGroupCode(String groupCode) {
        if (groupCode == null || groupCode.isBlank()) {
            return null;
        }
        String normalized = groupCode.trim().toUpperCase(Locale.ROOT);
        for (ShelfLocation loc : values()) {
            if (loc.groupCode.equals(normalized)) {
                return loc;
            }
        }
        return null;
    }

    /**
     * Tra cứu vị trí kệ theo tên chuyên ngành/thể loại (khớp chính xác hoặc theo từ khóa không dấu).
     */
    public static ShelfLocation fromCategory(String category) {
        String normalized = normalizeVietnamese(category);
        if (normalized.isEmpty()) {
            return null;
        }

        for (ShelfLocation loc : values()) {
            if (normalizeVietnamese(loc.categoryName).equals(normalized)
                    || loc.groupCode.toLowerCase(Locale.ROOT).equals(normalized)) {
                return loc;
            }
        }

        if (containsAny(normalized, "kinh te xay dung", "quan ly du an")) return C2;
        if (containsAny(normalized, "hang hai", "dieu khien tau")) return B3;
        if (containsAny(normalized, "kinh te", "khai thac van tai", "quan tri", "tai chinh", "ke toan")) return B2;
        if (containsAny(normalized, "cong trinh", "cau duong", "giao thong")) return C1;
        if (containsAny(normalized, "xay dung", "kien truc")) return C2;
        if (containsAny(normalized, "cong nghe thong tin", "cntt", "phan mem", "may tinh", "tri tue nhan tao")) return A1;
        if (containsAny(normalized, "dien", "tu dong hoa", "vien thong")) return A2;
        if (containsAny(normalized, "co khi", "dong luc", "o to", "tau thuy")) return A3;
        if (containsAny(normalized, "logistics", "chuoi cung ung", "cang bien")) return B1;
        if (containsAny(normalized, "moi truong", "an toan")) return C3;
        if (containsAny(normalized, "khoa hoc co ban", "tai lieu khac", "toan", "vat ly", "hoa hoc")) return D1;
        if (containsAny(normalized, "ngoai ngu", "tieng anh", "anh van", "ky nang xa hoi")) return D2;
        if (containsAny(normalized, "ly luan", "chinh tri", "phap luat", "mac", "ho chi minh")) return D3;

        return null;
    }

    /**
     * Suy luận vị trí kệ mặc định từ mã tài liệu dạng UTH-<NHÓM>-<STT> (mặc định A1).
     */
    public static ShelfLocation fromDocumentCode(String documentCode) {
        if (documentCode != null && !documentCode.isBlank()) {
            String normalized = documentCode.trim().toUpperCase(Locale.ROOT);
            if (normalized.startsWith("UTH-")) {
                String[] parts = normalized.split("-");
                if (parts.length >= 2) {
                    ShelfLocation matched = fromGroupCode(parts[1]);
                    if (matched != null) {
                        return matched;
                    }
                }
            }
        }
        return A1;
    }

    /**
     * Suy luận vị trí kệ ưu tiên theo chuyên ngành trước, sau đó fallback sang mã tài liệu.
     */
    public static ShelfLocation resolve(String documentCode, String category) {
        ShelfLocation byCategory = fromCategory(category);
        if (byCategory != null) {
            return byCategory;
        }
        return fromDocumentCode(documentCode);
    }

    private static boolean containsAny(String haystack, String... keywords) {
        for (String kw : keywords) {
            if (haystack.contains(kw)) {
                return true;
            }
        }
        return false;
    }

    private static String normalizeVietnamese(String input) {
        if (input == null || input.isBlank()) {
            return "";
        }
        String decomposed = Normalizer.normalize(input.trim(), Normalizer.Form.NFD);
        return decomposed
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(Locale.ROOT)
                .trim();
    }
}

