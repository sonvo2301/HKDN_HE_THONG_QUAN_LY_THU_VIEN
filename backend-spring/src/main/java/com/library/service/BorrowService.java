package com.library.service;

import com.library.common.exception.BadRequestException;
import com.library.common.exception.ResourceNotFoundException;
import com.library.entity.Book;
import com.library.entity.BookCopy;
import com.library.entity.BorrowDetail;
import com.library.entity.BorrowOrder;
import com.library.entity.Fine;
import com.library.entity.ReturnDetail;
import com.library.entity.ReturnTicket;
import com.library.entity.User;
import com.library.enums.BookCondition;
import com.library.enums.BookCopyStatus;
import com.library.enums.BorrowDetailStatus;
import com.library.enums.BorrowOrderStatus;
import com.library.enums.CampusCode;
import com.library.enums.FineStatus;
import com.library.enums.PaymentMethod;
import com.library.enums.ReturnTicketStatus;
import com.library.enums.Role;
import com.library.repository.BookCopyRepository;
import com.library.repository.BorrowDetailRepository;
import com.library.repository.BorrowOrderRepository;
import com.library.repository.FineRepository;
import com.library.repository.ReturnDetailRepository;
import com.library.repository.ReturnTicketRepository;
import com.library.repository.UserRepository;
import com.library.util.EmailTemplateHelper;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Service xử lý toàn bộ nghiệp vụ Mượn sách, Tính hạn trả và Gia hạn trực tuyến
 * - Kiểm tra nợ phạt UNPAID, hạn mức tối đa 20 cuốn/sinh viên và chống đặt
 * trùng đầu sách
 * - Phối hợp với BookService thực hiện khóa bi quan (Pessimistic Lock) trừ/hoàn
 * tồn kho
 * - Tính toán hạn trả tiêu chuẩn (45 ngày) và gia hạn (+45 ngày, tối đa 1 lần)
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class BorrowService {

    public static final int MAX_ACTIVE_BOOKS_PER_STUDENT = 20;
    public static final int STANDARD_BORROW_DAYS = 45;
    public static final int MAX_RENEWAL_COUNT = 1;
    public static final int RENEWAL_EXTENSION_DAYS = 45;
    public static final BigDecimal ONLINE_RENEWAL_FEE_PER_BOOK = BigDecimal.valueOf(10000);
    public static final BigDecimal DESK_LATE_FEE_PER_DAY = BigDecimal.valueOf(5000);

    private final BorrowOrderRepository borrowOrderRepository;
    private final BorrowDetailRepository borrowDetailRepository;
    private final BookCopyRepository bookCopyRepository;
    private final FineRepository fineRepository;
    private final ReturnDetailRepository returnDetailRepository;
    private final ReturnTicketRepository returnTicketRepository;
    private final UserRepository userRepository;
    private final BookService bookService;
    private final QrService qrService;
    private final SimpMessagingTemplate messagingTemplate;

    @Autowired(required = false)
    private EmailService emailService;

    /**
     * Tạo đơn đặt mượn sách trực tuyến cho Sinh viên
     */
    @Transactional
    public Map<String, Object> createBorrowOrder(
            User currentUser,
            List<Long> bookIds,
            LocalDate pickupDate,
            String note) {
        return createBorrowOrder(currentUser, bookIds, pickupDate, null, note);
    }

    /**
     * Tạo đơn đặt mượn sách trực tuyến cho Sinh viên tại một cơ sở tiếp nhận xác định (CS1/CS2/CS3)
     */
    @Transactional
    public Map<String, Object> createBorrowOrder(
            User currentUser,
            List<Long> bookIds,
            LocalDate pickupDate,
            String pickupCampus,
            String note) {
        return createBorrowOrder(currentUser, bookIds, pickupDate, pickupCampus, null, note);
    }

    /**
     * Tạo đơn đặt mượn sách trực tuyến cho Sinh viên tại một cơ sở tiếp nhận và khung giờ xác định
     */
    @Transactional
    public Map<String, Object> createBorrowOrder(
            User currentUser,
            List<Long> bookIds,
            LocalDate pickupDate,
            String pickupCampus,
            String pickupTimeSlot,
            String note) {
        if (currentUser == null) {
            throw new BadRequestException("Vui lòng đăng nhập để đặt mượn sách");
        }

        String resolvedCampus;
        if (pickupCampus != null && !pickupCampus.isBlank()) {
            resolvedCampus = CampusCode.normalize(pickupCampus);
            if (resolvedCampus == null) {
                throw new BadRequestException("Cơ sở tiếp nhận không hợp lệ. Vui lòng chọn Cơ sở 1, Cơ sở 2 hoặc Cơ sở 3");
            }
        } else {
            resolvedCampus = CampusCode.resolveOrDefault(null, note);
        }

        // 1. Chặn đặt mượn nếu sinh viên còn khoản phạt chưa thanh toán (UNPAID)
        if (fineRepository.existsByUserIdAndStatus(currentUser.getId(), FineStatus.UNPAID)) {
            throw new BadRequestException(
                    "Bạn đang có khoản phạt chưa thanh toán. Vui lòng hoàn tất nộp phạt trước khi mượn sách mới");
        }

        // 1b. Chặn đặt mượn mới nếu đang có ít nhất 1 cuốn sách quá hạn chưa đóng phạt (hoặc quá 24h sau khi đóng phạt mà chưa gia hạn/trả)
        LocalDateTime now = LocalDateTime.now();
        List<BorrowDetail> blockingOverdue = findActivelyOverdueDetails(currentUser.getId(), now);
        if (!blockingOverdue.isEmpty()) {
            BigDecimal estimatedFine = blockingOverdue.stream()
                    .map(bd -> ReturnService.LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(bd.calculateUnpaidOverdueDays(now))))
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            throw new BadRequestException(String.format(
                    "Bạn đang có %d cuốn sách quá hạn (tạm tính %,d đ). Chức năng tạo đơn mượn mới bị tạm khóa cho tới khi bạn thanh toán phạt qua mã QR và gia hạn hoặc hoàn trả sách trong vòng 24 giờ.",
                    blockingOverdue.size(),
                    estimatedFine.longValue()
            ));
        }

        // 2. Kiểm tra ngày hẹn lấy sách hợp lệ (từ hôm nay đến tối đa 7 ngày tới) và khung giờ tiếp nhận
        LocalDate today = LocalDate.now();
        if (pickupDate.isBefore(today)) {
            throw new BadRequestException("Ngày hẹn lấy sách không được nhỏ hơn ngày hiện tại");
        }
        if (pickupDate.isAfter(today.plusDays(7))) {
            throw new BadRequestException("Ngày hẹn lấy sách chỉ được phép đặt trước tối đa 7 ngày");
        }
        validatePickupTimeSlot(pickupDate, resolvedCampus, pickupTimeSlot, note);

        List<Long> distinctBookIds = bookIds.stream().distinct().toList();

        // 3. Kiểm tra hạn mức mượn tối đa 20 cuốn cùng lúc của sinh viên
        long currentActiveCount = borrowDetailRepository.countActiveBorrowsByUser(
                currentUser.getId(),
                List.of(BorrowDetailStatus.BORROWING, BorrowDetailStatus.OVERDUE),
                List.of(BorrowOrderStatus.RETURNED, BorrowOrderStatus.CANCELLED));
        if (currentActiveCount + distinctBookIds.size() > MAX_ACTIVE_BOOKS_PER_STUDENT) {
            throw new BadRequestException(String.format(
                    "Mỗi sinh viên chỉ được mượn tối đa %d cuốn cùng lúc (Hiện đang giữ/đặt %d cuốn, yêu cầu thêm %d cuốn)",
                    MAX_ACTIVE_BOOKS_PER_STUDENT, currentActiveCount, distinctBookIds.size()));
        }

        // 4. Khởi tạo đơn mượn và tính hạn trả tiêu chuẩn
        String orderCode = generateOrderCode();
        LocalDate expectedDueDate = calculateStandardDueDate(pickupDate);

        BorrowOrder order = BorrowOrder.builder()
                .orderCode(orderCode)
                .user(currentUser)
                .pickupDate(pickupDate)
                .pickupCampus(resolvedCampus)
                .status(BorrowOrderStatus.NEW)
                .note(note)
                .build();

        List<Map<String, Object>> borrowedBooksInfo = new ArrayList<>();
        List<String> bookTitles = new ArrayList<>();

        // 5. Kiểm tra không mượn trùng sách đang giữ và trừ tồn kho đúng cơ sở bằng Pessimistic Write Lock
        for (Long bookId : distinctBookIds) {
            boolean alreadyHolding = borrowDetailRepository.existsActiveBookBorrowByUser(
                    currentUser.getId(),
                    bookId,
                    List.of(BorrowDetailStatus.BORROWING, BorrowDetailStatus.OVERDUE),
                    List.of(BorrowOrderStatus.RETURNED, BorrowOrderStatus.CANCELLED));
            if (alreadyHolding) {
                throw new BadRequestException("Bạn đang mượn hoặc đã đặt giữ cuốn sách ID=" + bookId + " rồi");
            }

            Book reservedBook = bookService.reserveBookForBorrow(bookId, resolvedCampus);

            BorrowDetail detail = BorrowDetail.builder()
                    .book(reservedBook)
                    .dueDate(expectedDueDate)
                    .renewalCount(0)
                    .status(BorrowDetailStatus.BORROWING)
                    .build();
            order.addDetail(detail);

            bookTitles.add(reservedBook.getTitle());
            Map<String, Object> bookInfo = new LinkedHashMap<>();
            bookInfo.put("id", reservedBook.getId());
            bookInfo.put("title", reservedBook.getTitle());
            bookInfo.put("documentCode", reservedBook.getDocumentCode() != null ? reservedBook.getDocumentCode() : "");
            bookInfo.put("shelfLocation", reservedBook.getShelfLocation() != null ? reservedBook.getShelfLocation().name() : "");
            bookInfo.put("pickupCampus", resolvedCampus);
            bookInfo.put("dueDate", expectedDueDate);
            borrowedBooksInfo.add(bookInfo);
        }

        BorrowOrder savedOrder = borrowOrderRepository.save(order);

        // 6. Sinh mã QR Base64 cho đơn mượn và phát thông báo WebSocket thời gian thực
        String qrBase64 = null;
        try {
            qrBase64 = "data:image/png;base64," +
                    qrService.generateBorrowQrBase64(savedOrder.getOrderCode(), currentUser.getUsername(), bookTitles);
        } catch (Exception ex) {
            try {
                qrBase64 = "data:image/png;base64," +
                        qrService.generateQrBase64FromContent(savedOrder.getOrderCode());
            } catch (Exception ignored) {
                qrBase64 = null;
            }
        }

        Map<String, Object> responseData = new LinkedHashMap<>();
        responseData.put("orderId", savedOrder.getId());
        responseData.put("orderCode", savedOrder.getOrderCode());
        responseData.put("status", savedOrder.getStatus().name());
        responseData.put("pickupDate", savedOrder.getPickupDate());
        responseData.put("pickupCampus", resolvedCampus);
        responseData.put("pickupCampusLabel", CampusCode.getFullAddress(resolvedCampus));
        responseData.put("expectedDueDate", expectedDueDate);
        responseData.put("qrCodeBase64", qrBase64);
        responseData.put("books", borrowedBooksInfo);

        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "NEW_BORROW_ORDER",
                "orderCode", savedOrder.getOrderCode(),
                "pickupCampus", resolvedCampus,
                "studentName", currentUser.getFullName(),
                "bookCount", borrowedBooksInfo.size()));

        return responseData;
    }

    /**
     * Tính hạn trả tiêu chuẩn (14 ngày kể từ ngày nhận sách)
     */
    public LocalDate calculateStandardDueDate(LocalDate pickupOrHandoverDate) {
        LocalDate baseDate = (pickupOrHandoverDate != null) ? pickupOrHandoverDate : LocalDate.now();
        return baseDate.plusDays(STANDARD_BORROW_DAYS);
    }

    /**
     * Tìm các cuốn sách đang mượn đã quá hạn và chưa nằm trong cửa sổ ân hạn 24h sau khi đóng phạt.
     */
    public List<BorrowDetail> findActivelyOverdueDetails(Long userId, LocalDateTime now) {
        if (userId == null) return List.of();
        LocalDateTime checkTime = (now != null) ? now : LocalDateTime.now();
        return borrowDetailRepository.findByBorrowOrderUserIdOrderByCreatedAtDesc(userId).stream()
                .filter(bd -> bd.getBorrowOrder() != null
                        && bd.getBorrowOrder().getStatus() == BorrowOrderStatus.BORROWED
                        && (bd.getStatus() == BorrowDetailStatus.BORROWING || bd.getStatus() == BorrowDetailStatus.OVERDUE)
                        && bd.isActivelyOverdueBlocking(checkTime))
                .toList();
    }

    /**
     * Xác nhận đóng phạt quá hạn trực tuyến thành công:
     * Mở cửa sổ ân hạn 24 giờ để sinh viên chủ động gia hạn hoặc trả sách; nếu quá 24h không xử lý sẽ tiếp tục khóa & tính phạt mới.
     */
    @Transactional
    public Map<String, Object> settleOverdueFineOnline(
            Long userId,
            List<Long> borrowDetailIds,
            String paymentTag
    ) {
        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();
        LocalDateTime graceUntil = now.plusHours(24);

        List<BorrowDetail> targets;
        if (borrowDetailIds == null || borrowDetailIds.isEmpty()) {
            targets = findActivelyOverdueDetails(userId, now);
        } else {
            List<BorrowDetail> loaded = borrowDetailRepository.findAllById(borrowDetailIds);
            targets = loaded.stream()
                    .filter(bd -> bd.getBorrowOrder() != null
                            && bd.getBorrowOrder().getUser() != null
                            && bd.getBorrowOrder().getUser().getId().equals(userId)
                            && bd.getBorrowOrder().getStatus() == BorrowOrderStatus.BORROWED
                            && bd.isActivelyOverdueBlocking(now))
                    .toList();
        }

        if (targets.isEmpty()) {
            throw new BadRequestException("Không có khoản phạt quá hạn nào cần thanh toán hoặc đã được xử lý trước đó");
        }

        BigDecimal totalAmount = BigDecimal.ZERO;
        List<String> fineCodes = new ArrayList<>();
        List<Long> settledIds = new ArrayList<>();

        for (BorrowDetail bd : targets) {
            int unpaidDays = bd.calculateUnpaidOverdueDays(now);
            if (unpaidDays <= 0) continue;

            BigDecimal lateFee = ReturnService.LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(unpaidDays));
            totalAmount = totalAmount.add(lateFee);
            settledIds.add(bd.getId());

            bd.setOverdueFinePaidAt(now);
            bd.setOverdueGraceUntil(graceUntil);
            bd.setFinePaidUntilDate(today);
            borrowDetailRepository.save(bd);

            Optional<Fine> existingUnpaid = fineRepository.findByBorrowDetailIdAndStatus(bd.getId(), FineStatus.UNPAID);
            if (existingUnpaid.isPresent()) {
                Fine f = existingUnpaid.get();
                f.setOverdueDays(unpaidDays);
                f.setLateFee(lateFee);
                f.setTotalAmount(lateFee.add(f.getDamageFee() != null ? f.getDamageFee() : BigDecimal.ZERO));
                f.setStatus(FineStatus.PAID);
                f.setPaymentMethod(PaymentMethod.TRANSFER);
                f.setPaymentDate(now);
                f.setNote(paymentTag);
                fineRepository.save(f);
                fineCodes.add(f.getFineCode());
            } else {
                String fineCode = generateOnlineFineCode();
                Fine f = Fine.builder()
                        .fineCode(fineCode)
                        .user(bd.getBorrowOrder().getUser())
                        .borrowDetail(bd)
                        .overdueDays(unpaidDays)
                        .lateFee(lateFee)
                        .damageFee(BigDecimal.ZERO)
                        .totalAmount(lateFee)
                        .status(FineStatus.PAID)
                        .paymentMethod(PaymentMethod.TRANSFER)
                        .paymentDate(now)
                        .note(paymentTag + " · Ân hạn gia hạn/trả sách đến " + graceUntil.format(DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm")))
                        .build();
                fineRepository.save(f);
                fineCodes.add(fineCode);
            }
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("paidAt", now);
        result.put("graceUntil", graceUntil);
        result.put("totalAmount", totalAmount);
        result.put("fineCodes", fineCodes);
        result.put("settledBorrowDetailIds", settledIds);

        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "OVERDUE_FINE_PAID",
                "userId", userId,
                "totalAmount", totalAmount));

        return result;
    }

    private String generateOnlineFineCode() {
        String datePart = LocalDate.now().format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        for (int i = 0; i < 10; i++) {
            String candidate = "FN-QR-" + datePart + "-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase(Locale.ROOT);
            if (!fineRepository.existsByFineCode(candidate)) {
                return candidate;
            }
        }
        return "FN-QR-" + System.currentTimeMillis();
    }

    /**
     * Gia hạn sách trực tuyến (+45 ngày, tối đa 1 lần; chặn toàn bộ nếu còn sách quá hạn chưa đóng phạt)
     */
    @Transactional
    public Map<String, Object> renewBorrowedBook(Long borrowDetailId, User currentUser) {
        BorrowDetail detail = borrowDetailRepository.findById(borrowDetailId)
                .orElseThrow(() -> new ResourceNotFoundException("Chi tiết mượn sách", "id", borrowDetailId));

        if (!detail.getBorrowOrder().getUser().getId().equals(currentUser.getId())) {
            throw new BadRequestException("Bạn không có quyền gia hạn cuốn sách của người khác");
        }

        if (detail.getBorrowOrder().getStatus() != BorrowOrderStatus.BORROWED) {
            throw new BadRequestException("Chỉ có thể gia hạn sách thuộc đơn đã bàn giao (Đang mượn)");
        }

        if (returnDetailRepository.existsByBorrowDetailIdAndReturnTicketStatus(
                detail.getId(), ReturnTicketStatus.PENDING_RETURN)) {
            throw new BadRequestException(
                    "Cuốn sách này đang nằm trong một phiếu hẹn trả chờ quét. Vui lòng hủy phiếu hẹn trả trước nếu muốn gia hạn");
        }

        if (fineRepository.existsByUserIdAndStatus(currentUser.getId(), FineStatus.UNPAID)) {
            throw new BadRequestException(
                    "Bạn đang có khoản phạt chưa thanh toán. Toàn bộ tính năng gia hạn bị khóa cho tới khi hoàn tất đóng phạt");
        }

        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();

        List<BorrowDetail> blockingOverdue = findActivelyOverdueDetails(currentUser.getId(), now);
        if (!blockingOverdue.isEmpty()) {
            throw new BadRequestException(String.format(
                    "Bạn đang có %d cuốn sách quá hạn chưa đóng phạt. Vui lòng thanh toán phạt qua mã QR trước khi thực hiện gia hạn bất kỳ cuốn sách nào",
                    blockingOverdue.size()));
        }

        boolean inGraceWindow = detail.getStatus() == BorrowDetailStatus.OVERDUE && detail.isOverdueGraceActive(now);
        if (detail.getStatus() != BorrowDetailStatus.BORROWING && !inGraceWindow) {
            throw new BadRequestException("Chỉ có thể gia hạn sách đang ở trạng thái Đang mượn hoặc đã đóng phạt trong vòng 24 giờ");
        }

        if (detail.getDueDate() != null && detail.getDueDate().isBefore(today) && !detail.isOverdueGraceActive(now)) {
            throw new BadRequestException(
                    "Sách đã quá hạn trả hoặc đã hết 24 giờ ân hạn sau khi đóng phạt. Vui lòng thanh toán phạt qua QR hoặc mang sách lên quầy");
        }

        if (detail.getRenewalCount() >= MAX_RENEWAL_COUNT) {
            throw new BadRequestException(
                    "Cuốn sách này đã đạt giới hạn gia hạn tối đa (" + MAX_RENEWAL_COUNT + " lần)");
        }

        LocalDate oldDueDate = detail.getDueDate() != null ? detail.getDueDate() : today;
        LocalDate newDueDate = oldDueDate.isBefore(today)
                ? today.plusDays(RENEWAL_EXTENSION_DAYS)
                : oldDueDate.plusDays(RENEWAL_EXTENSION_DAYS);

        // Hướng 3B: giữ nguyên ngày mượn ban đầu (createdAt), cộng dồn +45 ngày từ hạn trả cũ
        detail.setDueDate(newDueDate);
        detail.setRenewalCount(detail.getRenewalCount() + 1);
        detail.setStatus(BorrowDetailStatus.BORROWING);
        detail.setOverdueFinePaidAt(null);
        detail.setOverdueGraceUntil(null);
        detail.setFinePaidUntilDate(null);
        borrowDetailRepository.save(detail);

        Map<String, Object> responseData = new LinkedHashMap<>();
        responseData.put("borrowDetailId", detail.getId());
        responseData.put("bookTitle", detail.getBook().getTitle());
        responseData.put("oldDueDate", oldDueDate);
        responseData.put("newDueDate", newDueDate);
        responseData.put("renewalCount", detail.getRenewalCount());
        responseData.put("remainingRenewals", Math.max(0, MAX_RENEWAL_COUNT - detail.getRenewalCount()));

        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "BOOK_RENEWED",
                "borrowDetailId", detail.getId(),
                "renewalCount", detail.getRenewalCount()));

        return responseData;
    }

    /**
     * Kiểm tra điều kiện danh sách sách được chọn để gia hạn online (+45 ngày, tối đa 2 lần, phí 10.000đ/cuốn)
     */
    public List<BorrowDetail> validateOnlineRenewalCandidates(User currentUser, List<Long> borrowDetailIds) {
        if (currentUser == null || currentUser.getId() == null) {
            throw new BadRequestException("Vui lòng đăng nhập để gia hạn sách");
        }
        if (borrowDetailIds == null || borrowDetailIds.isEmpty()) {
            throw new BadRequestException("Vui lòng chọn ít nhất 1 cuốn sách cần gia hạn");
        }
        if (fineRepository.existsByUserIdAndStatus(currentUser.getId(), FineStatus.UNPAID)) {
            throw new BadRequestException(
                    "Bạn đang có khoản phạt chưa thanh toán. Vui lòng thanh toán phạt trước khi gia hạn sách");
        }

        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();
        List<BorrowDetail> blockingOverdue = findActivelyOverdueDetails(currentUser.getId(), now);
        if (!blockingOverdue.isEmpty()) {
            throw new BadRequestException(String.format(
                    "Bạn đang có %d cuốn sách quá hạn chưa đóng phạt. Vui lòng thanh toán phạt trước khi gia hạn",
                    blockingOverdue.size()));
        }

        List<Long> distinctIds = borrowDetailIds.stream()
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        List<BorrowDetail> details = borrowDetailRepository.findAllById(distinctIds);
        if (details.size() != distinctIds.size()) {
            throw new BadRequestException("Có cuốn sách không tồn tại trong danh sách đang mượn");
        }

        for (BorrowDetail detail : details) {
            if (detail.getBorrowOrder() == null
                    || detail.getBorrowOrder().getUser() == null
                    || !detail.getBorrowOrder().getUser().getId().equals(currentUser.getId())) {
                throw new BadRequestException("Bạn không có quyền gia hạn cuốn sách của người khác");
            }
            if (detail.getBorrowOrder().getStatus() != BorrowOrderStatus.BORROWED) {
                throw new BadRequestException("Chỉ có thể gia hạn sách đang ở trạng thái Đang mượn");
            }
            if (returnDetailRepository.existsByBorrowDetailIdAndReturnTicketStatus(
                    detail.getId(), ReturnTicketStatus.PENDING_RETURN)) {
                throw new BadRequestException("Sách '" + detail.getBook().getTitle()
                        + "' đang nằm trong phiếu hẹn trả chờ quét. Vui lòng hủy phiếu trước nếu muốn gia hạn online");
            }
            boolean inGraceWindow = detail.getStatus() == BorrowDetailStatus.OVERDUE && detail.isOverdueGraceActive(now);
            if (detail.getStatus() != BorrowDetailStatus.BORROWING && !inGraceWindow) {
                throw new BadRequestException("Sách '" + detail.getBook().getTitle() + "' không ở trạng thái có thể gia hạn");
            }
            if (detail.getDueDate() != null && detail.getDueDate().isBefore(today) && !detail.isOverdueGraceActive(now)) {
                throw new BadRequestException("Sách '" + detail.getBook().getTitle() + "' đã quá hạn trả, vui lòng đóng phạt trước");
            }
            if (detail.getRenewalCount() >= MAX_RENEWAL_COUNT) {
                throw new BadRequestException("Sách '" + detail.getBook().getTitle()
                        + "' đã đạt giới hạn gia hạn tối đa (" + MAX_RENEWAL_COUNT + " lần)");
            }
        }
        return details;
    }

    /**
     * Hoàn tất gia hạn online sau khi đã nhận thanh toán VietQR/SePay (10.000đ/cuốn -> +45 ngày, cập nhật ngày mượn mới & ngày trả mới)
     */
    @Transactional
    public Map<String, Object> completeOnlineRenewalBatch(
            Long userId,
            List<Long> borrowDetailIds,
            String paymentTag
    ) {
        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();

        List<BorrowDetail> details = borrowDetailRepository.findAllById(borrowDetailIds).stream()
                .filter(bd -> bd.getBorrowOrder() != null
                        && bd.getBorrowOrder().getUser() != null
                        && bd.getBorrowOrder().getUser().getId().equals(userId)
                        && bd.getBorrowOrder().getStatus() == BorrowOrderStatus.BORROWED
                        && (bd.getStatus() == BorrowDetailStatus.BORROWING || bd.getStatus() == BorrowDetailStatus.OVERDUE)
                        && bd.getRenewalCount() < MAX_RENEWAL_COUNT)
                .toList();

        if (details.isEmpty()) {
            throw new BadRequestException("Không có sách hợp lệ để gia hạn hoặc đã được gia hạn trước đó");
        }

        List<Map<String, Object>> renewedItems = new ArrayList<>();
        List<String> receiptCodes = new ArrayList<>();
        BigDecimal totalFee = BigDecimal.ZERO;

        for (BorrowDetail detail : details) {
            LocalDate oldDueDate = detail.getDueDate() != null ? detail.getDueDate() : today;
            LocalDate newDueDate = oldDueDate.isBefore(today)
                    ? today.plusDays(RENEWAL_EXTENSION_DAYS)
                    : oldDueDate.plusDays(RENEWAL_EXTENSION_DAYS);

            // Hướng 3B: giữ nguyên ngày mượn ban đầu (createdAt), cộng dồn +45 ngày từ hạn trả cũ
            detail.setDueDate(newDueDate);
            detail.setRenewalCount(detail.getRenewalCount() + 1);
            detail.setStatus(BorrowDetailStatus.BORROWING);
            detail.setOverdueFinePaidAt(null);
            detail.setOverdueGraceUntil(null);
            detail.setFinePaidUntilDate(null);
            borrowDetailRepository.save(detail);

            totalFee = totalFee.add(ONLINE_RENEWAL_FEE_PER_BOOK);
            String fineCode = generateOnlineFineCode();
            String bookTitle = detail.getBook() != null ? detail.getBook().getTitle() : "Tài liệu thư viện";
            Fine feeReceipt = Fine.builder()
                    .fineCode(fineCode)
                    .user(detail.getBorrowOrder().getUser())
                    .borrowDetail(detail)
                    .overdueDays(0)
                    .lateFee(BigDecimal.ZERO)
                    .damageFee(ONLINE_RENEWAL_FEE_PER_BOOK)
                    .totalAmount(ONLINE_RENEWAL_FEE_PER_BOOK)
                    .status(FineStatus.PAID)
                    .paymentMethod(PaymentMethod.TRANSFER)
                    .paymentDate(now)
                    .note(paymentTag + " · Phí gia hạn online (+45 ngày) - " + bookTitle)
                    .build();
            fineRepository.save(feeReceipt);
            receiptCodes.add(fineCode);

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("borrowDetailId", detail.getId());
            item.put("title", bookTitle);
            item.put("newBorrowDate", today);
            item.put("oldDueDate", oldDueDate);
            item.put("newDueDate", newDueDate);
            item.put("renewalCount", detail.getRenewalCount());
            item.put("remainingRenewals", Math.max(0, MAX_RENEWAL_COUNT - detail.getRenewalCount()));
            renewedItems.add(item);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("paidAt", now);
        result.put("totalAmount", totalFee);
        result.put("receiptCodes", receiptCodes);
        result.put("renewedItems", renewedItems);
        return result;
    }

    /**
     * Lấy danh sách chi tiết sách thuộc các đơn còn hiệu lực (chưa hoàn tất toàn
     * đơn / chưa hủy).
     * Các cuốn đã trả lẻ trong đơn trả một phần vẫn được trả về với status RETURNED
     * để UI hiển thị "Đã trả thành công".
     */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> getMyActiveLoans(User currentUser) {
        List<BorrowDetail> details = borrowDetailRepository
                .findByBorrowOrderUserIdOrderByCreatedAtDesc(currentUser.getId());
        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();
        boolean hasUnpaidFine = fineRepository.existsByUserIdAndStatus(currentUser.getId(), FineStatus.UNPAID);
        boolean hasAnyBlockingOverdue = details.stream()
                .anyMatch(bd -> bd.getBorrowOrder() != null
                        && bd.getBorrowOrder().getStatus() == BorrowOrderStatus.BORROWED
                        && (bd.getStatus() == BorrowDetailStatus.BORROWING || bd.getStatus() == BorrowDetailStatus.OVERDUE)
                        && bd.isActivelyOverdueBlocking(now));
        boolean isBlockedByOverdue = hasUnpaidFine || hasAnyBlockingOverdue;

        return details.stream()
                .filter(bd -> bd.getBorrowOrder() != null
                        && bd.getBorrowOrder().getStatus() != BorrowOrderStatus.RETURNED
                        && bd.getBorrowOrder().getStatus() != BorrowOrderStatus.CANCELLED)
                .map(bd -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    String pickupCampus = CampusCode.resolveOrDefault(
                            bd.getBorrowOrder().getPickupCampus(), bd.getBorrowOrder().getNote());
                    boolean isBorrowedOrder = bd.getBorrowOrder().getStatus() == BorrowOrderStatus.BORROWED;
                    int unpaidOverdueDays = isBorrowedOrder ? bd.calculateUnpaidOverdueDays(now) : 0;
                    BigDecimal unpaidFine = ReturnService.LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(unpaidOverdueDays));
                    boolean graceActive = isBorrowedOrder && bd.isOverdueByDate(today) && bd.isOverdueGraceActive(now);
                    boolean graceExpired = isBorrowedOrder && bd.isOverdueByDate(today) && bd.isOverdueGraceExpired(now);
                    boolean activelyOverdue = unpaidOverdueDays > 0;
                    boolean hasPendingReturnTicket = returnDetailRepository.existsByBorrowDetailIdAndReturnTicketStatus(
                            bd.getId(), ReturnTicketStatus.PENDING_RETURN);
                    boolean canRenew = isBorrowedOrder
                            && !isBlockedByOverdue
                            && !hasPendingReturnTicket
                            && bd.getRenewalCount() < MAX_RENEWAL_COUNT
                            && ((bd.getStatus() == BorrowDetailStatus.BORROWING && !bd.isOverdueByDate(today))
                                    || graceActive);

                    item.put("borrowDetailId", bd.getId());
                    item.put("orderCode", bd.getBorrowOrder().getOrderCode());
                    item.put("orderStatus", bd.getBorrowOrder().getStatus().name());
                    item.put("pickupCampus", pickupCampus);
                    item.put("campus", CampusCode.getFullAddress(pickupCampus));
                    item.put("bookId", bd.getBook().getId());
                    item.put("documentCode", bd.getBook().getDocumentCode());
                    item.put("category", bd.getBook().getCategory());
                    item.put("shelfLocation", bd.getBook().getShelfLocation() != null ? bd.getBook().getShelfLocation().name() : null);
                    item.put("bookCopyId", bd.getBookCopyId());
                    item.put("copyCode", bd.getCopyCode());
                    item.put("copyNumber", bd.getCopyNumber());
                    item.put("copyCampus", bd.getCopyCampus());
                    item.put("title", bd.getBook().getTitle());
                    item.put("author", bd.getBook().getAuthor());
                    item.put("coverImage", bd.getBook().getCoverImage());
                    item.put("borrowDate", bd.getCreatedAt().toLocalDate());
                    item.put("dueDate", bd.getDueDate());
                    item.put("actualReturnDate", bd.getActualReturnDate());
                    item.put("renewalCount", bd.getRenewalCount());
                    item.put("canRenew", canRenew);
                    item.put("status", bd.getStatus().name());
                    item.put("borrowCondition", bd.getBorrowCondition().name());
                    item.put("borrowConditions", bd.getBorrowConditionList().stream().map(Enum::name).toList());
                    item.put("borrowConditionNote", bd.getBorrowConditionNote());
                    item.put("unpaidOverdueDays", unpaidOverdueDays);
                    item.put("fineAmount", unpaidFine);
                    item.put("finePaidUntilDate", bd.getFinePaidUntilDate());
                    item.put("overdueFinePaidAt", bd.getOverdueFinePaidAt());
                    item.put("overdueGraceUntil", bd.getOverdueGraceUntil());
                    item.put("overdueGraceActive", graceActive);
                    item.put("overdueGraceExpired", graceExpired);
                    item.put("activelyOverdue", activelyOverdue);
                    item.put("blockedByOverdue", isBlockedByOverdue);
                    return item;
                })
                .toList();
    }

    /**
     * Lấy danh sách các đơn mượn của sinh viên đang đăng nhập kèm mã QR riêng cho
     * từng đơn chờ nhận
     */
    @Transactional(readOnly = true)
    public List<BorrowOrder> getMyOrders(User currentUser) {
        List<BorrowOrder> orders = borrowOrderRepository.findByUserIdOrderByCreatedAtDesc(currentUser.getId());
        String fallbackStudentCode = currentUser.getUsername();

        // Nạp một lần toàn bộ ReturnDetail đã hoàn tất & biên lai Fine của sinh viên để đối soát phí hư hại/trễ hạn
        List<Long> allDetailIds = new ArrayList<>();
        for (BorrowOrder order : orders) {
            if (order.getBorrowDetails() != null) {
                for (BorrowDetail bd : order.getBorrowDetails()) {
                    if (bd != null && bd.getId() != null) {
                        allDetailIds.add(bd.getId());
                    }
                }
            }
        }

        Map<Long, List<ReturnDetail>> completedReturnsByDetailId = new HashMap<>();
        Map<Long, Integer> detailCountByTicketId = new HashMap<>();
        Map<Long, Integer> damagedDetailCountByTicketId = new HashMap<>();
        Map<Long, Integer> overdueDetailCountByTicketId = new HashMap<>();
        if (!allDetailIds.isEmpty()) {
            List<ReturnDetail> returnDetails = returnDetailRepository.findByBorrowDetailIdInAndReturnTicketStatus(
                    allDetailIds, ReturnTicketStatus.COMPLETED);
            for (ReturnDetail rd : returnDetails) {
                BorrowDetail rdBorrow = rd.getBorrowDetail();
                if (rdBorrow != null && rdBorrow.getId() != null) {
                    completedReturnsByDetailId
                            .computeIfAbsent(rdBorrow.getId(), k -> new ArrayList<>())
                            .add(rd);
                }
                if (rd.getReturnTicket() != null && rd.getReturnTicket().getId() != null) {
                    Long ticketId = rd.getReturnTicket().getId();
                    detailCountByTicketId.merge(ticketId, 1, Integer::sum);

                    boolean rdHasDamage = (rd.getDamageFee() != null && rd.getDamageFee().compareTo(BigDecimal.ZERO) > 0)
                            || (rdBorrow != null && rdBorrow.getStatus() == BorrowDetailStatus.LOST);
                    if (rdHasDamage) {
                        damagedDetailCountByTicketId.merge(ticketId, 1, Integer::sum);
                    }

                    boolean rdIsOverdue = rdBorrow != null
                            && rdBorrow.getDueDate() != null
                            && rdBorrow.getActualReturnDate() != null
                            && rdBorrow.getActualReturnDate().toLocalDate().isAfter(rdBorrow.getDueDate());
                    if (rdIsOverdue) {
                        overdueDetailCountByTicketId.merge(ticketId, 1, Integer::sum);
                    }
                }
            }
        }

        List<Fine> penaltyFines = fineRepository.findByUserIdOrderByCreatedAtDesc(currentUser.getId()).stream()
                .filter(f -> f != null && (f.getNote() == null || !f.getNote().contains("Phí gia hạn online")))
                .toList();

        Map<Long, List<Fine>> finesByDetailId = new HashMap<>();
        Map<Long, List<Fine>> ticketWideFinesByTicketId = new HashMap<>();
        for (Fine fine : penaltyFines) {
            if (fine.getBorrowDetail() != null && fine.getBorrowDetail().getId() != null) {
                finesByDetailId.computeIfAbsent(fine.getBorrowDetail().getId(), k -> new ArrayList<>()).add(fine);
            } else if (fine.getReturnTicket() != null && fine.getReturnTicket().getId() != null) {
                ticketWideFinesByTicketId
                        .computeIfAbsent(fine.getReturnTicket().getId(), k -> new ArrayList<>())
                        .add(fine);
            }
        }

        for (BorrowOrder order : orders) {
            initializeOrderAssociations(order);
            populateReturnedDetailReceipts(
                    order,
                    completedReturnsByDetailId,
                    finesByDetailId,
                    ticketWideFinesByTicketId,
                    detailCountByTicketId,
                    damagedDetailCountByTicketId,
                    overdueDetailCountByTicketId);
            BorrowOrderStatus status = order.getStatus();
            if (status != BorrowOrderStatus.RETURNED
                    && status != BorrowOrderStatus.CANCELLED) {
                try {
                    List<String> titles = order.getBorrowDetails() != null
                            ? order.getBorrowDetails().stream()
                                    .map(d -> d.getBook() != null ? d.getBook().getTitle() : null)
                                    .filter(Objects::nonNull)
                                    .toList()
                            : List.of();
                    String studentCode = order.getUser() != null && order.getUser().getUsername() != null
                            ? order.getUser().getUsername()
                            : fallbackStudentCode;
                    order.setQrCodeBase64(qrService.generateBorrowQrBase64(order.getOrderCode(), studentCode, titles));
                } catch (Exception ignored) {
                    // Nếu tạo ảnh QR lỗi thì vẫn trả về danh sách đơn bình thường
                }
            }
        }
        return orders;
    }

    private void populateReturnedDetailReceipts(
            BorrowOrder order,
            Map<Long, List<ReturnDetail>> completedReturnsByDetailId,
            Map<Long, List<Fine>> finesByDetailId,
            Map<Long, List<Fine>> ticketWideFinesByTicketId,
            Map<Long, Integer> detailCountByTicketId,
            Map<Long, Integer> damagedDetailCountByTicketId,
            Map<Long, Integer> overdueDetailCountByTicketId) {
        if (order == null || order.getBorrowDetails() == null) {
            return;
        }
        for (BorrowDetail detail : order.getBorrowDetails()) {
            if (detail == null) continue;
            boolean isReturned = detail.getStatus() == BorrowDetailStatus.RETURNED
                    || detail.getStatus() == BorrowDetailStatus.LOST
                    || order.getStatus() == BorrowOrderStatus.RETURNED;
            if (!isReturned) continue;

            List<ReturnDetail> detailReturns = new ArrayList<>(
                    completedReturnsByDetailId.getOrDefault(detail.getId(), List.of()));
            detailReturns.sort(Comparator.comparing(rd -> rd.getId() != null ? rd.getId() : 0L));
            ReturnDetail latestRd = detailReturns.isEmpty() ? null : detailReturns.get(detailReturns.size() - 1);

            BigDecimal rdDamage = BigDecimal.ZERO;
            for (ReturnDetail r : detailReturns) {
                if (r.getDamageFee() != null) {
                    rdDamage = rdDamage.add(r.getDamageFee());
                }
            }
            boolean itemHasDamage = rdDamage.compareTo(BigDecimal.ZERO) > 0
                    || detail.getStatus() == BorrowDetailStatus.LOST;

            int overdueDays = 0;
            LocalDateTime actualReturn = detail.getActualReturnDate();
            if (detail.getDueDate() != null && actualReturn != null) {
                LocalDate actualDate = actualReturn.toLocalDate();
                if (actualDate.isAfter(detail.getDueDate())) {
                    overdueDays = (int) java.time.temporal.ChronoUnit.DAYS.between(detail.getDueDate(), actualDate);
                }
            }

            // Gom tất cả biên lai Fine liên quan (loại trùng theo fineId, sắp xếp tăng dần theo thời gian)
            Map<Long, Fine> relatedMap = new LinkedHashMap<>();
            List<Fine> directFines = finesByDetailId.getOrDefault(detail.getId(), List.of());
            for (Fine f : directFines) {
                if (f.getId() != null) relatedMap.putIfAbsent(f.getId(), f);
            }

            BigDecimal attributedTicketLateSum = BigDecimal.ZERO;
            BigDecimal attributedTicketDamageSum = BigDecimal.ZERO;
            int attributedTicketOverdueDaysSum = 0;
            Set<Long> visitedTicketIds = new HashSet<>();
            for (ReturnDetail r : detailReturns) {
                if (r.getReturnTicket() == null || r.getReturnTicket().getId() == null) {
                    continue;
                }
                Long ticketId = r.getReturnTicket().getId();
                if (!visitedTicketIds.add(ticketId)) {
                    continue;
                }
                boolean isSingleBookTicket = detailCountByTicketId.getOrDefault(ticketId, 0) <= 1;
                List<Fine> ticketFines = ticketWideFinesByTicketId.getOrDefault(ticketId, List.of());
                for (Fine f : ticketFines) {
                    BigDecimal fLate = Objects.requireNonNullElse(f.getLateFee(), BigDecimal.ZERO);
                    BigDecimal fDamage = Objects.requireNonNullElse(f.getDamageFee(), BigDecimal.ZERO);
                    boolean fineHasLate = fLate.compareTo(BigDecimal.ZERO) > 0;
                    boolean fineHasDamage = fDamage.compareTo(BigDecimal.ZERO) > 0;

                    if (isSingleBookTicket) {
                        if (f.getId() != null) relatedMap.putIfAbsent(f.getId(), f);
                        attributedTicketLateSum = attributedTicketLateSum.add(fLate);
                        attributedTicketDamageSum = attributedTicketDamageSum.add(fDamage);
                        attributedTicketOverdueDaysSum += Objects.requireNonNullElse(f.getOverdueDays(), 0);
                    } else {
                        boolean matchDamage = fineHasDamage && itemHasDamage;
                        boolean matchLate = fineHasLate && overdueDays > 0;
                        if (matchDamage || matchLate) {
                            if (f.getId() != null) relatedMap.putIfAbsent(f.getId(), f);
                            if (matchDamage && damagedDetailCountByTicketId.getOrDefault(ticketId, 0) == 1) {
                                attributedTicketDamageSum = attributedTicketDamageSum.add(fDamage);
                            }
                            if (matchLate && overdueDetailCountByTicketId.getOrDefault(ticketId, 0) == 1) {
                                attributedTicketLateSum = attributedTicketLateSum.add(fLate);
                                attributedTicketOverdueDaysSum += Objects.requireNonNullElse(f.getOverdueDays(), 0);
                            }
                        }
                    }
                }
            }

            List<Fine> relatedFines = relatedMap.values().stream()
                    .sorted(Comparator
                            .comparing((Fine f) -> f.getCreatedAt() != null ? f.getCreatedAt() : LocalDateTime.MIN)
                            .thenComparing(f -> f.getId() != null ? f.getId() : 0L))
                    .toList();

            BigDecimal directLateSum = BigDecimal.ZERO;
            BigDecimal directDamageSum = BigDecimal.ZERO;
            int directOverdueDaysSum = 0;
            for (Fine f : directFines) {
                directLateSum = directLateSum.add(Objects.requireNonNullElse(f.getLateFee(), BigDecimal.ZERO));
                directDamageSum = directDamageSum.add(Objects.requireNonNullElse(f.getDamageFee(), BigDecimal.ZERO));
                directOverdueDaysSum += Objects.requireNonNullElse(f.getOverdueDays(), 0);
            }

            BigDecimal attributedDamage = directDamageSum.add(attributedTicketDamageSum);
            BigDecimal computedDamageFee = rdDamage.compareTo(BigDecimal.ZERO) > 0
                    ? rdDamage.max(attributedDamage)
                    : attributedDamage;
            BigDecimal paidLateSum = directLateSum.add(attributedTicketLateSum);
            BigDecimal computedLateFee = paidLateSum.compareTo(BigDecimal.ZERO) > 0
                    ? paidLateSum
                    : ReturnService.LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(Math.max(0, overdueDays)));
            int paidOverdueDaysSum = directOverdueDaysSum + attributedTicketOverdueDaysSum;
            int computedOverdueDays;
            if (paidLateSum.compareTo(BigDecimal.ZERO) > 0) {
                computedOverdueDays = paidOverdueDaysSum > 0
                        ? paidOverdueDaysSum
                        : paidLateSum.divide(ReturnService.LATE_FEE_PER_DAY, 0, java.math.RoundingMode.HALF_UP).intValue();
            } else {
                computedOverdueDays = overdueDays;
            }

            boolean allPaid = true;
            Set<String> paymentMethodSet = new LinkedHashSet<>();
            List<Map<String, Object>> receiptDtos = new ArrayList<>();
            for (Fine f : relatedFines) {
                if (f.getStatus() == FineStatus.UNPAID) {
                    allPaid = false;
                }
                if (f.getPaymentMethod() != null) {
                    paymentMethodSet.add(f.getPaymentMethod().name());
                }
                Map<String, Object> receiptDto = new LinkedHashMap<>();
                receiptDto.put("fineId", f.getId());
                receiptDto.put("fineCode", f.getFineCode());
                receiptDto.put("receiptCode", f.getReceiptCode());
                receiptDto.put("overdueDays", Objects.requireNonNullElse(f.getOverdueDays(), 0));
                receiptDto.put("lateFee", Objects.requireNonNullElse(f.getLateFee(), BigDecimal.ZERO));
                receiptDto.put("damageFee", Objects.requireNonNullElse(f.getDamageFee(), BigDecimal.ZERO));
                receiptDto.put("totalAmount", Objects.requireNonNullElse(f.getTotalAmount(), BigDecimal.ZERO));
                receiptDto.put("status", f.getStatus() != null ? f.getStatus().name() : FineStatus.PAID.name());
                receiptDto.put("paymentMethod", f.getPaymentMethod() != null ? f.getPaymentMethod().name() : null);
                receiptDto.put("paymentDate", f.getPaymentDate());
                receiptDto.put("note", f.getNote() != null ? f.getNote() : "");
                receiptDtos.add(receiptDto);
            }

            detail.setReturnLateFee(computedLateFee);
            detail.setReturnDamageFee(computedDamageFee);
            detail.setReturnOverdueDays(computedOverdueDays);
            detail.setReturnFinePaid(relatedFines.isEmpty() || allPaid);
            detail.setReturnPaymentMethod(paymentMethodSet.isEmpty() ? null : String.join(",", paymentMethodSet));
            detail.setFineReceipts(receiptDtos);

            if (latestRd != null) {
                List<BookCondition> conds = (latestRd.getBookConditions() != null && !latestRd.getBookConditions().isBlank())
                        ? latestRd.getBookConditionList()
                        : (latestRd.getBookCondition() != null ? List.of(latestRd.getBookCondition()) : List.of(BookCondition.NORMAL));
                detail.setReturnConditionLabel(conds.stream()
                        .map(this::formatBookConditionVi)
                        .reduce((a, b) -> a + ", " + b)
                        .orElse("Nguyên vẹn, tốt"));
            } else if (detail.getStatus() == BorrowDetailStatus.LOST) {
                detail.setReturnConditionLabel("Mất sách");
            }
        }
    }

    private String formatBookConditionVi(BookCondition condition) {
        if (condition == null) return "Nguyên vẹn, tốt";
        return switch (condition) {
            case NORMAL -> "Nguyên vẹn, tốt";
            case TORN_COVER -> "Rách bìa";
            case DIRTY_PAGE -> "Vẽ bẩn / rách trang";
            case WATER_DAMAGED -> "Ướt nước / ẩm mốc";
            case LOST -> "Mất sách";
        };
    }

    /**
     * Hủy đơn đặt mượn (khi chưa nhận sách) và hoàn trả số lượng khả dụng vào kho
     */
    @Transactional
    public BorrowOrder cancelBorrowOrder(Long orderId, User currentUser) {
        BorrowOrder order = borrowOrderRepository.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Đơn mượn", "id", orderId));

        boolean isStaff = currentUser.getRole() == Role.LIBRARIAN || currentUser.getRole() == Role.ADMIN;
        if (!isStaff && !order.getUser().getId().equals(currentUser.getId())) {
            throw new BadRequestException("Bạn không có quyền hủy đơn mượn này");
        }

        if (order.getStatus() == BorrowOrderStatus.BORROWED
                || order.getStatus() == BorrowOrderStatus.RETURNED
                || order.getStatus() == BorrowOrderStatus.CANCELLED) {
            throw new BadRequestException("Không thể hủy đơn mượn đang ở trạng thái: " + order.getStatus());
        }

        String campus = CampusCode.resolveOrDefault(order.getPickupCampus(), order.getNote());
        if (currentUser.getRole() == Role.LIBRARIAN) {
            String librarianCampus = CampusCode.resolveOrDefault(currentUser.getCampus(), null);
            if (!librarianCampus.equalsIgnoreCase(campus)) {
                throw new BadRequestException(String.format(
                        "Sai cơ sở! Bạn thuộc %s nên không thể hủy đơn %s của %s",
                        CampusCode.getLabel(librarianCampus),
                        order.getOrderCode(),
                        CampusCode.getLabel(campus)
                ));
            }
        }
        for (BorrowDetail detail : order.getBorrowDetails()) {
            if (detail.getStatus() != BorrowDetailStatus.RETURNED && detail.getStatus() != BorrowDetailStatus.LOST) {
                bookService.releaseBookToStock(detail.getBook(), false, campus);
                if (detail.getBookCopy() != null) {
                    BookCopy lockedCopy = bookCopyRepository.findByIdForUpdate(detail.getBookCopy().getId()).orElse(detail.getBookCopy());
                    lockedCopy.setStatus(BookCopyStatus.AVAILABLE);
                    bookCopyRepository.save(lockedCopy);
                }
                detail.setStatus(BorrowDetailStatus.RETURNED);
            }
        }

        order.setStatus(BorrowOrderStatus.CANCELLED);
        order.setCancelledAt(LocalDateTime.now());
        BorrowOrder saved = borrowOrderRepository.save(order);
        initializeOrderAssociations(saved);

        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "ORDER_CANCELLED",
                "orderCode", saved.getOrderCode(),
                "pickupCampus", campus));

        return saved;
    }

    /**
     * Tìm kiếm và lọc danh sách đơn mượn toàn hệ thống cho Thủ thư
     */
    @Transactional(readOnly = true)
    public Page<BorrowOrder> getAllBorrowOrders(String keyword, BorrowOrderStatus status, int page, int size) {
        return getAllBorrowOrders(keyword, status, null, page, size);
    }

    /**
     * Tìm kiếm và lọc danh sách đơn mượn (có lọc theo cơ sở đối với Thủ thư cơ sở)
     */
    @Transactional(readOnly = true)
    public Page<BorrowOrder> getAllBorrowOrders(
            String keyword,
            BorrowOrderStatus status,
            String campus,
            int page,
            int size) {
        String normalizedCampus = (campus != null && !campus.isBlank() && !"ALL".equalsIgnoreCase(campus.trim()))
                ? CampusCode.resolveOrDefault(campus, null)
                : null;
        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.max(size, 1), Sort.by("createdAt").descending());
        Page<BorrowOrder> orders = borrowOrderRepository.searchBorrowOrders(keyword, status, normalizedCampus, pageable);
        orders.getContent().forEach(this::initializeOrderAssociations);
        return orders;
    }

    /**
     * Tra cứu đơn mượn theo mã đơn hoặc ID khi quét QR.
     * Nếu tài khoản là LIBRARIAN và đơn thuộc cơ sở khác -> chỉ trả về thông báo sai cơ sở,
     * KHÔNG trả về danh sách sách trong đơn.
     */
    @Transactional(readOnly = true)
    public Map<String, Object> lookupOrderForStaff(String codeOrId, User currentUser) {
        if (codeOrId == null || codeOrId.isBlank()) {
            throw new BadRequestException("Mã đơn mượn không được để trống");
        }
        String clean = codeOrId.trim();
        Optional<BorrowOrder> foundOpt = borrowOrderRepository.findByOrderCode(clean.toUpperCase());
        if (foundOpt.isEmpty() && clean.matches("\\d+")) {
            foundOpt = borrowOrderRepository.findById(Long.parseLong(clean));
        }
        BorrowOrder order = foundOpt
                .orElseThrow(() -> new ResourceNotFoundException("Đơn mượn", "orderCode", clean));

        String orderCampus = CampusCode.resolveOrDefault(order.getPickupCampus(), order.getNote());
        if (currentUser != null && currentUser.getRole() == Role.LIBRARIAN) {
            String librarianCampus = CampusCode.resolveOrDefault(currentUser.getCampus(), null);
            if (!librarianCampus.equalsIgnoreCase(orderCampus)) {
                Map<String, Object> mismatch = new LinkedHashMap<>();
                mismatch.put("campusMismatch", true);
                mismatch.put("orderCode", order.getOrderCode());
                mismatch.put("orderCampus", orderCampus);
                mismatch.put("orderCampusLabel", CampusCode.getFullAddress(orderCampus));
                mismatch.put("librarianCampus", librarianCampus);
                mismatch.put("librarianCampusLabel", CampusCode.getFullAddress(librarianCampus));
                mismatch.put("message", String.format(
                        "Sai cơ sở! Tài khoản của bạn thuộc %s, nhưng đơn mượn %s thuộc %s.",
                        CampusCode.getFullAddress(librarianCampus),
                        order.getOrderCode(),
                        CampusCode.getFullAddress(orderCampus)));
                return mismatch;
            }
        }

        initializeOrderAssociations(order);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("campusMismatch", false);
        result.put("order", order);
        return result;
    }

    /**
     * Thủ thư cập nhật tình trạng sách ban đầu lúc bàn giao/chuẩn bị đơn mượn
     */
    @Transactional
    public BorrowOrder updateBorrowConditions(Long orderId, List<BorrowConditionItem> items) {
        return updateBorrowConditions(orderId, items, null);
    }

    @Transactional
    public BorrowOrder updateBorrowConditions(Long orderId, List<BorrowConditionItem> items, User currentUser) {
        BorrowOrder order = borrowOrderRepository.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Đơn mượn", "id", orderId));

        assertLibrarianOrderCampus(order, currentUser);

        if (order.getStatus() == BorrowOrderStatus.RETURNED || order.getStatus() == BorrowOrderStatus.CANCELLED) {
            throw new BadRequestException("Không thể chỉnh sửa tình trạng sách của đơn đã trả hoặc đã hủy");
        }

        applyBorrowConditions(order, items);
        BorrowOrder updated = borrowOrderRepository.save(order);
        initializeOrderAssociations(updated);

        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "ORDER_CONDITIONS_UPDATED",
                "orderCode", updated.getOrderCode(),
                "status", updated.getStatus().name()));

        return updated;
    }

    /**
     * Thủ thư cập nhật trạng thái đơn mượn (NEW -> PROCESSING -> READY_FOR_PICKUP -> BORROWED)
     */
    @Transactional
    public BorrowOrder updateOrderStatus(Long orderId, BorrowOrderStatus status) {
        return updateOrderStatus(orderId, status, null, null);
    }

    /**
     * Thủ thư cập nhật trạng thái đơn mượn kèm xác nhận tình trạng ban đầu của từng cuốn sách
     */
    @Transactional
    public BorrowOrder updateOrderStatus(Long orderId, BorrowOrderStatus status, List<BorrowConditionItem> items) {
        return updateOrderStatus(orderId, status, items, null);
    }

    @Transactional
    public BorrowOrder updateOrderStatus(Long orderId, BorrowOrderStatus status, List<BorrowConditionItem> items, User currentUser) {
        BorrowOrder order = borrowOrderRepository.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Đơn mượn", "id", orderId));

        assertLibrarianOrderCampus(order, currentUser);

        if (status == BorrowOrderStatus.RETURNED) {
            throw new BadRequestException(
                    "Không thể chuyển trực tiếp đơn sang Đã trả. Vui lòng thực hiện đối soát mã bản sao tại Luồng đơn trả.");
        }

        if (items != null && !items.isEmpty()) {
            applyBorrowConditions(order, items);
        }

        BorrowOrderStatus previousStatus = order.getStatus();
        String campus = CampusCode.resolveOrDefault(order.getPickupCampus(), order.getNote());
        if (status == BorrowOrderStatus.CANCELLED && previousStatus != BorrowOrderStatus.CANCELLED) {
            if (previousStatus == BorrowOrderStatus.BORROWED || previousStatus == BorrowOrderStatus.RETURNED) {
                throw new BadRequestException("Không thể hủy đơn mượn đã bàn giao hoặc đã trả");
            }
            for (BorrowDetail detail : order.getBorrowDetails()) {
                if (detail.getStatus() != BorrowDetailStatus.RETURNED && detail.getStatus() != BorrowDetailStatus.LOST) {
                    bookService.releaseBookToStock(detail.getBook(), false, campus);
                    if (detail.getBookCopy() != null) {
                        BookCopy lockedCopy = bookCopyRepository.findByIdForUpdate(detail.getBookCopy().getId()).orElse(detail.getBookCopy());
                        lockedCopy.setStatus(BookCopyStatus.AVAILABLE);
                        bookCopyRepository.save(lockedCopy);
                    }
                    detail.setStatus(BorrowDetailStatus.RETURNED);
                }
            }
            order.setCancelledAt(LocalDateTime.now());
        } else if (status == BorrowOrderStatus.BORROWED && previousStatus != BorrowOrderStatus.BORROWED) {
            if (previousStatus != BorrowOrderStatus.READY_FOR_PICKUP) {
                throw new BadRequestException(
                        "Vui lòng xác nhận đã soạn xong sách (Sẵn sàng lấy sách) trước khi quét mã bản sao và bàn giao");
            }
            bindCopiesAndSyncConditionsOnHandover(order, items, campus);
            order.setActualPickupDate(LocalDateTime.now());
            LocalDate dueDate = calculateStandardDueDate(LocalDate.now());
            for (BorrowDetail detail : order.getBorrowDetails()) {
                detail.setDueDate(dueDate);
                detail.setStatus(BorrowDetailStatus.BORROWING);
            }
        } else if (status == BorrowOrderStatus.RETURNED && previousStatus != BorrowOrderStatus.RETURNED) {
            LocalDateTime now = LocalDateTime.now();
            for (BorrowDetail detail : order.getBorrowDetails()) {
                if (detail.getStatus() != BorrowDetailStatus.RETURNED && detail.getStatus() != BorrowDetailStatus.LOST) {
                    bookService.releaseBookToStock(detail.getBook(), false, campus);
                    if (detail.getBookCopy() != null) {
                        BookCopy lockedCopy = bookCopyRepository.findByIdForUpdate(detail.getBookCopy().getId()).orElse(detail.getBookCopy());
                        lockedCopy.setStatus(BookCopyStatus.AVAILABLE);
                        bookCopyRepository.save(lockedCopy);
                    }
                    detail.setStatus(BorrowDetailStatus.RETURNED);
                    detail.setActualReturnDate(now);
                }
            }
        }

        order.setStatus(status);
        BorrowOrder updated = borrowOrderRepository.save(order);
        initializeOrderAssociations(updated);

        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "ORDER_STATUS_UPDATED",
                "orderCode", updated.getOrderCode(),
                "status", updated.getStatus().name()));

        // Tự động gửi email thông báo khi thủ thư soạn xong sách (READY_FOR_PICKUP)
        if (status == BorrowOrderStatus.READY_FOR_PICKUP
                && previousStatus != BorrowOrderStatus.READY_FOR_PICKUP) {
            String targetEmail = (updated.getUser() != null && updated.getUser().getEmail() != null)
                    ? updated.getUser().getEmail().trim()
                    : "";
            if (emailService == null) {
                log.warn("Không thể gửi email sẵn sàng cho đơn {}: emailService chưa được khởi tạo", updated.getOrderCode());
            } else if (targetEmail.isEmpty()) {
                log.warn("Bỏ qua gửi email sẵn sàng cho đơn {}: sinh viên chưa có địa chỉ email", updated.getOrderCode());
            } else {
                try {
                    List<EmailTemplateHelper.BookItem> bookItems = (updated.getBorrowDetails() != null)
                            ? updated.getBorrowDetails().stream()
                                    .map(d -> {
                                        Book b = d.getBook();
                                        String title = b != null ? b.getTitle() : "Tài liệu thư viện";
                                        String code = (b != null && b.getDocumentCode() != null) ? b.getDocumentCode() : "N/A";
                                        return new EmailTemplateHelper.BookItem(title, code, 1);
                                    })
                                    .toList()
                            : List.of();
                    List<String> bookTitles = bookItems.stream()
                            .map(EmailTemplateHelper.BookItem::getTitle)
                            .toList();
                    String pickupInfo = (updated.getPickupDate() != null ? updated.getPickupDate().toString() : "Trong 48 giờ tới")
                            + " · " + CampusCode.getFullAddress(campus);
                    String qrDataUri = null;
                    try {
                        qrDataUri = "data:image/png;base64," + qrService.generateBorrowQrBase64(
                                updated.getOrderCode(),
                                updated.getUser().getUsername(),
                                bookTitles);
                    } catch (Exception qrEx) {
                        log.warn("Lỗi tạo QR đính kèm email cho đơn {}: {}. Thử fallback mã đơn...",
                                updated.getOrderCode(), qrEx.getMessage());
                        try {
                            qrDataUri = "data:image/png;base64," + qrService.generateQrBase64FromContent(updated.getOrderCode());
                        } catch (Exception fallbackEx) {
                            log.warn("Fallback tạo QR cũng thất bại cho đơn {}: {}. Vẫn tiếp tục gửi email không kèm QR.",
                                    updated.getOrderCode(), fallbackEx.getMessage());
                            qrDataUri = null;
                        }
                    }
                    log.info("Kích hoạt gửi email thông báo sẵn sàng cho đơn {} tới {}", updated.getOrderCode(), targetEmail);
                    emailService.sendOrderReadyNotice(
                            targetEmail,
                            updated.getUser().getFullName(),
                            updated.getUser().getUsername(),
                            updated.getId(),
                            pickupInfo,
                            bookItems,
                            qrDataUri);
                } catch (Exception ex) {
                    log.error("Lỗi khi kích hoạt gửi email sẵn sàng cho đơn {}: {}", updated.getOrderCode(), ex.getMessage(), ex);
                }
            }
        }

        return updated;
    }

    private void initializeOrderAssociations(BorrowOrder order) {
        if (order.getUser() != null) {
            order.getUser().getFullName();
        }
        if (order.getBorrowDetails() != null) {
            order.getBorrowDetails().forEach(detail -> {
                if (detail.getBook() != null) {
                    detail.getBook().getTitle();
                }
                if (detail.getBookCopy() != null) {
                    detail.getBookCopy().getCopyCode();
                }
            });
        }
    }

    private void validatePickupTimeSlot(
            LocalDate pickupDate,
            String resolvedCampus,
            String pickupTimeSlot,
            String note) {
        String slotSource = (pickupTimeSlot != null && !pickupTimeSlot.isBlank())
                ? pickupTimeSlot.trim().toLowerCase(Locale.ROOT)
                : (note != null ? note.trim().toLowerCase(Locale.ROOT) : "");
        if (slotSource.isEmpty()) {
            return;
        }

        LocalTime slotStart = null;
        String slotLabel = null;
        if (slotSource.contains("morning") || slotSource.contains("08:00") || slotSource.contains("buổi sáng")) {
            slotStart = LocalTime.of(8, 0);
            slotLabel = "Buổi Sáng (08:00 – 11:30)";
        } else if (slotSource.contains("afternoon") || slotSource.contains("13:30") || slotSource.contains("buổi chiều")) {
            slotStart = LocalTime.of(13, 30);
            slotLabel = "Buổi Chiều (13:30 – 17:00)";
        } else if (slotSource.contains("evening") || slotSource.contains("17:30") || slotSource.contains("buổi tối")) {
            slotStart = LocalTime.of(17, 30);
            slotLabel = "Buổi Tối (17:30 – 20:00)";
            if (!"CS1".equals(resolvedCampus)) {
                throw new BadRequestException("Khung giờ buổi tối (17:30 – 20:00) chỉ áp dụng tại Cơ sở 1 (Bình Thạnh)");
            }
        }

        if (slotStart != null && LocalDate.now().equals(pickupDate) && !LocalTime.now().isBefore(slotStart)) {
            throw new BadRequestException(String.format(
                    "Khung giờ %s hôm nay đã qua giờ tiếp nhận (bắt đầu từ %s). Vui lòng chọn ca tiếp theo hoặc đặt sang ngày khác",
                    slotLabel, slotStart.toString()
            ));
        }
    }

    public static void applyBorrowConditions(BorrowOrder order, List<BorrowConditionItem> items) {
        if (order == null || items == null || items.isEmpty() || order.getBorrowDetails() == null) {
            return;
        }
        Map<Long, BorrowConditionItem> itemMap = new HashMap<>();
        for (BorrowConditionItem item : items) {
            if (item != null && item.getBorrowDetailId() != null) {
                itemMap.put(item.getBorrowDetailId(), item);
            }
        }
        for (BorrowDetail detail : order.getBorrowDetails()) {
            BorrowConditionItem req = itemMap.get(detail.getId());
            if (req != null) {
                List<BookCondition> rawList;
                if (req.getBorrowConditions() != null && !req.getBorrowConditions().isEmpty()) {
                    rawList = req.getBorrowConditions();
                } else if (req.getBorrowCondition() != null) {
                    rawList = List.of(req.getBorrowCondition());
                } else {
                    rawList = List.of(BookCondition.NORMAL);
                }

                List<BookCondition> selected = rawList.stream()
                        .filter(Objects::nonNull)
                        .distinct()
                        .sorted(Comparator.comparingInt(BookCondition::getSeverityRank))
                        .toList();
                if (selected.isEmpty()) {
                    selected = List.of(BookCondition.NORMAL);
                }
                if (selected.contains(BookCondition.LOST)) {
                    throw new BadRequestException("Không thể xác nhận tình trạng 'Mất sách' lúc cho mượn");
                }
                if (selected.contains(BookCondition.NORMAL) && selected.size() > 1) {
                    throw new BadRequestException(
                            "Không thể chọn đồng thời 'Nguyên vẹn, tốt' và các lỗi hư hại lúc cho mượn");
                }

                detail.setBorrowCondition(BookCondition.getHighestSeverity(selected));
                detail.setBorrowConditions(BookCondition.toStorageString(selected));
                String trimmedNote = req.getBorrowConditionNote() != null ? req.getBorrowConditionNote().trim() : null;
                detail.setBorrowConditionNote(trimmedNote != null && trimmedNote.isEmpty() ? null : trimmedNote);
            }
        }
    }

    private String generateOrderCode() {
        String datePart = LocalDate.now().format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        int randomPart = 1000 + new Random().nextInt(9000);
        return "OD-" + datePart + "-" + randomPart;
    }

    private void assertLibrarianOrderCampus(BorrowOrder order, User currentUser) {
        if (order == null || currentUser == null || currentUser.getRole() != Role.LIBRARIAN) {
            return;
        }
        String orderCampus = CampusCode.resolveOrDefault(order.getPickupCampus(), order.getNote());
        String librarianCampus = CampusCode.resolveOrDefault(currentUser.getCampus(), null);
        if (!librarianCampus.equalsIgnoreCase(orderCampus)) {
            throw new BadRequestException(String.format(
                    "Sai cơ sở! Bạn thuộc %s nên không thể thao tác đơn %s của %s",
                    CampusCode.getLabel(librarianCampus),
                    order.getOrderCode(),
                    CampusCode.getLabel(orderCampus)
            ));
        }
    }

    private void bindCopiesAndSyncConditionsOnHandover(
            BorrowOrder order,
            List<BorrowConditionItem> items,
            String orderCampus
    ) {
        if (order.getBorrowDetails() == null || order.getBorrowDetails().isEmpty()) {
            return;
        }
        Map<Long, BorrowConditionItem> itemMap = new HashMap<>();
        if (items != null) {
            for (BorrowConditionItem item : items) {
                if (item != null && item.getBorrowDetailId() != null) {
                    itemMap.put(item.getBorrowDetailId(), item);
                }
            }
        }

        Set<Long> usedCopyIds = new HashSet<>();
        for (BorrowDetail detail : order.getBorrowDetails()) {
            BorrowConditionItem req = itemMap.get(detail.getId());
            BookCopy copy = null;
            if (req != null && req.getBookCopyId() != null) {
                copy = bookCopyRepository.findByIdForUpdate(req.getBookCopyId())
                        .orElseThrow(() -> new ResourceNotFoundException("Bản sao sách", "id", req.getBookCopyId()));
            } else if (req != null && req.getCopyCode() != null && !req.getCopyCode().isBlank()) {
                String cleanCode = req.getCopyCode().trim().toUpperCase(Locale.ROOT);
                copy = bookCopyRepository.findByCopyCodeForUpdate(cleanCode)
                        .orElseThrow(() -> new BadRequestException("Không tìm thấy mã bản sao '" + cleanCode + "' trong kho"));
            }

            if (copy == null) {
                throw new BadRequestException(String.format(
                        "Vui lòng quét hoặc nhập mã bản sao cho cuốn '%s' trước khi xác nhận bàn giao",
                        detail.getBook() != null ? detail.getBook().getTitle() : "#" + detail.getId()
                ));
            }
            if (!usedCopyIds.add(copy.getId())) {
                throw new BadRequestException(String.format(
                        "Mã bản sao %s bị trùng lặp cho 2 dòng sách trong cùng đơn mượn",
                        copy.getCopyCode()
                ));
            }
            if (detail.getBook() == null || copy.getBook() == null || !copy.getBook().getId().equals(detail.getBook().getId())) {
                throw new BadRequestException(String.format(
                        "Mã bản sao %s thuộc đầu sách '%s', không khớp với cuốn '%s' trong đơn",
                        copy.getCopyCode(),
                        copy.getBook() != null ? copy.getBook().getTitle() : "Khác",
                        detail.getBook() != null ? detail.getBook().getTitle() : "#" + detail.getId()
                ));
            }
            String copyCampus = CampusCode.resolveOrDefault(copy.getCampus(), null);
            if (!orderCampus.equalsIgnoreCase(copyCampus)) {
                throw new BadRequestException(String.format(
                        "Sai cơ sở! Bản sao %s thuộc %s nhưng đơn mượn nhận tại %s",
                        copy.getCopyCode(),
                        CampusCode.getLabel(copyCampus),
                        CampusCode.getLabel(orderCampus)
                ));
            }
            if (copy.getStatus() != BookCopyStatus.AVAILABLE) {
                throw new BadRequestException(String.format(
                        "Bản sao %s hiện đang ở trạng thái %s, không thể bàn giao",
                        copy.getCopyCode(),
                        copy.getStatus() == BookCopyStatus.BORROWED ? "Đang được mượn" : "Đã báo mất"
                ));
            }

            // Gắn bản sao cho chi tiết mượn, chuyển trạng thái bản sao sang BORROWED
            // và lưu đè tình trạng xác nhận lúc bàn giao lên book_copies
            detail.setBookCopy(copy);
            copy.setStatus(BookCopyStatus.BORROWED);
            copy.setCurrentCondition(detail.getBorrowCondition());
            copy.setCurrentConditions(detail.getBorrowConditions() != null && !detail.getBorrowConditions().isBlank()
                    ? detail.getBorrowConditions()
                    : detail.getBorrowCondition().name());
            copy.setConditionNote(detail.getBorrowConditionNote());
            bookCopyRepository.save(copy);
        }
    }

    // ==================== GIA HẠN TRỰC TIẾP TẠI QUẦY (/api/borrows/desk-renewal) ====================

    /**
     * Tra cứu sinh viên theo MSSV (hoặc email) và danh sách sách sinh viên đang mượn theo cơ sở của Thủ thư
     */
    @Transactional(readOnly = true)
    public Map<String, Object> lookupStudentForDeskRenewal(String studentCode, User currentUser) {
        if (studentCode == null || studentCode.isBlank()) {
            throw new BadRequestException("Vui lòng nhập hoặc quét mã số sinh viên");
        }
        String clean = studentCode.trim();
        if (clean.toUpperCase(Locale.ROOT).startsWith("STU|")) {
            clean = clean.substring(4).trim();
        } else if (clean.toUpperCase(Locale.ROOT).startsWith("STUDENT|")) {
            clean = clean.substring(8).trim();
        }

        final String lookupKey = clean;
        User student = userRepository.findByUsername(lookupKey)
                .or(() -> userRepository.findByEmail(lookupKey.toLowerCase(Locale.ROOT)))
                .orElseThrow(() -> new ResourceNotFoundException("Sinh viên", "MSSV/Email", lookupKey));

        if (student.getRole() != Role.STUDENT) {
            throw new BadRequestException("Tài khoản '" + student.getUsername() + "' không phải tài khoản Sinh viên");
        }

        String librarianCampus = (currentUser != null && currentUser.getRole() == Role.LIBRARIAN)
                ? CampusCode.resolveOrDefault(currentUser.getCampus(), null)
                : null;

        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();

        List<BorrowDetail> activeDetails = borrowDetailRepository.findByBorrowOrderUserIdAndStatusIn(
                student.getId(),
                List.of(BorrowDetailStatus.BORROWING, BorrowDetailStatus.OVERDUE)
        ).stream()
                .filter(bd -> bd.getBorrowOrder() != null && bd.getBorrowOrder().getStatus() == BorrowOrderStatus.BORROWED)
                .toList();

        List<Long> detailIds = activeDetails.stream().map(BorrowDetail::getId).toList();
        Map<Long, String> pendingReturnCodeByDetailId = new HashMap<>();
        if (!detailIds.isEmpty()) {
            List<ReturnDetail> pendingReturns = returnDetailRepository.findByBorrowDetailIdInAndReturnTicketStatus(
                    detailIds, ReturnTicketStatus.PENDING_RETURN);
            for (ReturnDetail rd : pendingReturns) {
                if (rd.getBorrowDetail() != null && rd.getReturnTicket() != null) {
                    pendingReturnCodeByDetailId.putIfAbsent(rd.getBorrowDetail().getId(), rd.getReturnTicket().getTicketCode());
                }
            }
        }

        List<Map<String, Object>> loans = new ArrayList<>();
        int otherCampusLoanCount = 0;

        for (BorrowDetail bd : activeDetails) {
            String orderCampus = CampusCode.resolveOrDefault(
                    bd.getBorrowOrder().getPickupCampus(),
                    bd.getBorrowOrder().getNote()
            );
            if (librarianCampus != null && !librarianCampus.equalsIgnoreCase(orderCampus)) {
                otherCampusLoanCount++;
                continue;
            }
            loans.add(toDeskRenewalLoanDto(bd, orderCampus, pendingReturnCodeByDetailId.get(bd.getId()), now, today));
        }

        Map<String, Object> studentDto = new LinkedHashMap<>();
        studentDto.put("id", student.getId());
        studentDto.put("studentCode", student.getUsername());
        studentDto.put("fullName", student.getFullName());
        studentDto.put("email", student.getEmail());
        studentDto.put("major", student.getMajor() != null ? student.getMajor() : "");
        studentDto.put("phone", student.getPhone() != null ? student.getPhone() : "");

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("student", studentDto);
        result.put("campus", librarianCampus != null ? librarianCampus : "ALL");
        result.put("campusLabel", librarianCampus != null ? CampusCode.getFullAddress(librarianCampus) : "Toàn hệ thống (Admin)");
        result.put("otherCampusLoanCount", otherCampusLoanCount);
        result.put("loans", loans);
        return result;
    }

    /**
     * Đối chiếu mã QR bản sách sinh viên mang lên quầy gia hạn:
     * - Kiểm tra đúng cơ sở
     * - Nếu sinh viên đang mượn đúng bản đó -> MATCHED (trả kèm thông tin hạn, phí trễ hạn, cảnh báo phiếu trả nếu có)
     * - Nếu sinh viên mượn đầu sách đó nhưng khác bản (VD mượn bản #3 đưa bản #2) -> WRONG_COPY
     * - Nếu sinh viên không mượn cuốn đó -> NOT_BORROWED_BY_STUDENT
     */
    @Transactional(readOnly = true)
    public Map<String, Object> verifyCopyForDeskRenewal(Long studentId, String copyCode, User currentUser) {
        if (studentId == null) {
            throw new BadRequestException("Vui lòng tra cứu sinh viên trước khi quét mã bản sách");
        }
        if (copyCode == null || copyCode.isBlank()) {
            throw new BadRequestException("Mã bản sách không được để trống");
        }
        String cleanCode = copyCode.trim().toUpperCase(Locale.ROOT);
        BookCopy scannedCopy = bookCopyRepository.findByCopyCodeIgnoreCase(cleanCode)
                .orElseThrow(() -> new BadRequestException("Không tìm thấy mã bản sao '" + cleanCode + "' trong hệ thống"));

        String copyCampus = CampusCode.resolveOrDefault(scannedCopy.getCampus(), null);
        String librarianCampus = (currentUser != null && currentUser.getRole() == Role.LIBRARIAN)
                ? CampusCode.resolveOrDefault(currentUser.getCampus(), null)
                : null;

        if (librarianCampus != null && !librarianCampus.equalsIgnoreCase(copyCampus)) {
            Map<String, Object> wrongCampus = new LinkedHashMap<>();
            wrongCampus.put("result", "WRONG_CAMPUS");
            wrongCampus.put("scannedCopyCode", scannedCopy.getCopyCode());
            wrongCampus.put("scannedCopyNumber", scannedCopy.getCopyNumber());
            wrongCampus.put("message", String.format(
                    "Sai cơ sở! Bản sao %s thuộc %s, tài khoản của bạn thuộc %s.",
                    scannedCopy.getCopyCode(),
                    CampusCode.getLabel(copyCampus),
                    CampusCode.getLabel(librarianCampus)
            ));
            return wrongCampus;
        }

        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();

        List<BorrowDetail> studentActiveDetails = borrowDetailRepository.findByBorrowOrderUserIdAndStatusIn(
                studentId,
                List.of(BorrowDetailStatus.BORROWING, BorrowDetailStatus.OVERDUE)
        ).stream()
                .filter(bd -> bd.getBorrowOrder() != null && bd.getBorrowOrder().getStatus() == BorrowOrderStatus.BORROWED)
                .toList();

        // 1. Tìm đúng bản sao khớp bookCopyId
        BorrowDetail exactMatch = studentActiveDetails.stream()
                .filter(bd -> bd.getBookCopy() != null && bd.getBookCopy().getId().equals(scannedCopy.getId()))
                .findFirst()
                .orElse(null);

        if (exactMatch != null) {
            String orderCampus = CampusCode.resolveOrDefault(
                    exactMatch.getBorrowOrder().getPickupCampus(),
                    exactMatch.getBorrowOrder().getNote()
            );
            if (librarianCampus != null && !librarianCampus.equalsIgnoreCase(orderCampus)) {
                Map<String, Object> wrongCampus = new LinkedHashMap<>();
                wrongCampus.put("result", "WRONG_CAMPUS");
                wrongCampus.put("scannedCopyCode", scannedCopy.getCopyCode());
                wrongCampus.put("message", String.format(
                        "Sai cơ sở! Đơn mượn cuốn '%s' thuộc %s, không thuộc %s.",
                        exactMatch.getBook().getTitle(),
                        CampusCode.getLabel(orderCampus),
                        CampusCode.getLabel(librarianCampus)
                ));
                return wrongCampus;
            }

            List<ReturnDetail> pendingReturns = returnDetailRepository.findByBorrowDetailIdAndReturnTicketStatus(
                    exactMatch.getId(), ReturnTicketStatus.PENDING_RETURN);
            String pendingTicketCode = !pendingReturns.isEmpty() && pendingReturns.get(0).getReturnTicket() != null
                    ? pendingReturns.get(0).getReturnTicket().getTicketCode()
                    : null;

            Map<String, Object> loanDto = toDeskRenewalLoanDto(exactMatch, orderCampus, pendingTicketCode, now, today);
            if (exactMatch.getRenewalCount() >= MAX_RENEWAL_COUNT) {
                Map<String, Object> maxRes = new LinkedHashMap<>();
                maxRes.put("result", "MAX_RENEWALS_REACHED");
                maxRes.put("scannedCopyCode", scannedCopy.getCopyCode());
                maxRes.put("scannedCopyNumber", scannedCopy.getCopyNumber());
                maxRes.put("loan", loanDto);
                maxRes.put("message", String.format(
                        "Cuốn '%s' (Bản #%d) đã đạt giới hạn gia hạn tối đa (%d/%d lần).",
                        exactMatch.getBook().getTitle(),
                        scannedCopy.getCopyNumber(),
                        exactMatch.getRenewalCount(),
                        MAX_RENEWAL_COUNT
                ));
                return maxRes;
            }

            Map<String, Object> matchedRes = new LinkedHashMap<>();
            matchedRes.put("result", "MATCHED");
            matchedRes.put("scannedCopyCode", scannedCopy.getCopyCode());
            matchedRes.put("scannedCopyNumber", scannedCopy.getCopyNumber());
            matchedRes.put("loan", loanDto);
            matchedRes.put("message", String.format(
                    "Đã khớp Bản #%d (%s) — %s",
                    scannedCopy.getCopyNumber(),
                    scannedCopy.getCopyCode(),
                    exactMatch.getBook().getTitle()
            ));
            return matchedRes;
        }

        // 2. Không khớp bản sao — kiểm tra xem sinh viên có đang mượn 1 bản KHÁC của cùng đầu sách này không
        Long scannedBookId = scannedCopy.getBook() != null ? scannedCopy.getBook().getId() : null;
        BorrowDetail sameTitleDifferentCopy = studentActiveDetails.stream()
                .filter(bd -> scannedBookId != null && bd.getBook() != null && bd.getBook().getId().equals(scannedBookId))
                .findFirst()
                .orElse(null);

        if (sameTitleDifferentCopy != null && sameTitleDifferentCopy.getBookCopy() != null) {
            BookCopy expected = sameTitleDifferentCopy.getBookCopy();
            Map<String, Object> wrongCopy = new LinkedHashMap<>();
            wrongCopy.put("result", "WRONG_COPY");
            wrongCopy.put("expectedCopyCode", expected.getCopyCode());
            wrongCopy.put("expectedCopyNumber", expected.getCopyNumber());
            wrongCopy.put("scannedCopyCode", scannedCopy.getCopyCode());
            wrongCopy.put("scannedCopyNumber", scannedCopy.getCopyNumber());
            wrongCopy.put("message", String.format(
                    "Sai bản sách! Sinh viên đang mượn Bản #%d (%s) của cuốn '%s', nhưng bạn vừa quét Bản #%d (%s). Không thể gia hạn cuốn này!",
                    expected.getCopyNumber(),
                    expected.getCopyCode(),
                    sameTitleDifferentCopy.getBook().getTitle(),
                    scannedCopy.getCopyNumber(),
                    scannedCopy.getCopyCode()
            ));
            return wrongCopy;
        }

        Map<String, Object> notBorrowed = new LinkedHashMap<>();
        notBorrowed.put("result", "NOT_BORROWED_BY_STUDENT");
        notBorrowed.put("scannedCopyCode", scannedCopy.getCopyCode());
        notBorrowed.put("scannedCopyNumber", scannedCopy.getCopyNumber());
        notBorrowed.put("message", String.format(
                "Bản sao %s (%s) không nằm trong danh sách sách đang mượn của sinh viên này.",
                scannedCopy.getCopyCode(),
                scannedCopy.getBook() != null ? scannedCopy.getBook().getTitle() : "Không rõ"
        ));
        return notBorrowed;
    }

    /**
     * Kiểm tra hợp lệ và tính tổng phí quá hạn cho danh sách gia hạn trực tiếp tại quầy
     */
    @Transactional(readOnly = true)
    public DeskRenewalValidationResult validateDeskRenewalItems(
            Long studentId,
            List<DeskRenewalItem> items,
            User currentUser
    ) {
        if (studentId == null) {
            throw new BadRequestException("Thiếu thông tin sinh viên cần gia hạn");
        }
        if (items == null || items.isEmpty()) {
            throw new BadRequestException("Danh sách sách chờ gia hạn đang trống");
        }

        User student = userRepository.findById(studentId)
                .orElseThrow(() -> new ResourceNotFoundException("Sinh viên", "id", studentId));

        String librarianCampus = (currentUser != null && currentUser.getRole() == Role.LIBRARIAN)
                ? CampusCode.resolveOrDefault(currentUser.getCampus(), null)
                : null;

        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();

        Set<Long> seenIds = new LinkedHashSet<>();
        List<BorrowDetail> validDetails = new ArrayList<>();
        Map<Long, Integer> overdueDaysByDetailId = new LinkedHashMap<>();
        Map<Long, BigDecimal> lateFeeByDetailId = new LinkedHashMap<>();
        BigDecimal totalLateFee = BigDecimal.ZERO;

        for (DeskRenewalItem item : items) {
            if (item == null || item.getBorrowDetailId() == null) continue;
            if (!seenIds.add(item.getBorrowDetailId())) continue;

            BorrowDetail bd = borrowDetailRepository.findById(item.getBorrowDetailId())
                    .orElseThrow(() -> new ResourceNotFoundException("Chi tiết mượn", "id", item.getBorrowDetailId()));

            if (bd.getBorrowOrder() == null || bd.getBorrowOrder().getUser() == null
                    || !bd.getBorrowOrder().getUser().getId().equals(student.getId())) {
                throw new BadRequestException("Sách không thuộc tài khoản sinh viên đang đối soát");
            }
            if (bd.getBorrowOrder().getStatus() != BorrowOrderStatus.BORROWED
                    || (bd.getStatus() != BorrowDetailStatus.BORROWING && bd.getStatus() != BorrowDetailStatus.OVERDUE)) {
                throw new BadRequestException("Sách '" + bd.getBook().getTitle() + "' không ở trạng thái đang mượn");
            }
            String orderCampus = CampusCode.resolveOrDefault(
                    bd.getBorrowOrder().getPickupCampus(),
                    bd.getBorrowOrder().getNote()
            );
            if (librarianCampus != null && !librarianCampus.equalsIgnoreCase(orderCampus)) {
                throw new BadRequestException(String.format(
                        "Sai cơ sở! Cuốn '%s' thuộc %s, bạn thuộc %s",
                        bd.getBook().getTitle(),
                        CampusCode.getLabel(orderCampus),
                        CampusCode.getLabel(librarianCampus)
                ));
            }
            if (bd.getRenewalCount() >= MAX_RENEWAL_COUNT) {
                throw new BadRequestException("Sách '" + bd.getBook().getTitle()
                        + "' đã đạt giới hạn gia hạn tối đa (" + MAX_RENEWAL_COUNT + " lần)");
            }
            if (bd.getBookCopy() != null) {
                String expectedCode = bd.getBookCopy().getCopyCode();
                String providedCode = item.getScannedCopyCode() != null ? item.getScannedCopyCode().trim() : "";
                if (!expectedCode.equalsIgnoreCase(providedCode)) {
                    throw new BadRequestException(String.format(
                            "Sai bản sách! Sinh viên đang mượn Bản #%d (%s) của cuốn '%s', mã đối chiếu '%s' không khớp.",
                            bd.getBookCopy().getCopyNumber(),
                            expectedCode,
                            bd.getBook().getTitle(),
                            providedCode.isEmpty() ? "(trống)" : providedCode
                    ));
                }
            }

            int overdueDays = bd.calculateUnpaidOverdueDays(now);
            BigDecimal lateFee = DESK_LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(overdueDays));
            validDetails.add(bd);
            overdueDaysByDetailId.put(bd.getId(), overdueDays);
            lateFeeByDetailId.put(bd.getId(), lateFee);
            totalLateFee = totalLateFee.add(lateFee);
        }

        if (validDetails.isEmpty()) {
            throw new BadRequestException("Không có cuốn sách hợp lệ nào trong danh sách chờ gia hạn");
        }

        return new DeskRenewalValidationResult(
                student, validDetails, overdueDaysByDetailId, lateFeeByDetailId, totalLateFee, now, today);
    }

    /**
     * Xác nhận gia hạn trực tiếp tại quầy (+45 ngày theo hướng 3B, miễn phí gia hạn;
     * nếu có phí quá hạn -> bắt buộc có phương thức thanh toán CASH/TRANSFER;
     * nếu sách đang nằm trong phiếu hẹn trả PENDING_RETURN -> tự động gỡ khỏi phiếu trả, hủy phiếu nếu rỗng)
     */
    @Transactional
    public Map<String, Object> confirmDeskRenewal(
            Long studentId,
            List<DeskRenewalItem> items,
            String paymentMethod,
            String note,
            User currentUser
    ) {
        DeskRenewalValidationResult validated = validateDeskRenewalItems(studentId, items, currentUser);
        BigDecimal totalLateFee = validated.getTotalLateFee();
        LocalDateTime now = validated.getNow();
        LocalDate today = validated.getToday();

        PaymentMethod resolvedMethod = null;
        if (totalLateFee.compareTo(BigDecimal.ZERO) > 0) {
            if (paymentMethod == null || paymentMethod.isBlank()
                    || (!"CASH".equalsIgnoreCase(paymentMethod.trim())
                            && !"TRANSFER".equalsIgnoreCase(paymentMethod.trim()))) {
                throw new BadRequestException(
                        "Có phát sinh phí quá hạn. Vui lòng chọn hình thức thanh toán: Tiền mặt (CASH) hoặc Chuyển khoản (TRANSFER)");
            }
            resolvedMethod = PaymentMethod.valueOf(paymentMethod.trim().toUpperCase(Locale.ROOT));
        }

        List<Map<String, Object>> renewedItems = new ArrayList<>();
        List<String> fineCodes = new ArrayList<>();
        List<String> updatedReturnTickets = new ArrayList<>();
        List<String> cancelledReturnTickets = new ArrayList<>();

        for (BorrowDetail bd : validated.getDetails()) {
            int overdueDays = validated.getOverdueDaysByDetailId().getOrDefault(bd.getId(), 0);
            BigDecimal lateFee = validated.getLateFeeByDetailId().getOrDefault(bd.getId(), BigDecimal.ZERO);

            // 1. Gạch nợ hoặc tạo biên lai PAID cho phí quá hạn của cuốn này (nếu có)
            if (lateFee.compareTo(BigDecimal.ZERO) > 0 && resolvedMethod != null) {
                Optional<Fine> existingUnpaid = fineRepository.findByBorrowDetailIdAndStatus(bd.getId(), FineStatus.UNPAID);
                String fineNote = "Thu phí quá hạn khi gia hạn trực tiếp tại quầy"
                        + (note != null && !note.isBlank() ? " | " + note.trim() : "");
                if (existingUnpaid.isPresent()) {
                    Fine f = existingUnpaid.get();
                    f.setOverdueDays(overdueDays);
                    f.setLateFee(lateFee);
                    f.setTotalAmount(lateFee.add(f.getDamageFee() != null ? f.getDamageFee() : BigDecimal.ZERO));
                    f.setStatus(FineStatus.PAID);
                    f.setPaymentMethod(resolvedMethod);
                    f.setPaymentDate(now);
                    f.setNote(fineNote);
                    fineRepository.save(f);
                    fineCodes.add(f.getFineCode());
                } else {
                    String fineCode = generateOnlineFineCode();
                    Fine f = Fine.builder()
                            .fineCode(fineCode)
                            .user(validated.getStudent())
                            .borrowDetail(bd)
                            .overdueDays(overdueDays)
                            .lateFee(lateFee)
                            .damageFee(BigDecimal.ZERO)
                            .totalAmount(lateFee)
                            .status(FineStatus.PAID)
                            .paymentMethod(resolvedMethod)
                            .paymentDate(now)
                            .note(fineNote)
                            .build();
                    fineRepository.save(f);
                    fineCodes.add(fineCode);
                }
            }

            // 2. Nếu cuốn sách đang nằm trong phiếu hẹn trả PENDING_RETURN -> tự động gỡ khỏi phiếu trả
            List<ReturnDetail> pendingRds = returnDetailRepository.findByBorrowDetailIdAndReturnTicketStatus(
                    bd.getId(), ReturnTicketStatus.PENDING_RETURN);
            for (ReturnDetail pendingRd : pendingRds) {
                ReturnTicket rt = pendingRd.getReturnTicket();
                if (rt != null) {
                    if (rt.getReturnDetails() != null) {
                        rt.getReturnDetails().removeIf(item -> item.getId() != null && item.getId().equals(pendingRd.getId()));
                    }
                    returnDetailRepository.delete(pendingRd);
                    int remainingCount = rt.getReturnDetails() != null ? rt.getReturnDetails().size() : 0;
                    if (remainingCount == 0) {
                        rt.setStatus(ReturnTicketStatus.CANCELLED);
                        rt.setLibrarianNote("Tự động hủy do sinh viên đã chuyển sang gia hạn trực tiếp tại quầy");
                        returnTicketRepository.save(rt);
                        if (!cancelledReturnTickets.contains(rt.getTicketCode())) {
                            cancelledReturnTickets.add(rt.getTicketCode());
                        }
                    } else {
                        String oldNote = rt.getLibrarianNote() != null ? rt.getLibrarianNote().trim() : "";
                        String append = "Đã gỡ cuốn '" + bd.getBook().getTitle() + "' do gia hạn tại quầy";
                        rt.setLibrarianNote(oldNote.isEmpty() ? append : oldNote + " | " + append);
                        returnTicketRepository.save(rt);
                        if (!updatedReturnTickets.contains(rt.getTicketCode())) {
                            updatedReturnTickets.add(rt.getTicketCode());
                        }
                    }
                }
            }

            // 3. Cập nhật gia hạn theo Hướng 3B (giữ nguyên createdAt, cộng +45 ngày từ hạn cũ hoặc hôm nay nếu quá hạn)
            LocalDate oldDueDate = bd.getDueDate() != null ? bd.getDueDate() : today;
            LocalDate newDueDate = oldDueDate.isBefore(today)
                    ? today.plusDays(RENEWAL_EXTENSION_DAYS)
                    : oldDueDate.plusDays(RENEWAL_EXTENSION_DAYS);

            bd.setDueDate(newDueDate);
            bd.setRenewalCount(bd.getRenewalCount() + 1);
            bd.setStatus(BorrowDetailStatus.BORROWING);
            bd.setOverdueFinePaidAt(null);
            bd.setOverdueGraceUntil(null);
            bd.setFinePaidUntilDate(null);
            borrowDetailRepository.save(bd);

            Map<String, Object> itemResult = new LinkedHashMap<>();
            itemResult.put("borrowDetailId", bd.getId());
            itemResult.put("bookTitle", bd.getBook() != null ? bd.getBook().getTitle() : "Tài liệu thư viện");
            itemResult.put("copyCode", bd.getCopyCode());
            itemResult.put("copyNumber", bd.getCopyNumber());
            itemResult.put("oldDueDate", oldDueDate.toString());
            itemResult.put("newDueDate", newDueDate.toString());
            itemResult.put("renewalCount", bd.getRenewalCount());
            itemResult.put("remainingRenewals", Math.max(0, MAX_RENEWAL_COUNT - bd.getRenewalCount()));
            itemResult.put("overdueDays", overdueDays);
            itemResult.put("lateFee", lateFee);
            renewedItems.add(itemResult);
        }

        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "DESK_RENEWAL_COMPLETED",
                "studentCode", validated.getStudent().getUsername(),
                "renewedCount", renewedItems.size(),
                "totalLateFee", totalLateFee
        ));

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("studentId", validated.getStudent().getId());
        response.put("studentCode", validated.getStudent().getUsername());
        response.put("studentName", validated.getStudent().getFullName());
        response.put("renewedCount", renewedItems.size());
        response.put("totalLateFee", totalLateFee);
        response.put("paymentMethod", resolvedMethod != null ? resolvedMethod.name() : null);
        response.put("fineCodes", fineCodes);
        response.put("updatedReturnTickets", updatedReturnTickets);
        response.put("cancelledReturnTickets", cancelledReturnTickets);
        response.put("renewedItems", renewedItems);
        response.put("processedAt", now);
        return response;
    }

    private Map<String, Object> toDeskRenewalLoanDto(
            BorrowDetail bd,
            String orderCampus,
            String pendingReturnTicketCode,
            LocalDateTime now,
            LocalDate today
    ) {
        int overdueDays = bd.calculateUnpaidOverdueDays(now);
        BigDecimal lateFee = DESK_LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(overdueDays));
        LocalDate oldDueDate = bd.getDueDate() != null ? bd.getDueDate() : today;
        LocalDate projectedDueDate = oldDueDate.isBefore(today)
                ? today.plusDays(RENEWAL_EXTENSION_DAYS)
                : oldDueDate.plusDays(RENEWAL_EXTENSION_DAYS);

        Map<String, Object> dto = new LinkedHashMap<>();
        dto.put("borrowDetailId", bd.getId());
        dto.put("orderCode", bd.getBorrowOrder() != null ? bd.getBorrowOrder().getOrderCode() : "");
        dto.put("bookId", bd.getBook() != null ? bd.getBook().getId() : null);
        dto.put("title", bd.getBook() != null ? bd.getBook().getTitle() : "Tài liệu thư viện");
        dto.put("author", bd.getBook() != null ? bd.getBook().getAuthor() : "");
        dto.put("documentCode", bd.getBook() != null && bd.getBook().getDocumentCode() != null
                ? bd.getBook().getDocumentCode()
                : ("BK-" + (bd.getBook() != null ? bd.getBook().getId() : bd.getId())));
        dto.put("campus", orderCampus);
        dto.put("campusLabel", CampusCode.getLabel(orderCampus));
        dto.put("bookCopyId", bd.getBookCopyId());
        dto.put("copyCode", bd.getCopyCode());
        dto.put("copyNumber", bd.getCopyNumber());
        dto.put("borrowDate", bd.getCreatedAt() != null ? bd.getCreatedAt().toLocalDate().toString() : null);
        dto.put("dueDate", oldDueDate.toString());
        dto.put("projectedDueDate", projectedDueDate.toString());
        dto.put("renewalCount", bd.getRenewalCount());
        dto.put("maxRenewals", MAX_RENEWAL_COUNT);
        dto.put("canRenew", bd.getRenewalCount() < MAX_RENEWAL_COUNT);
        dto.put("isOverdue", overdueDays > 0);
        dto.put("overdueDays", overdueDays);
        dto.put("lateFee", lateFee);
        dto.put("pendingReturnTicketCode", pendingReturnTicketCode);
        return dto;
    }

    @Data
    public static class BorrowConditionItem {
        private Long borrowDetailId;
        private Long bookCopyId;
        private String copyCode;
        private BookCondition borrowCondition;
        private List<BookCondition> borrowConditions;
        private String borrowConditionNote;
    }

    @Data
    public static class DeskRenewalItem {
        private Long borrowDetailId;
        private String scannedCopyCode;
    }

    @Data
    @lombok.AllArgsConstructor
    public static class DeskRenewalValidationResult {
        private User student;
        private List<BorrowDetail> details;
        private Map<Long, Integer> overdueDaysByDetailId;
        private Map<Long, BigDecimal> lateFeeByDetailId;
        private BigDecimal totalLateFee;
        private LocalDateTime now;
        private LocalDate today;
    }
}
