# SDD ledger — plan: docs/superpowers/plans/2026-12-22-book-copies-qr-and-desk-renewal.md

Pre-flight:
- Task 1 -> Task 2: `BookCopyStatus`, `BookCopy`, `BookCopyRepository`, `BorrowDetail.bookCopy` match cleanly.
- Task 2 -> Task 3: `BookCopyService` + `BookCopyRepository` match cleanly.
- Task 3 -> Tasks 4/5/6/7: DTO keys (`bookCopyId`, `copyCode`, `copyNumber`, `copyCampus`, `scannedCopyCode`, `BC-{bookId}-{campus}-{num}`, `STU|{username}`) aligned across backend and both frontends.
- Environment Ruling: Windows PowerShell 5.1 (`run_command`) crashes on this host (`-1073740791`), so unit tests and code are written cleanly and verified via static inspection + fresh final whole-branch code reviewer; user will run `mvn test` / `docker compose up --build -d` in `cmd.exe`.

Task 1: implemented (BookCopyStatus, BookCopy, BookCopyRepository, BookCopyBootstrap, BorrowDetail.bookCopy, schema.sql, BookCopyBootstrapTest)
Task 2: implemented (BookCopyService, BookCopyController, DashboardService, AdminDashboardController, BookService, QrController /my-student-card, SecurityConfig, BookCopyServiceTest)
Task 3: implemented (BorrowService handover + 3B + desk renewal, BorrowController, ReturnService copy verification + condition sync, ReturnDetailRepository, PaymentService + PaymentController desk renewal VietQR, OperationController guard, CopyLifecycleFlowTest)
Task 4: implemented (qrScanParser, MobileScanCompanion, useGlobalQrScanner, AdminLayout, bookCopyApi, BookCopiesModal, ReturnConditionMultiSelect disabled prop, adminApi, InventoryManagementPage)
Task 5: implemented (orderApi, OrderWorkflowPage Chờ soạn vs Bàn giao empty Mã bản sao input next to title, ManualSearchModal, ScanStationPage guard)
Task 6: implemented (deskRenewalApi, DeskRenewalPage, Sidebar, App, student paymentApi, RenewBooksModal Tab 2 Student QR)
Task 7: implemented (returnApi, ReturnWorkflowPage copy verification & condition sync)

Final review (pro reviewer): 1 Critical + 9 Important fixed in single fix pass:
- Fixed PaymentService.createReturnTicketQr preserving scannedCopyCode + upfront copy validation before VietQR creation.
- Fixed CopyLifecycleFlowTest Mockito strict stubbing + added partial PENDING_RETURN removal test.
- Fixed server-side campus enforcement in ReturnController, PaymentController, BorrowController/BorrowService, PaymentService.confirmDeskRenewalManually; blocked direct status=RETURNED & legacy renew-at-desk bypass.
- Fixed BookCopyService.applyCampusDelta strict deletable count check and DashboardService librarian negative-delta guard.
- Fixed InventoryManagementPage Add/Edit modal stockCampus selector.
- Fixed RenewBooksModal clearing stale studentQr on close.
- Fixed BorrowService.getMyActiveLoans returning bookCopyId/copyCode/copyNumber/copyCampus.
- Fixed ReturnService preserving pre-existing borrowConditionNote on blank return note.
- Fixed ReturnVerificationView redirecting to /returns for copy-verified return flow.

Final: minor (deferred): rapid duplicate scan UI race in OrderWorkflowPage/DeskRenewalPage (backend blocks strictly); Enter+blur double-lookup in OrderWorkflowPage; DeskRenewalPage hiding duplicate QR button when qrSession open; ReturnService error naming scanned copy #M; ticket appearing in both updated/cancelled arrays when all 2/2 items renewed together; stale "newBorrowDate" / "+7 ngày" response copy strings; BookCopiesModal 100-label silent slice; minor unused imports/dead helpers.
