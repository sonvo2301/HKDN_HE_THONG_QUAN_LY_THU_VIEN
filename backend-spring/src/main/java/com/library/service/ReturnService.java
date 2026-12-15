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

            bookTitles.add(borrowDetail.getBook().getTitle());
            Map<String, Object> bookInfo = new LinkedHashMap<>();
            bookInfo.put("borrowDetailId", borrowDetail.getId());
            bookInfo.put("bookId", borrowDetail.getBook().getId());
            bookInfo.put("title", borrowDetail.getBook().getTitle());
            bookInfo.put("pickupCampus", originCampus);
            bookInfo.put("dueDate", borrowDetail.getDueDate() != null ? borrowDetail.getDueDate().toString() : "");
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
        ReturnTicket ticket = returnTicketRepository.findById(ticketId)
                .orElseThrow(() -> new ResourceNotFoundException("Phiếu hẹn trả", "id", ticketId));

        if (ticket.getStatus() != ReturnTicketStatus.PENDING_RETURN) {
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
        int totalOverdueDays = 0;
        BigDecimal totalLateFee = BigDecimal.ZERO;
        BigDecimal totalDamageFee = BigDecimal.ZERO;
        Set<BorrowOrder> affectedOrders = new HashSet<>();

        // 1. Đối soát từng cuốn sách trong phiếu trả và cập nhật lại đúng kho cơ sở đã
        // mượn qua BookService
        for (ReturnDetail rd : ticket.getReturnDetails()) {
            BorrowDetail bd = rd.getBorrowDetail();
            Book book = bd.getBook();
            String originCampus = CampusCode.resolveOrDefault(
                    bd.getBorrowOrder() != null ? bd.getBorrowOrder().getPickupCampus() : null,
                    bd.getBorrowOrder() != null ? bd.getBorrowOrder().getNote() : null);

            ReturnItemInspection inspection = inspectionMap.get(bd.getId());
            BookCondition borrowCondition = bd.getBorrowCondition();
            BookCondition condition = (inspection != null && inspection.getBookCondition() != null)
                    ? inspection.getBookCondition()
                    : borrowCondition;
            if (condition.getSeverityRank() < borrowCondition.getSeverityRank()) {
                throw new BadRequestException(String.format(
                        "Tình trạng sách '%s' lúc trả không thể tốt hơn tình trạng ban đầu lúc mượn",
                        book.getTitle()));
            }
            BigDecimal damageFee = (inspection != null && inspection.getDamageFee() != null)
                    ? inspection.getDamageFee()
                    : BookCondition.calculateDefaultDamageFee(borrowCondition, condition);
            if (damageFee.compareTo(BigDecimal.ZERO) < 0) {
                throw new BadRequestException("Phụ thu hư hại không được âm");
            }
            String note = (inspection != null) ? inspection.getNote() : null;

            rd.setBookCondition(condition);
            rd.setDamageFee(damageFee);
            rd.setNote(note);

            // Tính số ngày quá hạn và tiền phạt trễ hạn (5.000đ/ngày), tự động trừ phần đã
            // đóng phạt online trong hạn 24h
            int overdueDays = bd.calculateUnpaidOverdueDays(now);
            BigDecimal lateFee = LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(overdueDays));

            totalOverdueDays += overdueDays;
            totalLateFee = totalLateFee.add(lateFee);
            totalDamageFee = totalDamageFee.add(damageFee);

            // Cập nhật trạng thái chi tiết mượn & hoàn trả sách vào đúng kho cơ sở đã mượn
            boolean isLost = (condition == BookCondition.LOST);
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

        // 4. Tự động phát hành biên lai phạt (Fine) nếu phát sinh phí trễ hạn hoặc hư
        // hại/mất sách
        BigDecimal grandTotalFine = totalLateFee.add(totalDamageFee);
        Fine createdFine = null;
        if (grandTotalFine.compareTo(BigDecimal.ZERO) > 0) {
            if (paymentMethod == null || paymentMethod.isBlank()
                    || (!"CASH".equalsIgnoreCase(paymentMethod.trim())
                            && !"TRANSFER".equalsIgnoreCase(paymentMethod.trim()))) {
                throw new BadRequestException(
                        "Vui lòng chọn hình thức thanh toán phí phạt: Tiền mặt (CASH) hoặc Chuyển khoản (TRANSFER)");
            }
            PaymentMethod resolvedMethod = PaymentMethod.valueOf(paymentMethod.trim().toUpperCase());

            Fine fine = Fine.builder()
                    .fineCode(generateFineCode())
                    .user(ticket.getUser())
                    .returnTicket(ticket)
                    .overdueDays(totalOverdueDays)
                    .lateFee(totalLateFee)
                    .damageFee(totalDamageFee)
                    .totalAmount(grandTotalFine)
                    .status(FineStatus.PAID)
                    .paymentMethod(resolvedMethod)
                    .paymentDate(now)
                    .note("Phát sinh khi đối soát phiếu trả " + ticket.getTicketCode())
                    .build();
            createdFine = fineRepository.save(fine);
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
     * Lấy danh sách phiếu hẹn trả của sinh viên đang đăng nhập kèm mã QR riêng cho
     * từng phiếu chờ trả
     */
    @Transactional(readOnly = true)
    public List<ReturnTicket> getMyReturnTickets(User currentUser) {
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
    @Transactional(readOnly = true)
    public ReturnTicket getReturnTicketByCode(String ticketCode) {
        ReturnTicket ticket = returnTicketRepository.findByTicketCode(ticketCode.trim())
                .orElseThrow(() -> new ResourceNotFoundException("Phiếu hẹn trả", "ticketCode", ticketCode));
        initializeTicketAssociations(ticket);
        return ticket;
    }

    /**
     * Tìm kiếm và lọc danh sách phiếu hẹn trả toàn hệ thống cho Thủ thư
     */
    @Transactional(readOnly = true)
    public Page<ReturnTicket> getAllReturnTickets(String keyword, ReturnTicketStatus status, int page, int size) {
        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.max(size, 1), Sort.by("createdAt").descending());
        Page<ReturnTicket> tickets = returnTicketRepository.searchReturnTickets(keyword, status, pageable);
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
    }

    private String generateTicketCode() {
        String datePart = LocalDate.now().format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        int randomPart = 1000 + new Random().nextInt(9000);
        return "RT-" + datePart + "-" + randomPart;
    }

    private String generateFineCode() {
        String datePart = LocalDate.now().format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        int randomPart = 1000 + new Random().nextInt(9000);
        return "FN-" + datePart + "-" + randomPart;
    }

    @Data
    public static class ReturnItemInspection {
        private Long borrowDetailId;
        private BookCondition bookCondition;
        private BigDecimal damageFee;
        private String note;
    }
}
