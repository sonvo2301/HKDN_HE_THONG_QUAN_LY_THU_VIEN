package com.library.entity;

import com.library.enums.CampusCode;
import com.library.enums.ShelfLocation;
import jakarta.persistence.*;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.*;

import java.time.LocalDateTime;

/**
 * Thực thể Book - Đại diện cho bảng 'books' trong CSDL SQL Server (SSMS)
 * Quản lý trực tiếp tổng số lượng (totalQuantity), số lượng khả dụng (availableQuantity)
 * và vị trí kệ sách (shelfLocation) trong kho.
 */
@Entity
@Table(name = "books", indexes = {
    @Index(name = "idx_book_title", columnList = "title"),
    @Index(name = "idx_book_author", columnList = "author"),
    @Index(name = "idx_book_category", columnList = "category"),
    @Index(name = "idx_book_document_code", columnList = "document_code"),
    @Index(name = "idx_book_document_type", columnList = "document_type"),
    @Index(name = "idx_book_shelf_location", columnList = "shelf_location")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Book {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @NotBlank(message = "Tên sách không được để trống")
    @Size(max = 255, message = "Tên sách tối đa 255 ký tự")
    @Column(name = "title", nullable = false, columnDefinition = "NVARCHAR(255)")
    private String title;

    @NotBlank(message = "Tác giả không được để trống")
    @Size(max = 150, message = "Tên tác giả tối đa 150 ký tự")
    @Column(name = "author", nullable = false, columnDefinition = "NVARCHAR(150)")
    private String author;

    @NotBlank(message = "Chuyên ngành/thể loại không được để trống")
    @Size(max = 100, message = "Chuyên ngành tối đa 100 ký tự")
    @Column(name = "category", nullable = false, columnDefinition = "NVARCHAR(100)")
    private String category;

    @Size(max = 50, message = "Mã tài liệu tối đa 50 ký tự")
    @Column(name = "document_code", length = 50)
    private String documentCode;

    @Size(max = 50, message = "Hình thức tài liệu tối đa 50 ký tự")
    @Column(name = "document_type", columnDefinition = "NVARCHAR(50)")
    @Builder.Default
    private String documentType = "Giáo trình chính";

    @Enumerated(EnumType.STRING)
    @Column(name = "shelf_location", length = 50)
    private ShelfLocation shelfLocation;

    @Size(max = 150, message = "Nhà xuất bản tối đa 150 ký tự")
    @Column(name = "publisher", columnDefinition = "NVARCHAR(150)")
    private String publisher;

    @Column(name = "publish_year")
    private Integer publishYear;

    @Column(name = "description", columnDefinition = "NVARCHAR(MAX)")
    private String description;

    @Column(name = "cover_image", length = 500)
    private String coverImage;

    @NotNull(message = "Tổng số lượng không được để trống")
    @Min(value = 0, message = "Tổng số lượng không được âm")
    @Column(name = "total_quantity", nullable = false)
    @Builder.Default
    private Integer totalQuantity = 0;

    @NotNull(message = "Số lượng khả dụng không được để trống")
    @Min(value = 0, message = "Số lượng khả dụng không được âm")
    @Column(name = "available_quantity", nullable = false)
    @Builder.Default
    private Integer availableQuantity = 0;

    @Min(value = 0, message = "Số lượng cơ sở 1 không được âm")
    @Column(name = "cs1_quantity")
    @Builder.Default
    private Integer cs1Quantity = 0;

    @Min(value = 0, message = "Số lượng cơ sở 2 không được âm")
    @Column(name = "cs2_quantity")
    @Builder.Default
    private Integer cs2Quantity = 0;

    @Min(value = 0, message = "Số lượng cơ sở 3 không được âm")
    @Column(name = "cs3_quantity")
    @Builder.Default
    private Integer cs3Quantity = 0;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        this.createdAt = LocalDateTime.now();
        this.updatedAt = LocalDateTime.now();
        if (this.totalQuantity == null) this.totalQuantity = 0;
        if (this.availableQuantity == null) this.availableQuantity = this.totalQuantity;
        if (this.documentType == null || this.documentType.isBlank()) {
            this.documentType = "Giáo trình chính";
        }
        int c1 = this.cs1Quantity != null ? this.cs1Quantity : 0;
        int c2 = this.cs2Quantity != null ? this.cs2Quantity : 0;
        int c3 = this.cs3Quantity != null ? this.cs3Quantity : 0;
        if (c1 == 0 && c2 == 0 && c3 == 0 && this.availableQuantity > 0) {
            int avail = this.availableQuantity;
            int base = avail / 3;
            int rem = avail % 3;
            this.cs1Quantity = base + (rem >= 1 ? 1 : 0);
            this.cs2Quantity = base + (rem >= 2 ? 1 : 0);
            this.cs3Quantity = base;
        } else {
            this.cs1Quantity = c1;
            this.cs2Quantity = c2;
            this.cs3Quantity = c3;
        }
    }

    @PreUpdate
    protected void onUpdate() {
        this.updatedAt = LocalDateTime.now();
    }

    // Helper kiểm tra sách còn sẵn để mượn hay không
    public boolean isAvailable() {
        return this.availableQuantity != null && this.availableQuantity > 0;
    }

    /**
     * Lấy số lượng tồn kho tại một cơ sở cụ thể (CS1, CS2, CS3)
     */
    public int getCampusQuantity(String campusCode) {
        String normalized = CampusCode.normalize(campusCode);
        if ("CS1".equals(normalized)) {
            return this.cs1Quantity != null ? Math.max(0, this.cs1Quantity) : 0;
        }
        if ("CS2".equals(normalized)) {
            return this.cs2Quantity != null ? Math.max(0, this.cs2Quantity) : 0;
        }
        if ("CS3".equals(normalized)) {
            return this.cs3Quantity != null ? Math.max(0, this.cs3Quantity) : 0;
        }
        return 0;
    }

    /**
     * Cập nhật số lượng tồn kho tại một cơ sở cụ thể (CS1, CS2, CS3)
     */
    public void setCampusQuantity(String campusCode, int quantity) {
        String normalized = CampusCode.normalize(campusCode);
        int safeQty = Math.max(0, quantity);
        if ("CS1".equals(normalized)) {
            this.cs1Quantity = safeQty;
        } else if ("CS2".equals(normalized)) {
            this.cs2Quantity = safeQty;
        } else if ("CS3".equals(normalized)) {
            this.cs3Quantity = safeQty;
        }
    }
}
