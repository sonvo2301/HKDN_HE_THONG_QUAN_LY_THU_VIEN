package com.library.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.library.enums.BookCondition;
import com.library.enums.BorrowDetailStatus;
import jakarta.persistence.*;
import jakarta.validation.constraints.NotNull;
import lombok.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

/**
 * Thực thể BorrowDetail - Đại diện cho bảng 'borrow_details' trong CSDL SQL Server (SSMS)
 * Chi tiết từng cuốn sách trong đơn mượn (hạn trả, gia hạn, trạng thái)
 */
@Entity
@Table(name = "borrow_details", indexes = {
    @Index(name = "idx_borrow_detail_order", columnList = "borrow_order_id"),
    @Index(name = "idx_borrow_detail_book", columnList = "book_id"),
    @Index(name = "idx_borrow_detail_status", columnList = "status"),
    @Index(name = "idx_borrow_detail_due_date", columnList = "due_date")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class BorrowDetail {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @NotNull(message = "Đơn mượn không được để trống")
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "borrow_order_id", nullable = false)
    @JsonIgnore
    private BorrowOrder borrowOrder;

    @NotNull(message = "Sách mượn không được để trống")
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "book_id", nullable = false)
    @JsonIgnoreProperties({"hibernateLazyInitializer", "handler"})
    private Book book;

    @Column(name = "due_date")
    private LocalDate dueDate;

    @Column(name = "actual_return_date")
    private LocalDateTime actualReturnDate;

    @Column(name = "renewal_count", nullable = false)
    @Builder.Default
    private Integer renewalCount = 0;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 30)
    @Builder.Default
    private BorrowDetailStatus status = BorrowDetailStatus.BORROWING;

    @Enumerated(EnumType.STRING)
    @Column(name = "borrow_condition", length = 30)
    @Builder.Default
    private BookCondition borrowCondition = BookCondition.NORMAL;

    @Column(name = "borrow_condition_note", columnDefinition = "NVARCHAR(500)")
    private String borrowConditionNote;

    @Column(name = "overdue_fine_paid_at")
    private LocalDateTime overdueFinePaidAt;

    @Column(name = "overdue_grace_until")
    private LocalDateTime overdueGraceUntil;

    @Column(name = "fine_paid_until_date")
    private LocalDate finePaidUntilDate;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        this.createdAt = LocalDateTime.now();
        this.updatedAt = LocalDateTime.now();
        if (this.renewalCount == null) {
            this.renewalCount = 0;
        }
        if (this.status == null) {
            this.status = BorrowDetailStatus.BORROWING;
        }
        if (this.borrowCondition == null) {
            this.borrowCondition = BookCondition.NORMAL;
        }
    }

    public BookCondition getBorrowCondition() {
        return borrowCondition != null ? borrowCondition : BookCondition.NORMAL;
    }

    public boolean isOverdueByDate(LocalDate today) {
        LocalDate checkDate = (today != null) ? today : LocalDate.now();
        return this.status != BorrowDetailStatus.RETURNED
                && this.status != BorrowDetailStatus.LOST
                && this.dueDate != null
                && this.dueDate.isBefore(checkDate);
    }

    public boolean isOverdueGraceActive(LocalDateTime now) {
        LocalDateTime checkTime = (now != null) ? now : LocalDateTime.now();
        return this.overdueGraceUntil != null && checkTime.isBefore(this.overdueGraceUntil);
    }

    public boolean isOverdueGraceExpired(LocalDateTime now) {
        LocalDateTime checkTime = (now != null) ? now : LocalDateTime.now();
        return this.overdueGraceUntil != null && !checkTime.isBefore(this.overdueGraceUntil);
    }

    public int calculateUnpaidOverdueDays(LocalDateTime now) {
        if (this.status == BorrowDetailStatus.RETURNED
                || this.status == BorrowDetailStatus.LOST
                || this.dueDate == null) {
            return 0;
        }
        LocalDateTime checkTime = (now != null) ? now : LocalDateTime.now();
        LocalDate today = checkTime.toLocalDate();
        if (!this.dueDate.isBefore(today)) {
            return 0;
        }
        if (isOverdueGraceActive(checkTime)) {
            return 0;
        }
        if (this.finePaidUntilDate != null) {
            return Math.max(1, (int) ChronoUnit.DAYS.between(this.finePaidUntilDate, today));
        }
        return (int) ChronoUnit.DAYS.between(this.dueDate, today);
    }

    public boolean isActivelyOverdueBlocking(LocalDateTime now) {
        return calculateUnpaidOverdueDays(now) > 0;
    }

    @PreUpdate
    protected void onUpdate() {
        this.updatedAt = LocalDateTime.now();
    }
}
