package com.library.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.library.enums.BookCondition;
import com.library.enums.BookCopyStatus;
import com.library.enums.CampusCode;
import jakarta.persistence.*;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.*;

import java.time.LocalDateTime;
import java.util.List;

/**
 * Thực thể BookCopy - Đại diện cho bảng 'book_copies' trong CSDL SQL Server.
 * Quản lý từng bản sao vật lý của mỗi đầu sách với mã QR duy nhất
 * (BC-{bookId}-{campus}-{copyNumber})
 * và tình trạng vật lý hiện tại của riêng bản sao đó.
 */
@Entity
@Table(name = "book_copies", indexes = {
        @Index(name = "idx_book_copies_copy_code", columnList = "copy_code", unique = true),
        @Index(name = "idx_book_copies_book_campus_status", columnList = "book_id, campus, status"),
        @Index(name = "idx_book_copies_book_number", columnList = "book_id, copy_number")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class BookCopy {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @NotNull(message = "Đầu sách không được để trống")
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "book_id", nullable = false)
    @JsonIgnore
    private Book book;

    @NotBlank(message = "Mã bản sao không được để trống")
    @Column(name = "copy_code", nullable = false, unique = true, length = 60)
    private String copyCode;

    @NotNull(message = "Số thứ tự bản sao không được để trống")
    @Min(value = 1, message = "Số thứ tự bản sao phải >= 1")
    @Column(name = "copy_number", nullable = false)
    private Integer copyNumber;

    @NotBlank(message = "Cơ sở lưu trữ không được để trống")
    @Column(name = "campus", nullable = false, length = 10)
    @Builder.Default
    private String campus = "CS1";

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    @Builder.Default
    private BookCopyStatus status = BookCopyStatus.AVAILABLE;

    @Enumerated(EnumType.STRING)
    @Column(name = "current_condition", nullable = false, length = 30)
    @Builder.Default
    private BookCondition currentCondition = BookCondition.NORMAL;

    @Column(name = "current_conditions", length = 120)
    private String currentConditions;

    @Column(name = "condition_note", columnDefinition = "NVARCHAR(500)")
    private String conditionNote;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        LocalDateTime now = LocalDateTime.now();
        if (this.createdAt == null) {
            this.createdAt = now;
        }
        this.updatedAt = now;
        this.campus = CampusCode.resolveOrDefault(this.campus, null);
        if (this.status == null) {
            this.status = BookCopyStatus.AVAILABLE;
        }
        if (this.currentCondition == null) {
            this.currentCondition = BookCondition.NORMAL;
        }
        if (this.currentConditions == null || this.currentConditions.isBlank()) {
            this.currentConditions = this.currentCondition.name();
        }
    }

    @PreUpdate
    protected void onUpdate() {
        this.updatedAt = LocalDateTime.now();
        this.campus = CampusCode.resolveOrDefault(this.campus, null);
        if (this.currentCondition == null) {
            this.currentCondition = BookCondition.NORMAL;
        }
    }

    public BookCondition getCurrentCondition() {
        return currentCondition != null ? currentCondition : BookCondition.NORMAL;
    }

    @Transient
    public List<BookCondition> getCurrentConditionList() {
        return BookCondition.parseStorageString(this.currentConditions, this.getCurrentCondition());
    }

    /**
     * Chuẩn hóa mã QR bản sao theo định dạng: {documentCode}-BC{copyNumber3Digits}
     * Ví dụ: UTH-CNTT-006-BC001, UTH-CNTT-006-BC002 (hoặc UTH-{bookId}-BC001 nếu chưa có mã tài liệu).
     */
    public static String formatCopyCode(Long bookId, String documentCode, int copyNumber) {
        String cleanDoc = (documentCode != null)
                ? documentCode.trim().replaceAll("\\s+", "").toUpperCase(java.util.Locale.ROOT)
                : "";
        if (cleanDoc.isEmpty()) {
            cleanDoc = "UTH-" + (bookId != null ? bookId : 0L);
        }
        if (cleanDoc.length() > 45) {
            cleanDoc = cleanDoc.substring(0, 45);
        }
        int safeNum = Math.max(1, copyNumber);
        String paddedNum = safeNum >= 1000 ? String.valueOf(safeNum) : String.format("%03d", safeNum);
        return cleanDoc + "-BC" + paddedNum;
    }
}
