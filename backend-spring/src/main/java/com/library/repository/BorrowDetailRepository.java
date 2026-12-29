package com.library.repository;

import com.library.entity.BorrowDetail;
import com.library.enums.BorrowDetailStatus;
import com.library.enums.BorrowOrderStatus;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

/**
 * Repository thao tác dữ liệu bảng 'borrow_details'
 * Quản lý từng cuốn sách đang mượn, gia hạn trực tuyến (+45 ngày, tối đa 1 lần) và quét quá hạn
 */
@Repository
public interface BorrowDetailRepository extends JpaRepository<BorrowDetail, Long> {

    @EntityGraph(attributePaths = {"book", "bookCopy", "borrowOrder"})
    List<BorrowDetail> findByBorrowOrderId(Long borrowOrderId);

    @EntityGraph(attributePaths = {"book", "bookCopy", "borrowOrder"})
    List<BorrowDetail> findByBorrowOrderUserIdAndStatus(Long userId, BorrowDetailStatus status);

    @EntityGraph(attributePaths = {"book", "bookCopy", "borrowOrder"})
    List<BorrowDetail> findByBorrowOrderUserIdOrderByCreatedAtDesc(Long userId);

    @EntityGraph(attributePaths = {"book", "bookCopy", "borrowOrder", "borrowOrder.user"})
    @Query("SELECT bd FROM BorrowDetail bd WHERE bd.bookCopy.id IN :bookCopyIds AND bd.status IN :statuses")
    List<BorrowDetail> findByBookCopyIdInAndStatusIn(
            @Param("bookCopyIds") Collection<Long> bookCopyIds,
            @Param("statuses") Collection<BorrowDetailStatus> statuses
    );

    @EntityGraph(attributePaths = {"book", "bookCopy", "borrowOrder", "borrowOrder.user"})
    List<BorrowDetail> findByBorrowOrderUserIdAndStatusIn(
            Long userId,
            Collection<BorrowDetailStatus> statuses
    );

    /**
     * Đếm tổng số cuốn sách sinh viên đang giữ hoặc đang đặt mượn (chưa trả/chưa hủy)
     * Dùng để kiểm tra quy tắc nghiệp vụ: Mỗi sinh viên mượn tối đa 5 cuốn cùng lúc
     */
    @Query("SELECT COUNT(bd) FROM BorrowDetail bd " +
           "WHERE bd.borrowOrder.user.id = :userId " +
           "AND bd.status IN :detailStatuses " +
           "AND bd.borrowOrder.status NOT IN :excludedOrderStatuses")
    long countActiveBorrowsByUser(
            @Param("userId") Long userId,
            @Param("detailStatuses") Collection<BorrowDetailStatus> detailStatuses,
            @Param("excludedOrderStatuses") Collection<BorrowOrderStatus> excludedOrderStatuses
    );

    /**
     * Kiểm tra sinh viên có đang giữ hoặc đang đặt mượn trùng 1 đầu sách hay không
     */
    @Query("SELECT COUNT(bd) > 0 FROM BorrowDetail bd " +
           "WHERE bd.borrowOrder.user.id = :userId " +
           "AND bd.book.id = :bookId " +
           "AND bd.status IN :detailStatuses " +
           "AND bd.borrowOrder.status NOT IN :excludedOrderStatuses")
    boolean existsActiveBookBorrowByUser(
            @Param("userId") Long userId,
            @Param("bookId") Long bookId,
            @Param("detailStatuses") Collection<BorrowDetailStatus> detailStatuses,
            @Param("excludedOrderStatuses") Collection<BorrowOrderStatus> excludedOrderStatuses
    );

    /**
     * Phục vụ Cronjob: Tìm các cuốn sách đang mượn (BORROWING) nhưng hạn trả (dueDate) < hôm nay
     * để tự động chuyển trạng thái sang OVERDUE và tính tiền phạt trễ hạn (5.000đ/ngày)
     */
    @EntityGraph(attributePaths = {"book", "bookCopy", "borrowOrder", "borrowOrder.user"})
    List<BorrowDetail> findByStatusAndDueDateBefore(BorrowDetailStatus status, LocalDate today);

    /**
     * Phục vụ Cronjob gửi Email nhắc hạn trả trước 1-2 ngày
     */
    @EntityGraph(attributePaths = {"book", "bookCopy", "borrowOrder", "borrowOrder.user"})
    List<BorrowDetail> findByStatusAndDueDate(BorrowDetailStatus status, LocalDate targetDate);

    @EntityGraph(attributePaths = {"book", "bookCopy", "borrowOrder", "borrowOrder.user"})
    @Query("SELECT bd FROM BorrowDetail bd " +
           "WHERE bd.borrowOrder.status = :orderStatus " +
           "AND bd.status IN :detailStatuses " +
           "AND bd.dueDate < :today " +
           "AND bd.overdueGraceUntil IS NOT NULL " +
           "AND bd.overdueGraceUntil <= :now")
    List<BorrowDetail> findExpiredOverdueGraceDetails(
            @Param("orderStatus") BorrowOrderStatus orderStatus,
            @Param("detailStatuses") Collection<BorrowDetailStatus> detailStatuses,
            @Param("today") LocalDate today,
            @Param("now") LocalDateTime now
    );

    long countByStatus(BorrowDetailStatus status);

    @Query("SELECT COUNT(bd) FROM BorrowDetail bd " +
           "WHERE bd.borrowOrder.status = :orderStatus " +
           "AND bd.status IN :detailStatuses " +
           "AND (:campus IS NULL OR :campus = '' OR UPPER(COALESCE(bd.borrowOrder.pickupCampus, 'CS1')) = UPPER(:campus))")
    long countActiveBorrowedBooksByCampus(
            @Param("orderStatus") BorrowOrderStatus orderStatus,
            @Param("detailStatuses") Collection<BorrowDetailStatus> detailStatuses,
            @Param("campus") String campus
    );

    @Query("SELECT COUNT(bd) FROM BorrowDetail bd " +
           "WHERE bd.borrowOrder.status = :orderStatus " +
           "AND (bd.status = :overdueStatus OR (bd.status = :borrowingStatus AND bd.dueDate < :today)) " +
           "AND (:campus IS NULL OR :campus = '' OR UPPER(COALESCE(bd.borrowOrder.pickupCampus, 'CS1')) = UPPER(:campus))")
    long countOverdueBooksByCampus(
            @Param("orderStatus") BorrowOrderStatus orderStatus,
            @Param("overdueStatus") BorrowDetailStatus overdueStatus,
            @Param("borrowingStatus") BorrowDetailStatus borrowingStatus,
            @Param("today") LocalDate today,
            @Param("campus") String campus
    );

    /**
     * Thống kê Top các đầu sách được mượn nhiều nhất cho Dashboard Admin/Thủ thư
     */
    @Query("SELECT b.id, b.documentCode, b.title, b.author, b.category, COUNT(bd.id) AS borrowCount " +
           "FROM BorrowDetail bd JOIN bd.book b " +
           "GROUP BY b.id, b.documentCode, b.title, b.author, b.category " +
           "ORDER BY COUNT(bd.id) DESC")
    List<Object[]> findTopBorrowedBooks(Pageable pageable);

    /**
     * Lấy danh sách ID sách sinh viên đang giữ/đặt mượn để loại khỏi danh sách đề xuất
     */
    @Query("SELECT DISTINCT bd.book.id FROM BorrowDetail bd " +
           "WHERE bd.borrowOrder.user.id = :userId " +
           "AND bd.status IN :detailStatuses " +
           "AND bd.borrowOrder.status NOT IN :excludedOrderStatuses")
    List<Long> findActiveBorrowedBookIdsByUser(
            @Param("userId") Long userId,
            @Param("detailStatuses") Collection<BorrowDetailStatus> detailStatuses,
            @Param("excludedOrderStatuses") Collection<BorrowOrderStatus> excludedOrderStatuses
    );

    /**
     * Xác định các chuyên ngành sinh viên đã mượn nhiều nhất từ lịch sử mượn
     */
    @Query("SELECT bd.book.category, COUNT(bd.id) FROM BorrowDetail bd " +
           "WHERE bd.borrowOrder.user.id = :userId " +
           "AND bd.book.category IS NOT NULL AND TRIM(bd.book.category) <> '' " +
           "GROUP BY bd.book.category " +
           "ORDER BY COUNT(bd.id) DESC")
    List<Object[]> findTopCategoriesByUser(@Param("userId") Long userId);

    /**
     * Đếm số bản ghi đặt mượn chưa gắn mã bản sao (đang ở NEW / PROCESSING / READY_FOR_PICKUP) nhóm theo cơ sở
     */
    @Query("SELECT UPPER(COALESCE(bd.borrowOrder.pickupCampus, 'CS1')), COUNT(bd) " +
           "FROM BorrowDetail bd " +
           "WHERE bd.book.id = :bookId " +
           "AND bd.bookCopy IS NULL " +
           "AND bd.status IN :detailStatuses " +
           "AND bd.borrowOrder.status IN :pendingOrderStatuses " +
           "GROUP BY UPPER(COALESCE(bd.borrowOrder.pickupCampus, 'CS1'))")
    List<Object[]> countPendingUnboundByBookGroupedByCampus(
            @Param("bookId") Long bookId,
            @Param("detailStatuses") Collection<BorrowDetailStatus> detailStatuses,
            @Param("pendingOrderStatuses") Collection<BorrowOrderStatus> pendingOrderStatuses
    );

    /**
     * Đếm tổng lượt mượn theo từng đầu sách trên toàn hệ thống
     */
    @Query("SELECT bd.book.id, COUNT(bd.id) FROM BorrowDetail bd GROUP BY bd.book.id")
    List<Object[]> countBorrowsPerBook();
}

