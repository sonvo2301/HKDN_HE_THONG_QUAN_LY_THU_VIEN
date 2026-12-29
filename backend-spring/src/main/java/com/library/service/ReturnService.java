package com.library.service;

import com.library.common.exception.BadRequestException;
import com.library.common.exception.ResourceNotFoundException;
import com.library.entity.*;
import com.library.enums.*;
import com.library.repository.*;
import com.library.util.EmailTemplateHelper;
import lombok.Data;
import lombok.RequiredArgsConstructor;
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
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Service xử lý toàn bộ nghiệp vụ Hẹn trả sách sớm (ReturnTicket) và Đối soát
 * hoàn tất trả tại quầy
 * - Validate chặt chẽ ngày hẹn trả sớm (today <= scheduledReturnDate <=
 * dueDate)
 * - Sinh mã QR phiếu trả sách qua QrService
 * - Đối soát tình trạng sách vật lý, tự động tính phạt trễ hạn (5.000đ/ngày) +
 * phụ thu hư hại
 * - Phối hợp với BookService cập nhật lại tồn kho khả dụng (availableQuantity +
 * 1)
 */
@Service
@RequiredArgsConstructor
public class ReturnService {

    public static final BigDecimal LATE_FEE_PER_DAY = new BigDecimal("5000");

    private final ReturnTicketRepository returnTicketRepository;
    private final ReturnDetailRepository returnDetailRepository;
    private final BorrowDetailRepository borrowDetailRepository;
    private final BorrowOrderRepository borrowOrderRepository;
    private final BookCopyRepository bookCopyRepository;
    private final FineRepository fineRepository;
    private final BookService bookService;
    private final QrService qrService;
    private final EmailService emailService;
    private final SimpMessagingTemplate messagingTemplate;

    /**
     * Sinh viên tạo phiếu hẹn trả sách sớm kèm mã QR (Validate scheduledReturnDate
     * <= dueDate)
     */
    @Transactional
    public Map<String, Object> createReturnTicket(
            User currentUser,
            List<Long> borrowDetailIds,
            LocalDate scheduledReturnDate) {
        return createReturnTicket(currentUser, borrowDetailIds, scheduledReturnDate, null);
    }

    /**
     * Sinh viên tạo phiếu hẹn trả sách sớm kèm mã QR và ràng buộc trả về đúng cơ sở
     * đã mượn
     */
    @Transactional
    public Map<String, Object> createReturnTicket(
            User currentUser,
            List<Long> borrowDetailIds,
            LocalDate scheduledReturnDate,
            String returnCampus) {
        if (currentUser == null) {
            throw new BadRequestException("Vui lòng đăng nhập để tạo phiếu hẹn trả sách");
        }

        String requestedCampus = null;
        if (returnCampus != null && !returnCampus.isBlank()) {
            requestedCampus = CampusCode.normalize(returnCampus);
            if (requestedCampus == null) {
                throw new BadRequestException("Cơ sở trả sách không hợp lệ. Vui lòng chọn CS1, CS2 hoặc CS3");
            }
        }

        LocalDate today = LocalDate.now();
        if (scheduledReturnDate.isBefore(today)) {
            throw new BadRequestException("Ngày hẹn trả sách không được nhỏ hơn ngày hiện tại");
        }

        autoCancelExpiredReturnTickets();
        LocalDateTime now = LocalDateTime.now();
        LocalDate effectiveEvalDate = resolveReturnEvalDate(scheduledReturnDate, today);

        String ticketCode = generateTicketCode();
        ReturnTicket ticket = ReturnTicket.builder()
                .ticketCode(ticketCode)
                .user(currentUser)
                .scheduledReturnDate(scheduledReturnDate)
                .status(ReturnTicketStatus.PENDING_RETURN)
                .build();

        List<Map<String, Object>> booksInfo = new ArrayList<>();
        List<String> bookTitles = new ArrayList<>();
        Set<String> originCampuses = new LinkedHashSet<>();

        for (Long borrowDetailId : borrowDetailIds.stream().distinct().toList()) {
            BorrowDetail borrowDetail = borrowDetailRepository.findById(borrowDetailId)
                    .orElseThrow(() -> new ResourceNotFoundException("Chi tiết mượn sách", "id", borrowDetailId));

            // 1. Kiểm tra quyền sở hữu
            if (!borrowDetail.getBorrowOrder().getUser().getId().equals(currentUser.getId())) {
                throw new BadRequestException("Bạn không thể tạo phiếu trả cho sách của sinh viên khác");
            }

            // 2. Chỉ cho phép tạo phiếu hẹn trả đối với đơn đã bàn giao tại quầy (BORROWED)
            if (borrowDetail.getBorrowOrder().getStatus() != BorrowOrderStatus.BORROWED) {
                throw new BadRequestException(
                        "Cuốn sách '" + borrowDetail.getBook().getTitle()
                                + "' thuộc đơn chưa bàn giao tại quầy, chưa thể tạo phiếu hẹn trả");
            }

            // 3. Kiểm tra trạng thái sách đang mượn
            if (borrowDetail.getStatus() == BorrowDetailStatus.RETURNED
                    || borrowDetail.getStatus() == BorrowDetailStatus.LOST) {
                throw new BadRequestException(
                        "Cuốn sách '" + borrowDetail.getBook().getTitle() + "' đã được trả hoặc đã báo mất trước đó");
            }

            // 4. Ràng buộc cơ sở trả: Mượn ở cơ sở nào bắt buộc phải trả về đúng cơ sở đó
            String originCampus = CampusCode.resolveOrDefault(
                    borrowDetail.getBorrowOrder().getPickupCampus(),
                    borrowDetail.getBorrowOrder().getNote());
            originCampuses.add(originCampus);
            if (requestedCampus != null && !requestedCampus.equals(originCampus)) {
                throw new BadRequestException(String.format(
                        "Sách '%s' được mượn tại %s nên bắt buộc phải trả về đúng %s (không thể trả tại %s)",
                        borrowDetail.getBook().getTitle(),
                        CampusCode.getLabel(originCampus),
                        CampusCode.getLabel(originCampus),
                        CampusCode.getLabel(requestedCampus)));
            }

            // 5. Validate quy tắc nghiệp vụ:
            // - Nếu sách chưa quá hạn: ngày hẹn trả không vượt quá dueDate
            // - Nếu sách đã quá hạn: cho phép hẹn trả trong vòng tối đa 3 ngày kể từ hôm
            // nay
            if (borrowDetail.getDueDate() != null) {
                if (!borrowDetail.getDueDate().isBefore(today)) {
                    if (scheduledReturnDate.isAfter(borrowDetail.getDueDate())) {
                        throw new BadRequestException(String.format(
                                "Ngày hẹn trả (%s) của cuốn sách '%s' không được vượt quá hạn trả quy định (%s)",
                                scheduledReturnDate, borrowDetail.getBook().getTitle(), borrowDetail.getDueDate()));
                    }
                } else if (scheduledReturnDate.isAfter(today.plusDays(3))) {
                    throw new BadRequestException(String.format(
                            "Sách '%s' đã quá hạn trả (%s). Vui lòng đặt lịch mang trả trong vòng 3 ngày tới (tối đa %s)",
                            borrowDetail.getBook().getTitle(), borrowDetail.getDueDate(), today.plusDays(3)));
                }
            }

            // 6. Kiểm tra không tạo trùng phiếu hẹn trả đang chờ
            boolean alreadyInPendingTicket = returnDetailRepository.existsByBorrowDetailIdAndReturnTicketStatus(
                    borrowDetailId, ReturnTicketStatus.PENDING_RETURN);
            if (alreadyInPendingTicket) {
                throw new BadRequestException("Cuốn sách '" + borrowDetail.getBook().getTitle()
                        + "' đã có trong một phiếu hẹn trả đang chờ xử lý");
            }

            ReturnDetail returnDetail = ReturnDetail.builder()
                    .borrowDetail(borrowDetail)
                    .bookCondition(BookCondition.NORMAL)
                    .damageFee(BigDecimal.ZERO)
                    .build();
            ticket.addDetail(returnDetail);

            int unpaidDays = borrowDetail.calculateUnpaidOverdueDaysForDate(effectiveEvalDate, now);
            BigDecimal lateFee = LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(unpaidDays));
            bookTitles.add(borrowDetail.getBook().getTitle());
            Map<String, Object> bookInfo = new LinkedHashMap<>();
            bookInfo.put("borrowDetailId", borrowDetail.getId());
            bookInfo.put("bookId", borrowDetail.getBook().getId());
            bookInfo.put("title", borrowDetail.getBook().getTitle());
            bookInfo.put("pickupCampus", originCampus);
            bookInfo.put("dueDate", borrowDetail.getDueDate() != null ? borrowDetail.getDueDate().toString() : "");
            bookInfo.put("overdueDays", unpaidDays);
            bookInfo.put("lateFee", lateFee);
            booksInfo.add(bookInfo);
        }

        if (originCampuses.size() > 1) {
            List<String> campusLabels = originCampuses.stream().map(CampusCode::getLabel).toList();
            throw new BadRequestException(
                    "Không thể gộp sách mượn từ nhiều cơ sở khác nhau (" + String.join(", ", campusLabels)
                            + ") vào cùng một phiếu hẹn trả. Sách mượn ở cơ sở nào bắt buộc phải trả về đúng cơ sở đó — vui lòng tạo phiếu trả riêng cho từng cơ sở.");
        }

        String enforcedCampus = originCampuses.isEmpty()
                ? (requestedCampus != null ? requestedCampus : "CS1")
                : originCampuses.iterator().next();
        ticket.setReturnCampus(enforcedCampus);

        ReturnTicket savedTicket = returnTicketRepository.save(ticket);
        populateTicketFineSummary(savedTicket);

        // 7. Sinh mã QR Base64 cho phiếu hẹn trả (fallback sang ticketCode ngắn gọn nếu
        // lỗi)
        String qrBase64 = null;
        try {
            qrBase64 = "data:image/png;base64," +
                    qrService.generateReturnQrBase64(savedTicket.getTicketCode(), bookTitles);
        } catch (Exception ex) {
            try {
                qrBase64 = "data:image/png;base64," +
                        qrService.generateQrBase64FromContent(savedTicket.getTicketCode());
            } catch (Exception ignored) {
                qrBase64 = null;
            }
        }

        Map<String, Object> responseData = new LinkedHashMap<>();
        responseData.put("ticketId", savedTicket.getId());
        responseData.put("ticketCode", savedTicket.getTicketCode());
        responseData.put("scheduledReturnDate", savedTicket.getScheduledReturnDate());
        responseData.put("returnCampus", enforcedCampus);
        responseData.put("returnCampusLabel", CampusCode.getFullAddress(enforcedCampus));
        responseData.put("status", savedTicket.getStatus().name());
        responseData.put("qrCodeBase64", qrBase64);
        responseData.put("books", booksInfo);
        responseData.put("ticketLateFee", savedTicket.getTicketLateFee());
        responseData.put("accountFineAmount", savedTicket.getAccountFineAmount());
        responseData.put("accountFineItems", savedTicket.getAccountFineItems());
        responseData.put("totalPayableAmount", savedTicket.getTotalPayableAmount());

        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "NEW_RETURN_TICKET",
                "ticketCode", savedTicket.getTicketCode(),
                "returnCampus", enforcedCampus,
                "studentName", currentUser.getFullName(),
                "bookCount", booksInfo.size()));

        return responseData;
    }

    /**
     * Thủ thư đối soát tình trạng sách vật lý, xử lý hoàn tất trả sách tại quầy &
     * cập nhật tồn kho
     */
    @Transactional
    public Map<String, Object> completeReturnTicket(
            Long ticketId,
            List<ReturnItemInspection> items,
            String librarianNote) {
        return completeReturnTicket(ticketId, items, librarianNote, null, null);
    }

    /**
     * Thủ thư đối soát tình trạng sách vật lý, cập nhật tồn kho và xử lý thanh toán
     * phạt (nếu có)
     */
    @Transactional
    public Map<String, Object> completeReturnTicket(
            Long ticketId,
            List<ReturnItemInspection> items,
            String librarianNote,
            String paymentMethod) {
        return completeReturnTicket(ticketId, items, librarianNote, paymentMethod, null);
    }

    /**
     * Thủ thư đối soát tình trạng sách vật lý tại quầy (kiểm tra đúng cơ sở trả),
     * hoàn tất nhận trả & cộng kho đúng cơ sở
     */
    @Transactional
    public Map<String, Object> completeReturnTicket(
            Long ticketId,
            List<ReturnItemInspection> items,
            String librarianNote,
            String paymentMethod,
            String stationCampus) {
        return completeReturnTicket(ticketId, items, librarianNote, paymentMethod, stationCampus, null, null, null);
    }

    /**
     * Thủ thư đối soát tình trạng sách vật lý tại quầy (kiểm tra đúng cơ sở trả),
     * hoàn tất nhận trả & cộng kho đúng cơ sở, hỗ trợ chọn lọc các khoản nợ phạt
     * tài khoản cần thu gộp
     */
    @Transactional
    public Map<String, Object> completeReturnTicket(
            Long ticketId,
            List<ReturnItemInspection> items,
            String librarianNote,
            String paymentMethod,
            String stationCampus,
            Boolean includeAccountFines,
            List<Long> settledFineIds,
            List<Long> settledBorrowDetailIds) {
        autoCancelExpiredReturnTickets();

        ReturnTicket ticket = returnTicketRepository.findById(ticketId)
                .orElseThrow(() -> new ResourceNotFoundException("Phiếu hẹn trả", "id", ticketId));

        if (ticket.getStatus() != ReturnTicketStatus.PENDING_RETURN) {
            if (ticket.getStatus() == ReturnTicketStatus.CANCELLED
                    && ticket.getScheduledReturnDate() != null
                    && ticket.getScheduledReturnDate().isBefore(LocalDate.now())) {
                throw new BadRequestException("Phiếu hẹn trả " + ticket.getTicketCode()
                        + " đã quá ngày hẹn (" + ticket.getScheduledReturnDate()
                        + ") và đã tự động hủy. Vui lòng tạo phiếu hẹn trả mới");
            }
            throw new BadRequestException("Phiếu trả này đã được hoàn tất hoặc đã hủy trước đó");
        }

        Set<String> originCampuses = new LinkedHashSet<>();
        if (ticket.getReturnDetails() != null) {
            for (ReturnDetail rd : ticket.getReturnDetails()) {
                BorrowDetail bd = rd.getBorrowDetail();
                if (bd != null && bd.getBorrowOrder() != null) {
                    originCampuses.add(CampusCode.resolveOrDefault(
                            bd.getBorrowOrder().getPickupCampus(),
                            bd.getBorrowOrder().getNote()));
                }
            }
        }
        if (originCampuses.size() > 1) {
            throw new BadRequestException(
                    "Phiếu trả chứa sách từ nhiều cơ sở khác nhau, không thể đối soát chung một quầy");
        }
        String requiredCampus = !originCampuses.isEmpty()
                ? originCampuses.iterator().next()
                : CampusCode.resolveOrDefault(ticket.getReturnCampus(), null);
        ticket.setReturnCampus(requiredCampus);

        if (stationCampus != null && !stationCampus.isBlank()) {
            String normalizedStation = CampusCode.normalize(stationCampus);
            if (normalizedStation == null) {
                throw new BadRequestException("Mã cơ sở quầy tiếp nhận không hợp lệ");
            }
            if (!normalizedStation.equals(requiredCampus)) {
                throw new BadRequestException(String.format(
                        "Sai cơ sở trả sách! Phiếu %s gồm sách mượn tại %s nên bắt buộc phải trả về đúng %s (Quầy hiện tại: %s)",
                        ticket.getTicketCode(),
                        CampusCode.getLabel(requiredCampus),
                        CampusCode.getLabel(requiredCampus),
                        CampusCode.getLabel(normalizedStation)));
            }
        }

        Map<Long, ReturnItemInspection> inspectionMap = new HashMap<>();
        if (items != null) {
            for (ReturnItemInspection item : items) {
                inspectionMap.put(item.getBorrowDetailId(), item);
            }
        }

        LocalDateTime now = LocalDateTime.now();
        LocalDate evalDate = resolveReturnEvalDate(ticket.getScheduledReturnDate(), now.toLocalDate());
        Set<Long> ticketDetailIds = ticket.getReturnDetails() != null
                ? ticket.getReturnDetails().stream()
                        .map(ReturnDetail::getBorrowDetail)
                        .filter(Objects::nonNull)
                        .map(BorrowDetail::getId)
                        .collect(java.util.stream.Collectors.toSet())
                : Set.of();
        AccountFineSnapshot rawAccountSnapshot = ticket.getUser() != null
                ? computeAccountPendingFines(ticket.getUser().getId(), ticketDetailIds, now, evalDate)
                : AccountFineSnapshot.empty();
        AccountFineSnapshot accountSnapshot = filterAccountSnapshot(
                rawAccountSnapshot, includeAccountFines, settledFineIds, settledBorrowDetailIds);

        int totalOverdueDays = 0;
        BigDecimal totalLateFee = BigDecimal.ZERO;
        BigDecimal totalDamageFee = BigDecimal.ZERO;
        Set<BorrowOrder> affectedOrders = new HashSet<>();
        List<BorrowDetail> finedTicketDetails = new ArrayList<>();

        // 1. Đối soát từng cuốn sách trong phiếu trả và cập nhật lại đúng kho cơ sở đã
        // mượn qua BookService
        for (ReturnDetail rd : ticket.getReturnDetails()) {
            BorrowDetail bd = rd.getBorrowDetail();
            Book book = bd.getBook();
            String originCampus = CampusCode.resolveOrDefault(
                    bd.getBorrowOrder() != null ? bd.getBorrowOrder().getPickupCampus() : null,
                    bd.getBorrowOrder() != null ? bd.getBorrowOrder().getNote() : null);

            ReturnItemInspection inspection = inspectionMap.get(bd.getId());
            List<BookCondition> borrowConditions = bd.getBorrowConditionList();
            List<BookCondition> selectedConditions = resolveAndValidateReturnConditions(
                    borrowConditions, inspection, book.getTitle());
            BookCondition condition = BookCondition.getHighestSeverity(selectedConditions);
            BigDecimal damageFee = (inspection != null && inspection.getDamageFee() != null)
                    ? inspection.getDamageFee()
                    : BookCondition.calculateSetDiffDamageFee(borrowConditions, selectedConditions);
            if (damageFee.compareTo(BigDecimal.ZERO) < 0) {
                throw new BadRequestException("Phụ thu hư hại không được âm");
            }
            String note = (inspection != null) ? inspection.getNote() : null;

            rd.setBookCondition(condition);
            rd.setBookConditions(BookCondition.toStorageString(selectedConditions));
            rd.setDamageFee(damageFee);
            rd.setNote(note);

            // Tính số ngày quá hạn và tiền phạt trễ hạn (5.000đ/ngày), tự động trừ phần đã
            // đóng phạt online trong hạn 24h hoặc đã nằm trong biên lai UNPAID (có hư hại)
            boolean coveredByExistingUnpaidFine = rawAccountSnapshot.getCoveredBorrowDetailIds().contains(bd.getId());
            int overdueDays = coveredByExistingUnpaidFine ? 0 : bd.calculateUnpaidOverdueDaysForDate(evalDate, now);
            BigDecimal lateFee = LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(overdueDays));

            totalOverdueDays += overdueDays;
            totalLateFee = totalLateFee.add(lateFee);
            totalDamageFee = totalDamageFee.add(damageFee);
            if (overdueDays > 0 || damageFee.compareTo(BigDecimal.ZERO) > 0) {
                finedTicketDetails.add(bd);
            }

            // Cập nhật trạng thái chi tiết mượn & hoàn trả sách vào đúng kho cơ sở đã mượn
            boolean isLost = selectedConditions.contains(BookCondition.LOST);
            if (bd.getBookCopy() != null) {
                if (!isLost) {
                    String expectedCode = bd.getBookCopy().getCopyCode();
                    String providedCode = (inspection != null && inspection.getScannedCopyCode() != null)
                            ? inspection.getScannedCopyCode().trim()
                            : "";
                    if (!expectedCode.equalsIgnoreCase(providedCode)) {
                        throw new BadRequestException(String.format(
                                "Sai bản sách khi trả! Sinh viên đang mượn Bản #%d (%s) của cuốn '%s', mã đối chiếu '%s' không khớp.",
                                bd.getBookCopy().getCopyNumber(),
                                expectedCode,
                                book.getTitle(),
                                providedCode.isEmpty() ? "(chưa quét)" : providedCode
                        ));
                    }
                }
                BookCopy lockedCopy = bookCopyRepository.findByIdForUpdate(bd.getBookCopy().getId())
                        .orElse(bd.getBookCopy());
                if (isLost) {
                    lockedCopy.setStatus(BookCopyStatus.LOST);
                } else {
                    lockedCopy.setStatus(BookCopyStatus.AVAILABLE);
                    lockedCopy.setCurrentCondition(condition);
                    lockedCopy.setCurrentConditions(BookCondition.toStorageString(selectedConditions));
                    String resolvedCopyNote = (note != null && !note.isBlank())
                            ? note.trim()
                            : (condition != BookCondition.NORMAL ? bd.getBorrowConditionNote() : null);
                    lockedCopy.setConditionNote(resolvedCopyNote);
                }
                bookCopyRepository.save(lockedCopy);
            }

            bd.setStatus(isLost ? BorrowDetailStatus.LOST : BorrowDetailStatus.RETURNED);
            bd.setActualReturnDate(now);
            bd.setOverdueGraceUntil(null);

            bookService.releaseBookToStock(book, isLost, originCampus);
            borrowDetailRepository.save(bd);
            affectedOrders.add(bd.getBorrowOrder());
        }

        // 2. Cập nhật trạng thái phiếu hẹn trả sang COMPLETED
        if (librarianNote != null) {
            ticket.setLibrarianNote(librarianNote);
        }
        ticket.setActualReturnDate(now);
        ticket.setStatus(ReturnTicketStatus.COMPLETED);
        returnTicketRepository.save(ticket);

        // 3. Nếu toàn bộ sách trong đơn mượn gốc đã được trả hết -> chuyển BorrowOrder
        // sang RETURNED
        for (BorrowOrder order : affectedOrders) {
            boolean allReturned = order.getBorrowDetails().stream()
                    .allMatch(d -> d.getStatus() == BorrowDetailStatus.RETURNED
                            || d.getStatus() == BorrowDetailStatus.LOST);
            if (allReturned) {
                order.setStatus(BorrowOrderStatus.RETURNED);
                borrowOrderRepository.save(order);
            }
        }

        // 4. Thu gộp toàn bộ phí phạt (phí phát sinh trên phiếu trả + công nợ phạt tài
        // khoản)
        BigDecimal ticketFineAmount = totalLateFee.add(totalDamageFee);
        BigDecimal accountFineSettledAmount = accountSnapshot.getTotalAmount();
        BigDecimal grandTotalFine = ticketFineAmount.add(accountFineSettledAmount);
        Fine createdFine = null;
        if (grandTotalFine.compareTo(BigDecimal.ZERO) > 0) {
            if (paymentMethod == null || paymentMethod.isBlank()
                    || (!"CASH".equalsIgnoreCase(paymentMethod.trim())
                            && !"TRANSFER".equalsIgnoreCase(paymentMethod.trim()))) {
                throw new BadRequestException(
                        "Vui lòng chọn hình thức thanh toán phí phạt: Tiền mặt (CASH) hoặc Chuyển khoản (TRANSFER)");
            }
            PaymentMethod resolvedMethod = PaymentMethod.valueOf(paymentMethod.trim().toUpperCase());
            Set<String> reservedCodes = new HashSet<>();

            BigDecimal settledMergedLateTotal = BigDecimal.ZERO;
            int settledMergedDaysTotal = 0;
            for (Fine mergedFine : rawAccountSnapshot.getMergedInTicketUnpaidFines()) {
                BorrowDetail mBd = mergedFine.getBorrowDetail();
                int mDays = (mBd != null)
                        ? mBd.calculateUnpaidOverdueDaysForDate(evalDate, now)
                        : Objects.requireNonNullElse(mergedFine.getOverdueDays(), 0);
                BigDecimal mLate = LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(Math.max(0, mDays)));
                mergedFine.setOverdueDays(Math.max(0, mDays));
                mergedFine.setLateFee(mLate);
                mergedFine.setDamageFee(BigDecimal.ZERO);
                mergedFine.setTotalAmount(mLate);
                mergedFine.setStatus(FineStatus.PAID);
                mergedFine.setPaymentMethod(resolvedMethod);
                mergedFine.setPaymentDate(now);
                mergedFine.setReturnTicket(ticket);
                mergedFine.setNote("Phát sinh khi đối soát phiếu trả " + ticket.getTicketCode());
                Fine savedMerged = fineRepository.save(mergedFine);
                if (createdFine == null) {
                    createdFine = savedMerged;
                }
                settledMergedLateTotal = settledMergedLateTotal.add(mLate);
                settledMergedDaysTotal += Math.max(0, mDays);
            }

            BigDecimal remainingLateToCreate = totalLateFee.subtract(settledMergedLateTotal).max(BigDecimal.ZERO);
            BigDecimal remainingTicketAmountToCreate = remainingLateToCreate.add(totalDamageFee);
            int remainingDaysToCreate = Math.max(0, totalOverdueDays - settledMergedDaysTotal);

            if (remainingTicketAmountToCreate.compareTo(BigDecimal.ZERO) > 0) {
                BorrowDetail singleFinedDetail = finedTicketDetails.size() == 1
                        ? finedTicketDetails.get(0)
                        : (ticket.getReturnDetails() != null && ticket.getReturnDetails().size() == 1
                                ? ticket.getReturnDetails().get(0).getBorrowDetail()
                                : null);
                Fine fine = Fine.builder()
                        .fineCode(generateUniqueFineCode(reservedCodes))
                        .user(ticket.getUser())
                        .borrowDetail(singleFinedDetail)
                        .returnTicket(ticket)
                        .overdueDays(remainingDaysToCreate)
                        .lateFee(remainingLateToCreate)
                        .damageFee(totalDamageFee)
                        .totalAmount(remainingTicketAmountToCreate)
                        .status(FineStatus.PAID)
                        .paymentMethod(resolvedMethod)
                        .paymentDate(now)
                        .note("Phát sinh khi đối soát phiếu trả " + ticket.getTicketCode())
                        .build();
                createdFine = fineRepository.save(fine);
            }

            // 4a. Gạch nợ các biên lai Fine đang UNPAID của sinh viên
            for (Fine unpaidFine : accountSnapshot.getUnpaidFines()) {
                Integer resolvedDays = accountSnapshot.getUnpaidFineResolvedDays() != null
                        ? accountSnapshot.getUnpaidFineResolvedDays().get(unpaidFine.getId())
                        : null;
                BigDecimal resolvedLate = accountSnapshot.getUnpaidFineResolvedLateFees() != null
                        ? accountSnapshot.getUnpaidFineResolvedLateFees().get(unpaidFine.getId())
                        : null;
                if (resolvedDays != null && resolvedLate != null) {
                    BigDecimal dmg = Objects.requireNonNullElse(unpaidFine.getDamageFee(), BigDecimal.ZERO);
                    unpaidFine.setOverdueDays(resolvedDays);
                    unpaidFine.setLateFee(resolvedLate);
                    unpaidFine.setTotalAmount(resolvedLate.add(dmg));
                }
                unpaidFine.setStatus(FineStatus.PAID);
                unpaidFine.setPaymentMethod(resolvedMethod);
                unpaidFine.setPaymentDate(now);
                if (unpaidFine.getReturnTicket() == null) {
                    unpaidFine.setReturnTicket(ticket);
                }
                String oldNote = unpaidFine.getNote() != null ? unpaidFine.getNote().trim() : "";
                String suffix = "Thu gộp cùng phiếu trả " + ticket.getTicketCode();
                unpaidFine.setNote(oldNote.isEmpty() ? suffix : oldNote + " | " + suffix);
                fineRepository.save(unpaidFine);

                BorrowDetail linkedBd = unpaidFine.getBorrowDetail();
                if (linkedBd != null
                        && !ticketDetailIds.contains(linkedBd.getId())
                        && (linkedBd.getStatus() == BorrowDetailStatus.BORROWING
                                || linkedBd.getStatus() == BorrowDetailStatus.OVERDUE)
                        && linkedBd.getDueDate() != null
                        && linkedBd.getDueDate().isBefore(evalDate)) {
                    linkedBd.setOverdueFinePaidAt(now);
                    linkedBd.setOverdueGraceUntil(now.plusHours(24));
                    linkedBd.setFinePaidUntilDate(evalDate);
                    if (linkedBd.getStatus() == BorrowDetailStatus.BORROWING) {
                        linkedBd.setStatus(BorrowDetailStatus.OVERDUE);
                    }
                    borrowDetailRepository.save(linkedBd);
                }
            }

            // 4b. Gạch nợ phí quá hạn của các sách khác đang giữ và cấp ân hạn 24h để tránh
            // thu trùng
            for (OtherOverdueEntry entry : accountSnapshot.getOverdueDetails()) {
                BorrowDetail otherBd = entry.getBorrowDetail();
                otherBd.setOverdueFinePaidAt(now);
                otherBd.setOverdueGraceUntil(now.plusHours(24));
                otherBd.setFinePaidUntilDate(evalDate);
                if (otherBd.getStatus() == BorrowDetailStatus.BORROWING) {
                    otherBd.setStatus(BorrowDetailStatus.OVERDUE);
                }
                borrowDetailRepository.save(otherBd);

                String bookTitle = otherBd.getBook() != null ? otherBd.getBook().getTitle() : "Sách đang mượn";
                Fine settledOtherFine = Fine.builder()
                        .fineCode(generateUniqueFineCode(reservedCodes))
                        .user(ticket.getUser())
                        .returnTicket(ticket)
                        .borrowDetail(otherBd)
                        .overdueDays(entry.getOverdueDays())
                        .lateFee(entry.getAmount())
                        .damageFee(BigDecimal.ZERO)
                        .totalAmount(entry.getAmount())
                        .status(FineStatus.PAID)
                        .paymentMethod(resolvedMethod)
                        .paymentDate(now)
                        .note("Thu gộp phí quá hạn tài khoản (ân hạn 24h) - " + bookTitle + " cùng phiếu trả "
                                + ticket.getTicketCode())
                        .build();
                Fine savedOtherFine = fineRepository.save(settledOtherFine);
                if (createdFine == null) {
                    createdFine = savedOtherFine;
                }
            }
        }

        Map<String, Object> responseData = new LinkedHashMap<>();
        responseData.put("ticketId", ticket.getId());
        responseData.put("ticketCode", ticket.getTicketCode());
        responseData.put("status", ticket.getStatus().name());
        responseData.put("returnCampus", requiredCampus);
        responseData.put("returnCampusLabel", CampusCode.getFullAddress(requiredCampus));
        responseData.put("actualReturnDate", ticket.getActualReturnDate());
        responseData.put("overdueDays", totalOverdueDays);
        responseData.put("lateFee", totalLateFee);
        responseData.put("damageFee", totalDamageFee);
        responseData.put("ticketFineAmount", ticketFineAmount);
        responseData.put("accountFineAmount", accountFineSettledAmount);
        responseData.put("accountFineSettledCount", accountSnapshot.getItems().size());
        responseData.put("totalFineAmount", grandTotalFine);
        if (createdFine != null) {
            responseData.put("fineId", createdFine.getId());
            responseData.put("fineCode", createdFine.getFineCode());
            responseData.put("fineStatus", createdFine.getStatus().name());
        }

        messagingTemplate.convertAndSend("/topic/scan-station", Map.of(
                "event", "RETURN_COMPLETED",
                "ticketCode", ticket.getTicketCode(),
                "returnCampus", requiredCampus,
                "totalFineAmount", grandTotalFine));
        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "RETURN_COMPLETED",
                "ticketCode", ticket.getTicketCode(),
                "returnCampus", requiredCampus,
                "totalFineAmount", grandTotalFine));

        // 5. Gui email xac nhan hoan tat tra sach cho sinh vien
        if (ticket.getUser() != null
                && ticket.getUser().getEmail() != null
                && !ticket.getUser().getEmail().isBlank()) {
            try {
                User student = ticket.getUser();
                List<EmailTemplateHelper.BookItem> returnedBooks = ticket.getReturnDetails().stream()
                        .map(rd -> {
                            Book b = rd.getBorrowDetail() != null ? rd.getBorrowDetail().getBook() : null;
                            String title = b != null ? b.getTitle() : "Tài liệu thư viện";
                            String code = (b != null && b.getDocumentCode() != null) ? b.getDocumentCode() : "N/A";
                            return new EmailTemplateHelper.BookItem(title, code, 1);
                        })
                        .toList();

                List<String> reasonParts = new ArrayList<>();
                if (totalLateFee.compareTo(BigDecimal.ZERO) > 0) {
                    reasonParts.add("Trễ hạn " + totalOverdueDays + " ngày");
                }
                if (totalDamageFee.compareTo(BigDecimal.ZERO) > 0) {
                    reasonParts.add("Phụ thu hư hại / mất sách");
                }
                String fineReason = String.join(" + ", reasonParts);
                Long targetOrderId = affectedOrders.stream()
                        .map(BorrowOrder::getId)
                        .findFirst()
                        .orElse(ticket.getId());

                emailService.sendReturnConfirmation(
                        student.getEmail(),
                        student.getFullName(),
                        student.getUsername(),
                        targetOrderId,
                        now.toLocalDate().toString(),
                        returnedBooks,
                        grandTotalFine.longValue(),
                        fineReason);
            } catch (Exception ignored) {
                // Khong de loi gui email lam gian doan giao dich tra sach
            }
        }

        return responseData;
    }

    /**
     * Thủ thư đối soát tình trạng sách vật lý từ phiếu hẹn trả và thực hiện GIA HẠN TRỰC TIẾP tại quầy (+45 ngày, miễn phí gia hạn).
     * - Nếu có phát sinh phí (quá hạn / hư hại / nợ tài khoản) -> bắt buộc có phương thức thanh toán (CASH / TRANSFER) và lập biên lai PAID.
     * - Nếu không phát sinh phí -> gia hạn trực tiếp ngay.
     * - Tự động cập nhật ngày mượn mới (= hôm nay), ngày trả mới (+45 ngày), tăng renewalCount + 1, KHÔNG nhập lại kho.
     */
    @Transactional
    public Map<String, Object> renewAtDeskFromReturnTicket(
            Long ticketId,
            List<ReturnItemInspection> items,
            String librarianNote,
            String paymentMethod,
            String stationCampus,
            Boolean includeAccountFines,
            List<Long> settledFineIds,
            List<Long> settledBorrowDetailIds) {
        autoCancelExpiredReturnTickets();

        ReturnTicket ticket = returnTicketRepository.findById(ticketId)
                .orElseThrow(() -> new ResourceNotFoundException("Phiếu hẹn trả", "id", ticketId));

        if (ticket.getStatus() != ReturnTicketStatus.PENDING_RETURN) {
            throw new BadRequestException("Phiếu hẹn trả này đã được hoàn tất hoặc đã hủy trước đó");
        }

        Set<String> originCampuses = new LinkedHashSet<>();
        for (ReturnDetail rd : ticket.getReturnDetails()) {
            BorrowDetail bd = rd.getBorrowDetail();
            if (bd != null && bd.getBorrowOrder() != null) {
                originCampuses.add(CampusCode.resolveOrDefault(
                        bd.getBorrowOrder().getPickupCampus(),
                        bd.getBorrowOrder().getNote()));
            }
        }
        String requiredCampus = !originCampuses.isEmpty()
                ? originCampuses.iterator().next()
                : CampusCode.resolveOrDefault(ticket.getReturnCampus(), null);

        if (stationCampus != null && !stationCampus.isBlank()) {
            String normalizedStation = CampusCode.normalize(stationCampus);
            if (normalizedStation == null || !normalizedStation.equals(requiredCampus)) {
                throw new BadRequestException(String.format(
                        "Sai cơ sở tiếp nhận! Phiếu %s bắt buộc xử lý tại %s",
                        ticket.getTicketCode(), CampusCode.getLabel(requiredCampus)));
            }
        }

        Map<Long, ReturnItemInspection> inspectionMap = new HashMap<>();
        if (items != null) {
            for (ReturnItemInspection item : items) {
                if (item != null && item.getBorrowDetailId() != null) {
                    inspectionMap.put(item.getBorrowDetailId(), item);
                }
            }
        }

        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();
        LocalDate evalDate = resolveReturnEvalDate(ticket.getScheduledReturnDate(), today);

        Set<Long> ticketDetailIds = ticket.getReturnDetails().stream()
                .map(ReturnDetail::getBorrowDetail)
                .filter(Objects::nonNull)
                .map(BorrowDetail::getId)
                .collect(java.util.stream.Collectors.toSet());

        AccountFineSnapshot rawAccountSnapshot = ticket.getUser() != null
                ? computeAccountPendingFines(ticket.getUser().getId(), ticketDetailIds, now, evalDate)
                : AccountFineSnapshot.empty();
        AccountFineSnapshot accountSnapshot = filterAccountSnapshot(
                rawAccountSnapshot, includeAccountFines, settledFineIds, settledBorrowDetailIds);

        BigDecimal totalLateFee = BigDecimal.ZERO;
        BigDecimal totalDamageFee = BigDecimal.ZERO;
        int totalOverdueDays = 0;
        List<Map<String, Object>> renewedBooks = new ArrayList<>();
        List<BorrowDetail> finedTicketDetails = new ArrayList<>();

        for (ReturnDetail rd : ticket.getReturnDetails()) {
            BorrowDetail bd = rd.getBorrowDetail();
            Book book = bd.getBook();
            if (bd.getRenewalCount() >= BorrowService.MAX_RENEWAL_COUNT) {
                throw new BadRequestException("Cuốn sách '" + book.getTitle()
                        + "' đã đạt giới hạn gia hạn tối đa (" + BorrowService.MAX_RENEWAL_COUNT + " lần). Vui lòng thực hiện trả sách.");
            }

            ReturnItemInspection inspection = inspectionMap.get(bd.getId());
            List<BookCondition> borrowConditions = bd.getBorrowConditionList();
            List<BookCondition> selectedConditions = resolveAndValidateReturnConditions(
                    borrowConditions, inspection, book.getTitle());
            BookCondition condition = BookCondition.getHighestSeverity(selectedConditions);

            if (condition == BookCondition.LOST || selectedConditions.contains(BookCondition.LOST)) {
                throw new BadRequestException("Không thể gia hạn cuốn sách '" + book.getTitle()
                        + "' đang đánh dấu Mất sách. Vui lòng thực hiện hoàn tất trả & bồi thường.");
            }

            BigDecimal damageFee = (inspection != null && inspection.getDamageFee() != null)
                    ? inspection.getDamageFee()
                    : BookCondition.calculateSetDiffDamageFee(borrowConditions, selectedConditions);
            if (damageFee.compareTo(BigDecimal.ZERO) < 0) {
                throw new BadRequestException("Phụ thu hư hại không được âm");
            }

            boolean coveredByUnpaidFine = rawAccountSnapshot.getCoveredBorrowDetailIds().contains(bd.getId());
            int overdueDays = coveredByUnpaidFine ? 0 : bd.calculateUnpaidOverdueDaysForDate(evalDate, now);
            BigDecimal lateFee = LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(overdueDays));

            totalOverdueDays += overdueDays;
            totalLateFee = totalLateFee.add(lateFee);
            totalDamageFee = totalDamageFee.add(damageFee);
            if (overdueDays > 0 || damageFee.compareTo(BigDecimal.ZERO) > 0) {
                finedTicketDetails.add(bd);
            }

            rd.setBookCondition(condition);
            rd.setBookConditions(BookCondition.toStorageString(selectedConditions));
            rd.setDamageFee(damageFee);
            rd.setNote(inspection != null && inspection.getNote() != null
                    ? inspection.getNote()
                    : "Gia hạn trực tiếp tại quầy (+45 ngày)");

            // Hướng 3B: giữ nguyên ngày mượn ban đầu, cộng dồn +45 ngày từ hạn trả cũ
            LocalDate oldDueDate = bd.getDueDate() != null ? bd.getDueDate() : today;
            LocalDate newDueDate = oldDueDate.isBefore(today)
                    ? today.plusDays(BorrowService.RENEWAL_EXTENSION_DAYS)
                    : oldDueDate.plusDays(BorrowService.RENEWAL_EXTENSION_DAYS);

            bd.setDueDate(newDueDate);
            bd.setRenewalCount(bd.getRenewalCount() + 1);
            bd.setStatus(BorrowDetailStatus.BORROWING);
            bd.setBorrowCondition(condition);
            bd.setBorrowConditions(BookCondition.toStorageString(selectedConditions));
            if (inspection != null && inspection.getNote() != null && !inspection.getNote().isBlank()) {
                bd.setBorrowConditionNote(inspection.getNote().trim());
            }
            bd.setOverdueFinePaidAt(null);
            bd.setOverdueGraceUntil(null);
            bd.setFinePaidUntilDate(null);
            borrowDetailRepository.save(bd);

            Map<String, Object> renewedInfo = new LinkedHashMap<>();
            renewedInfo.put("borrowDetailId", bd.getId());
            renewedInfo.put("title", book.getTitle());
            renewedInfo.put("newBorrowDate", today);
            renewedInfo.put("oldDueDate", oldDueDate);
            renewedInfo.put("newDueDate", newDueDate);
            renewedInfo.put("renewalCount", bd.getRenewalCount());
            renewedBooks.add(renewedInfo);
        }

        BigDecimal ticketFineAmount = totalLateFee.add(totalDamageFee);
        BigDecimal accountFineSettledAmount = accountSnapshot.getTotalAmount();
        BigDecimal grandTotalFine = ticketFineAmount.add(accountFineSettledAmount);

        Fine createdFine = null;
        if (grandTotalFine.compareTo(BigDecimal.ZERO) > 0) {
            if (paymentMethod == null || paymentMethod.isBlank()
                    || (!"CASH".equalsIgnoreCase(paymentMethod.trim())
                            && !"TRANSFER".equalsIgnoreCase(paymentMethod.trim()))) {
                throw new BadRequestException(
                        "Có phát sinh phí (" + grandTotalFine.longValue()
                                + "đ). Vui lòng thanh toán trước bằng Tiền mặt (CASH) hoặc Chuyển khoản (TRANSFER) rồi mới gia hạn");
            }
            PaymentMethod resolvedMethod = PaymentMethod.valueOf(paymentMethod.trim().toUpperCase());
            Set<String> reservedCodes = new HashSet<>();

            if (ticketFineAmount.compareTo(BigDecimal.ZERO) > 0) {
                BorrowDetail singleFinedDetail = finedTicketDetails.size() == 1
                        ? finedTicketDetails.get(0)
                        : (ticket.getReturnDetails() != null && ticket.getReturnDetails().size() == 1
                                ? ticket.getReturnDetails().get(0).getBorrowDetail()
                                : null);
                Fine fine = Fine.builder()
                        .fineCode(generateUniqueFineCode(reservedCodes))
                        .user(ticket.getUser())
                        .borrowDetail(singleFinedDetail)
                        .returnTicket(ticket)
                        .overdueDays(totalOverdueDays)
                        .lateFee(totalLateFee)
                        .damageFee(totalDamageFee)
                        .totalAmount(ticketFineAmount)
                        .status(FineStatus.PAID)
                        .paymentMethod(resolvedMethod)
                        .paymentDate(now)
                        .note("Thu phí khi gia hạn trực tiếp tại quầy - phiếu " + ticket.getTicketCode())
                        .build();
                createdFine = fineRepository.save(fine);
            }

            for (Fine unpaidFine : accountSnapshot.getUnpaidFines()) {
                unpaidFine.setStatus(FineStatus.PAID);
                unpaidFine.setPaymentMethod(resolvedMethod);
                unpaidFine.setPaymentDate(now);
                if (unpaidFine.getReturnTicket() == null) {
                    unpaidFine.setReturnTicket(ticket);
                }
                fineRepository.save(unpaidFine);
            }

            for (OtherOverdueEntry entry : accountSnapshot.getOverdueDetails()) {
                BorrowDetail otherBd = entry.getBorrowDetail();
                otherBd.setOverdueFinePaidAt(now);
                otherBd.setOverdueGraceUntil(now.plusHours(24));
                otherBd.setFinePaidUntilDate(evalDate);
                borrowDetailRepository.save(otherBd);

                String bookTitle = otherBd.getBook() != null ? otherBd.getBook().getTitle() : "Sách đang mượn";
                Fine settledOtherFine = Fine.builder()
                        .fineCode(generateUniqueFineCode(reservedCodes))
                        .user(ticket.getUser())
                        .returnTicket(ticket)
                        .borrowDetail(otherBd)
                        .overdueDays(entry.getOverdueDays())
                        .lateFee(entry.getAmount())
                        .damageFee(BigDecimal.ZERO)
                        .totalAmount(entry.getAmount())
                        .status(FineStatus.PAID)
                        .paymentMethod(resolvedMethod)
                        .paymentDate(now)
                        .note("Thu gộp nợ quá hạn khi gia hạn trực tiếp - " + bookTitle)
                        .build();
                Fine savedOther = fineRepository.save(settledOtherFine);
                if (createdFine == null) {
                    createdFine = savedOther;
                }
            }
        }

        ticket.setStatus(ReturnTicketStatus.COMPLETED);
        ticket.setActualReturnDate(now);
        String baseNote = librarianNote != null ? librarianNote.trim() : "";
        String renewTag = "Gia hạn trực tiếp tại quầy (+45 ngày)";
        ticket.setLibrarianNote(baseNote.isEmpty() ? renewTag : baseNote + " | " + renewTag);
        returnTicketRepository.save(ticket);

        Map<String, Object> responseData = new LinkedHashMap<>();
        responseData.put("ticketId", ticket.getId());
        responseData.put("ticketCode", ticket.getTicketCode());
        responseData.put("actionType", "RENEW");
        responseData.put("status", ticket.getStatus().name());
        responseData.put("returnCampus", requiredCampus);
        responseData.put("totalFineAmount", grandTotalFine);
        responseData.put("renewedBooks", renewedBooks);
        if (createdFine != null) {
            responseData.put("fineCode", createdFine.getFineCode());
        }

        messagingTemplate.convertAndSend("/topic/scan-station", Map.of(
                "event", "RETURN_COMPLETED",
                "actionType", "RENEW",
                "ticketCode", ticket.getTicketCode(),
                "returnCampus", requiredCampus,
                "totalFineAmount", grandTotalFine));
        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "RETURN_COMPLETED",
                "actionType", "RENEW",
                "ticketCode", ticket.getTicketCode(),
                "returnCampus", requiredCampus,
                "totalFineAmount", grandTotalFine));

        return responseData;
    }

    /**
     * Ngày chuẩn để tính số ngày quá hạn cho phiếu trả:
     * lấy ngày lớn hơn giữa hôm nay và ngày hẹn trả dự kiến (scheduledReturnDate).
     */
    public LocalDate resolveReturnEvalDate(LocalDate scheduledReturnDate, LocalDate today) {
        LocalDate baseToday = (today != null) ? today : LocalDate.now();
        return (scheduledReturnDate != null && scheduledReturnDate.isAfter(baseToday))
                ? scheduledReturnDate
                : baseToday;
    }

    /**
     * Tự động hủy các phiếu hẹn trả đã hết ngày hẹn nhưng sinh viên chưa lên quầy
     * trả sách,
     * đồng thời cập nhật trạng thái quá hạn của các cuốn sách trong phiếu.
     */
    @Transactional
    public int autoCancelExpiredReturnTickets() {
        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();
        List<ReturnTicket> expiredTickets = returnTicketRepository
                .findByStatusAndScheduledReturnDateBefore(ReturnTicketStatus.PENDING_RETURN, today);
        if (expiredTickets == null || expiredTickets.isEmpty()) {
            return 0;
        }

        DateTimeFormatter dateFmt = DateTimeFormatter.ofPattern("dd/MM/yyyy");
        int cancelledCount = 0;
        for (ReturnTicket ticket : expiredTickets) {
            String scheduledStr = ticket.getScheduledReturnDate() != null
                    ? ticket.getScheduledReturnDate().format(dateFmt)
                    : "";
            String autoNote = "Tự động hủy do quá ngày hẹn trả (" + scheduledStr + ") nhưng chưa trả sách";
            String existingNote = ticket.getLibrarianNote() != null ? ticket.getLibrarianNote().trim() : "";

            ticket.setStatus(ReturnTicketStatus.CANCELLED);
            if (existingNote.isEmpty()) {
                ticket.setLibrarianNote(autoNote);
            } else if (!existingNote.contains("Tự động hủy")) {
                ticket.setLibrarianNote(existingNote + " | " + autoNote);
            }
            returnTicketRepository.save(ticket);

            if (ticket.getReturnDetails() != null) {
                for (ReturnDetail rd : ticket.getReturnDetails()) {
                    BorrowDetail bd = rd.getBorrowDetail();
                    if (bd != null
                            && bd.getBorrowOrder() != null
                            && bd.getBorrowOrder().getStatus() == BorrowOrderStatus.BORROWED
                            && bd.getStatus() == BorrowDetailStatus.BORROWING
                            && bd.getDueDate() != null
                            && bd.getDueDate().isBefore(today)
                            && !bd.isOverdueGraceActive(now)) {
                        bd.setStatus(BorrowDetailStatus.OVERDUE);
                        borrowDetailRepository.save(bd);
                    }
                }
            }

            messagingTemplate.convertAndSend("/topic/orders", Map.of(
                    "event", "RETURN_CANCELLED",
                    "ticketCode", ticket.getTicketCode(),
                    "autoCancelled", true));
            cancelledCount++;
        }
        return cancelledCount;
    }

    /**
     * Đồng bộ trạng thái quá hạn và số ngày trễ / số tiền phạt hiện hành cho sinh
     * viên
     * (đảm bảo dữ liệu hiển thị luôn khớp ngày thực tế dù cron chưa chạy).
     */
    @Transactional
    public void syncStudentOverdueState(Long userId) {
        if (userId == null) {
            return;
        }
        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();

        List<BorrowDetail> userDetails = borrowDetailRepository.findByBorrowOrderUserIdOrderByCreatedAtDesc(userId);
        for (BorrowDetail bd : userDetails) {
            if (bd.getBorrowOrder() != null
                    && bd.getBorrowOrder().getStatus() == BorrowOrderStatus.BORROWED
                    && bd.getStatus() == BorrowDetailStatus.BORROWING
                    && bd.getDueDate() != null
                    && bd.getDueDate().isBefore(today)
                    && !bd.isOverdueGraceActive(now)) {
                bd.setStatus(BorrowDetailStatus.OVERDUE);
                borrowDetailRepository.save(bd);
            }
        }

        List<Fine> unpaidFines = fineRepository.findByUserIdAndStatus(userId, FineStatus.UNPAID);
        for (Fine fine : unpaidFines) {
            BorrowDetail bd = fine.getBorrowDetail();
            if (bd != null
                    && bd.getBorrowOrder() != null
                    && bd.getBorrowOrder().getStatus() == BorrowOrderStatus.BORROWED
                    && (bd.getStatus() == BorrowDetailStatus.BORROWING
                            || bd.getStatus() == BorrowDetailStatus.OVERDUE)) {
                int liveDays = bd.calculateUnpaidOverdueDays(now);
                if (liveDays > 0 && (fine.getOverdueDays() == null || fine.getOverdueDays() != liveDays)) {
                    BigDecimal liveLate = LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(liveDays));
                    BigDecimal dmg = Objects.requireNonNullElse(fine.getDamageFee(), BigDecimal.ZERO);
                    fine.setOverdueDays(liveDays);
                    fine.setLateFee(liveLate);
                    fine.setTotalAmount(liveLate.add(dmg));
                    fineRepository.save(fine);
                }
            }
        }
    }

    /**
     * Lấy danh sách phiếu hẹn trả của sinh viên đang đăng nhập kèm mã QR riêng cho
     * từng phiếu chờ trả
     */
    @Transactional
    public List<ReturnTicket> getMyReturnTickets(User currentUser) {
        autoCancelExpiredReturnTickets();
        if (currentUser != null && currentUser.getId() != null) {
            syncStudentOverdueState(currentUser.getId());
        }
        List<ReturnTicket> tickets = returnTicketRepository.findByUserIdOrderByCreatedAtDesc(currentUser.getId());
        for (ReturnTicket ticket : tickets) {
            initializeTicketAssociations(ticket);
            if (ticket.getStatus() == ReturnTicketStatus.PENDING_RETURN) {
                try {
                    List<String> titles = ticket.getReturnDetails() != null
                            ? ticket.getReturnDetails().stream()
                                    .map(rd -> rd.getBorrowDetail() != null && rd.getBorrowDetail().getBook() != null
                                            ? rd.getBorrowDetail().getBook().getTitle()
                                            : null)
                                    .filter(Objects::nonNull)
                                    .toList()
                            : List.of();
                    String scheduledDateStr = ticket.getScheduledReturnDate() != null
                            ? ticket.getScheduledReturnDate().toString()
                            : "";
                    ticket.setQrCodeBase64(
                            qrService.generateReturnTicketQrBase64(ticket.getTicketCode(), scheduledDateStr, titles));
                } catch (Exception ignored) {
                    // Nếu tạo ảnh QR lỗi thì vẫn trả về danh sách phiếu bình thường
                }
            }
        }
        return tickets;
    }

    /**
     * Tra cứu phiếu hẹn trả theo mã phiếu (ticketCode) khi quét QR tại quầy
     */
    @Transactional
    public ReturnTicket getReturnTicketByCode(String ticketCode) {
        autoCancelExpiredReturnTickets();
        ReturnTicket ticket = returnTicketRepository.findByTicketCode(ticketCode.trim())
                .orElseThrow(() -> new ResourceNotFoundException("Phiếu hẹn trả", "ticketCode", ticketCode));
        initializeTicketAssociations(ticket);
        return ticket;
    }

    /**
     * Tìm kiếm và lọc danh sách phiếu hẹn trả toàn hệ thống cho Thủ thư
     */
    @Transactional
    public Page<ReturnTicket> getAllReturnTickets(String keyword, ReturnTicketStatus status, int page, int size) {
        return getAllReturnTickets(keyword, status, null, page, size);
    }

    /**
     * Tìm kiếm và lọc danh sách phiếu hẹn trả (có lọc theo cơ sở đối với Thủ thư cơ sở)
     */
    @Transactional
    public Page<ReturnTicket> getAllReturnTickets(
            String keyword,
            ReturnTicketStatus status,
            String campus,
            int page,
            int size) {
        autoCancelExpiredReturnTickets();
        String normalizedCampus = (campus != null && !campus.isBlank() && !"ALL".equalsIgnoreCase(campus.trim()))
                ? CampusCode.resolveOrDefault(campus, null)
                : null;
        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.max(size, 1), Sort.by("createdAt").descending());
        Page<ReturnTicket> tickets = returnTicketRepository.searchReturnTickets(keyword, status, normalizedCampus, pageable);
        tickets.getContent().forEach(this::initializeTicketAssociations);
        return tickets;
    }

    /**
     * Hủy phiếu hẹn trả khi đang ở trạng thái PENDING_RETURN
     */
    @Transactional
    public ReturnTicket cancelReturnTicket(Long ticketId, User currentUser) {
        ReturnTicket ticket = returnTicketRepository.findById(ticketId)
                .orElseThrow(() -> new ResourceNotFoundException("Phiếu hẹn trả", "id", ticketId));

        boolean isStaff = currentUser.getRole() == Role.LIBRARIAN || currentUser.getRole() == Role.ADMIN;
        if (!isStaff && !ticket.getUser().getId().equals(currentUser.getId())) {
            throw new BadRequestException("Bạn không có quyền hủy phiếu hẹn trả này");
        }

        if (ticket.getStatus() != ReturnTicketStatus.PENDING_RETURN) {
            throw new BadRequestException("Chỉ có thể hủy phiếu hẹn trả đang ở trạng thái chờ (PENDING_RETURN)");
        }

        ticket.setStatus(ReturnTicketStatus.CANCELLED);
        ReturnTicket saved = returnTicketRepository.save(ticket);
        initializeTicketAssociations(saved);
        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "RETURN_CANCELLED",
                "ticketCode", saved.getTicketCode()));
        return saved;
    }

    private void initializeTicketAssociations(ReturnTicket ticket) {
        if (ticket.getUser() != null) {
            ticket.getUser().getFullName();
        }
        String inferredCampus = null;
        if (ticket.getReturnDetails() != null) {
            for (ReturnDetail rd : ticket.getReturnDetails()) {
                if (rd.getBorrowDetail() != null) {
                    if (rd.getBorrowDetail().getBook() != null) {
                        rd.getBorrowDetail().getBook().getTitle();
                    }
                    if (rd.getBorrowDetail().getBookCopy() != null) {
                        rd.getBorrowDetail().getBookCopy().getCopyCode();
                    }
                    if (rd.getBorrowDetail().getBorrowOrder() != null) {
                        String origin = CampusCode.resolveOrDefault(
                                rd.getBorrowDetail().getBorrowOrder().getPickupCampus(),
                                rd.getBorrowDetail().getBorrowOrder().getNote());
                        if (inferredCampus == null) {
                            inferredCampus = origin;
                        }
                    }
                }
            }
        }
        if ((ticket.getReturnCampus() == null || ticket.getReturnCampus().isBlank()) && inferredCampus != null) {
            ticket.setReturnCampus(inferredCampus);
        }
        populateTicketFineSummary(ticket);
    }

    /**
     * Tính toán và gắn thông tin tổng hợp phí phạt trực tiếp lên phiếu trả
     * (bao gồm phí quá hạn của sách trong phiếu + công nợ phạt tài khoản của sinh
     * viên để thu 1 lần)
     */
    public void populateTicketFineSummary(ReturnTicket ticket) {
        if (ticket == null) {
            return;
        }
        if (ticket.getStatus() == ReturnTicketStatus.CANCELLED) {
            if (ticket.getReturnDetails() != null) {
                for (ReturnDetail rd : ticket.getReturnDetails()) {
                    rd.setOverdueDays(0);
                    rd.setLateFee(BigDecimal.ZERO);
                }
            }
            ticket.setTicketLateFee(BigDecimal.ZERO);
            ticket.setAccountFineAmount(BigDecimal.ZERO);
            ticket.setAccountFineItems(List.of());
            ticket.setTotalPayableAmount(BigDecimal.ZERO);
            return;
        }

        Set<Long> ticketDetailIds = ticket.getReturnDetails() != null
                ? ticket.getReturnDetails().stream()
                        .map(ReturnDetail::getBorrowDetail)
                        .filter(Objects::nonNull)
                        .map(BorrowDetail::getId)
                        .collect(java.util.stream.Collectors.toSet())
                : Set.of();

        if (ticket.getStatus() == ReturnTicketStatus.COMPLETED) {
            LocalDate refDate = ticket.getActualReturnDate() != null
                    ? ticket.getActualReturnDate().toLocalDate()
                    : LocalDate.now();
            if (ticket.getReturnDetails() != null) {
                for (ReturnDetail rd : ticket.getReturnDetails()) {
                    BorrowDetail bd = rd.getBorrowDetail();
                    if (bd == null || bd.getDueDate() == null) {
                        rd.setOverdueDays(0);
                        rd.setLateFee(BigDecimal.ZERO);
                        continue;
                    }
                    LocalDate startDate = bd.getFinePaidUntilDate() != null ? bd.getFinePaidUntilDate()
                            : bd.getDueDate();
                    int days = startDate.isBefore(refDate) ? (int) ChronoUnit.DAYS.between(startDate, refDate) : 0;
                    rd.setOverdueDays(days);
                    rd.setLateFee(LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(days)));
                }
            }

            List<Fine> linkedFines = ticket.getId() != null
                    ? fineRepository.findByReturnTicketId(ticket.getId())
                    : List.of();
            BigDecimal ticketLate = BigDecimal.ZERO;
            BigDecimal accountFine = BigDecimal.ZERO;
            BigDecimal totalPaid = BigDecimal.ZERO;
            List<Map<String, Object>> settledItems = new ArrayList<>();

            for (Fine f : linkedFines) {
                BigDecimal amount = Objects.requireNonNullElse(f.getTotalAmount(), BigDecimal.ZERO);
                totalPaid = totalPaid.add(amount);
                boolean isTicketBookFine = f.getBorrowDetail() != null
                        && ticketDetailIds.contains(f.getBorrowDetail().getId());
                boolean isAccountItem = !isTicketBookFine
                        && (f.getBorrowDetail() != null
                                || (f.getNote() != null && f.getNote().contains("Thu gộp")));
                if (isAccountItem) {
                    accountFine = accountFine.add(amount);
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("sourceType", "SETTLED_FINE");
                    item.put("fineId", f.getId());
                    item.put("fineCode", f.getFineCode());
                    item.put("borrowDetailId", f.getBorrowDetail() != null ? f.getBorrowDetail().getId() : null);
                    item.put("bookTitle", (f.getBorrowDetail() != null && f.getBorrowDetail().getBook() != null)
                            ? f.getBorrowDetail().getBook().getTitle()
                            : "Khoản phạt tài khoản");
                    item.put("overdueDays", f.getOverdueDays() != null ? f.getOverdueDays() : 0);
                    item.put("amount", amount);
                    item.put("status", f.getStatus() != null ? f.getStatus().name() : "PAID");
                    item.put("note", f.getNote());
                    settledItems.add(item);
                } else {
                    ticketLate = ticketLate.add(Objects.requireNonNullElse(f.getLateFee(), BigDecimal.ZERO));
                }
            }

            ticket.setTicketLateFee(ticketLate);
            ticket.setAccountFineAmount(accountFine);
            ticket.setAccountFineItems(settledItems);
            ticket.setTotalPayableAmount(totalPaid);
            return;
        }

        // PENDING_RETURN
        LocalDateTime now = LocalDateTime.now();
        LocalDate evalDate = resolveReturnEvalDate(ticket.getScheduledReturnDate(), now.toLocalDate());

        AccountFineSnapshot snapshot = ticket.getUser() != null
                ? computeAccountPendingFines(ticket.getUser().getId(), ticketDetailIds, now, evalDate)
                : AccountFineSnapshot.empty();

        BigDecimal ticketLate = BigDecimal.ZERO;
        if (ticket.getReturnDetails() != null) {
            for (ReturnDetail rd : ticket.getReturnDetails()) {
                BorrowDetail bd = rd.getBorrowDetail();
                if (bd == null || snapshot.getCoveredBorrowDetailIds().contains(bd.getId())) {
                    rd.setOverdueDays(0);
                    rd.setLateFee(BigDecimal.ZERO);
                    continue;
                }
                int unpaidDays = bd.calculateUnpaidOverdueDaysForDate(evalDate, now);
                BigDecimal itemLate = unpaidDays > 0
                        ? LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(unpaidDays))
                        : BigDecimal.ZERO;
                rd.setOverdueDays(unpaidDays);
                rd.setLateFee(itemLate);
                if (unpaidDays > 0) {
                    ticketLate = ticketLate.add(itemLate);
                }
            }
        }

        ticket.setTicketLateFee(ticketLate);
        ticket.setAccountFineAmount(snapshot.getTotalAmount());
        ticket.setAccountFineItems(snapshot.getItems());
        ticket.setTotalPayableAmount(ticketLate.add(snapshot.getTotalAmount()));
    }

    /**
     * Lọc snapshot công nợ phạt tài khoản theo lựa chọn tích chọn của thủ thư.
     * Nếu cả 3 tham số chọn lọc đều null -> giữ nguyên toàn bộ (tương thích ngược).
     */
    public AccountFineSnapshot filterAccountSnapshot(
            AccountFineSnapshot snapshot,
            Boolean includeAccountFines,
            List<Long> settledFineIds,
            List<Long> settledBorrowDetailIds) {
        if (snapshot == null) {
            return AccountFineSnapshot.empty();
        }
        List<Fine> preservedMergedInTicket = snapshot.getMergedInTicketUnpaidFines() != null
                ? snapshot.getMergedInTicketUnpaidFines()
                : List.of();
        Map<Long, Integer> resolvedDaysMap = snapshot.getUnpaidFineResolvedDays() != null
                ? snapshot.getUnpaidFineResolvedDays()
                : Map.of();
        Map<Long, BigDecimal> resolvedLateMap = snapshot.getUnpaidFineResolvedLateFees() != null
                ? snapshot.getUnpaidFineResolvedLateFees()
                : Map.of();

        if (includeAccountFines == null && settledFineIds == null && settledBorrowDetailIds == null) {
            return snapshot;
        }
        if (Boolean.FALSE.equals(includeAccountFines)) {
            return new AccountFineSnapshot(
                    List.of(),
                    preservedMergedInTicket,
                    resolvedDaysMap,
                    resolvedLateMap,
                    List.of(),
                    Set.of(),
                    List.of(),
                    BigDecimal.ZERO);
        }
        if (Boolean.TRUE.equals(includeAccountFines) && settledFineIds == null && settledBorrowDetailIds == null) {
            return snapshot;
        }

        Set<Long> fineIdFilter = settledFineIds != null ? new HashSet<>(settledFineIds) : Set.of();
        Set<Long> bdIdFilter = settledBorrowDetailIds != null ? new HashSet<>(settledBorrowDetailIds) : Set.of();

        List<Fine> selectedUnpaidFines = new ArrayList<>();
        List<OtherOverdueEntry> selectedOverdueDetails = new ArrayList<>();
        Set<Long> coveredIds = new HashSet<>();
        List<Map<String, Object>> selectedItems = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;

        for (Fine fine : snapshot.getUnpaidFines()) {
            if (fine.getId() != null && fineIdFilter.contains(fine.getId())) {
                selectedUnpaidFines.add(fine);
                BigDecimal resolvedLate = resolvedLateMap.get(fine.getId());
                BigDecimal amt = resolvedLate != null
                        ? resolvedLate.add(Objects.requireNonNullElse(fine.getDamageFee(), BigDecimal.ZERO))
                        : Objects.requireNonNullElse(fine.getTotalAmount(), BigDecimal.ZERO);
                total = total.add(amt);
                if (fine.getBorrowDetail() != null && fine.getBorrowDetail().getId() != null) {
                    coveredIds.add(fine.getBorrowDetail().getId());
                }
            }
        }

        for (OtherOverdueEntry entry : snapshot.getOverdueDetails()) {
            BorrowDetail bd = entry.getBorrowDetail();
            if (bd != null && bd.getId() != null && bdIdFilter.contains(bd.getId())) {
                selectedOverdueDetails.add(entry);
                total = total.add(Objects.requireNonNullElse(entry.getAmount(), BigDecimal.ZERO));
            }
        }

        for (Map<String, Object> item : snapshot.getItems()) {
            String src = item.get("sourceType") != null ? String.valueOf(item.get("sourceType")) : "";
            Object fIdObj = item.get("fineId");
            Object bdIdObj = item.get("borrowDetailId");
            Long fId = fIdObj instanceof Number ? ((Number) fIdObj).longValue() : null;
            Long bdId = bdIdObj instanceof Number ? ((Number) bdIdObj).longValue() : null;
            boolean matched = ("UNPAID_FINE".equals(src) && fId != null && fineIdFilter.contains(fId))
                    || ("OVERDUE_BORROW_DETAIL".equals(src) && bdId != null && bdIdFilter.contains(bdId));
            if (matched) {
                selectedItems.add(item);
            }
        }

        return new AccountFineSnapshot(
                selectedUnpaidFines,
                preservedMergedInTicket,
                resolvedDaysMap,
                resolvedLateMap,
                selectedOverdueDetails,
                coveredIds,
                selectedItems,
                total);
    }

    /**
     * Tổng hợp công nợ phạt hiện hành của tài khoản sinh viên tại ngày hôm nay.
     */
    public AccountFineSnapshot computeAccountPendingFines(
            Long userId,
            Collection<Long> excludedBorrowDetailIds,
            LocalDateTime now) {
        return computeAccountPendingFines(userId, excludedBorrowDetailIds, now, null);
    }

    /**
     * Tổng hợp công nợ phạt hiện hành của tài khoản sinh viên tính theo ngày đánh
     * giá
     * (gồm biên lai Fine UNPAID và phí quá hạn chưa đóng của các cuốn sách còn lại
     * ngoài phiếu).
     */
    public AccountFineSnapshot computeAccountPendingFines(
            Long userId,
            Collection<Long> excludedBorrowDetailIds,
            LocalDateTime now,
            LocalDate evalDate) {
        if (userId == null) {
            return AccountFineSnapshot.empty();
        }
        LocalDateTime evalTime = now != null ? now : LocalDateTime.now();
        LocalDate effectiveEvalDate = resolveReturnEvalDate(evalDate, evalTime.toLocalDate());
        Set<Long> ticketDetailIds = excludedBorrowDetailIds != null
                ? new HashSet<>(excludedBorrowDetailIds)
                : Set.of();

        List<Fine> unpaidFines = fineRepository.findByUserIdAndStatus(userId, FineStatus.UNPAID);
        List<BorrowDetail> userDetails = borrowDetailRepository.findByBorrowOrderUserIdOrderByCreatedAtDesc(userId);

        List<Fine> externalUnpaidFines = new ArrayList<>();
        List<Fine> mergedInTicketUnpaidFines = new ArrayList<>();
        Map<Long, Integer> unpaidFineResolvedDays = new HashMap<>();
        Map<Long, BigDecimal> unpaidFineResolvedLateFees = new HashMap<>();
        Set<Long> coveredBorrowDetailIds = new HashSet<>();
        List<OtherOverdueEntry> otherOverdueEntries = new ArrayList<>();
        List<Map<String, Object>> items = new ArrayList<>();
        BigDecimal totalAmount = BigDecimal.ZERO;

        for (Fine fine : unpaidFines) {
            BorrowDetail bd = fine.getBorrowDetail();
            BigDecimal damageAmt = Objects.requireNonNullElse(fine.getDamageFee(), BigDecimal.ZERO);
            boolean isActiveLinked = bd != null
                    && bd.getBorrowOrder() != null
                    && bd.getBorrowOrder().getStatus() == BorrowOrderStatus.BORROWED
                    && (bd.getStatus() == BorrowDetailStatus.BORROWING
                            || bd.getStatus() == BorrowDetailStatus.OVERDUE);

            int liveDays = isActiveLinked ? bd.calculateUnpaidOverdueDaysForDate(effectiveEvalDate, evalTime) : 0;
            int effectiveDays = liveDays > 0 ? liveDays : Objects.requireNonNullElse(fine.getOverdueDays(), 0);
            BigDecimal effectiveLate = liveDays > 0
                    ? LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(effectiveDays))
                    : Objects.requireNonNullElse(fine.getLateFee(), BigDecimal.ZERO);
            BigDecimal effectiveTotal = effectiveLate.add(damageAmt);

            if (effectiveTotal.compareTo(BigDecimal.ZERO) <= 0) {
                continue;
            }

            if (isActiveLinked
                    && bd.getId() != null
                    && ticketDetailIds.contains(bd.getId())
                    && damageAmt.compareTo(BigDecimal.ZERO) == 0) {
                mergedInTicketUnpaidFines.add(fine);
                continue;
            }

            externalUnpaidFines.add(fine);
            if (fine.getId() != null) {
                unpaidFineResolvedDays.put(fine.getId(), effectiveDays);
                unpaidFineResolvedLateFees.put(fine.getId(), effectiveLate);
            }
            totalAmount = totalAmount.add(effectiveTotal);
            if (bd != null && bd.getId() != null) {
                coveredBorrowDetailIds.add(bd.getId());
            }

            String bookTitle = (bd != null && bd.getBook() != null)
                    ? bd.getBook().getTitle()
                    : "Biên lai phạt chưa thanh toán";
            String orderCode = (bd != null && bd.getBorrowOrder() != null)
                    ? bd.getBorrowOrder().getOrderCode()
                    : null;

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("sourceType", "UNPAID_FINE");
            item.put("fineId", fine.getId());
            item.put("fineCode", fine.getFineCode());
            item.put("borrowDetailId", bd != null ? bd.getId() : null);
            item.put("orderCode", orderCode);
            item.put("bookTitle", bookTitle);
            item.put("overdueDays", effectiveDays);
            item.put("amount", effectiveTotal);
            item.put("label", (effectiveDays > 0 ? "Quá hạn " + effectiveDays + " ngày - "
                    : (fine.getFineCode() != null ? fine.getFineCode() + " - " : "")) + bookTitle);
            item.put("note", fine.getNote());
            items.add(item);
        }

        for (BorrowDetail bd : userDetails) {
            if (bd.getId() == null
                    || ticketDetailIds.contains(bd.getId())
                    || coveredBorrowDetailIds.contains(bd.getId())) {
                continue;
            }
            if (bd.getBorrowOrder() == null
                    || bd.getBorrowOrder().getStatus() != BorrowOrderStatus.BORROWED) {
                continue;
            }
            if (bd.getStatus() != BorrowDetailStatus.BORROWING
                    && bd.getStatus() != BorrowDetailStatus.OVERDUE) {
                continue;
            }
            int unpaidDays = bd.calculateUnpaidOverdueDaysForDate(effectiveEvalDate, evalTime);
            if (unpaidDays <= 0) {
                continue;
            }

            BigDecimal fee = LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(unpaidDays));
            totalAmount = totalAmount.add(fee);
            otherOverdueEntries.add(new OtherOverdueEntry(bd, unpaidDays, fee));

            String bookTitle = bd.getBook() != null ? bd.getBook().getTitle() : "Sách quá hạn khác";
            String orderCode = bd.getBorrowOrder().getOrderCode();

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("sourceType", "OVERDUE_BORROW_DETAIL");
            item.put("fineId", null);
            item.put("fineCode", null);
            item.put("borrowDetailId", bd.getId());
            item.put("orderCode", orderCode);
            item.put("bookTitle", bookTitle);
            item.put("overdueDays", unpaidDays);
            item.put("dueDate", bd.getDueDate() != null ? bd.getDueDate().toString() : null);
            item.put("amount", fee);
            item.put("label", "Quá hạn " + unpaidDays + " ngày - " + bookTitle);
            item.put("note", "Phí quá hạn sách đang mượn (" + orderCode + ")");
            items.add(item);
        }

        return new AccountFineSnapshot(
                externalUnpaidFines,
                mergedInTicketUnpaidFines,
                unpaidFineResolvedDays,
                unpaidFineResolvedLateFees,
                otherOverdueEntries,
                coveredBorrowDetailIds,
                items,
                totalAmount);
    }

    private String generateUniqueFineCode(Set<String> reservedCodes) {
        String datePart = LocalDate.now().format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        for (int i = 0; i < 20; i++) {
            int randomPart = 1000 + new Random().nextInt(9000);
            String code = "FN-" + datePart + "-" + randomPart;
            if (!reservedCodes.contains(code) && !fineRepository.existsByFineCode(code)) {
                reservedCodes.add(code);
                return code;
            }
        }
        String fallback = "FN-" + datePart + "-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase();
        reservedCodes.add(fallback);
        return fallback;
    }

    private String generateTicketCode() {
        String datePart = LocalDate.now().format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        int randomPart = 1000 + new Random().nextInt(9000);
        return "RT-" + datePart + "-" + randomPart;
    }

    /**
     * Chuẩn hóa và kiểm tra hợp lệ danh sách tình trạng sách lúc trả theo tập hợp
     * so với lúc mượn:
     * - Mất sách (LOST) chỉ được chọn một mình.
     * - Nếu lúc mượn nguyên vẹn: lúc trả hoặc chọn Nguyên vẹn (1 mình), hoặc chọn
     * một/nhiều lỗi trong nhóm (2, 3, 4).
     * - Nếu lúc mượn đã có lỗi: không được chọn Nguyên vẹn, phải giữ đủ các lỗi sẵn
     * có và có thể tích thêm lỗi mới phát sinh (kể cả cấp nhỏ hơn chưa có lúc
     * mượn).
     */
    public List<BookCondition> resolveAndValidateReturnConditions(
            BookCondition borrowCondition,
            ReturnItemInspection inspection,
            String bookTitle) {
        List<BookCondition> initialList = (borrowCondition != null)
                ? List.of(borrowCondition)
                : List.of(BookCondition.NORMAL);
        return resolveAndValidateReturnConditions(initialList, inspection, bookTitle);
    }

    public List<BookCondition> resolveAndValidateReturnConditions(
            Collection<BookCondition> borrowConditions,
            ReturnItemInspection inspection,
            String bookTitle) {
        List<BookCondition> initialList = (borrowConditions == null ? List.<BookCondition>of() : borrowConditions)
                .stream()
                .filter(c -> c != null && c != BookCondition.LOST)
                .distinct()
                .sorted(Comparator.comparingInt(BookCondition::getSeverityRank))
                .toList();
        if (initialList.isEmpty()) {
            initialList = List.of(BookCondition.NORMAL);
        }

        List<BookCondition> initialDamages = initialList.stream()
                .filter(c -> c != BookCondition.NORMAL && c != BookCondition.LOST)
                .toList();

        List<BookCondition> rawList;
        if (inspection != null && inspection.getBookConditions() != null && !inspection.getBookConditions().isEmpty()) {
            rawList = inspection.getBookConditions();
        } else if (inspection != null && inspection.getBookCondition() != null) {
            rawList = List.of(inspection.getBookCondition());
        } else {
            rawList = initialDamages.isEmpty() ? List.of(BookCondition.NORMAL) : initialDamages;
        }

        List<BookCondition> selected = rawList.stream()
                .filter(Objects::nonNull)
                .distinct()
                .sorted(Comparator.comparingInt(BookCondition::getSeverityRank))
                .toList();

        if (selected.isEmpty()) {
            selected = initialDamages.isEmpty() ? List.of(BookCondition.NORMAL) : initialDamages;
        }

        if (selected.contains(BookCondition.LOST)) {
            if (selected.size() > 1) {
                throw new BadRequestException(String.format(
                        "Tình trạng 'Mất sách' chỉ được chọn một mình cho cuốn '%s'",
                        bookTitle));
            }
            return List.of(BookCondition.LOST);
        }

        if (selected.contains(BookCondition.NORMAL)) {
            if (!initialDamages.isEmpty()) {
                throw new BadRequestException(String.format(
                        "Sách '%s' đã có lỗi hư hại lúc mượn nên không thể chọn 'Nguyên vẹn, tốt' lúc trả",
                        bookTitle));
            }
            if (selected.size() > 1) {
                throw new BadRequestException(String.format(
                        "Không thể chọn đồng thời 'Nguyên vẹn, tốt' và tình trạng hư hại cho cuốn '%s'",
                        bookTitle));
            }
            return List.of(BookCondition.NORMAL);
        }

        if (!initialDamages.isEmpty() && !selected.containsAll(initialDamages)) {
            throw new BadRequestException(String.format(
                    "Tình trạng lúc trả của sách '%s' phải giữ nguyên các lỗi hư hại đã ghi nhận lúc mượn",
                    bookTitle));
        }
        return selected;
    }

    @Data
    public static class ReturnItemInspection {
        private Long borrowDetailId;
        private String scannedCopyCode;
        private BookCondition bookCondition;
        private List<BookCondition> bookConditions;
        private BigDecimal damageFee;
        private String note;
    }

    @Data
    @lombok.AllArgsConstructor
    public static class OtherOverdueEntry {
        private BorrowDetail borrowDetail;
        private int overdueDays;
        private BigDecimal amount;
    }

    @Data
    @lombok.AllArgsConstructor
    public static class AccountFineSnapshot {
        private List<Fine> unpaidFines;
        private List<Fine> mergedInTicketUnpaidFines;
        private Map<Long, Integer> unpaidFineResolvedDays;
        private Map<Long, BigDecimal> unpaidFineResolvedLateFees;
        private List<OtherOverdueEntry> overdueDetails;
        private Set<Long> coveredBorrowDetailIds;
        private List<Map<String, Object>> items;
        private BigDecimal totalAmount;

        public static AccountFineSnapshot empty() {
            return new AccountFineSnapshot(
                    List.of(),
                    List.of(),
                    Map.of(),
                    Map.of(),
                    List.of(),
                    Set.of(),
                    List.of(),
                    BigDecimal.ZERO);
        }
    }
}
