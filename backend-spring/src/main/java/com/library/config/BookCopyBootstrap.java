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
 * (bao gồm 10.355+ đầu sách) bằng 1 truy vấn T-SQL tập hợp (set-based), idempotent, chạy trong vài giây.
 *
 * Phân bổ đúng theo tồn kho từng cơ sở (cs1_quantity, cs2_quantity, cs3_quantity) CỘNG thêm số cuốn
 * đang mượn/chờ lấy của đơn cũ tại từng cơ sở để không bao giờ bị thiếu bản sao tại CS2/CS3 khi đơn cũ trả lại.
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
                        LEFT JOIN ActiveLoans al ON al.book_id = b.id
                        WHERE NOT EXISTS (SELECT 1 FROM dbo.book_copies bc WHERE bc.book_id = b.id)
                    ),
                    Expanded AS (
                        SELECT
                            bt.book_id,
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
                        'BC-' + CAST(e.book_id AS VARCHAR(20)) + '-' + e.campus + '-' +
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
}
