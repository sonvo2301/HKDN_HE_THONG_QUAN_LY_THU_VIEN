package com.library.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.library.enums.BookCondition;
import com.library.enums.BorrowDetailStatus;
import jakarta.persistence.*;
import jakarta.validation.constraints.NotNull;
import lombok.*;
import org.hibernate.Hibernate;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

/**
 * Thực thể BorrowDetail - Đại diện cho bảng 'borrow_details' trong CSDL SQL Server (SSMS)
 * Chi tiết từng cuốn sách trong đơn mượn (hạn trả, gia hạn, trạng thái)
 */
@Entity
@Table(name = "borrow_details", indexes = {
    @Index(name = "idx_borrow_detail_order", columnList = "borrow_order_id"),
    @Index(name = "idx_borrow_detail_book", columnList = "book_id"),
    @Index(name = "idx_borrow_detail_book_copy", columnList = "book_copy_id"),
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

    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "book_copy_id")
    @JsonIgnore
    private BookCopy bookCopy;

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

    @Column(name = "borrow_conditions", length = 120)
    private String borrowConditions;

    @Column(name = "borrow_condition_note", columnDefinition = "NVARCHAR(500)")
    private String borrowConditionNote;

    @Column(name = "overdue_fine_paid_at")
    private LocalDateTime overdueFinePaidAt;

    @Column(name = "overdue_grace_until")
    private LocalDateTime overdueGraceUntil;

    @Column(name = "fine_paid_until_date")
    private LocalDate finePaidUntilDate;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @Transient
    private BigDecimal returnLateFee;

    @Transient
    private BigDecimal returnDamageFee;

    @Transient
    private Integer returnOverdueDays;

    @Transient
    private String returnConditionLabel;

    @Transient
    private Boolean returnFinePaid;

    @Transient
    private String returnPaymentMethod;

    @Transient
    private List<Map<String, Object>> fineReceipts;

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

    @Transient
    public List<BookCondition> getBorrowConditionList() {
        return BookCondition.parseStorageString(this.borrowConditions, this.getBorrowCondition());
    }

    @Transient
    @JsonProperty("bookCopyId")
    public Long getBookCopyId() {
        return (this.bookCopy != null && Hibernate.isInitialized(this.bookCopy))
                ? this.bookCopy.getId()
                : null;
    }

    @Transient
    @JsonProperty("copyCode")
    public String getCopyCode() {
        return (this.bookCopy != null && Hibernate.isInitialized(this.bookCopy))
                ? this.bookCopy.getCopyCode()
                : null;
    }

    @Transient
    @JsonProperty("copyNumber")
    public Integer getCopyNumber() {
        return (this.bookCopy != null && Hibernate.isInitialized(this.bookCopy))
                ? this.bookCopy.getCopyNumber()
                : null;
    }

    @Transient
    @JsonProperty("copyCampus")
    public String getCopyCampus() {
        return (this.bookCopy != null && Hibernate.isInitialized(this.bookCopy))
                ? this.bookCopy.getCampus()
                : null;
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

    public int calculateUnpaidOverdueDaysForDate(LocalDate targetDate, LocalDateTime now) {
        if (this.status == BorrowDetailStatus.RETURNED
                || this.status == BorrowDetailStatus.LOST
                || this.dueDate == null) {
            return 0;
        }
        LocalDateTime checkTime = (now != null) ? now : LocalDateTime.now();
        LocalDate today = checkTime.toLocalDate();
        LocalDate evalDate = (targetDate != null && targetDate.isAfter(today)) ? targetDate : today;
        if (!this.dueDate.isBefore(evalDate)) {
            return 0;
        }
        if (isOverdueGraceActive(checkTime)
                && (this.overdueGraceUntil == null || !evalDate.isAfter(this.overdueGraceUntil.toLocalDate()))) {
            return 0;
        }
        if (this.finePaidUntilDate != null) {
            long diff = ChronoUnit.DAYS.between(this.finePaidUntilDate, evalDate);
            return evalDate.isAfter(today) ? (int) Math.max(0, diff) : Math.max(1, (int) diff);
        }
        return (int) ChronoUnit.DAYS.between(this.dueDate, evalDate);
    }

    public int calculateUnpaidOverdueDays(LocalDateTime now) {
        return calculateUnpaidOverdueDaysForDate(null, now);
    }

    public boolean isActivelyOverdueBlocking(LocalDateTime now) {
        return calculateUnpaidOverdueDays(now) > 0;
    }

    @PreUpdate
    protected void onUpdate() {
        this.updatedAt = LocalDateTime.now();
    }
}
