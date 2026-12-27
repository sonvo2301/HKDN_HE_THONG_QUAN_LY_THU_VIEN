package com.library.config;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Tự động sinh sẵn bản sao vật lý (dbo.book_copies) cho toàn bộ đầu sách hiện có trong CSDL
 * (10.355+ đầu sách) theo định dạng mã chuẩn {documentCode}-BC{001} (VD: UTH-CNTT-006-BC001),
 * đồng thời tự động nâng cấp các mã định dạng cũ (BC-...) sang định dạng mới.
 */
@Component
@Order(20)
@RequiredArgsConstructor
@Slf4j
public class BookCopyBootstrap implements ApplicationRunner {

    private final JdbcTemplate jdbcTemplate;

    /**
     * Tính số bản sao cần sinh cho từng cơ sở [CS1, CS2, CS3] cho 1 đầu sách.
     * - Mỗi cơ sở tối thiểu = csX_quantity + số cuốn đang mượn/chờ lấy tại cơ sở đó.
     * - Nếu tổng vẫn nhỏ hơn total_quantity thì cộng phần chênh lệch còn lại vào CS1.
     */
    public static int[] computeCampusCopyTargets(
            int totalQty,
            int cs1Qty,
            int cs2Qty,
            int cs3Qty,
            int activeCs1,
            int activeCs2,
            int activeCs3
    ) {
        int c1 = Math.max(0, cs1Qty) + Math.max(0, activeCs1);
        int c2 = Math.max(0, cs2Qty) + Math.max(0, activeCs2);
        int c3 = Math.max(0, cs3Qty) + Math.max(0, activeCs3);
        int sum = c1 + c2 + c3;
        int safeTotal = Math.max(0, totalQty);
        if (safeTotal > sum) {
            c1 += (safeTotal - sum);
        }
        return new int[]{c1, c2, c3};
    }

    @Override
    public void run(ApplicationArguments args) {
        migrateLegacyCopyCodes();
        generateMissingBookCopies();
        reconcileLegacyActiveBorrows();
        reconcileExcessBookCopies();
    }

    /**
     * Nâng cấp các bản sao đang dùng mã cũ dạng BC-{bookId}-{campus}-{001}
     * sang định dạng mới {documentCode}-BC{001} (VD: UTH-CNTT-006-BC001) mà không mất trạng thái/lịch sử mượn.
     */
    private void migrateLegacyCopyCodes() {
        long startMs = System.currentTimeMillis();
        try {
            Integer legacyCount = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM dbo.book_copies WHERE copy_code LIKE 'BC-%'",
                    Integer.class
            );
            if (legacyCount == null || legacyCount == 0) {
                return;
            }

            String migrateSql = """
                    WITH CleanBooks AS (
                        SELECT
                            b.id AS book_id,
                            UPPER(REPLACE(LTRIM(RTRIM(COALESCE(b.document_code, ''))), ' ', '')) AS clean_doc
                        FROM dbo.books b
                    ),
                    BookPrefix AS (
                        SELECT
                            cb.book_id,
                            LEFT(
                                CASE
                                    WHEN cb.clean_doc = '' THEN 'UTH-' + CAST(cb.book_id AS VARCHAR(20))
                                    WHEN COUNT(*) OVER (PARTITION BY cb.clean_doc) > 1
                                        THEN cb.clean_doc + '-B' + CAST(cb.book_id AS VARCHAR(20))
                                    ELSE cb.clean_doc
                                END,
                                45
                            ) AS prefix
                        FROM CleanBooks cb
                    )
                    UPDATE bc
                    SET
                        bc.copy_code = bp.prefix + '-BC' +
                            CASE
                                WHEN bc.copy_number >= 1000 THEN CAST(bc.copy_number AS VARCHAR(20))
                                ELSE RIGHT('000' + CAST(bc.copy_number AS VARCHAR(20)), 3)
                            END,
                        bc.updated_at = GETDATE()
                    FROM dbo.book_copies bc
                    INNER JOIN BookPrefix bp ON bp.book_id = bc.book_id
                    WHERE bc.copy_code LIKE 'BC-%';
                    """;

            int updated = jdbcTemplate.update(migrateSql);
            long elapsed = System.currentTimeMillis() - startMs;
            log.info("BookCopyBootstrap: Đã chuyển đổi {} mã bản sao cũ (BC-...) sang định dạng {{documentCode}}-BC001 trong {} ms.",
                    updated, elapsed);
        } catch (Exception ex) {
            log.error("BookCopyBootstrap: Không thể nâng cấp mã bản sao cũ: {}", ex.getMessage(), ex);
        }
    }

    private void generateMissingBookCopies() {
        long startMs = System.currentTimeMillis();
        try {
            Integer missingBooks = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM dbo.books b " +
                    "WHERE NOT EXISTS (SELECT 1 FROM dbo.book_copies bc WHERE bc.book_id = b.id) " +
                    "AND (COALESCE(b.total_quantity, 0) > 0 " +
                    "  OR COALESCE(b.cs1_quantity, 0) > 0 " +
                    "  OR COALESCE(b.cs2_quantity, 0) > 0 " +
                    "  OR COALESCE(b.cs3_quantity, 0) > 0)",
                    Integer.class
            );
            if (missingBooks == null || missingBooks == 0) {
                log.info("BookCopyBootstrap: Toàn bộ đầu sách đã có bản sao vật lý, bỏ qua sinh dữ liệu.");
                return;
            }

            String sql = """
                    WITH E1(N) AS (
                        SELECT 1 UNION ALL SELECT 1 UNION ALL SELECT 1 UNION ALL SELECT 1 UNION ALL SELECT 1
                        UNION ALL SELECT 1 UNION ALL SELECT 1 UNION ALL SELECT 1 UNION ALL SELECT 1 UNION ALL SELECT 1
                    ),
                    E2(N) AS (SELECT 1 FROM E1 a CROSS JOIN E1 b),
                    E4(N) AS (SELECT 1 FROM E2 a CROSS JOIN E2 b),
                    Numbers(n) AS (
                        SELECT ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) FROM E4
                    ),
                    CleanBooks AS (
                        SELECT
                            b.id AS book_id,
                            UPPER(REPLACE(LTRIM(RTRIM(COALESCE(b.document_code, ''))), ' ', '')) AS clean_doc
                        FROM dbo.books b
                    ),
                    BookPrefix AS (
                        SELECT
                            cb.book_id,
                            LEFT(
                                CASE
                                    WHEN cb.clean_doc = '' THEN 'UTH-' + CAST(cb.book_id AS VARCHAR(20))
                                    WHEN COUNT(*) OVER (PARTITION BY cb.clean_doc) > 1
                                        THEN cb.clean_doc + '-B' + CAST(cb.book_id AS VARCHAR(20))
                                    ELSE cb.clean_doc
                                END,
                                45
                            ) AS prefix
                        FROM CleanBooks cb
                    ),
                    ActiveLoans AS (
                        SELECT
                            bd.book_id,
                            SUM(CASE WHEN UPPER(COALESCE(bo.pickup_campus, 'CS1')) = 'CS1' THEN 1 ELSE 0 END) AS active_cs1,
                            SUM(CASE WHEN UPPER(COALESCE(bo.pickup_campus, 'CS1')) = 'CS2' THEN 1 ELSE 0 END) AS active_cs2,
                            SUM(CASE WHEN UPPER(COALESCE(bo.pickup_campus, 'CS1')) = 'CS3' THEN 1 ELSE 0 END) AS active_cs3
                        FROM dbo.borrow_details bd
                        INNER JOIN dbo.borrow_orders bo ON bo.id = bd.borrow_order_id
                        WHERE bd.status IN ('BORROWING', 'OVERDUE')
                          AND bo.status IN ('NEW', 'PROCESSING', 'READY_FOR_PICKUP', 'BORROWED')
                        GROUP BY bd.book_id
                    ),
                    BookTargets AS (
                        SELECT
                            b.id AS book_id,
                            bp.prefix,
                            (CASE WHEN COALESCE(b.cs1_quantity, 0) > 0 THEN b.cs1_quantity ELSE 0 END)
                              + COALESCE(al.active_cs1, 0)
                              + CASE
                                  WHEN COALESCE(b.total_quantity, 0) > (
                                      (CASE WHEN COALESCE(b.cs1_quantity, 0) > 0 THEN b.cs1_quantity ELSE 0 END)
                                      + (CASE WHEN COALESCE(b.cs2_quantity, 0) > 0 THEN b.cs2_quantity ELSE 0 END)
                                      + (CASE WHEN COALESCE(b.cs3_quantity, 0) > 0 THEN b.cs3_quantity ELSE 0 END)
                                      + COALESCE(al.active_cs1, 0) + COALESCE(al.active_cs2, 0) + COALESCE(al.active_cs3, 0)
                                  )
                                  THEN COALESCE(b.total_quantity, 0) - (
                                      (CASE WHEN COALESCE(b.cs1_quantity, 0) > 0 THEN b.cs1_quantity ELSE 0 END)
                                      + (CASE WHEN COALESCE(b.cs2_quantity, 0) > 0 THEN b.cs2_quantity ELSE 0 END)
                                      + (CASE WHEN COALESCE(b.cs3_quantity, 0) > 0 THEN b.cs3_quantity ELSE 0 END)
                                      + COALESCE(al.active_cs1, 0) + COALESCE(al.active_cs2, 0) + COALESCE(al.active_cs3, 0)
                                  )
                                  ELSE 0
                                END AS t_cs1,
                            (CASE WHEN COALESCE(b.cs2_quantity, 0) > 0 THEN b.cs2_quantity ELSE 0 END)
                              + COALESCE(al.active_cs2, 0) AS t_cs2,
                            (CASE WHEN COALESCE(b.cs3_quantity, 0) > 0 THEN b.cs3_quantity ELSE 0 END)
                              + COALESCE(al.active_cs3, 0) AS t_cs3
                        FROM dbo.books b
                        INNER JOIN BookPrefix bp ON bp.book_id = b.id
                        LEFT JOIN ActiveLoans al ON al.book_id = b.id
                        WHERE NOT EXISTS (SELECT 1 FROM dbo.book_copies bc WHERE bc.book_id = b.id)
                    ),
                    Expanded AS (
                        SELECT
                            bt.book_id,
                            bt.prefix,
                            nums.n AS copy_number,
                            CASE
                                WHEN nums.n <= bt.t_cs1 THEN 'CS1'
                                WHEN nums.n <= bt.t_cs1 + bt.t_cs2 THEN 'CS2'
                                ELSE 'CS3'
                            END AS campus
                        FROM BookTargets bt
                        INNER JOIN Numbers nums ON nums.n <= (bt.t_cs1 + bt.t_cs2 + bt.t_cs3)
                        WHERE (bt.t_cs1 + bt.t_cs2 + bt.t_cs3) > 0
                    )
                    INSERT INTO dbo.book_copies (
                        book_id,
                        copy_code,
                        copy_number,
                        campus,
                        status,
                        current_condition,
                        current_conditions,
                        condition_note,
                        created_at,
                        updated_at
                    )
                    SELECT
                        e.book_id,
                        e.prefix + '-BC' +
                            CASE
                                WHEN e.copy_number >= 1000 THEN CAST(e.copy_number AS VARCHAR(20))
                                ELSE RIGHT('000' + CAST(e.copy_number AS VARCHAR(20)), 3)
                            END,
                        e.copy_number,
                        e.campus,
                        'AVAILABLE',
                        'NORMAL',
                        'NORMAL',
                        NULL,
                        GETDATE(),
                        GETDATE()
                    FROM Expanded e;
                    """;

            int inserted = jdbcTemplate.update(sql);
            long elapsed = System.currentTimeMillis() - startMs;
            log.info("BookCopyBootstrap: Đã sinh {} bản sao vật lý cho {} đầu sách trong {} ms.",
                    inserted, missingBooks, elapsed);
        } catch (Exception ex) {
            log.error("BookCopyBootstrap: Không thể tự động sinh bản sao vật lý: {}", ex.getMessage(), ex);
        }
    }

    /**
     * Đối soát và đồng bộ các đơn đang mượn cũ (borrow_orders.status = 'BORROWED')
     * chưa gắn book_copy_id hoặc bản sao vẫn còn trạng thái AVAILABLE.
     * Chạy idempotent mỗi lần khởi động Backend.
     */
    private void reconcileLegacyActiveBorrows() {
        long startMs = System.currentTimeMillis();
        try {
            // Pass 1: Ghép 1-1 theo (book_id, campus) với các bản sao AVAILABLE chưa bị gắn vào đơn BORROWED nào khác
            String bindByCampusSql = """
                    WITH UnboundDetails AS (
                        SELECT
                            bd.id AS detail_id,
                            bd.book_id,
                            UPPER(COALESCE(NULLIF(LTRIM(RTRIM(bo.pickup_campus)), ''), 'CS1')) AS campus,
                            ROW_NUMBER() OVER (
                                PARTITION BY bd.book_id, UPPER(COALESCE(NULLIF(LTRIM(RTRIM(bo.pickup_campus)), ''), 'CS1'))
                                ORDER BY bd.id ASC
                            ) AS rn
                        FROM dbo.borrow_details bd
                        INNER JOIN dbo.borrow_orders bo ON bo.id = bd.borrow_order_id
                        WHERE bd.book_copy_id IS NULL
                          AND bd.status IN ('BORROWING', 'OVERDUE')
                          AND bo.status = 'BORROWED'
                    ),
                    FreeCopies AS (
                        SELECT
                            bc.id AS copy_id,
                            bc.book_id,
                            UPPER(COALESCE(NULLIF(LTRIM(RTRIM(bc.campus)), ''), 'CS1')) AS campus,
                            ROW_NUMBER() OVER (
                                PARTITION BY bc.book_id, UPPER(COALESCE(NULLIF(LTRIM(RTRIM(bc.campus)), ''), 'CS1'))
                                ORDER BY bc.copy_number ASC, bc.id ASC
                            ) AS rn
                        FROM dbo.book_copies bc
                        WHERE bc.status = 'AVAILABLE'
                          AND NOT EXISTS (
                              SELECT 1
                              FROM dbo.borrow_details bd2
                              INNER JOIN dbo.borrow_orders bo2 ON bo2.id = bd2.borrow_order_id
                              WHERE bd2.book_copy_id = bc.id
                                AND bd2.status IN ('BORROWING', 'OVERDUE')
                                AND bo2.status = 'BORROWED'
                          )
                    )
                    UPDATE bd
                    SET bd.book_copy_id = fc.copy_id,
                        bd.updated_at = GETDATE()
                    FROM dbo.borrow_details bd
                    INNER JOIN UnboundDetails ud ON ud.detail_id = bd.id
                    INNER JOIN FreeCopies fc
                        ON fc.book_id = ud.book_id
                       AND fc.campus = ud.campus
                       AND fc.rn = ud.rn;
                    """;
            int boundByCampus = jdbcTemplate.update(bindByCampusSql);

            // Pass 2: Dự phòng ghép 1-1 theo book_id cho các đơn BORROWED cũ lệch cơ sở (nếu còn sót)
            String bindFallbackSql = """
                    WITH UnboundDetails AS (
                        SELECT
                            bd.id AS detail_id,
                            bd.book_id,
                            ROW_NUMBER() OVER (
                                PARTITION BY bd.book_id
                                ORDER BY bd.id ASC
                            ) AS rn
                        FROM dbo.borrow_details bd
                        INNER JOIN dbo.borrow_orders bo ON bo.id = bd.borrow_order_id
                        WHERE bd.book_copy_id IS NULL
                          AND bd.status IN ('BORROWING', 'OVERDUE')
                          AND bo.status = 'BORROWED'
                    ),
                    FreeCopies AS (
                        SELECT
                            bc.id AS copy_id,
                            bc.book_id,
                            ROW_NUMBER() OVER (
                                PARTITION BY bc.book_id
                                ORDER BY bc.copy_number ASC, bc.id ASC
                            ) AS rn
                        FROM dbo.book_copies bc
                        WHERE bc.status = 'AVAILABLE'
                          AND NOT EXISTS (
                              SELECT 1
                              FROM dbo.borrow_details bd2
                              INNER JOIN dbo.borrow_orders bo2 ON bo2.id = bd2.borrow_order_id
                              WHERE bd2.book_copy_id = bc.id
                                AND bd2.status IN ('BORROWING', 'OVERDUE')
                                AND bo2.status = 'BORROWED'
                          )
                    )
                    UPDATE bd
                    SET bd.book_copy_id = fc.copy_id,
                        bd.updated_at = GETDATE()
                    FROM dbo.borrow_details bd
                    INNER JOIN UnboundDetails ud ON ud.detail_id = bd.id
                    INNER JOIN FreeCopies fc
                        ON fc.book_id = ud.book_id
                       AND fc.rn = ud.rn;
                    """;
            int boundFallback = jdbcTemplate.update(bindFallbackSql);

            // Pass 3: Chuyển trạng thái toàn bộ bản sao đang thuộc đơn BORROWED sang BORROWED
            String markBorrowedSql = """
                    UPDATE bc
                    SET bc.status = 'BORROWED',
                        bc.updated_at = GETDATE()
                    FROM dbo.book_copies bc
                    WHERE bc.status <> 'BORROWED'
                      AND EXISTS (
                          SELECT 1
                          FROM dbo.borrow_details bd
                          INNER JOIN dbo.borrow_orders bo ON bo.id = bd.borrow_order_id
                          WHERE bd.book_copy_id = bc.id
                            AND bd.status IN ('BORROWING', 'OVERDUE')
                            AND bo.status = 'BORROWED'
                      );
                    """;
            int markedBorrowed = jdbcTemplate.update(markBorrowedSql);

            long elapsed = System.currentTimeMillis() - startMs;
            if (boundByCampus > 0 || boundFallback > 0 || markedBorrowed > 0) {
                log.info("BookCopyBootstrap: Đã đối soát đơn mượn cũ (gắn theo cơ sở: {}, dự phòng: {}, cập nhật BORROWED: {}) trong {} ms.",
                        boundByCampus, boundFallback, markedBorrowed, elapsed);
            }
        } catch (Exception ex) {
            log.error("BookCopyBootstrap: Không thể đối soát bản sao cho đơn mượn cũ: {}", ex.getMessage(), ex);
        }
    }

    /**
     * Dọn dẹp các bản sao thừa khi tổng số bản sao không mất (status <> 'LOST') lớn hơn books.total_quantity
     * (xảy ra nếu trước đó bản sao được sinh dư khi cộng trùng active_csX hoặc khi sửa giảm kho).
     * Chỉ xóa bản sao status = 'AVAILABLE' chưa từng gắn vào borrow_details; ưu tiên xóa ở cơ sở không có tồn kho/giữ chỗ trước,
     * rồi tới copy_number lớn nhất. Chạy idempotent mỗi lần khởi động Backend.
     */
    private void reconcileExcessBookCopies() {
        long startMs = System.currentTimeMillis();
        try {
            String deleteExcessSql = """
                    WITH ExcessBooks AS (
                        SELECT
                            b.id AS book_id,
                            COALESCE(b.total_quantity, 0) AS total_qty,
                            COALESCE(b.cs1_quantity, 0) AS cs1_qty,
                            COALESCE(b.cs2_quantity, 0) AS cs2_qty,
                            COALESCE(b.cs3_quantity, 0) AS cs3_qty,
                            COUNT(bc.id) - COALESCE(b.total_quantity, 0) AS excess_count
                        FROM dbo.books b
                        INNER JOIN dbo.book_copies bc
                            ON bc.book_id = b.id
                           AND bc.status <> 'LOST'
                        GROUP BY
                            b.id,
                            b.total_quantity,
                            b.cs1_quantity,
                            b.cs2_quantity,
                            b.cs3_quantity
                        HAVING COUNT(bc.id) > COALESCE(b.total_quantity, 0)
                    ),
                    PendingByCampus AS (
                        SELECT
                            bd.book_id,
                            UPPER(COALESCE(NULLIF(LTRIM(RTRIM(bo.pickup_campus)), ''), 'CS1')) AS campus,
                            COUNT(*) AS pending_cnt
                        FROM dbo.borrow_details bd
                        INNER JOIN dbo.borrow_orders bo ON bo.id = bd.borrow_order_id
                        WHERE bd.book_copy_id IS NULL
                          AND bd.status IN ('BORROWING', 'OVERDUE')
                          AND bo.status IN ('NEW', 'PROCESSING', 'READY_FOR_PICKUP')
                        GROUP BY
                            bd.book_id,
                            UPPER(COALESCE(NULLIF(LTRIM(RTRIM(bo.pickup_campus)), ''), 'CS1'))
                    ),
                    DeletableCopies AS (
                        SELECT
                            bc.id AS copy_id,
                            bc.book_id,
                            eb.excess_count,
                            ROW_NUMBER() OVER (
                                PARTITION BY bc.book_id
                                ORDER BY
                                    CASE
                                        WHEN (
                                            CASE UPPER(COALESCE(NULLIF(LTRIM(RTRIM(bc.campus)), ''), 'CS1'))
                                                WHEN 'CS1' THEN eb.cs1_qty
                                                WHEN 'CS2' THEN eb.cs2_qty
                                                WHEN 'CS3' THEN eb.cs3_qty
                                                ELSE 0
                                            END + COALESCE(pbc.pending_cnt, 0)
                                        ) = 0 THEN 0
                                        ELSE 1
                                    END ASC,
                                    bc.copy_number DESC,
                                    bc.id DESC
                            ) AS rn
                        FROM dbo.book_copies bc
                        INNER JOIN ExcessBooks eb ON eb.book_id = bc.book_id
                        LEFT JOIN PendingByCampus pbc
                            ON pbc.book_id = bc.book_id
                           AND pbc.campus = UPPER(COALESCE(NULLIF(LTRIM(RTRIM(bc.campus)), ''), 'CS1'))
                        WHERE bc.status = 'AVAILABLE'
                          AND NOT EXISTS (
                              SELECT 1
                              FROM dbo.borrow_details bd
                              WHERE bd.book_copy_id = bc.id
                          )
                    )
                    DELETE bc
                    FROM dbo.book_copies bc
                    INNER JOIN DeletableCopies dc ON dc.copy_id = bc.id
                    WHERE dc.rn <= dc.excess_count;
                    """;

            int deleted = jdbcTemplate.update(deleteExcessSql);
            long elapsed = System.currentTimeMillis() - startMs;
            if (deleted > 0) {
                log.info("BookCopyBootstrap: Đã dọn {} bản sao thừa (status=AVAILABLE, chưa có lịch sử mượn) cho khớp books.total_quantity trong {} ms.",
                        deleted, elapsed);
            }
        } catch (Exception ex) {
            log.error("BookCopyBootstrap: Không thể dọn dẹp bản sao thừa: {}", ex.getMessage(), ex);
        }
    }
}
