package com.library.controller;

import com.library.common.exception.BadRequestException;
import com.library.common.exception.ResourceNotFoundException;
import com.library.common.response.ApiResponse;
import com.library.entity.*;
import com.library.enums.*;
import com.library.repository.*;
import com.library.service.BorrowService;
import com.library.service.ReturnService;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Controller xử lý Nghiệp vụ Quầy Thủ Thư, Quét QR Thời Gian Thực, Thu Phạt &
 * Dashboard Thống Kê
 * - Bàn giao sách tại quầy bằng mã QR (< 30 giây) kèm đồng bộ WebSocket STOMP
 * - Tra cứu mã QR tự động nhận diện Đơn mượn (OD-...) hoặc Phiếu trả (RT-...)
 * - Quản lý thu tiền phạt (CASH / TRANSFER) và thống kê Dashboard toàn hệ thống
 */
@RestController
@RequestMapping("/api/operations")
@RequiredArgsConstructor
public class OperationController {

    private static final Pattern QR_CODE_PATTERN = Pattern.compile("((?:OD|ORD|RT|RET|TK)-[A-Z0-9-]+)",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern QR_ORDER_ID_PATTERN = Pattern.compile("orderId:(\\d+)", Pattern.CASE_INSENSITIVE);

    private final BorrowOrderRepository borrowOrderRepository;
    private final BorrowDetailRepository borrowDetailRepository;
    private final ReturnTicketRepository returnTicketRepository;
    private final FineRepository fineRepository;
    private final BookRepository bookRepository;
    private final UserRepository userRepository;
    private final SimpMessagingTemplate messagingTemplate;
    private final ReturnService returnService;

    /**
     * Thủ thư quét QR đơn mượn để bàn giao sách tại quầy:
     * Chuyển đơn sang BORROWED, ghi nhận actualPickupDate = NOW(), thiết lập hạn
     * trả dueDate = NOW() + 45 ngày
     */
    @PostMapping("/handover")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    @Transactional
    public ResponseEntity<ApiResponse<Map<String, Object>>> handoverBorrowOrder(
            @RequestParam String orderCode,
            @RequestBody(required = false) HandoverRequest request) {
        String extractedCode = extractQrTargetCode(orderCode);
        BorrowOrder order = resolveBorrowOrder(orderCode)
                .orElseThrow(() -> new ResourceNotFoundException("Đơn mượn", "orderCode", extractedCode));

        if (order.getStatus() == BorrowOrderStatus.BORROWED) {
            throw new BadRequestException("Đơn mượn '" + orderCode + "' đã được bàn giao sách trước đó");
        }
        if (order.getStatus() == BorrowOrderStatus.CANCELLED || order.getStatus() == BorrowOrderStatus.RETURNED) {
            throw new BadRequestException("Không thể bàn giao đơn mượn đang ở trạng thái: " + order.getStatus());
        }

        if (request != null && request.getItems() != null && !request.getItems().isEmpty()) {
            BorrowService.applyBorrowConditions(order, request.getItems());
        }

        LocalDateTime now = LocalDateTime.now();
        LocalDate dueDate = LocalDate.now().plusDays(BorrowService.STANDARD_BORROW_DAYS);

        order.setStatus(BorrowOrderStatus.BORROWED);
        order.setActualPickupDate(now);

        for (BorrowDetail detail : order.getBorrowDetails()) {
            detail.setDueDate(dueDate);
            detail.setStatus(BorrowDetailStatus.BORROWING);
            borrowDetailRepository.save(detail);
        }

        BorrowOrder savedOrder = borrowOrderRepository.save(order);

        String pickupCampus = CampusCode.resolveOrDefault(savedOrder.getPickupCampus(), savedOrder.getNote());
        Map<String, Object> responseData = new LinkedHashMap<>();
        responseData.put("orderId", savedOrder.getId());
        responseData.put("orderCode", savedOrder.getOrderCode());
        responseData.put("pickupCampus", pickupCampus);
        responseData.put("pickupCampusLabel", CampusCode.getFullAddress(pickupCampus));
        responseData.put("studentName", savedOrder.getUser().getFullName());
        responseData.put("studentUsername", savedOrder.getUser().getUsername());
        responseData.put("status", savedOrder.getStatus().name());
        responseData.put("actualPickupDate", savedOrder.getActualPickupDate());
        responseData.put("dueDate", dueDate);
        responseData.put("bookCount", savedOrder.getBorrowDetails().size());

        // Bắn sự kiện WebSocket cập nhật trực tiếp lên Trạm quét tại quầy
        messagingTemplate.convertAndSend("/topic/scan-station", Map.of(
                "event", "HANDOVER_SUCCESS",
                "orderCode", savedOrder.getOrderCode(),
                "studentName", savedOrder.getUser().getFullName(),
                "dueDate", dueDate.toString()));

        return ResponseEntity.ok(ApiResponse.success("Quét QR bàn giao sách thành công!", responseData));
    }

    /*
     * API doi soat danh sach sach khi quet QR phieu tra sach tai quay thu vien.
     * Kiem tra thong tin sinh vien, tung dau sach can tra, tinh toan so ngay qua
     * han,
     * tien phat tre han (5.000d/ngay) va tinh trang hu hai de thu thu tien hanh doi
     * soat.
     */
    @RequestMapping(value = "/verify-return-qr", method = { RequestMethod.GET, RequestMethod.POST })
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    @Transactional
    public ResponseEntity<ApiResponse<Map<String, Object>>> verifyReturnQr(
            @RequestParam(required = false) String code,
            @RequestParam(required = false) String ticketCode,
            @RequestParam(required = false) String qrCode,
            @RequestBody(required = false) Map<String, Object> body) {
        String targetCode = null;
        if (code != null && !code.isBlank())
            targetCode = code.trim();
        else if (ticketCode != null && !ticketCode.isBlank())
            targetCode = ticketCode.trim();
        else if (qrCode != null && !qrCode.isBlank())
            targetCode = qrCode.trim();
        else if (body != null && body.get("code") != null)
            targetCode = body.get("code").toString().trim();
        else if (body != null && body.get("ticketCode") != null)
            targetCode = body.get("ticketCode").toString().trim();

        if (targetCode == null || targetCode.isBlank()) {
            throw new BadRequestException("Vui lòng cung cấp mã QR hoặc mã phiếu hẹn trả sách để đối soát");
        }

        /* Trich xuat ma don / ma phieu tu JSON, URL hoac chuoi QR co cau truc */
        String rawTargetCode = targetCode;
        targetCode = extractQrTargetCode(rawTargetCode);

        Map<String, Object> payload = new LinkedHashMap<>();
        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();

        returnService.autoCancelExpiredReturnTickets();

        Optional<ReturnTicket> returnOpt = returnTicketRepository.findByTicketCode(targetCode);
        if (returnOpt.isPresent()) {
            ReturnTicket ticket = returnOpt.get();
            User student = ticket.getUser();
            LocalDate evalDate = returnService.resolveReturnEvalDate(ticket.getScheduledReturnDate(), today);

            payload.put("scanType", "RETURN_TICKET");
            payload.put("ticketId", ticket.getId());
            payload.put("ticketCode", ticket.getTicketCode());
            payload.put("ticketStatus", ticket.getStatus().name());
            payload.put("scheduledReturnDate", ticket.getScheduledReturnDate());
            payload.put("actualReturnDate", ticket.getActualReturnDate());
            payload.put("librarianNote", ticket.getLibrarianNote());

            /* Thong tin sinh vien */
            Map<String, Object> studentInfo = new LinkedHashMap<>();
            studentInfo.put("studentId", student.getId());
            studentInfo.put("fullName", student.getFullName());
            studentInfo.put("username", student.getUsername());
            studentInfo.put("email", student.getEmail());
            studentInfo.put("phone", student.getPhone());
            payload.put("student", studentInfo);

            /* Danh sach chi tiet tung cuon sach doi soat */
            List<Map<String, Object>> itemsList = new ArrayList<>();
            long totalOverdueDays = 0;
            BigDecimal totalOverdueFine = BigDecimal.ZERO;
            BigDecimal totalDamageFee = BigDecimal.ZERO;
            final BigDecimal DAILY_LATE_FEE = BigDecimal.valueOf(5000);

            String firstOriginCampus = null;
            Set<Long> ticketDetailIds = ticket.getReturnDetails() != null
                    ? ticket.getReturnDetails().stream()
                            .map(ReturnDetail::getBorrowDetail)
                            .filter(Objects::nonNull)
                            .map(BorrowDetail::getId)
                            .collect(java.util.stream.Collectors.toSet())
                    : Set.of();
            ReturnService.AccountFineSnapshot accountSnapshot = returnService.computeAccountPendingFines(
                    student.getId(), ticketDetailIds, now, evalDate);

            for (ReturnDetail detail : ticket.getReturnDetails()) {
                BorrowDetail borrowDetail = detail.getBorrowDetail();
                Book book = borrowDetail.getBook();
                String itemOriginCampus = CampusCode.resolveOrDefault(
                        borrowDetail.getBorrowOrder() != null ? borrowDetail.getBorrowOrder().getPickupCampus() : null,
                        borrowDetail.getBorrowOrder() != null ? borrowDetail.getBorrowOrder().getNote() : null);
                if (firstOriginCampus == null) {
                    firstOriginCampus = itemOriginCampus;
                }

                Map<String, Object> itemData = new LinkedHashMap<>();
                itemData.put("detailId", detail.getId());
                itemData.put("borrowDetailId", borrowDetail.getId());
                itemData.put("bookId", book.getId());
                itemData.put("title", book.getTitle());
                itemData.put("author", book.getAuthor());
                itemData.put("isbn", book.getDocumentCode() != null ? book.getDocumentCode() : "");
                itemData.put("shelfLocation", book.getShelfLocation());
                itemData.put("pickupCampus", itemOriginCampus);
                itemData.put("pickupCampusLabel", CampusCode.getLabel(itemOriginCampus));
                itemData.put("dueDate", borrowDetail.getDueDate());
                BookCondition borrowCondition = borrowDetail.getBorrowCondition();
                List<BookCondition> borrowCondList = borrowDetail.getBorrowConditionList();
                BookCondition returnCondition = detail.getBookCondition() != null ? detail.getBookCondition()
                        : borrowCondition;
                List<BookCondition> returnConditions = (detail.getBookConditions() != null
                        && !detail.getBookConditions().isBlank())
                                ? detail.getBookConditionList()
                                : (ticket.getStatus() == ReturnTicketStatus.PENDING_RETURN
                                        ? borrowCondList
                                        : List.of(returnCondition));
                itemData.put("borrowCondition", borrowCondition.name());
                itemData.put("borrowConditions", borrowCondList.stream().map(Enum::name).toList());
                itemData.put("borrowConditionNote", borrowDetail.getBorrowConditionNote());
                itemData.put("bookCondition", BookCondition.getHighestSeverity(returnConditions).name());
                itemData.put("bookConditions", returnConditions.stream().map(Enum::name).toList());
                itemData.put("suggestedDamageFee",
                        BookCondition.calculateSetDiffDamageFee(borrowCondList, returnConditions));
                itemData.put("note", detail.getNote());

                /*
                 * Tinh toan so ngay qua han chua thanh toan (khong tinh trung neu da co bien
                 * lai UNPAID co hu hai)
                 */
                boolean isTicketCancelled = ticket.getStatus() == ReturnTicketStatus.CANCELLED;
                boolean coveredByUnpaidFine = accountSnapshot.getCoveredBorrowDetailIds()
                        .contains(borrowDetail.getId());
                long overdueDays = (isTicketCancelled || coveredByUnpaidFine)
                        ? 0
                        : borrowDetail.calculateUnpaidOverdueDaysForDate(evalDate, now);
                if (!isTicketCancelled && !coveredByUnpaidFine && borrowDetail.getDueDate() == null
                        && ticket.getScheduledReturnDate() != null
                        && today.isAfter(ticket.getScheduledReturnDate())) {
                    overdueDays = ChronoUnit.DAYS.between(ticket.getScheduledReturnDate(), today);
                }
                itemData.put("overdueDays", overdueDays);

                BigDecimal overdueFine = DAILY_LATE_FEE.multiply(BigDecimal.valueOf(overdueDays));
                itemData.put("overdueFine", overdueFine);

                BigDecimal itemDamage = (detail.getDamageFee() != null) ? detail.getDamageFee() : BigDecimal.ZERO;
                itemData.put("damageFee", itemDamage);

                BigDecimal itemTotalFine = overdueFine.add(itemDamage);
                itemData.put("itemTotalFine", itemTotalFine);

                totalOverdueDays += overdueDays;
                totalOverdueFine = totalOverdueFine.add(overdueFine);
                totalDamageFee = totalDamageFee.add(itemDamage);

                itemsList.add(itemData);
            }

            BigDecimal accountFineAmount = accountSnapshot.getTotalAmount();
            BigDecimal ticketTotalFine = totalOverdueFine.add(totalDamageFee);
            String requiredCampus = firstOriginCampus != null
                    ? firstOriginCampus
                    : CampusCode.resolveOrDefault(ticket.getReturnCampus(), null);
            payload.put("returnCampus", requiredCampus);
            payload.put("returnCampusLabel", CampusCode.getFullAddress(requiredCampus));
            payload.put("items", itemsList);
            payload.put("totalBooks", itemsList.size());
            payload.put("totalOverdueDays", totalOverdueDays);
            payload.put("totalOverdueFine", totalOverdueFine);
            payload.put("totalDamageFee", totalDamageFee);
            payload.put("ticketTotalFine", ticketTotalFine);
            payload.put("accountFineAmount", accountFineAmount);
            payload.put("accountFineItems", accountSnapshot.getItems());
            payload.put("totalFineAmount", ticketTotalFine.add(accountFineAmount));

            /* Kiem tra toan bo cong no phat tài khoản để thu 1 lần */
            payload.put("unpaidPreviousFines", accountFineAmount);

            /* Ban su kien doi soat phieu tra len WebSocket tram quay */
            Map<String, Object> wsEvent = new LinkedHashMap<>(payload);
            wsEvent.put("event", "RETURN_VERIFIED");
            messagingTemplate.convertAndSend("/topic/scan-station", wsEvent);

            return ResponseEntity.ok(ApiResponse.success("Đối soát phiếu hẹn trả sách thành công", payload));
        }

        /* Truong hop ma quet la ma don muon sach OD- hoac orderId */
        Optional<BorrowOrder> borrowOpt = resolveBorrowOrder(rawTargetCode);
        if (borrowOpt.isPresent()) {
            BorrowOrder order = borrowOpt.get();
            User student = order.getUser();

            String orderCampus = CampusCode.resolveOrDefault(order.getPickupCampus(), order.getNote());
            payload.put("scanType", "BORROW_ORDER_RETURN");
            payload.put("orderId", order.getId());
            payload.put("orderCode", order.getOrderCode());
            payload.put("orderStatus", order.getStatus().name());
            payload.put("returnCampus", orderCampus);
            payload.put("returnCampusLabel", CampusCode.getFullAddress(orderCampus));

            Map<String, Object> studentInfo = new LinkedHashMap<>();
            studentInfo.put("studentId", student.getId());
            studentInfo.put("fullName", student.getFullName());
            studentInfo.put("username", student.getUsername());
            studentInfo.put("phone", student.getPhone());
            payload.put("student", studentInfo);

            List<Map<String, Object>> itemsList = new ArrayList<>();
            final BigDecimal DAILY_LATE_FEE = BigDecimal.valueOf(5000);
            long totalOverdueDays = 0;
            BigDecimal totalOverdueFine = BigDecimal.ZERO;

            Set<Long> orderDetailIds = order.getBorrowDetails() != null
                    ? order.getBorrowDetails().stream()
                            .map(BorrowDetail::getId)
                            .filter(Objects::nonNull)
                            .collect(java.util.stream.Collectors.toSet())
                    : Set.of();
            ReturnService.AccountFineSnapshot accountSnapshot = returnService.computeAccountPendingFines(
                    student.getId(), orderDetailIds, LocalDateTime.now());

            for (BorrowDetail detail : order.getBorrowDetails()) {
                Book book = detail.getBook();
                Map<String, Object> itemData = new LinkedHashMap<>();
                itemData.put("borrowDetailId", detail.getId());
                itemData.put("bookId", book.getId());
                itemData.put("title", book.getTitle());
                itemData.put("author", book.getAuthor());
                itemData.put("pickupCampus", orderCampus);
                itemData.put("pickupCampusLabel", CampusCode.getLabel(orderCampus));
                itemData.put("dueDate", detail.getDueDate());
                BookCondition borrowCondition = detail.getBorrowCondition();
                List<BookCondition> borrowCondList = detail.getBorrowConditionList();
                itemData.put("borrowCondition", borrowCondition.name());
                itemData.put("borrowConditions", borrowCondList.stream().map(Enum::name).toList());
                itemData.put("borrowConditionNote", detail.getBorrowConditionNote());
                itemData.put("bookCondition", borrowCondition.name());
                itemData.put("bookConditions", borrowCondList.stream().map(Enum::name).toList());
                itemData.put("suggestedDamageFee", BigDecimal.ZERO);

                boolean coveredByUnpaidFine = accountSnapshot.getCoveredBorrowDetailIds().contains(detail.getId());
                long overdueDays = coveredByUnpaidFine ? 0 : detail.calculateUnpaidOverdueDays(LocalDateTime.now());
                itemData.put("overdueDays", overdueDays);
                BigDecimal overdueFine = DAILY_LATE_FEE.multiply(BigDecimal.valueOf(overdueDays));
                itemData.put("overdueFine", overdueFine);
                itemData.put("damageFee", BigDecimal.ZERO);
                itemData.put("itemTotalFine", overdueFine);

                totalOverdueDays += overdueDays;
                totalOverdueFine = totalOverdueFine.add(overdueFine);
                itemsList.add(itemData);
            }

            BigDecimal accountFineAmount = accountSnapshot.getTotalAmount();
            payload.put("items", itemsList);
            payload.put("totalBooks", itemsList.size());
            payload.put("totalOverdueDays", totalOverdueDays);
            payload.put("totalOverdueFine", totalOverdueFine);
            payload.put("totalDamageFee", BigDecimal.ZERO);
            payload.put("ticketTotalFine", totalOverdueFine);
            payload.put("accountFineAmount", accountFineAmount);
            payload.put("accountFineItems", accountSnapshot.getItems());
            payload.put("unpaidPreviousFines", accountFineAmount);
            payload.put("totalFineAmount", totalOverdueFine.add(accountFineAmount));

            Map<String, Object> wsEvent = new LinkedHashMap<>(payload);
            wsEvent.put("event", "BORROW_ORDER_RETURN_VERIFIED");
            messagingTemplate.convertAndSend("/topic/scan-station", wsEvent);

            return ResponseEntity.ok(ApiResponse.success("Nhận diện đơn mượn để trả sách thành công", payload));
        }

        throw new ResourceNotFoundException("Không tìm thấy Phiếu trả hoặc Đơn mượn nào khớp với mã: " + targetCode);
    }

    /**
     * API nhận diện thông minh khi máy quét QR tại quầy quét mã bất kỳ (OD-... hoặc
     * RT-...)
     * và đẩy thông tin thời gian thực lên màn hình máy tính của Thủ thư qua
     * WebSocket
     */
    @GetMapping("/scan-lookup")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> scanLookup(@RequestParam String code) {
        String trimmedCode = extractQrTargetCode(code);
        Map<String, Object> payload = new LinkedHashMap<>();

        Optional<BorrowOrder> borrowOpt = resolveBorrowOrder(code);
        if (borrowOpt.isPresent()) {
            BorrowOrder order = borrowOpt.get();
            payload.put("scanType", "BORROW_ORDER");
            payload.put("code", order.getOrderCode());
            payload.put("order", order);
            messagingTemplate.convertAndSend("/topic/scan-station", payload);
            return ResponseEntity.ok(ApiResponse.success("Đã nhận diện mã QR Đơn mượn sách", payload));
        }

        Optional<ReturnTicket> returnOpt = returnTicketRepository.findByTicketCode(trimmedCode);
        if (returnOpt.isPresent()) {
            ReturnTicket ticket = returnOpt.get();
            payload.put("scanType", "RETURN_TICKET");
            payload.put("code", ticket.getTicketCode());
            payload.put("ticket", ticket);
            messagingTemplate.convertAndSend("/topic/scan-station", payload);
            return ResponseEntity.ok(ApiResponse.success("Đã nhận diện mã QR Phiếu hẹn trả sách", payload));
        }

        throw new ResourceNotFoundException(
                "Không tìm thấy Đơn mượn hoặc Phiếu trả nào khớp với mã QR: " + trimmedCode);
    }

    /**
     * Danh sách biên lai phạt cho Thủ thư (hỗ trợ tìm kiếm và lọc UNPAID / PAID)
     */
    @GetMapping("/fines")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    @Transactional(readOnly = true)
    public ResponseEntity<ApiResponse<Page<Fine>>> getAllFines(
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) FineStatus status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "15") int size) {
        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.max(size, 1), Sort.by("createdAt").descending());
        Page<Fine> fines = fineRepository.searchFines(keyword, status, pageable);
        return ResponseEntity.ok(ApiResponse.success("Danh sách biên lai tiền phạt", fines));
    }

    /**
     * Sinh viên tra cứu biên lai tiền phạt của chính mình
     */
    @GetMapping("/fines/my-fines")
    @PreAuthorize("hasAnyRole('STUDENT', 'LIBRARIAN', 'ADMIN')")
    @Transactional
    public ResponseEntity<ApiResponse<List<Fine>>> getMyFines(@AuthenticationPrincipal User currentUser) {
        if (currentUser != null && currentUser.getId() != null) {
            returnService.syncStudentOverdueState(currentUser.getId());
        }
        List<Fine> myFines = fineRepository.findByUserIdOrderByCreatedAtDesc(currentUser.getId());
        return ResponseEntity.ok(ApiResponse.success("Lịch sử biên lai phạt của bạn", myFines));
    }

    /**
     * Thủ thư xác nhận thu tiền phạt tại quầy (CASH hoặc TRANSFER) -> mở khóa quyền
     * mượn sách cho sinh viên
     */
    @PostMapping("/fines/{fineId}/pay")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    @Transactional
    public ResponseEntity<ApiResponse<Fine>> payFine(
            @PathVariable Long fineId,
            @RequestParam(defaultValue = "CASH") PaymentMethod paymentMethod) {
        Fine fine = fineRepository.findById(fineId)
                .orElseThrow(() -> new ResourceNotFoundException("Biên lai phạt", "id", fineId));

        if (fine.getStatus() == FineStatus.PAID) {
            throw new BadRequestException("Biên lai phạt '" + fine.getFineCode() + "' đã được thanh toán trước đó");
        }

        fine.setStatus(FineStatus.PAID);
        fine.setPaymentMethod(paymentMethod);
        fine.setPaymentDate(LocalDateTime.now());

        Fine savedFine = fineRepository.save(fine);
        if (savedFine.getUser() != null) {
            savedFine.getUser().getFullName();
        }
        if (savedFine.getBorrowDetail() != null && savedFine.getBorrowDetail().getBook() != null) {
            savedFine.getBorrowDetail().getBook().getTitle();
        }
        if (savedFine.getReturnTicket() != null) {
            savedFine.getReturnTicket().getTicketCode();
        }
        return ResponseEntity.ok(ApiResponse.success("Xác nhận thanh toán tiền phạt thành công", savedFine));
    }

    /**
     * Số liệu tổng hợp Dashboard cho Thủ thư / Quản trị viên
     */
    @GetMapping("/dashboard")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getDashboardOverview() {
        Map<String, Object> stats = new LinkedHashMap<>();

        stats.put("totalBookTitles", bookRepository.count());
        stats.put("totalPhysicalBooks", bookRepository.sumTotalQuantity());
        stats.put("availableBooks", bookRepository.sumAvailableQuantity());
        stats.put("outOfStockTitles", bookRepository.countByAvailableQuantityEquals(0));

        stats.put("totalStudents", userRepository.countByRole(Role.STUDENT));
        stats.put("newOrdersCount", borrowOrderRepository.countByStatus(BorrowOrderStatus.NEW));
        stats.put("readyForPickupCount", borrowOrderRepository.countByStatus(BorrowOrderStatus.READY_FOR_PICKUP));
        stats.put("activeBorrowedOrdersCount", borrowOrderRepository.countByStatus(BorrowOrderStatus.BORROWED));

        stats.put("borrowingItemsCount", borrowDetailRepository.countByStatus(BorrowDetailStatus.BORROWING));
        stats.put("overdueItemsCount", borrowDetailRepository.countByStatus(BorrowDetailStatus.OVERDUE));
        stats.put("pendingReturnTicketsCount", returnTicketRepository.countByStatus(ReturnTicketStatus.PENDING_RETURN));

        stats.put("unpaidFinesTotal", fineRepository.sumTotalAmountByStatus(FineStatus.UNPAID));
        stats.put("collectedFinesTotal", fineRepository.sumTotalAmountByStatus(FineStatus.PAID));

        List<Map<String, Object>> topBooks = borrowDetailRepository.findTopBorrowedBooks(PageRequest.of(0, 5))
                .stream()
                .map(row -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("bookId", row[0]);
                    item.put("title", row[2]);
                    item.put("author", row[3]);
                    item.put("category", row[4]);
                    item.put("borrowCount", row[5]);
                    return item;
                })
                .toList();
        stats.put("topBorrowedBooks", topBooks);

        return ResponseEntity.ok(ApiResponse.success("Số liệu tổng quan hệ thống thư viện", stats));
    }

    private Optional<BorrowOrder> resolveBorrowOrder(String rawInput) {
        String extractedCode = extractQrTargetCode(rawInput);
        Optional<BorrowOrder> byCode = borrowOrderRepository.findByOrderCode(extractedCode);
        if (byCode.isPresent()) {
            return byCode;
        }
        Long numericOrderId = extractNumericOrderId(rawInput);
        if (numericOrderId != null) {
            return borrowOrderRepository.findById(numericOrderId);
        }
        return Optional.empty();
    }

    private String extractQrTargetCode(String rawInput) {
        if (rawInput == null) {
            return "";
        }
        String trimmed = rawInput.trim();
        if (trimmed.contains("ticketCode\":\"")) {
            int start = trimmed.indexOf("ticketCode\":\"") + 13;
            int end = trimmed.indexOf("\"", start);
            if (start > 12 && end > start) {
                return trimmed.substring(start, end).trim();
            }
        }
        if (trimmed.contains("orderCode\":\"")) {
            int start = trimmed.indexOf("orderCode\":\"") + 12;
            int end = trimmed.indexOf("\"", start);
            if (start > 11 && end > start) {
                return trimmed.substring(start, end).trim();
            }
        }
        Matcher matcher = QR_CODE_PATTERN.matcher(trimmed);
        if (matcher.find()) {
            return matcher.group(1).toUpperCase();
        }
        return trimmed;
    }

    private Long extractNumericOrderId(String rawInput) {
        if (rawInput == null) {
            return null;
        }
        Matcher matcher = QR_ORDER_ID_PATTERN.matcher(rawInput);
        if (matcher.find()) {
            try {
                return Long.parseLong(matcher.group(1));
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        return null;
    }

    /**
     * API gửi email thử nghiệm trực tiếp để kiểm tra cấu hình SMTP (MAIL_USERNAME / MAIL_PASSWORD).
     * Hỗ trợ 4 loại mẫu: ORDER_READY, DUE_REMINDER, OVERDUE, RETURN_CONFIRMATION.
     */
    @PostMapping("/mail/test")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> sendTestEmail(
            @RequestParam String to,
            @RequestParam(defaultValue = "ORDER_READY") String type
    ) {
        if (to == null || to.isBlank()) {
            throw new BadRequestException("Vui lòng truyền địa chỉ email người nhận (tham số to)");
        }
        String qrDataUri = null;
        if ("ORDER_READY".equalsIgnoreCase(type)) {
            try {
                qrDataUri = "data:image/png;base64,"
                        + qrService.generateBorrowQrBase64("OD-TEST-1001", "sv2026", List.of("Giáo Trình Cấu Trúc Dữ Liệu & Giải Thuật"));
            } catch (Exception ignored) {
                qrDataUri = null;
            }
        }
        try {
            emailService.sendTestEmailSync(to.trim(), type, qrDataUri);
            return ResponseEntity.ok(ApiResponse.success(
                    "Đã gửi email thử nghiệm (" + type.toUpperCase() + ") thành công tới " + to.trim(),
                    Map.of("sent", true, "to", to.trim(), "type", type.toUpperCase())
            ));
        } catch (IllegalStateException | IllegalArgumentException ex) {
            throw new BadRequestException(ex.getMessage());
        } catch (Exception ex) {
            throw new BadRequestException("Gửi email thất bại: " + ex.getMessage());
        }
    }

    /**
     * API kích hoạt thủ công tiến trình quét & gửi email nhắc hạn / cảnh báo quá hạn
     * mà không cần đợi tới 08:00 / 08:30 sáng.
     */
    @PostMapping("/mail/trigger-reminders")
    @PreAuthorize("hasAnyRole('LIBRARIAN', 'ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> triggerReminderEmails() {
        if (!emailService.isSmtpConfigured()) {
            throw new BadRequestException(
                    "Chưa cấu hình biến môi trường MAIL_USERNAME và MAIL_PASSWORD (Gmail App Password)");
        }
        LocalDate today = LocalDate.now();
        int dueTomorrowSent = reminderScheduler.processDueRemindersForDate(today.plusDays(1), 1);
        int dueTodaySent = reminderScheduler.processDueRemindersForDate(today, 0);
        int overdueSent = reminderScheduler.processOverdueBooks(today);

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("dueTomorrowEmails", dueTomorrowSent);
        summary.put("dueTodayEmails", dueTodaySent);
        summary.put("overdueEmails", overdueSent);
        summary.put("totalSent", dueTomorrowSent + dueTodaySent + overdueSent);

        return ResponseEntity.ok(ApiResponse.success("Đã chạy tiến trình quét và gửi email nhắc hạn / quá hạn", summary));
    }

    @Data
    public static class HandoverRequest {
        private List<BorrowService.BorrowConditionItem> items;
    }
}
