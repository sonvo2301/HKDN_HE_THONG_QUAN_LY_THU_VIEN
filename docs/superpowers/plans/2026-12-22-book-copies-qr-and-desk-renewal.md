# Book Copies QR Lifecycle, Handover Split, and Desk Renewal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every physical copy of all 10,355 library titles a unique scannable QR code with persisted physical condition, split Order Preparation from copy-scanned Handover, move Direct Desk Renewal to a dedicated student-scan + book-copy-scan page with automatic return-ticket removal, enforce copy verification + condition sync on Return, and standardize renewal due dates on Option 3B (`oldDueDate + 45d` when not overdue, preserving original borrow date).

**Architecture:** Introduce a `dbo.book_copies` table (`BookCopy` entity) populated for all 10,355 titles via an idempotent set-based T-SQL `ApplicationRunner` (`BookCopyBootstrap`) that accounts for active legacy loans per campus, and add a nullable `book_copy_id` foreign key on `borrow_details`. Extend the global QR scanner pipeline (`qrScanParser.js`, `MobileScanCompanion.jsx`, `useGlobalQrScanner.js`, `AdminLayout.jsx`) to recognize `BC-{bookId}-{campus}-{num}` book copies (dispatched contextually on `/topic/book-copy-scan` without navigating away) and `STU|{username}` student cards (routing to `/desk-renewal`). Wire copy validation and condition persistence through `BookCopyService`, `DashboardService`, `BookService`, `BorrowService`, `ReturnService`, and `PaymentService`, paired with focused React UI updates across `frontend-admin` and `frontend-student`.

**Tech Stack:** Spring Boot 3 (Java 17, Spring Data JPA/Hibernate, `JdbcTemplate`, ZXing QR), Microsoft SQL Server 2022, React + Vite (`frontend-admin`, `frontend-student`), SePay VietQR webhook integration.

**Spec:** [2026-12-22-book-copies-qr-and-desk-renewal-design.md](file:///d:/HKDN/do_an_nhom/HKDN_HE_THONG_QUAN_LY_THU_VIEN/docs/superpowers/specs/2026-12-22-book-copies-qr-and-desk-renewal-design.md)

## Global Constraints

- **Copy code format:** `BC-{bookId}-{campus}-{copyNumber3Digits}` (e.g., `BC-105-CS1-001`; keep full digits when `copy_number >= 1000`), `UNIQUE` across `dbo.book_copies`.
- **Copy statuses:** Strictly `AVAILABLE`, `BORROWED`, `LOST` (`BookCopyStatus` enum — no `DAMAGED` status; physical defects live in `current_condition`, `current_conditions`, `condition_note`).
- **Bootstrap performance:** Must populate all 10,355 existing titles using set-based T-SQL (`WITH E1..E4` numbers CTE) in `BookCopyBootstrap` — never a per-row Hibernate loop.
- **Backward compatibility:** Existing `borrow_details` rows with `book_copy_id IS NULL` must never fail return or desk renewal flows.
- **Campus isolation:** `LIBRARIAN` accounts (`CS1`, `CS2`, `CS3`) may only view, edit copies for, hand over, renew, or return items belonging to their own campus; `ADMIN` operates across all campuses.
- **Renewal rule (Option 3B):** Both Online Renewal and Desk Renewal keep `created_at` (original borrow date) unchanged and set `dueDate = oldDueDate.isBefore(today) ? today.plusDays(45) : oldDueDate.plusDays(45)`, max 2 renewals.
- **Online Renewal unchanged:** Keep 10,000 VND/book via MB Bank VietQR + SePay intact (only align 3B due-date/createdAt logic).
- **Handover UI rule:** `Chờ soạn` (`NEW`/`PENDING`/`PROCESSING`) hides condition/note/handover button. `Bàn giao` (`READY_FOR_PICKUP`) places an empty `Mã bản sao` text input directly next to `Tên đầu sách` (no scan/select dropdown button); both QR scan and manual typing look up the copy and populate its saved condition (empty/blurred before valid copy lookup).
- **Desk Renewal UI rule:** No physical condition inspection at renewal — only overdue status (`Hợp lệ` / `Trễ hạn`) & overdue fee. Scanning a valid copy appends it to the pending renewal list; each row has a `Xóa` button; if in a `PENDING_RETURN` ticket, display warning and auto-remove from ticket on confirm (cancel ticket if emptied).
- **Scanner non-navigation:** Scanning `BC-...` while Handover, Return, or Desk Renewal is open must NOT navigate away from the current page.
- **Security:** Never modify or commit `.env`.

## Review Focus

- **Legacy CS2/CS3 loan return deadlock:** A title with `total_quantity = 3` and 1 active legacy `CS2` loan (`cs2_quantity = 0`) must still bootstrap a `CS2` copy so returning that legacy loan never leaves `CS2` with 0 copies for future handovers. *(Covered in Task 1)*
- **Duplicate copy scan in same handover order:** Scanning the same `AVAILABLE` copy code twice (or typing it into two rows of the same title/order) must be rejected both in UI and in `BorrowService.updateOrderStatus`. *(Covered in Task 3 & Task 5)*
- **Wrong copy on Desk Renewal or Return:** Student borrowed Copy `#3` (`BC-42-CS1-003`) and brings Copy `#2` (`BC-42-CS1-002`) of the same title — must be rejected with an explicit message naming both `#3` and `#2` on both frontend and backend. *(Covered in Task 3, Task 6 & Task 7)*
- **Manual typing vs QR scan parity at Handover:** Typing `bc-42-cs1-002` (lowercase/whitespace) manually into the `Mã bản sao` input and pressing Enter or blurring must trigger the exact same validation and saved-condition load as scanning via phone/Bluetooth QR; clearing the input must reset the row's condition back to empty. *(Covered in Task 5)*
- **Partial vs full removal from `PENDING_RETURN` ticket during Desk Renewal:** Renewing 1 of 2 books in a `PENDING_RETURN` ticket removes only that 1 `ReturnDetail` (ticket stays `PENDING_RETURN` with the remaining book); renewing the last book in a `PENDING_RETURN` ticket cancels the `ReturnTicket`. *(Covered in Task 3)*

---

### Task 1: Database Schema, `BookCopy` Entity, `BorrowDetail` Link, and 10,355-Title SQL Bootstrap

**Files:**
- Create: `backend-spring/src/main/java/com/library/enums/BookCopyStatus.java`
- Create: `backend-spring/src/main/java/com/library/entity/BookCopy.java`
- Create: `backend-spring/src/main/java/com/library/repository/BookCopyRepository.java`
- Create: `backend-spring/src/main/java/com/library/config/BookCopyBootstrap.java`
- Modify: `backend-spring/src/main/java/com/library/entity/BorrowDetail.java`
- Modify: `database/schema.sql`
- Test: `backend-spring/src/test/java/com/library/config/BookCopyBootstrapTest.java`

**Interfaces:**
- Consumes: `Book`, `BorrowDetail`, `BookCondition`, `CampusCode`, `JdbcTemplate`.
- Produces:
  - `BookCopyStatus` (`AVAILABLE`, `BORROWED`, `LOST`).
  - `BookCopy` entity mapped to `dbo.book_copies` with `id`, `book`, `copyCode`, `copyNumber`, `campus`, `status`, `currentCondition`, `currentConditions`, `conditionNote`, `createdAt`, `updatedAt`, plus `@Transient getCurrentConditionList()` and static `formatCopyCode(Long bookId, String campus, int copyNumber)`.
  - `BookCopyRepository`: `findByCopyCodeIgnoreCase(String copyCode)`, `findByCopyCodeForUpdate(String copyCode)`, `findByIdForUpdate(Long id)`, `findByBookIdOrderByCopyNumberAsc(Long bookId)`, `findByBookIdAndCampusOrderByCopyNumberAsc(Long bookId, String campus)`, `findByBookIdAndCampusAndStatusOrderByCopyNumberAsc(Long bookId, String campus, BookCopyStatus status)`, `findMaxCopyNumberByBookId(Long bookId)`, `countByBookIdAndStatus(Long bookId, BookCopyStatus status)`, `countByBookIdAndCampusAndStatus(Long bookId, String campus, BookCopyStatus status)`, `findAllByIdInOrderByBookIdAscCopyNumberAsc(List<Long> ids)`.
  - `BorrowDetail`: nullable `@ManyToOne(fetch = FetchType.LAZY) @JoinColumn(name = "book_copy_id") BookCopy bookCopy` plus transient/serialized helpers `getBookCopyId()`, `getCopyCode()`, `getCopyNumber()`, `getCopyCampus()`.

- [ ] **Step 1: Write unit test for copy-code formatting and bootstrap SQL allocation rules**
  Create `BookCopyBootstrapTest.java` asserting:
  - `BookCopy.formatCopyCode(42L, "CS1", 2)` equals `"BC-42-CS1-002"`.
  - `BookCopy.formatCopyCode(42L, "CS2", 1005)` equals `"BC-42-CS2-1005"`.
  - Campus target calculation helper `BookCopyBootstrap.computeCampusCopyTargets(totalQty, cs1Qty, cs2Qty, cs3Qty, activeCs1, activeCs2, activeCs3)`:
    - Given `total=3, cs1=1, cs2=0, cs3=1, activeCs1=0, activeCs2=1, activeCs3=0` (legacy `CS2` loan active) → returns `[CS1=1, CS2=1, CS3=1]` (no CS2 zero-copy deadlock).
    - Given `total=5, cs1=1, cs2=1, cs3=1, activeCs1=0, activeCs2=0, activeCs3=0` → remainder `+2` goes to `CS1` (`[CS1=3, CS2=1, CS3=1]`).
    - Given `total=0, cs1=0, cs2=0, cs3=0, active=0` → returns `[0, 0, 0]`.

- [ ] **Step 2: Implement `BookCopyStatus.java` and `BookCopy.java`**
  - `BookCopyStatus` enum: `AVAILABLE`, `BORROWED`, `LOST`.
  - `BookCopy` entity with table `book_copies`, indexes `idx_book_copies_copy_code` (unique), `idx_book_copies_book_campus_status`, `idx_book_copies_book_number`, `@PrePersist`/`@PreUpdate`, `formatCopyCode(Long bookId, String campus, int copyNumber)`, and `@Transient List<BookCondition> getCurrentConditionList()`.

- [ ] **Step 3: Implement `BookCopyRepository.java` and update `BorrowDetail.java` + `database/schema.sql`**
  - Add `BookCopyRepository` with Pessimistic Write Lock queries (`@Lock(LockModeType.PESSIMISTIC_WRITE)`) for `findByIdForUpdate` and `findByCopyCodeForUpdate`, plus query methods listed in Interfaces.
  - Add `bookCopy` (`book_copy_id`) relation and JSON-safe `@JsonProperty` getters (`bookCopyId`, `copyCode`, `copyNumber`, `copyCampus`) on `BorrowDetail.java` (using `@JsonIgnore` on the lazy `BookCopy` association itself or `@JsonIgnoreProperties` so lazy proxies never blow up serialization).
  - Add `dbo.book_copies` DDL and `book_copy_id` column/FK/index to `database/schema.sql`.

- [ ] **Step 4: Implement `BookCopyBootstrap.java`**
  - `ApplicationRunner` (`@Order(20)`) using `JdbcTemplate`.
  - Executes a single set-based T-SQL `INSERT INTO dbo.book_copies (...)` using a 10,000-row numbers CTE (`E1..E4`), joining `dbo.books` with aggregated active unreturned `borrow_details` (`status IN ('BORROWING','OVERDUE')` on orders with `status IN ('NEW','PROCESSING','READY_FOR_PICKUP','BORROWED')`) grouped by `(book_id, pickup_campus)`, filtering `WHERE NOT EXISTS (SELECT 1 FROM dbo.book_copies bc WHERE bc.book_id = b.id)`.
  - Logs total copies inserted and elapsed milliseconds.

- [ ] **Step 5: Verify Task 1 compilation/tests**
  Run (in `cmd.exe` or Docker build): `mvn -f backend-spring/pom.xml test -Dtest=BookCopyBootstrapTest`
  Expected: `BUILD SUCCESS`, all tests in `BookCopyBootstrapTest` pass.

---

### Task 2: Backend `BookCopyService`, `BookCopyController`, Inventory Sync, and Student QR Endpoint

**Files:**
- Create: `backend-spring/src/main/java/com/library/service/BookCopyService.java`
- Create: `backend-spring/src/main/java/com/library/controller/BookCopyController.java`
- Modify: `backend-spring/src/main/java/com/library/service/DashboardService.java`
- Modify: `backend-spring/src/main/java/com/library/service/BookService.java`
- Modify: `backend-spring/src/main/java/com/library/controller/QrController.java`
- Modify: `backend-spring/src/main/java/com/library/config/SecurityConfig.java`
- Test: `backend-spring/src/test/java/com/library/service/BookCopyServiceTest.java`

**Interfaces:**
- Consumes: `BookCopyRepository`, `BookRepository`, `BorrowDetailRepository`, `QrService`, `CampusCode`.
- Produces:
  - `BookCopyService`:
    - `List<Map<String, Object>> getCopiesByBook(Long bookId, String campus, BookCopyStatus status, User currentUser)`
    - `Map<String, Object> lookupByCopyCode(String copyCode, User currentUser)`
    - `Map<String, Object> updateCopyCondition(Long copyId, BookCondition primary, List<BookCondition> conditions, String note, User currentUser)`
    - `List<Map<String, Object>> generateQrLabels(List<Long> copyIds, User currentUser)` (max 100 labels per call, returns `qrDataUri` via `QrService.generateQrBase64FromContent(copy.getCopyCode())`)
    - `void ensureCopiesForNewBook(Book book)`
    - `void syncCopiesForBookUpdate(Book book, int deltaCs1, int deltaCs2, int deltaCs3)` (creates new `AVAILABLE` copies with sequential `copyNumber` when delta > 0; deletes unreferenced `AVAILABLE` copies when delta < 0 and throws `BadRequestException` if reducing below `BORROWED` count)
  - `BookCopyController` (`/api/book-copies`):
    - `GET /api/book-copies/book/{bookId}`
    - `GET /api/book-copies/lookup/{copyCode}`
    - `PUT /api/book-copies/{copyId}/condition`
    - `POST /api/book-copies/qr-labels`
  - `QrController`:
    - `GET /api/qr/my-student-card` *(authenticated `STUDENT`, `LIBRARIAN`, `ADMIN`)* returning `{ studentCode, fullName, email, qrContent: "STU|" + username, dataUri }`.

- [ ] **Step 1: Write unit tests for `BookCopyService`**
  Create `BookCopyServiceTest.java` asserting:
  - `ensureCopiesForNewBook` generates exact counts for `CS1`, `CS2`, `CS3` with sequential `copyNumber` `1..N` and `AVAILABLE` status.
  - `syncCopiesForBookUpdate` with positive delta appends `copyNumber = max + 1..` and with negative delta deletes excess `AVAILABLE` copies or throws `BadRequestException` if fewer `AVAILABLE` copies exist than requested decrease.
  - `updateCopyCondition` rejects `LIBRARIAN` editing a copy in another campus, allows same campus and `ADMIN`.
  - `generateQrLabels` rejects > 100 IDs and returns `data:image/png;base64,...` for valid copy IDs.

- [ ] **Step 2: Implement `BookCopyService.java` and `BookCopyController.java`**
  - Implement all methods in Interfaces; for `BORROWED` copies in `getCopiesByBook`, enrich with active borrower `studentName`, `studentCode`, `orderCode`, `dueDate`.
  - Add `/api/book-copies/**` to `SecurityConfig.java` under `.hasAnyRole("LIBRARIAN", "ADMIN")`, and restrict `/api/qr/my-student-card` to `.authenticated()` (placed BEFORE `/api/qr/**` permitAll!).

- [ ] **Step 3: Wire copy synchronization into `DashboardService.java` and `BookService.java`**
  - In `DashboardService.InventoryBookRequest`: add optional `stockCampus` (or use `cs1Quantity`/`cs2Quantity`/`cs3Quantity` + `addStockCopies` + `stockCampus`).
  - In `DashboardService.createInventoryBook` and `BookService.createBook`: after saving `Book`, call `bookCopyService.ensureCopiesForNewBook(saved)`.
  - In `DashboardService.updateInventoryBook` and `BookService.updateBook`: compute campus quantity deltas (if `addStockCopies > 0` with `stockCampus` specified, increment that campus; if `stockCampus` omitted, split evenly across `CS1/CS2/CS3` or apply to current librarian's campus) and call `bookCopyService.syncCopiesForBookUpdate(saved, deltaCs1, deltaCs2, deltaCs3)`.
  - Update `AdminDashboardController` (`POST/PUT /api/admin/inventory`) to pass `@AuthenticationPrincipal User currentUser` so librarian stock-in defaults to their own campus when `stockCampus` is omitted.

- [ ] **Step 4: Add `GET /api/qr/my-student-card` to `QrController.java`**
  - Uses `@AuthenticationPrincipal User currentUser`, builds `content = "STU|" + currentUser.getUsername()`, encodes with `qrService.generateQrBase64FromContent(content)`, returns `ApiResponse.success(...)` with `studentCode`, `fullName`, `qrContent`, `dataUri`.

- [ ] **Step 5: Verify Task 2 compilation/tests**
  Run: `mvn -f backend-spring/pom.xml test -Dtest=BookCopyServiceTest`
  Expected: `BUILD SUCCESS`, all tests pass.

---

### Task 3: Backend Handover Copy Binding, Renewal 3B & Desk Renewal APIs, Return Copy Verification & Condition Sync

**Files:**
- Modify: `backend-spring/src/main/java/com/library/service/BorrowService.java`
- Modify: `backend-spring/src/main/java/com/library/controller/BorrowController.java`
- Modify: `backend-spring/src/main/java/com/library/service/ReturnService.java`
- Modify: `backend-spring/src/main/java/com/library/service/PaymentService.java`
- Modify: `backend-spring/src/main/java/com/library/controller/PaymentController.java`
- Modify: `backend-spring/src/main/java/com/library/repository/ReturnDetailRepository.java`
- Modify: `backend-spring/src/main/java/com/library/controller/OperationController.java`
- Test: `backend-spring/src/test/java/com/library/service/CopyLifecycleFlowTest.java`

**Interfaces:**
- Consumes: `BookCopyRepository`, `BookCopyService`, `BorrowDetailRepository`, `ReturnDetailRepository`, `ReturnTicketRepository`, `FineRepository`.
- Produces:
  - `BorrowService.BorrowConditionItem`: add `Long bookCopyId` and `String copyCode`.
  - `BorrowService.updateOrderStatus(orderId, status, items)`:
    - Rejects direct jump to `BORROWED` unless order is `READY_FOR_PICKUP` (or validates copy binding strictly on `BORROWED`).
    - On transition to `BORROWED`: requires every `BorrowDetail` in the order to resolve a unique `BookCopy` matching `(detail.book.id, order.pickupCampus, status == AVAILABLE)`. Binds `detail.setBookCopy(copy)`, saves confirmed `borrowCondition/s/Note`, sets `copy.status = BORROWED`, AND overwrites `copy.currentCondition/s/conditionNote` with confirmed handover condition.
    - On `CANCELLED`: if any detail already held a `bookCopy`, releases `copy.status = AVAILABLE`.
  - **Renewal 3B** across `BorrowService.renewBorrowedBook`, `BorrowService.completeOnlineRenewalBatch`, and new `BorrowService.confirmDeskRenewal`:
    - Does NOT overwrite `detail.createdAt` (keeps original borrow date).
    - Computes `newDueDate = oldDueDate.isBefore(today) ? today.plusDays(45) : oldDueDate.plusDays(45)`.
  - **Desk Renewal endpoints** (`BorrowController` + `BorrowService`):
    - `GET /api/borrows/desk-renewal/student/{studentCode}` → `{ student, campus, otherCampusLoanCount, loans: [{ borrowDetailId, orderCode, bookId, title, author, documentCode, campus, bookCopyId, copyCode, copyNumber, dueDate, renewalCount, maxRenewals, canRenew, isOverdue, overdueDays, lateFee, pendingReturnTicketCode }] }`
    - `POST /api/borrows/desk-renewal/verify-copy` with `{ studentId, copyCode }` → `{ result: "MATCHED" | "WRONG_COPY" | "WRONG_CAMPUS" | "NOT_BORROWED_BY_STUDENT" | "MAX_RENEWALS_REACHED", message, expectedCopyCode, expectedCopyNumber, scannedCopyCode, scannedCopyNumber, loan }`
    - `POST /api/borrows/desk-renewal/confirm` with `{ studentId, items: [{ borrowDetailId, scannedCopyCode }], paymentMethod, note }` → validates exact `scannedCopyCode` for copy-bound loans, verifies overdue fee payment (`CASH`/`TRANSFER`) when `totalLateFee > 0`, creates `PAID` `Fine` if `totalLateFee > 0`, removes each renewed `borrowDetail` from any `PENDING_RETURN` `ReturnTicket` (cancelling the ticket if 0 details remain), updates `dueDate` (3B) & `renewalCount + 1`, clears overdue grace fields.
  - **Desk Renewal SePay VietQR** (`PaymentController` + `PaymentService`):
    - `POST /api/payments/desk-renewal/qr` with `{ studentId, items: [{ borrowDetailId, scannedCopyCode }] }` → creates `PendingDeskRenewalPayment` (`UTHDESKRENEW...`), matched automatically in `handleSepayWebhook`.
    - `GET /api/payments/desk-renewal/{sessionId}/status`
    - `POST /api/payments/desk-renewal/{sessionId}/confirm` (manual fallback when `SEPAY_API_KEY` empty).
  - **Return Copy Verification & Condition Sync** (`ReturnService.ReturnItemInspection` + `ReturnService.completeReturnTicket`):
    - Add `String scannedCopyCode` to `ReturnItemInspection`.
    - When `bd.getBookCopy() != null` and inspected condition != `LOST`: verify `scannedCopyCode` equals `bd.getBookCopy().getCopyCode()` (case-insensitive), else throw `BadRequestException("Sai bản sách! Sinh viên đang mượn Bản #" + expectedNum + " (" + expectedCode + "), không phải " + scannedCopyCode)`.
    - On complete: if `LOST` → `copy.setStatus(BookCopyStatus.LOST)`; else → `copy.setStatus(BookCopyStatus.AVAILABLE)` and overwrite `copy.currentCondition`, `copy.currentConditions`, `copy.conditionNote` with inspected return values!
  - **Guard shortcut**: Update `OperationController` `/api/operations/handover` to reject orders that require copy-QR handover (directing staff to `/orders` handover modal).

- [ ] **Step 1: Write unit tests covering the Review Focus failure modes**
  Create `CopyLifecycleFlowTest.java` testing:
  - Handover binds copies, rejects duplicate `bookCopyId` across two rows, rejects wrong-campus copy, overwrites `copy.currentCondition` with confirmed handover condition, and marks copy `BORROWED`.
  - Renewal 3B preserves original `createdAt` and adds `+45` days to `oldDueDate` (or `today + 45` when overdue).
  - Desk renewal `verifyCopy` returns `WRONG_COPY` naming expected `#3` vs scanned `#2` when student borrowed `#3` and brings `#2`.
  - Desk renewal `confirm` removes 1 of 2 items from a `PENDING_RETURN` ticket keeping ticket `PENDING_RETURN`, and removes the last item from a `PENDING_RETURN` ticket transitioning it to `CANCELLED`.
  - Return `completeReturnTicket` rejects wrong `scannedCopyCode` for copy-bound detail, allows `LOST` without copy code, allows legacy `bookCopy == null`, and syncs `TORN_COVER` return inspection back onto `BookCopy` with `AVAILABLE` status.

- [ ] **Step 2: Update `BorrowService.java` and `BorrowController.java`**
  - Update handover binding in `updateOrderStatus` & `applyBorrowConditions`.
  - Update renewal 3B in `renewBorrowedBook` and `completeOnlineRenewalBatch` (remove `detail.setCreatedAt(now)`).
  - Implement `lookupStudentForDeskRenewal`, `verifyCopyForDeskRenewal`, and `confirmDeskRenewal` (plus `ReturnDetailRepository.findByBorrowDetailIdAndReturnTicketStatus(...)` helper for auto-removing from `PENDING_RETURN` tickets).
  - Expose `/desk-renewal/student/{studentCode}`, `/desk-renewal/verify-copy`, `/desk-renewal/confirm` in `BorrowController`.
  - Ensure `BorrowOrder` / `my-loans` serialization includes `bookCopyId`, `copyCode`, `copyNumber`, `copyCampus`.

- [ ] **Step 3: Add Desk Renewal SePay VietQR to `PaymentService.java` and `PaymentController.java`**
  - Add `PendingDeskRenewalPayment` session map, `createDeskRenewalQr`, `getDeskRenewalStatus`, `confirmDeskRenewalManually`, and webhook branch inside `handleSepayWebhook` (matching `UTHDESKRENEW...` and invoking `borrowService.confirmDeskRenewal(...)` with `TRANSFER`).

- [ ] **Step 4: Update `ReturnService.java` and `OperationController.java`**
  - Add `scannedCopyCode` verification + `BookCopy` status & condition sync inside `completeReturnTicket`.
  - Update `OperationController.handoverOrder` to throw `BadRequestException("Vui lòng thực hiện bàn giao tại màn hình Luồng đơn mượn để quét mã QR từng bản sách")`.

- [ ] **Step 5: Verify Task 3 compilation/tests**
  Run: `mvn -f backend-spring/pom.xml test -Dtest=CopyLifecycleFlowTest`
  Expected: `BUILD SUCCESS`, all tests pass.

---

### Task 4: Frontend Admin Scanner Pipeline + Inventory `BookCopiesModal` (QR Label Printing & Campus Allocation)

**Files:**
- Modify: `frontend-admin/src/utils/qrScanParser.js`
- Modify: `frontend-admin/src/components/scanner/MobileScanCompanion.jsx`
- Modify: `frontend-admin/src/hooks/useGlobalQrScanner.js`
- Modify: `frontend-admin/src/components/AdminLayout.jsx`
- Create: `frontend-admin/src/services/bookCopyApi.js`
- Create: `frontend-admin/src/components/BookCopiesModal.jsx`
- Modify: `frontend-admin/src/services/adminApi.js`
- Modify: `frontend-admin/src/pages/InventoryManagementPage.jsx`

**Interfaces:**
- Consumes: `/api/book-copies/**`, `/api/admin/inventory/**`, `socketClient`, `ReturnConditionMultiSelect`.
- Produces:
  - `parseAdminQrScan(rawInput)` recognizing 4 types: `BORROW_ORDER`, `RETURN_TICKET`, `BOOK_COPY` (`BC-\d+-CS[123]-\d+`), `STUDENT_CARD` (`STU|...` / `STUDENT|...`).
  - Local event channel `socketClient.subscribe('/topic/book-copy-scan', ({ copyCode, raw, source, nonce }) => ...)` emitted by `AdminLayout` whenever a `BOOK_COPY` QR is scanned (never calls `navigate()`).
  - `STUDENT_CARD` scan navigates to `/desk-renewal` with `{ state: { scannedStudentCode, scanNonce } }`.
  - `bookCopyApi`: `getByBook(bookId, params)`, `lookup(copyCode)`, `updateCondition(copyId, payload)`, `getQrLabels(copyIds)`.

- [ ] **Step 1: Extend QR parsing and global routing for `BOOK_COPY` and `STUDENT_CARD`**
  - Update `qrScanParser.js`: add `BOOK_COPY` and `STUDENT_CARD` patterns to `parseAdminQrScan` and `isCompleteAutoDispatchQr`.
  - Update `MobileScanCompanion.jsx`: classify `BC-...` as `BOOK_COPY` and `STU|...` as `STUDENT_CARD`.
  - Update `useGlobalQrScanner.js`: allow `BC-...` and `STU|...` in editable-input Enter handling (when scanner types into a focused field) and `AdminLayout.jsx`:
    - `BOOK_COPY` → publish `/topic/book-copy-scan` + append to scan history + play beep (show non-intrusive toast if no consumer handles it, never navigate).
    - `STUDENT_CARD` → append to scan history + `navigate('/desk-renewal', { state: { scannedStudentCode: parsed.code, scanNonce } })`.

- [ ] **Step 2: Create `bookCopyApi.js` and `BookCopiesModal.jsx`**
  - `BookCopiesModal` displays all physical copies of a selected book, filterable by campus (`CS1`/`CS2`/`CS3`, defaulted to locked campus for `LIBRARIAN`) and status (`AVAILABLE`/`BORROWED`/`LOST`).
  - Inline condition editor per copy (`ReturnConditionMultiSelect` + `conditionNote` input + Save button) calling `bookCopyApi.updateCondition`.
  - Multi-select checkboxes ("Chọn tất cả") + **"In tem QR đã chọn (N)"** button + per-row "In 1 tem" button → fetches `bookCopyApi.getQrLabels(ids)` and opens a dedicated print preview window/overlay with clean `@media print` A4 multi-column sticker grid (QR PNG, `copyCode`, `#Bản N · CSX`, title, shelf location, saved condition badge) and **"In tem QR"** (`window.print()`).

- [ ] **Step 3: Wire `BookCopiesModal` and campus stock allocation into `InventoryManagementPage.jsx` and `adminApi.js`**
  - Add **"Bản sao & QR"** button on every book row in `InventoryManagementPage.jsx`.
  - Add campus selector (`CS1`, `CS2`, `CS3`, or `Chia đều 3 cơ sở` for Admin; locked to librarian's campus for `LIBRARIAN`) in Add Book, Edit Book, and Quick Stock-In modals and forward `cs1Quantity`/`cs2Quantity`/`cs3Quantity`/`stockCampus` in `adminApi.js`.

- [ ] **Step 4: Verify Frontend Admin build for Task 4**
  Run: `npm --prefix frontend-admin run build`
  Expected: Vite build completes with 0 errors.

---

### Task 5: Frontend Admin Order Preparation vs Copy-Scanned Handover (`OrderWorkflowPage.jsx`)

**Files:**
- Modify: `frontend-admin/src/services/orderApi.js`
- Modify: `frontend-admin/src/pages/OrderWorkflowPage.jsx`
- Modify: `frontend-admin/src/pages/ScanStationPage.jsx`
- Modify: `frontend-admin/src/components/scanner/ManualSearchModal.jsx` (if present — check & route to `/orders` or `/returns`)

**Interfaces:**
- Consumes: `/topic/book-copy-scan`, `bookCopyApi.lookup(copyCode)`, `orderApi.updateStatus(id, status, notes, items)` where each item includes `{ borrowDetailId, bookCopyId, copyCode, borrowCondition, borrowConditions, borrowConditionNote }`.

- [ ] **Step 1: Update `orderApi.js` mapping**
  - Include `bookCopyId`, `copyCode`, `copyNumber`, `copyCampus` on each mapped item in `mapBorrowOrderToCard`.

- [ ] **Step 2: Split `Chờ soạn` vs `Bàn giao` in `OrderWorkflowPage.jsx`**
  - **When `status` is `NEW` / `PENDING` / `PROCESSING` (`Chờ soạn`)**:
    - Render a clean picking-only table: `TÊN ĐẦU SÁCH (Mã tài liệu · Tác giả)` | `VỊ TRÍ KỆ` | `CƠ SỞ`.
    - Hide the condition notice banner, `TÌNH TRẠNG LÚC MƯỢN`, `GHI CHÚ BAN ĐẦU`, `Lưu tình trạng`, and `Xác nhận bàn giao sách` button (only show `Đóng` and `Xác nhận đã soạn xong`).
  - **When `status` is `READY_FOR_PICKUP` (`Bàn giao`)**:
    - Table columns in exact order: `TÊN ĐẦU SÁCH` | **`MÃ BẢN SAO`** *(directly next to book title)* | `VỊ TRÍ KỆ` | `TÌNH TRẠNG LÚC MƯỢN` | `GHI CHÚ BAN ĐẦU`.
    - Initial row state: `copyCodeInput: ''`, `bookCopyId: null`, `copyNumber: null`, `copyVerified: false`, `copyError: ''`, `borrowConditions: []`, `borrowConditionNote: ''`.
    - **No scan/select dropdown button**: render a plain empty `<input type="text" placeholder="Quét QR hoặc nhập mã bản sao..." />` in the `MÃ BẢN SAO` column.
    - Before `copyVerified === true`, render the `TÌNH TRẠNG LÚC MƯỢN` and `GHI CHÚ BAN ĐẦU` cells as empty/placeholder (*"Quét hoặc nhập mã bản sao để tải tình trạng"*) — do NOT pre-fill `Nguyên vẹn, tốt`!
    - **QR scan listener (`/topic/book-copy-scan`)**: when the modal is open on a `READY_FOR_PICKUP` order, look up `bookCopyApi.lookup(copyCode)`, match it to the first unverified row with the same `bookId` (checking campus match, `status === 'AVAILABLE'`, and not already used on another row), fill `copyCodeInput`, set `bookCopyId`/`copyNumber`/`copyVerified = true`, AND populate `borrowConditions` & `borrowConditionNote` from the copy's saved `currentConditions` & `conditionNote`.
    - **Manual typing fallback**: on `Enter` or `onBlur` of the row's `MÃ BẢN SAO` input, run the exact same lookup & validation (`bookId` must match that row, `campus` must match order, `status === 'AVAILABLE'`, no duplicate across rows) and populate saved `borrowConditions` & `borrowConditionNote`! If the user clears the input, reset `bookCopyId = null`, `copyVerified = false`, and clear condition back to empty.
    - Once `copyVerified === true`, show the copy badge (`Bản #N`) under the input and enable `ReturnConditionMultiSelect` + note input so staff can adjust if physical condition differs.
    - Disable `Xác nhận bàn giao sách` until every row has `copyVerified === true`; on click, pass `bookCopyId`, `copyCode`, `borrowCondition`, `borrowConditions`, `borrowConditionNote` to `orderApi.updateStatus(id, 'BORROWED', ...)`.
  - **When `status` is `BORROWED`**: display assigned `Bản #N · copyCode` pill under book title.

- [ ] **Step 3: Redirect shortcut handover/return modals on `ScanStationPage` & `ManualSearchModal`**
  - Ensure scanning or manually searching an order/return on `ScanStationPage` / `ManualSearchModal` navigates to `/orders` or `/returns` to open the full copy-verified modal instead of mutating status directly.

- [ ] **Step 4: Verify Frontend Admin build for Task 5**
  Run: `npm --prefix frontend-admin run build`
  Expected: Vite build succeeds with 0 errors.

---

### Task 6: Frontend Admin `DeskRenewalPage` + Frontend Student `RenewBooksModal` (Student QR Card)

**Files:**
- Create: `frontend-admin/src/services/deskRenewalApi.js`
- Create: `frontend-admin/src/pages/DeskRenewalPage.jsx`
- Modify: `frontend-admin/src/components/Sidebar.jsx`
- Modify: `frontend-admin/src/App.jsx`
- Modify: `frontend-student/src/services/paymentApi.js` (or `authApi.js` — add `getMyStudentCardQr`)
- Modify: `frontend-student/src/components/common/RenewBooksModal.jsx`

**Interfaces:**
- Consumes: `/api/borrows/desk-renewal/**`, `/api/payments/desk-renewal/**`, `/api/qr/my-student-card`, `/topic/book-copy-scan`, `VietQrPaymentBox`.

- [ ] **Step 1: Create `deskRenewalApi.js` and `DeskRenewalPage.jsx`, add route & Sidebar item**
  - Add Sidebar item `{ to: '/desk-renewal', label: 'Gia hạn tại quầy', icon: CalendarClock }` (or `RotateCw`) right after `Luồng đơn trả` in `Sidebar.jsx`, and register `<Route path="desk-renewal" element={<DeskRenewalPage />} />` in `App.jsx` and title in `AdminLayout.jsx`.
  - Implement `DeskRenewalPage.jsx`:
    - **Student lookup bar**: Input MSSV + search button, plus auto-load when navigated from `STUDENT_CARD` QR scan (`location.state?.scannedStudentCode`).
    - **Book copy scan bar**: Listens automatically to `/topic/book-copy-scan` + manual input box (`BC-...`). Calls `deskRenewalApi.verifyCopy(student.id, copyCode)`:
      - On `WRONG_COPY` / `WRONG_CAMPUS` / `NOT_BORROWED_BY_STUDENT` / `MAX_RENEWALS_REACHED`: show prominent red alert banner (naming expected copy `#3` vs scanned `#2` on `WRONG_COPY`), do NOT add to pending renewal list.
      - On `MATCHED`: add to `pendingRenewalItems` list (preventing duplicates).
    - **"Danh sách sách chờ gia hạn" table** (NO condition inspection column!):
      - Columns: `Tên sách & Mã bản sao` | `Lượt gia hạn` (`0/2 → 1/2`) | `Hạn cũ → Hạn mới (+45d)` | **`Trạng thái hạn`** (green `Hợp lệ` vs red `Trễ hạn X ngày · Y đ`) | `Thao tác` (**Nút `Xóa`**).
      - If `item.pendingReturnTicketCode` is present, show inline amber alert badge: *"Đang nằm trong phiếu trả `RT-...` — Xác nhận gia hạn sẽ tự gỡ khỏi phiếu trả; bấm Xóa nếu SV muốn trả cuốn này."*
    - **Reference active loans section** below (collapsible): shows student's active loans at this campus; legacy loans (`!bookCopyId`) have a `+ Thêm vào DS gia hạn` button.
    - **Fee & Payment footer**: shows `Tổng phí trễ hạn` (0đ if all valid); if `> 0`, lets librarian choose `Tiền mặt (CASH)` or `Chuyển khoản VietQR SePay (TRANSFER)` using `VietQrPaymentBox` wired to `/api/payments/desk-renewal/qr` & polling `/status`; confirms via `deskRenewalApi.confirm(...)` and shows clear success summary (including any auto-updated/cancelled return tickets).

- [ ] **Step 2: Update `RenewBooksModal.jsx` in `frontend-student`**
  - In Tab 2 (**Gia hạn trực tiếp tại quầy**):
    - Remove all return-ticket creation guidance and the "Tạo phiếu trả sách" button.
    - Fetch `GET /api/qr/my-student-card` when Tab 2 opens and render the student's **Mã QR sinh viên (`STU|{MSSV}`)** cleanly inside a card with MSSV & full name, plus 3-step instructions: cầm sách lên quầy → đưa mã QR sinh viên cho thủ thư quét → thủ thư quét QR từng cuốn sách để xác nhận đúng bản & gia hạn miễn phí (+45 ngày cộng dồn từ hạn trả cũ, tối đa 2 lần; thanh toán phí trễ hạn nếu có).
  - In Tab 1 (**Gia hạn Online**): keep intact, updating any helper text mentioning "ngày mượn mới" to clarify `+45 ngày cộng dồn từ hạn trả cũ (giữ nguyên ngày mượn ban đầu)`.

- [ ] **Step 3: Verify both frontend builds for Task 6**
  Run: `npm --prefix frontend-admin run build` and `npm --prefix frontend-student run build`
  Expected: Both Vite builds succeed with 0 errors.

---

### Task 7: Frontend Admin Return Copy Verification (`ReturnWorkflowPage.jsx`) & Final End-to-End Verification

**Files:**
- Modify: `frontend-admin/src/services/returnApi.js`
- Modify: `frontend-admin/src/pages/ReturnWorkflowPage.jsx`
- Modify: `frontend-admin/src/components/scanner/ReturnVerificationView.jsx`

**Interfaces:**
- Consumes: `/topic/book-copy-scan`, `returnApi.completeReturn(ticketId, payload)` where each inspection item includes `scannedCopyCode`.

- [ ] **Step 1: Update `returnApi.js` mapping**
  - Include `bookCopyId`, `copyCode`, `copyNumber`, `copyCampus` from `rd.borrowDetail` on each mapped return detail item.
  - Ensure `completeReturn` forwards `scannedCopyCode` on each item in `payload.items`.

- [ ] **Step 2: Add copy-QR verification to `ReturnWorkflowPage.jsx` and remove old desk-renewal button**
  - In the `PENDING_RETURN` inspection modal:
    - Display each item's expected copy badge (`Bản #N · BC-...`) if `item.bookCopyId` is set (or `Đơn cũ (chưa gắn mã bản)` if null).
    - Add a **"Quét QR đối chiếu bản sách trả"** input bar above the inspection table + subscribe to `/topic/book-copy-scan` while the modal is open:
      - Exact match (`scannedCode === item.copyCode`) → sets `item.copyVerified = true`, `item.scannedCopyCode = scannedCode`, shows green `Đã khớp bản #N` badge.
      - Wrong copy of the same book title (looked up via `bookCopyApi.lookup` or prefix match `BC-{bookId}-`) → shows prominent red error banner: *"Sai bản sách! Sinh viên mượn Bản #3 (`BC-...-003`), đang đưa Bản #2 (`BC-...-002`)."*
      - If librarian marks an item `LOST`, skip copy verification requirement for that item.
      - Legacy items (`!item.bookCopyId`) are automatically treated as not blocking.
    - Disable `Xác nhận nhận trả` (and QR payment creation) until all non-`LOST`, copy-bound items are verified.
    - Remove the old **"Gia hạn trực tiếp (+45d)"** button from the return modal (direct desk renewal now lives cleanly at `/desk-renewal`).

- [ ] **Step 3: Guard `ReturnVerificationView.jsx`**
  - Update `ReturnVerificationView.jsx` so selecting/scanning a return ticket routes cleanly to `/returns` with `{ state: { openTicketCode, scanNonce } }` instead of completing returns without copy verification.

- [ ] **Step 4: Full Build & End-to-End Verification Checklist**
  - Run `docker compose up --build -d` (rebuilding `backend`, `frontend-admin`, `frontend-student`).
  - Verify startup log confirms `BookCopyBootstrap` generated copies for all 10,355 titles in < 5 seconds.
  - Verify `Kho sách` → `Bản sao & QR` → edit Copy `#2` condition to `Rách bìa` → print QR label sheet.
  - Verify `Luồng đơn mượn`: `Chờ soạn` shows picking-only columns; `Bàn giao` starts with empty `Mã bản sao` next to `Tên đầu sách` & empty condition; scanning or typing Copy `#2` auto-loads `Rách bìa`, editing and confirming saves to `book_copies` & marks `BORROWED`.
  - Verify `Gia hạn tại quầy`: scan Student QR (`STU|MSSV`) → scan Copy `#1` (wrong copy) gets red error → scan Copy `#2` (right copy) appends to pending list with `Hợp lệ`/`Trễ hạn` column, `Xóa` button, and `PENDING_RETURN` warning + auto-removal on confirm; due date follows 3B (`oldDueDate + 45d`, original borrow date preserved).
  - Verify `Luồng đơn trả`: scanning wrong copy blocks return; scanning right copy verifies and completing return syncs new condition back onto `book_copies` for the next borrow cycle.
