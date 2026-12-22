package com.library.service;

import com.library.common.exception.BadRequestException;
import com.library.common.exception.ResourceNotFoundException;
import com.library.entity.Book;
import com.library.entity.BorrowDetail;
import com.library.entity.BorrowOrder;
import com.library.entity.Fine;
import com.library.entity.User;
import com.library.enums.BookCondition;
import com.library.enums.BorrowDetailStatus;
import com.library.enums.BorrowOrderStatus;
import com.library.enums.CampusCode;
import com.library.enums.FineStatus;
import com.library.enums.PaymentMethod;
import com.library.enums.ReturnTicketStatus;
import com.library.enums.Role;
import com.library.repository.BorrowDetailRepository;
import com.library.repository.BorrowOrderRepository;
import com.library.repository.FineRepository;
import com.library.repository.ReturnDetailRepository;
import com.library.util.EmailTemplateHelper;
import lombok.Data;
import lombok.RequiredArgsConstructor;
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
 * - Tính toán hạn trả tiêu chuẩn (45 ngày) và gia hạn trực tuyến (+7 ngày, tối
 * đa 2 lần)
 */
@Service
@RequiredArgsConstructor
public class BorrowService {

    public static final int MAX_ACTIVE_BOOKS_PER_STUDENT = 20;
    public static final int STANDARD_BORROW_DAYS = 45;
    public static final int MAX_RENEWAL_COUNT = 2;
    public static final int RENEWAL_EXTENSION_DAYS = 45;
    public static final BigDecimal ONLINE_RENEWAL_FEE_PER_BOOK = BigDecimal.valueOf(10000);

    private final BorrowOrderRepository borrowOrderRepository;
    private final BorrowDetailRepository borrowDetailRepository;
    private final FineRepository fineRepository;
    private final ReturnDetailRepository returnDetailRepository;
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
     * Gia hạn sách trực tuyến (+7 ngày, tối đa 2 lần; chặn toàn bộ nếu còn sách quá hạn chưa đóng phạt)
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

        detail.setCreatedAt(now);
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
        responseData.put("newBorrowDate", today);
        responseData.put("oldDueDate", oldDueDate);
        responseData.put("newDueDate", newDueDate);
        responseData.put("renewalCount", detail.getRenewalCount());
        responseData.put("remainingRenewals", Math.max(0, MAX_RENEWAL_COUNT - detail.getRenewalCount()));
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

            detail.setCreatedAt(now);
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

        for (BorrowOrder order : orders) {
            initializeOrderAssociations(order);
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
        for (BorrowDetail detail : order.getBorrowDetails()) {
            if (detail.getStatus() != BorrowDetailStatus.RETURNED && detail.getStatus() != BorrowDetailStatus.LOST) {
                bookService.releaseBookToStock(detail.getBook(), false, campus);
                detail.setStatus(BorrowDetailStatus.RETURNED);
            }
        }

        order.setStatus(BorrowOrderStatus.CANCELLED);
        order.setCancelledAt(LocalDateTime.now());
        BorrowOrder saved = borrowOrderRepository.save(order);
        initializeOrderAssociations(saved);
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
        orders.getContent().forEach(order -> {
            if (order.getUser() != null) {
                order.getUser().getFullName();
            }
            if (order.getBorrowDetails() != null) {
                order.getBorrowDetails().forEach(detail -> {
                    if (detail.getBook() != null) {
                        detail.getBook().getTitle();
                    }
                });
            }
        });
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
        BorrowOrder order = borrowOrderRepository.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Đơn mượn", "id", orderId));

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
        return updateOrderStatus(orderId, status, null);
    }

    /**
     * Thủ thư cập nhật trạng thái đơn mượn kèm xác nhận tình trạng ban đầu của từng cuốn sách
     */
    @Transactional
    public BorrowOrder updateOrderStatus(Long orderId, BorrowOrderStatus status, List<BorrowConditionItem> items) {
        BorrowOrder order = borrowOrderRepository.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Đơn mượn", "id", orderId));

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
                    detail.setStatus(BorrowDetailStatus.RETURNED);
                }
            }
            order.setCancelledAt(LocalDateTime.now());
        } else if (status == BorrowOrderStatus.BORROWED && previousStatus != BorrowOrderStatus.BORROWED) {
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
                && previousStatus != BorrowOrderStatus.READY_FOR_PICKUP
                && emailService != null
                && updated.getUser() != null
                && updated.getUser().getEmail() != null
                && !updated.getUser().getEmail().isBlank()) {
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
                String qrDataUri = "data:image/png;base64," + qrService.generateBorrowQrBase64(
                        updated.getOrderCode(),
                        updated.getUser().getUsername(),
                        bookTitles);
                emailService.sendOrderReadyNotice(
                        updated.getUser().getEmail(),
                        updated.getUser().getFullName(),
                        updated.getUser().getUsername(),
                        updated.getId(),
                        pickupInfo,
                        bookItems,
                        qrDataUri);
            } catch (Exception ignored) {
                // Không làm gián đoạn thao tác duyệt đơn nếu gửi mail lỗi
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

    @Data
    public static class BorrowConditionItem {
        private Long borrowDetailId;
        private BookCondition borrowCondition;
        private List<BookCondition> borrowConditions;
        private String borrowConditionNote;
    }
}
