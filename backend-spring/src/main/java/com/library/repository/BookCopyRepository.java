package com.library.repository;

import com.library.entity.BookCopy;
import com.library.enums.BookCopyStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface BookCopyRepository extends JpaRepository<BookCopy, Long> {

    @EntityGraph(attributePaths = {"book"})
    Optional<BookCopy> findByCopyCodeIgnoreCase(String copyCode);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT bc FROM BookCopy bc JOIN FETCH bc.book WHERE UPPER(bc.copyCode) = UPPER(:copyCode)")
    Optional<BookCopy> findByCopyCodeForUpdate(@Param("copyCode") String copyCode);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT bc FROM BookCopy bc JOIN FETCH bc.book WHERE bc.id = :id")
    Optional<BookCopy> findByIdForUpdate(@Param("id") Long id);

    @EntityGraph(attributePaths = {"book"})
    List<BookCopy> findByBookIdOrderByCopyNumberAsc(Long bookId);

    @EntityGraph(attributePaths = {"book"})
    List<BookCopy> findByBookIdAndCampusOrderByCopyNumberAsc(Long bookId, String campus);

    @EntityGraph(attributePaths = {"book"})
    List<BookCopy> findByBookIdAndCampusAndStatusOrderByCopyNumberAsc(Long bookId, String campus, BookCopyStatus status);

    @Query("SELECT COALESCE(MAX(bc.copyNumber), 0) FROM BookCopy bc WHERE bc.book.id = :bookId")
    Integer findMaxCopyNumberByBookId(@Param("bookId") Long bookId);

    long countByBookIdAndStatus(Long bookId, BookCopyStatus status);

    long countByBookIdAndCampusAndStatus(Long bookId, String campus, BookCopyStatus status);

    @EntityGraph(attributePaths = {"book"})
    List<BookCopy> findAllByIdInOrderByBookIdAscCopyNumberAsc(List<Long> ids);

    @Query("SELECT bc FROM BookCopy bc WHERE bc.book.id = :bookId AND bc.campus = :campus AND bc.status = :status " +
           "AND NOT EXISTS (SELECT 1 FROM BorrowDetail bd WHERE bd.bookCopy.id = bc.id) " +
           "ORDER BY bc.copyNumber DESC")
    List<BookCopy> findDeletableCopiesByBookAndCampus(
            @Param("bookId") Long bookId,
            @Param("campus") String campus,
            @Param("status") BookCopyStatus status
    );
}
