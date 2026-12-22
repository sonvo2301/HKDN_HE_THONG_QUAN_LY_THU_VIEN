package com.library.service;

import com.library.common.exception.BadRequestException;
import com.library.common.exception.ResourceNotFoundException;
import com.library.entity.Book;
import com.library.entity.BorrowDetail;
import com.library.entity.ReturnDetail;
import com.library.entity.ReturnTicket;
import com.library.entity.User;
import com.library.enums.BookCondition;
import com.library.enums.BorrowOrderStatus;
import com.library.enums.CampusCode;
import com.library.enums.ReturnTicketStatus;
import com.library.enums.Role;
import com.library.repository.BorrowDetailRepository;
import com.library.repository.ReturnTicketRepository;
import com.library.service.ReturnService.ReturnItemInspection;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Service quản lý sinh mã VietQR thanh toán phí phạt khi trả sách
 * và tiếp nhận Webhook SePay tự động xác nhận chuyển khoản -> hoàn tất trả sách.
 */
@Service
@RequiredArgsConstructor
public class PaymentService {

    private final ReturnTicketRepository returnTicketRepository;
    private final ReturnService returnService;
    private final BorrowService borrowService;
    private final BorrowDetailRepository borrowDetailRepository;
    private final SimpMessagingTemplate messagingTemplate;

    @Value("${app.payment.bank-id:MB}")
    private String bankId;

    @Value("${app.payment.bank-name:MB Bank}")
    private String bankName;

    @Value("${app.payment.account-no:0000679240256}")
    private String accountNo;

    @Value("${app.payment.account-name:VO TUNG SON}")
    private String accountName;

    @Value("${app.payment.account-display-name:Võ Tùng Sơn}")
    private String accountDisplayName;

    @Value("${app.payment.qr-template:compact2}")
    private String qrTemplate;

    @Value("${app.payment.sepay-api-key:}")
    private String sepayApiKey;

    private final Map<String, PendingReturnPayment> sessionsByKey = new ConcurrentHashMap<>();
    private final Map<Long, String> keyByTicketId = new ConcurrentHashMap<>();
    private final Map<String, PendingOverdueFinePayment> overdueSessionsById = new ConcurrentHashMap<>();
    private final Map<String, PendingOverdueFinePayment> overdueSessionsByKey = new ConcurrentHashMap<>();
    private final Map<String, PendingOnlineRenewalPayment> renewalSessionsById = new ConcurrentHashMap<>();
    private final Map<String, PendingOnlineRenewalPayment> renewalSessionsByKey = new ConcurrentHashMap<>();
    private final Map<String, PendingDeskRenewalPayment> deskRenewalSessionsById = new ConcurrentHashMap<>();
    private final Map<String, PendingDeskRenewalPayment> deskRenewalSessionsByKey = new ConcurrentHashMap<>();

    @Transactional
    public Map<String, Object> createReturnTicketQr(
            Long ticketId,
            List<ReturnItemInspection> items,
            String librarianNote,
            String stationCampus
    ) {
        return createReturnTicketQr(ticketId, items, librarianNote, stationCampus, null, null, null);
    }

    @Transactional
    public Map<String, Object> createReturnTicketQr(
            Long ticketId,
            List<ReturnItemInspection> items,
            String librarianNote,
            String stationCampus,
            Boolean includeAccountFines,
            List<Long> settledFineIds,
            List<Long> settledBorrowDetailIds
    ) {
        return createReturnTicketQr(
                ticketId, items, librarianNote, stationCampus, includeAccountFines, settledFineIds, settledBorrowDetailIds, "RETURN"
        );
    }

    @Transactional
    public Map<String, Object> createReturnTicketQr(
            Long ticketId,
            List<ReturnItemInspection> items,
            String librarianNote,
            String stationCampus,
            Boolean includeAccountFines,
            List<Long> settledFineIds,
            List<Long> settledBorrowDetailIds,
            String actionType
    ) {
        String normalizedAction = "RENEW".equalsIgnoreCase(actionType) ? "RENEW" : "RETURN";
        returnService.autoCancelExpiredReturnTickets();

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
                            bd.getBorrowOrder().getNote()
                    ));
                }
            }
        }
        if (originCampuses.size() > 1) {
            throw new BadRequestException("Phiếu trả chứa sách từ nhiều cơ sở khác nhau, không thể đối soát chung một quầy");
        }
        String requiredCampus = !originCampuses.isEmpty()
                ? originCampuses.iterator().next()
                : CampusCode.resolveOrDefault(ticket.getReturnCampus(), null);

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
                        CampusCode.getLabel(normalizedStation)
                ));
            }
        }

        Map<Long, ReturnItemInspection> inspectionMap = new HashMap<>();
        List<ReturnItemInspection> savedInspections = new ArrayList<>();
        if (items != null) {
            for (ReturnItemInspection item : items) {
                if (item != null && item.getBorrowDetailId() != null) {
                    inspectionMap.put(item.getBorrowDetailId(), item);
                    ReturnItemInspection copy = new ReturnItemInspection();
                    copy.setBorrowDetailId(item.getBorrowDetailId());
                    copy.setScannedCopyCode(item.getScannedCopyCode());
                    copy.setBookCondition(item.getBookCondition());
                    copy.setBookConditions(
                            item.getBookConditions() != null ? new ArrayList<>(item.getBookConditions()) : null);
                    copy.setDamageFee(item.getDamageFee());
                    copy.setNote(item.getNote());
                    savedInspections.add(copy);
                }
            }
        }

        LocalDateTime evalTime = LocalDateTime.now();
        LocalDate evalDate = returnService.resolveReturnEvalDate(ticket.getScheduledReturnDate(), evalTime.toLocalDate());
        Set<Long> ticketDetailIds = ticket.getReturnDetails() != null
                ? ticket.getReturnDetails().stream()
                        .map(ReturnDetail::getBorrowDetail)
                        .filter(Objects::nonNull)
                        .map(BorrowDetail::getId)
                        .collect(java.util.stream.Collectors.toSet())
                : Set.of();
        ReturnService.AccountFineSnapshot rawAccountSnapshot = ticket.getUser() != null
                ? returnService.computeAccountPendingFines(ticket.getUser().getId(), ticketDetailIds, evalTime, evalDate)
                : ReturnService.AccountFineSnapshot.empty();
        ReturnService.AccountFineSnapshot accountSnapshot = returnService.filterAccountSnapshot(
                rawAccountSnapshot, includeAccountFines, settledFineIds, settledBorrowDetailIds);

        BigDecimal totalLateFee = BigDecimal.ZERO;
        BigDecimal totalDamageFee = BigDecimal.ZERO;

        for (ReturnDetail rd : ticket.getReturnDetails()) {
            BorrowDetail bd = rd.getBorrowDetail();
            Book book = bd.getBook();
            if ("RENEW".equals(normalizedAction) && bd.getRenewalCount() >= BorrowService.MAX_RENEWAL_COUNT) {
                throw new BadRequestException("Cuốn sách '" + book.getTitle()
                        + "' đã hết lượt gia hạn (tối đa " + BorrowService.MAX_RENEWAL_COUNT + " lần). Vui lòng thực hiện trả sách.");
            }
            ReturnItemInspection inspection = inspectionMap.get(bd.getId());
            List<BookCondition> borrowConditions = bd.getBorrowConditionList();
            List<BookCondition> selectedConditions = returnService.resolveAndValidateReturnConditions(
                    borrowConditions, inspection, book.getTitle());
            if (bd.getBookCopy() != null && !selectedConditions.contains(BookCondition.LOST)) {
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
            if ("RENEW".equals(normalizedAction) && selectedConditions.contains(BookCondition.LOST)) {
                throw new BadRequestException("Không thể gia hạn cuốn sách '" + book.getTitle()
                        + "' đang đánh dấu Mất sách.");
            }
            BigDecimal damageFee = (inspection != null && inspection.getDamageFee() != null)
                    ? inspection.getDamageFee()
                    : BookCondition.calculateSetDiffDamageFee(borrowConditions, selectedConditions);
            if (damageFee.compareTo(BigDecimal.ZERO) < 0) {
                throw new BadRequestException("Phụ thu hư hại không được âm");
            }

            boolean coveredByUnpaidFine = rawAccountSnapshot.getCoveredBorrowDetailIds().contains(bd.getId());
            int overdueDays = coveredByUnpaidFine ? 0 : bd.calculateUnpaidOverdueDaysForDate(evalDate, evalTime);
            BigDecimal lateFee = ReturnService.LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(overdueDays));

            totalLateFee = totalLateFee.add(lateFee);
            totalDamageFee = totalDamageFee.add(damageFee);
        }

        BigDecimal accountFineAmount = accountSnapshot.getTotalAmount();
        BigDecimal totalFineAmount = totalLateFee.add(totalDamageFee).add(accountFineAmount);
        if (totalFineAmount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BadRequestException("Phiếu trả không phát sinh phí phạt, không cần tạo mã QR thanh toán");
        }

        String cleanTicketCode = normalizeAlnum(ticket.getTicketCode());
        String transferContent = "UTHPHAT " + cleanTicketCode;
        String matchKey = "UTHPHAT" + cleanTicketCode;
        LocalDateTime expiresAt = LocalDateTime.now().plusMinutes(30);

        PendingReturnPayment session = new PendingReturnPayment();
        session.setSessionId(UUID.randomUUID().toString());
        session.setTicketId(ticket.getId());
        session.setTicketCode(ticket.getTicketCode());
        session.setItems(savedInspections);
        session.setLibrarianNote(librarianNote);
        session.setStationCampus(requiredCampus);
        session.setIncludeAccountFines(includeAccountFines);
        session.setSettledFineIds(settledFineIds != null ? new ArrayList<>(settledFineIds) : null);
        session.setSettledBorrowDetailIds(settledBorrowDetailIds != null ? new ArrayList<>(settledBorrowDetailIds) : null);
        session.setActionType(normalizedAction);
        session.setExpectedAmount(totalFineAmount);
        session.setLateFee(totalLateFee);
        session.setDamageFee(totalDamageFee);
        session.setAccountFineAmount(accountFineAmount);
        session.setTransferContent(transferContent);
        session.setNormalizedMatchKey(matchKey);
        session.setStatus("WAITING_PAYMENT");
        session.setExpiresAt(expiresAt);

        String previousKey = keyByTicketId.put(ticket.getId(), matchKey);
        if (previousKey != null && !previousKey.equals(matchKey)) {
            sessionsByKey.remove(previousKey);
        }
        sessionsByKey.put(matchKey, session);

        String qrUrl = buildVietQrUrl(totalFineAmount, transferContent);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", session.getSessionId());
        result.put("ticketId", ticket.getId());
        result.put("ticketCode", ticket.getTicketCode());
        result.put("actionType", normalizedAction);
        result.put("status", session.getStatus());
        result.put("bankId", bankId);
        result.put("bankName", bankName);
        result.put("accountNo", accountNo);
        result.put("accountName", accountDisplayName);
        result.put("amount", totalFineAmount);
        result.put("lateFee", totalLateFee);
        result.put("damageFee", totalDamageFee);
        result.put("accountFineAmount", accountFineAmount);
        result.put("accountFineItems", accountSnapshot.getItems());
        result.put("transferContent", transferContent);
        result.put("qrUrl", qrUrl);
        result.put("expiresAt", expiresAt);
        return result;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getReturnTicketPaymentStatus(Long ticketId) {
        ReturnTicket ticket = returnTicketRepository.findById(ticketId)
                .orElseThrow(() -> new ResourceNotFoundException("Phiếu hẹn trả", "id", ticketId));

        String key = keyByTicketId.get(ticketId);
        PendingReturnPayment session = key != null ? sessionsByKey.get(key) : null;

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("ticketId", ticket.getId());
        result.put("ticketCode", ticket.getTicketCode());
        result.put("ticketStatus", ticket.getStatus().name());

        if (ticket.getStatus() == ReturnTicketStatus.COMPLETED) {
            if (session != null && !"PAID".equals(session.getStatus())) {
                session.setStatus("PAID");
                session.setPaidAt(LocalDateTime.now());
            }
            result.put("status", "PAID");
            result.put("actualReturnDate", ticket.getActualReturnDate());
            if (session != null) {
                result.put("amount", session.getExpectedAmount());
                result.put("transferContent", session.getTransferContent());
                result.put("transactionRef", session.getTransactionRef());
                result.put("paidAt", session.getPaidAt());
                if (session.getCompletionResult() != null) {
                    result.put("completion", session.getCompletionResult());
                }
            }
            return result;
        }

        if (session == null) {
            result.put("status", "NONE");
            return result;
        }

        if ("WAITING_PAYMENT".equals(session.getStatus()) && LocalDateTime.now().isAfter(session.getExpiresAt())) {
            session.setStatus("EXPIRED");
        }

        result.put("status", session.getStatus());
        result.put("amount", session.getExpectedAmount());
        result.put("transferContent", session.getTransferContent());
        result.put("transactionRef", session.getTransactionRef());
        result.put("paidAt", session.getPaidAt());
        result.put("expiresAt", session.getExpiresAt());
        return result;
    }

    /**
     * Sinh mã VietQR Techcombank để sinh viên chủ động thanh toán tiền phạt sách quá hạn online.
     */
    @Transactional(readOnly = true)
    public Map<String, Object> createOverdueFineQr(User currentUser, List<Long> requestedBorrowDetailIds) {
        if (currentUser == null) {
            throw new BadRequestException("Vui lòng đăng nhập để tạo mã QR đóng phạt");
        }

        LocalDateTime now = LocalDateTime.now();
        List<BorrowDetail> targets;
        if (requestedBorrowDetailIds == null || requestedBorrowDetailIds.isEmpty()) {
            targets = borrowService.findActivelyOverdueDetails(currentUser.getId(), now);
        } else {
            List<BorrowDetail> loaded = borrowDetailRepository.findAllById(requestedBorrowDetailIds);
            targets = loaded.stream()
                    .filter(bd -> bd.getBorrowOrder() != null
                            && bd.getBorrowOrder().getUser() != null
                            && bd.getBorrowOrder().getUser().getId().equals(currentUser.getId())
                            && bd.getBorrowOrder().getStatus() == BorrowOrderStatus.BORROWED
                            && bd.isActivelyOverdueBlocking(now))
                    .toList();
        }

        if (targets.isEmpty()) {
            throw new BadRequestException("Bạn hiện không có cuốn sách quá hạn nào cần đóng phạt trực tuyến");
        }

        BigDecimal totalAmount = BigDecimal.ZERO;
        List<Long> targetIds = new ArrayList<>();
        List<Map<String, Object>> overdueItems = new ArrayList<>();

        for (BorrowDetail bd : targets) {
            int unpaidDays = bd.calculateUnpaidOverdueDays(now);
            if (unpaidDays <= 0) continue;

            BigDecimal itemFine = ReturnService.LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(unpaidDays));
            totalAmount = totalAmount.add(itemFine);
            targetIds.add(bd.getId());

            Map<String, Object> row = new LinkedHashMap<>();
            row.put("borrowDetailId", bd.getId());
            row.put("orderCode", bd.getBorrowOrder().getOrderCode());
            row.put("title", bd.getBook() != null ? bd.getBook().getTitle() : "Tài liệu thư viện");
            row.put("dueDate", bd.getDueDate());
            row.put("overdueDays", unpaidDays);
            row.put("fineAmount", itemFine);
            overdueItems.add(row);
        }

        if (totalAmount.compareTo(BigDecimal.ZERO) <= 0 || targetIds.isEmpty()) {
            throw new BadRequestException("Không có khoản phạt quá hạn nào cần thanh toán");
        }

        String shortCode = UUID.randomUUID().toString().replace("-", "").substring(0, 8).toUpperCase(Locale.ROOT);
        String transferContent = "UTHQH " + shortCode;
        String matchKey = normalizeAlnum(transferContent);
        LocalDateTime expiresAt = now.plusMinutes(30);

        PendingOverdueFinePayment session = new PendingOverdueFinePayment();
        session.setSessionId(UUID.randomUUID().toString());
        session.setUserId(currentUser.getId());
        session.setUsername(currentUser.getUsername());
        session.setStudentName(currentUser.getFullName());
        session.setBorrowDetailIds(targetIds);
        session.setItems(overdueItems);
        session.setExpectedAmount(totalAmount);
        session.setTransferContent(transferContent);
        session.setNormalizedMatchKey(matchKey);
        session.setStatus("WAITING_PAYMENT");
        session.setExpiresAt(expiresAt);

        overdueSessionsById.put(session.getSessionId(), session);
        overdueSessionsByKey.put(matchKey, session);

        String qrUrl = buildVietQrUrl(totalAmount, transferContent);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", session.getSessionId());
        result.put("status", session.getStatus());
        result.put("bankId", bankId);
        result.put("bankName", bankName);
        result.put("accountNo", accountNo);
        result.put("accountName", accountDisplayName);
        result.put("amount", totalAmount);
        result.put("transferContent", transferContent);
        result.put("qrUrl", qrUrl);
        result.put("expiresAt", expiresAt);
        result.put("graceHours", 24);
        result.put("items", overdueItems);
        result.put("allowManualConfirm", sepayApiKey == null || sepayApiKey.isBlank());
        return result;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getOverdueFinePaymentStatus(String sessionId, User currentUser) {
        PendingOverdueFinePayment session = overdueSessionsById.get(sessionId);
        if (session == null) {
            throw new ResourceNotFoundException("Phiên thanh toán phạt", "sessionId", sessionId);
        }
        boolean isStaff = currentUser != null
                && (currentUser.getRole() == Role.LIBRARIAN || currentUser.getRole() == Role.ADMIN);
        if (currentUser == null || (!isStaff && !session.getUserId().equals(currentUser.getId()))) {
            throw new BadRequestException("Bạn không có quyền xem phiên thanh toán này");
        }

        if ("WAITING_PAYMENT".equals(session.getStatus()) && LocalDateTime.now().isAfter(session.getExpiresAt())) {
            session.setStatus("EXPIRED");
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", session.getSessionId());
        result.put("status", session.getStatus());
        result.put("amount", session.getExpectedAmount());
        result.put("transferContent", session.getTransferContent());
        result.put("transactionRef", session.getTransactionRef());
        result.put("paidAt", session.getPaidAt());
        result.put("graceUntil", session.getGraceUntil());
        result.put("expiresAt", session.getExpiresAt());
        result.put("fineCodes", session.getFineCodes());
        return result;
    }

    @Transactional
    public Map<String, Object> confirmOverdueFinePaymentManually(String sessionId, User currentUser) {
        PendingOverdueFinePayment session = overdueSessionsById.get(sessionId);
        if (session == null) {
            throw new ResourceNotFoundException("Phiên thanh toán phạt", "sessionId", sessionId);
        }
        boolean isStaff = currentUser != null
                && (currentUser.getRole() == Role.LIBRARIAN || currentUser.getRole() == Role.ADMIN);
        if (currentUser == null || (!isStaff && !session.getUserId().equals(currentUser.getId()))) {
            throw new BadRequestException("Bạn không có quyền xác nhận phiên thanh toán này");
        }
        if (!isStaff && sepayApiKey != null && !sepayApiKey.isBlank()) {
            throw new BadRequestException("Hệ thống đang bật đối soát tự động SePay. Vui lòng quét QR chuyển khoản để hệ thống tự ghi nhận");
        }
        if ("EXPIRED".equals(session.getStatus())) {
            throw new BadRequestException("Mã QR thanh toán đã hết hạn, vui lòng tạo mã QR mới");
        }
        return completeOverdueFineSession(session, "QR-" + currentUser.getUsername(), true);
    }

    private Map<String, Object> completeOverdueFineSession(
            PendingOverdueFinePayment session,
            String referenceCode,
            boolean isManual
    ) {
        synchronized (session) {
            if ("PAID".equals(session.getStatus())) {
                Map<String, Object> existing = new LinkedHashMap<>();
                existing.put("success", true);
                existing.put("matched", true);
                existing.put("alreadyProcessed", true);
                existing.put("sessionId", session.getSessionId());
                existing.put("status", "PAID");
                existing.put("paidAt", session.getPaidAt());
                existing.put("graceUntil", session.getGraceUntil());
                existing.put("amount", session.getExpectedAmount());
                existing.put("fineCodes", session.getFineCodes());
                return existing;
            }

            String paymentTag = (isManual ? "Sinh viên xác nhận chuyển khoản VietQR " : "Đã nhận chuyển khoản SePay VietQR ")
                    + bankName
                    + (referenceCode != null && !referenceCode.isBlank() ? " (Ref: " + referenceCode + ")" : "");

            Map<String, Object> settled = borrowService.settleOverdueFineOnline(
                    session.getUserId(),
                    session.getBorrowDetailIds(),
                    paymentTag
            );

            LocalDateTime paidAt = (LocalDateTime) settled.get("paidAt");
            LocalDateTime graceUntil = (LocalDateTime) settled.get("graceUntil");
            @SuppressWarnings("unchecked")
            List<String> fineCodes = (List<String>) settled.getOrDefault("fineCodes", List.of());

            session.setStatus("PAID");
            session.setPaidAt(paidAt);
            session.setGraceUntil(graceUntil);
            session.setTransactionRef(referenceCode);
            session.setFineCodes(fineCodes);

            Map<String, Object> wsEvent = new LinkedHashMap<>();
            wsEvent.put("event", "OVERDUE_FINE_PAID");
            wsEvent.put("sessionId", session.getSessionId());
            wsEvent.put("userId", session.getUserId());
            wsEvent.put("studentUsername", session.getUsername());
            wsEvent.put("totalAmount", session.getExpectedAmount());
            wsEvent.put("graceUntil", graceUntil != null ? graceUntil.toString() : "");
            wsEvent.put("fineCodes", fineCodes);
            messagingTemplate.convertAndSend("/topic/orders", wsEvent);

            Map<String, Object> response = new LinkedHashMap<>();
            response.put("success", true);
            response.put("matched", true);
            response.put("sessionId", session.getSessionId());
            response.put("status", "PAID");
            response.put("amount", session.getExpectedAmount());
            response.put("paidAt", paidAt);
            response.put("graceUntil", graceUntil);
            response.put("fineCodes", fineCodes);
            response.put("settledBorrowDetailIds", settled.get("settledBorrowDetailIds"));
            return response;
        }
    }

    public Map<String, Object> handleSepayWebhook(Map<String, Object> payload, String authorizationHeader) {
        if (sepayApiKey != null && !sepayApiKey.isBlank()) {
            String incomingKey = extractApiKey(authorizationHeader);
            if (!sepayApiKey.trim().equals(incomingKey)) {
                throw new BadRequestException("Unauthorized SePay webhook API key");
            }
        }

        if (payload == null) {
            return Map.of("success", true, "ignored", true, "reason", "Empty payload");
        }

        String transferType = stringVal(payload.get("transferType"));
        if (transferType != null && !transferType.isBlank() && !"in".equalsIgnoreCase(transferType)) {
            return Map.of("success", true, "ignored", true, "reason", "Not an incoming transfer");
        }

        String incomingAccount = stringVal(payload.get("accountNumber"));
        if (incomingAccount != null && !incomingAccount.isBlank()) {
            String incomingDigits = incomingAccount.replaceAll("\\D+", "");
            String expectedDigits = accountNo.replaceAll("\\D+", "");
            String incomingTrimmedZeros = incomingDigits.replaceFirst("^0+", "");
            String expectedTrimmedZeros = expectedDigits.replaceFirst("^0+", "");
            if (!expectedDigits.isEmpty()
                    && !expectedDigits.equals(incomingDigits)
                    && !expectedTrimmedZeros.equals(incomingTrimmedZeros)) {
                return Map.of("success", true, "ignored", true, "reason", "Account number mismatch");
            }
        }

        String content = stringVal(payload.get("content"));
        if (content == null || content.isBlank()) {
            content = stringVal(payload.get("description"));
        }
        String normalizedContent = normalizeAlnum(content);
        BigDecimal transferAmount = parseBigDecimal(payload.get("transferAmount"));
        String referenceCode = stringVal(payload.get("referenceCode"));
        if (referenceCode == null || referenceCode.isBlank()) {
            referenceCode = stringVal(payload.get("id"));
        }

        PendingReturnPayment matchedSession = null;
        for (PendingReturnPayment session : sessionsByKey.values()) {
            if (!"WAITING_PAYMENT".equals(session.getStatus())) {
                continue;
            }
            if (LocalDateTime.now().isAfter(session.getExpiresAt())) {
                session.setStatus("EXPIRED");
                continue;
            }
            if (normalizedContent.contains(session.getNormalizedMatchKey())
                    && transferAmount != null
                    && transferAmount.compareTo(session.getExpectedAmount()) >= 0) {
                matchedSession = session;
                break;
            }
        }

        if (matchedSession == null) {
            PendingOverdueFinePayment matchedOverdue = null;
            for (PendingOverdueFinePayment overdueSession : overdueSessionsByKey.values()) {
                if (!"WAITING_PAYMENT".equals(overdueSession.getStatus())) {
                    continue;
                }
                if (LocalDateTime.now().isAfter(overdueSession.getExpiresAt())) {
                    overdueSession.setStatus("EXPIRED");
                    continue;
                }
                if (normalizedContent.contains(overdueSession.getNormalizedMatchKey())
                        && transferAmount != null
                        && transferAmount.compareTo(overdueSession.getExpectedAmount()) >= 0) {
                    matchedOverdue = overdueSession;
                    break;
                }
            }

            if (matchedOverdue != null) {
                return completeOverdueFineSession(matchedOverdue, referenceCode, false);
            }

            PendingOnlineRenewalPayment matchedRenewal = null;
            for (PendingOnlineRenewalPayment renewalSession : renewalSessionsByKey.values()) {
                if (!"WAITING_PAYMENT".equals(renewalSession.getStatus())) {
                    continue;
                }
                if (LocalDateTime.now().isAfter(renewalSession.getExpiresAt())) {
                    renewalSession.setStatus("EXPIRED");
                    continue;
                }
                if (normalizedContent.contains(renewalSession.getNormalizedMatchKey())
                        && transferAmount != null
                        && transferAmount.compareTo(renewalSession.getExpectedAmount()) >= 0) {
                    matchedRenewal = renewalSession;
                    break;
                }
            }

            if (matchedRenewal != null) {
                return completeOnlineRenewalSession(matchedRenewal, referenceCode, false);
            }

            PendingDeskRenewalPayment matchedDeskRenewal = null;
            for (PendingDeskRenewalPayment deskSession : deskRenewalSessionsByKey.values()) {
                if (!"WAITING_PAYMENT".equals(deskSession.getStatus())) {
                    continue;
                }
                if (LocalDateTime.now().isAfter(deskSession.getExpiresAt())) {
                    deskSession.setStatus("EXPIRED");
                    continue;
                }
                if (normalizedContent.contains(deskSession.getNormalizedMatchKey())
                        && transferAmount != null
                        && transferAmount.compareTo(deskSession.getExpectedAmount()) >= 0) {
                    matchedDeskRenewal = deskSession;
                    break;
                }
            }

            if (matchedDeskRenewal != null) {
                return completeDeskRenewalSession(matchedDeskRenewal, referenceCode, false);
            }

            return Map.of(
                    "success", true,
                    "matched", false,
                    "message", "Không tìm thấy phiên chờ thanh toán khớp nội dung và số tiền"
            );
        }

        synchronized (matchedSession) {
            if (!"WAITING_PAYMENT".equals(matchedSession.getStatus())) {
                return Map.of(
                        "success", true,
                        "matched", true,
                        "alreadyProcessed", true,
                        "ticketCode", matchedSession.getTicketCode()
                );
            }

            String baseNote = matchedSession.getLibrarianNote() != null
                    ? matchedSession.getLibrarianNote().trim()
                    : "";
            String paymentTag = "Đã nhận chuyển khoản QR " + bankName
                    + (referenceCode != null && !referenceCode.isBlank() ? " (Ref: " + referenceCode + ")" : "");
            String finalNote = baseNote.isEmpty() ? paymentTag : baseNote + " | " + paymentTag;

            Map<String, Object> completionResult = "RENEW".equalsIgnoreCase(matchedSession.getActionType())
                    ? returnService.renewAtDeskFromReturnTicket(
                            matchedSession.getTicketId(),
                            matchedSession.getItems(),
                            finalNote,
                            "TRANSFER",
                            matchedSession.getStationCampus(),
                            matchedSession.getIncludeAccountFines(),
                            matchedSession.getSettledFineIds(),
                            matchedSession.getSettledBorrowDetailIds()
                    )
                    : returnService.completeReturnTicket(
                            matchedSession.getTicketId(),
                            matchedSession.getItems(),
                            finalNote,
                            "TRANSFER",
                            matchedSession.getStationCampus(),
                            matchedSession.getIncludeAccountFines(),
                            matchedSession.getSettledFineIds(),
                            matchedSession.getSettledBorrowDetailIds()
                    );

            matchedSession.setStatus("PAID");
            matchedSession.setPaidAt(LocalDateTime.now());
            matchedSession.setTransactionRef(referenceCode);
            matchedSession.setCompletionResult(completionResult);

            Map<String, Object> wsEvent = new LinkedHashMap<>();
            wsEvent.put("event", "PAYMENT_CONFIRMED");
            wsEvent.put("ticketId", matchedSession.getTicketId());
            wsEvent.put("ticketCode", matchedSession.getTicketCode());
            wsEvent.put("fineCode", completionResult.getOrDefault("fineCode", ""));
            wsEvent.put("totalFineAmount", completionResult.getOrDefault("totalFineAmount", matchedSession.getExpectedAmount()));
            messagingTemplate.convertAndSend("/topic/orders", wsEvent);
            messagingTemplate.convertAndSend("/topic/scan-station", wsEvent);

            Map<String, Object> response = new LinkedHashMap<>();
            response.put("success", true);
            response.put("matched", true);
            response.put("ticketId", matchedSession.getTicketId());
            response.put("ticketCode", matchedSession.getTicketCode());
            response.put("fineCode", completionResult.get("fineCode"));
            response.put("totalFineAmount", completionResult.get("totalFineAmount"));
            return response;
        }
    }

    private String buildVietQrUrl(BigDecimal amount, String transferContent) {
        long roundedAmount = amount.setScale(0, RoundingMode.HALF_UP).longValue();
        String encodedContent = encodeQueryParam(transferContent);
        String encodedAccountName = encodeQueryParam(accountName);
        return String.format(
                "https://img.vietqr.io/image/%s-%s-%s.png?amount=%d&addInfo=%s&accountName=%s",
                bankId.trim(),
                accountNo.trim(),
                qrTemplate.trim(),
                roundedAmount,
                encodedContent,
                encodedAccountName
        );
    }

    private static String encodeQueryParam(String value) {
        if (value == null) return "";
        return URLEncoder.encode(value.trim(), StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static String normalizeAlnum(String value) {
        if (value == null) return "";
        return value.replaceAll("[^A-Za-z0-9]", "").toUpperCase(Locale.ROOT);
    }

    private static String extractApiKey(String authHeader) {
        if (authHeader == null) return "";
        String trimmed = authHeader.trim();
        if (trimmed.regionMatches(true, 0, "Apikey ", 0, 7)) {
            return trimmed.substring(7).trim();
        }
        if (trimmed.regionMatches(true, 0, "Bearer ", 0, 7)) {
            return trimmed.substring(7).trim();
        }
        return trimmed;
    }

    private static String stringVal(Object obj) {
        return obj != null ? String.valueOf(obj).trim() : null;
    }

    private static BigDecimal parseBigDecimal(Object obj) {
        if (obj == null) return null;
        if (obj instanceof BigDecimal bd) return bd;
        if (obj instanceof Number num) return BigDecimal.valueOf(num.doubleValue());
        try {
            return new BigDecimal(String.valueOf(obj).trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    // ==================== GIA HẠN ONLINE CÓ PHÍ 10.000đ/CUỐN QUA VIETQR + SEPAY ====================

    @Transactional(readOnly = true)
    public Map<String, Object> createOnlineRenewalQr(User currentUser, List<Long> borrowDetailIds) {
        List<BorrowDetail> targets = borrowService.validateOnlineRenewalCandidates(currentUser, borrowDetailIds);
        LocalDate today = LocalDate.now();
        BigDecimal feePerBook = BorrowService.ONLINE_RENEWAL_FEE_PER_BOOK;
        BigDecimal totalAmount = feePerBook.multiply(BigDecimal.valueOf(targets.size()));

        List<Map<String, Object>> itemsSummary = new ArrayList<>();
        List<Long> validIds = new ArrayList<>();
        for (BorrowDetail bd : targets) {
            validIds.add(bd.getId());
            LocalDate oldDue = bd.getDueDate() != null ? bd.getDueDate() : today;
            LocalDate nextDue = oldDue.isBefore(today)
                    ? today.plusDays(BorrowService.RENEWAL_EXTENSION_DAYS)
                    : oldDue.plusDays(BorrowService.RENEWAL_EXTENSION_DAYS);
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("borrowDetailId", bd.getId());
            item.put("title", bd.getBook() != null ? bd.getBook().getTitle() : "Tài liệu thư viện");
            item.put("orderCode", bd.getBorrowOrder() != null ? bd.getBorrowOrder().getOrderCode() : "");
            item.put("oldDueDate", oldDue.toString());
            item.put("newDueDate", nextDue.toString());
            item.put("renewalCount", bd.getRenewalCount());
            item.put("feeAmount", feePerBook);
            itemsSummary.add(item);
        }

        String shortSuffix = UUID.randomUUID().toString().replace("-", "").substring(0, 6).toUpperCase(Locale.ROOT);
        String cleanUser = normalizeAlnum(currentUser.getUsername());
        if (cleanUser.length() > 8) {
            cleanUser = cleanUser.substring(cleanUser.length() - 8);
        }
        String transferContent = "UTHGIAHAN " + cleanUser + shortSuffix;
        String matchKey = "UTHGIAHAN" + cleanUser + shortSuffix;
        String sessionId = UUID.randomUUID().toString();
        LocalDateTime expiresAt = LocalDateTime.now().plusMinutes(30);

        PendingOnlineRenewalPayment session = new PendingOnlineRenewalPayment();
        session.setSessionId(sessionId);
        session.setUserId(currentUser.getId());
        session.setUsername(currentUser.getUsername());
        session.setBorrowDetailIds(validIds);
        session.setItems(itemsSummary);
        session.setExpectedAmount(totalAmount);
        session.setTransferContent(transferContent);
        session.setNormalizedMatchKey(matchKey);
        session.setStatus("WAITING_PAYMENT");
        session.setExpiresAt(expiresAt);

        renewalSessionsById.put(sessionId, session);
        renewalSessionsByKey.put(matchKey, session);

        String qrUrl = buildVietQrUrl(totalAmount, transferContent);
        boolean allowManualConfirm = (sepayApiKey == null || sepayApiKey.isBlank());

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("status", session.getStatus());
        result.put("bankId", bankId);
        result.put("bankName", bankName);
        result.put("accountNo", accountNo);
        result.put("accountName", accountDisplayName);
        result.put("amount", totalAmount);
        result.put("feePerBook", feePerBook);
        result.put("extensionDays", BorrowService.RENEWAL_EXTENSION_DAYS);
        result.put("transferContent", transferContent);
        result.put("qrUrl", qrUrl);
        result.put("items", itemsSummary);
        result.put("allowManualConfirm", allowManualConfirm);
        result.put("expiresAt", expiresAt);
        return result;
    }

    public Map<String, Object> getOnlineRenewalStatus(String sessionId, User currentUser) {
        PendingOnlineRenewalPayment session = renewalSessionsById.get(sessionId);
        if (session == null) {
            throw new ResourceNotFoundException("Phiên gia hạn online", "sessionId", sessionId);
        }
        if (currentUser != null && currentUser.getRole() == Role.STUDENT
                && !session.getUserId().equals(currentUser.getId())) {
            throw new BadRequestException("Bạn không có quyền xem phiên thanh toán của người khác");
        }
        if ("WAITING_PAYMENT".equals(session.getStatus()) && LocalDateTime.now().isAfter(session.getExpiresAt())) {
            session.setStatus("EXPIRED");
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", session.getSessionId());
        result.put("status", session.getStatus());
        result.put("amount", session.getExpectedAmount());
        result.put("transferContent", session.getTransferContent());
        result.put("paidAt", session.getPaidAt());
        result.put("renewedItems", session.getRenewedItems());
        result.put("receiptCodes", session.getReceiptCodes());
        return result;
    }

    @Transactional
    public Map<String, Object> confirmOnlineRenewalManually(String sessionId, User currentUser) {
        PendingOnlineRenewalPayment session = renewalSessionsById.get(sessionId);
        if (session == null) {
            throw new ResourceNotFoundException("Phiên gia hạn online", "sessionId", sessionId);
        }
        if (currentUser != null && currentUser.getRole() == Role.STUDENT
                && !session.getUserId().equals(currentUser.getId())) {
            throw new BadRequestException("Bạn không có quyền xác nhận phiên của người khác");
        }
        if (sepayApiKey != null && !sepayApiKey.isBlank() && currentUser != null && currentUser.getRole() == Role.STUDENT) {
            throw new BadRequestException("Hệ thống đang bật xác nhận tự động qua SePay. Vui lòng chuyển khoản đúng mã QR để tự động hoàn tất.");
        }
        return completeOnlineRenewalSession(session, "QR-GH-" + (currentUser != null ? currentUser.getUsername() : "DEMO"), true);
    }

    private Map<String, Object> completeOnlineRenewalSession(
            PendingOnlineRenewalPayment session,
            String referenceCode,
            boolean isManual
    ) {
        synchronized (session) {
            if ("PAID".equals(session.getStatus())) {
                Map<String, Object> existing = new LinkedHashMap<>();
                existing.put("success", true);
                existing.put("matched", true);
                existing.put("alreadyProcessed", true);
                existing.put("sessionId", session.getSessionId());
                existing.put("status", "PAID");
                existing.put("paidAt", session.getPaidAt());
                existing.put("amount", session.getExpectedAmount());
                existing.put("renewedItems", session.getRenewedItems());
                existing.put("receiptCodes", session.getReceiptCodes());
                return existing;
            }

            String paymentTag = (isManual ? "Xác nhận chuyển khoản gia hạn online " : "SePay VietQR gia hạn online ")
                    + bankName
                    + (referenceCode != null && !referenceCode.isBlank() ? " (Ref: " + referenceCode + ")" : "");

            Map<String, Object> renewed = borrowService.completeOnlineRenewalBatch(
                    session.getUserId(),
                    session.getBorrowDetailIds(),
                    paymentTag
            );

            LocalDateTime paidAt = (LocalDateTime) renewed.get("paidAt");
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> renewedItems = (List<Map<String, Object>>) renewed.getOrDefault("renewedItems", List.of());
            @SuppressWarnings("unchecked")
            List<String> receiptCodes = (List<String>) renewed.getOrDefault("receiptCodes", List.of());

            session.setStatus("PAID");
            session.setPaidAt(paidAt);
            session.setTransactionRef(referenceCode);
            session.setRenewedItems(renewedItems);
            session.setReceiptCodes(receiptCodes);

            Map<String, Object> wsEvent = new LinkedHashMap<>();
            wsEvent.put("event", "ONLINE_RENEWAL_PAID");
            wsEvent.put("sessionId", session.getSessionId());
            wsEvent.put("userId", session.getUserId());
            wsEvent.put("totalAmount", session.getExpectedAmount());
            messagingTemplate.convertAndSend("/topic/orders", wsEvent);

            Map<String, Object> response = new LinkedHashMap<>();
            response.put("success", true);
            response.put("matched", true);
            response.put("sessionId", session.getSessionId());
            response.put("status", "PAID");
            response.put("amount", session.getExpectedAmount());
            response.put("paidAt", paidAt);
            response.put("renewedItems", renewedItems);
            response.put("receiptCodes", receiptCodes);
            return response;
        }
    }

    // ==================== GIA HẠN TRỰC TIẾP TẠI QUẦY CÓ PHÍ QUÁ HẠN QUA VIETQR + SEPAY ====================

    @Transactional(readOnly = true)
    public Map<String, Object> createDeskRenewalQr(
            Long studentId,
            List<BorrowService.DeskRenewalItem> items,
            String note,
            User currentUser
    ) {
        BorrowService.DeskRenewalValidationResult validated =
                borrowService.validateDeskRenewalItems(studentId, items, currentUser);
        BigDecimal totalAmount = validated.getTotalLateFee();
        if (totalAmount == null || totalAmount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BadRequestException("Danh sách gia hạn này không có phí quá hạn (0 đ). Vui lòng xác nhận gia hạn miễn phí trực tiếp.");
        }

        String shortSuffix = UUID.randomUUID().toString().replace("-", "").substring(0, 6).toUpperCase(Locale.ROOT);
        String cleanUser = normalizeAlnum(validated.getStudent().getUsername());
        if (cleanUser.length() > 8) {
            cleanUser = cleanUser.substring(cleanUser.length() - 8);
        }
        String transferContent = "UTHDESKRENEW " + cleanUser + shortSuffix;
        String matchKey = "UTHDESKRENEW" + cleanUser + shortSuffix;
        String sessionId = UUID.randomUUID().toString();
        LocalDateTime expiresAt = LocalDateTime.now().plusMinutes(30);

        PendingDeskRenewalPayment session = new PendingDeskRenewalPayment();
        session.setSessionId(sessionId);
        session.setStudentId(validated.getStudent().getId());
        session.setStudentCode(validated.getStudent().getUsername());
        session.setItems(items);
        session.setNote(note);
        session.setStaffUser(currentUser);
        session.setExpectedAmount(totalAmount);
        session.setTransferContent(transferContent);
        session.setNormalizedMatchKey(matchKey);
        session.setStatus("WAITING_PAYMENT");
        session.setExpiresAt(expiresAt);

        deskRenewalSessionsById.put(sessionId, session);
        deskRenewalSessionsByKey.put(matchKey, session);

        String qrUrl = buildVietQrUrl(totalAmount, transferContent);
        boolean allowManualConfirm = (sepayApiKey == null || sepayApiKey.isBlank());

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("status", session.getStatus());
        result.put("bankId", bankId);
        result.put("bankName", bankName);
        result.put("accountNo", accountNo);
        result.put("accountName", accountDisplayName);
        result.put("amount", totalAmount);
        result.put("transferContent", transferContent);
        result.put("qrUrl", qrUrl);
        result.put("allowManualConfirm", allowManualConfirm);
        result.put("expiresAt", expiresAt);
        return result;
    }

    public Map<String, Object> getDeskRenewalStatus(String sessionId) {
        PendingDeskRenewalPayment session = deskRenewalSessionsById.get(sessionId);
        if (session == null) {
            throw new ResourceNotFoundException("Phiên QR gia hạn tại quầy", "sessionId", sessionId);
        }
        if ("WAITING_PAYMENT".equals(session.getStatus()) && LocalDateTime.now().isAfter(session.getExpiresAt())) {
            session.setStatus("EXPIRED");
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", session.getSessionId());
        result.put("status", session.getStatus());
        result.put("amount", session.getExpectedAmount());
        result.put("transferContent", session.getTransferContent());
        result.put("paidAt", session.getPaidAt());
        result.put("completionResult", session.getCompletionResult());
        return result;
    }

    @Transactional
    public Map<String, Object> confirmDeskRenewalManually(String sessionId, User currentUser) {
        PendingDeskRenewalPayment session = deskRenewalSessionsById.get(sessionId);
        if (session == null) {
            throw new ResourceNotFoundException("Phiên QR gia hạn tại quầy", "sessionId", sessionId);
        }
        if ("EXPIRED".equals(session.getStatus())
                || ("WAITING_PAYMENT".equals(session.getStatus()) && LocalDateTime.now().isAfter(session.getExpiresAt()))) {
            session.setStatus("EXPIRED");
            throw new BadRequestException("Phiên mã QR gia hạn tại quầy đã hết hạn. Vui lòng tạo lại mã QR mới.");
        }
        borrowService.validateDeskRenewalItems(session.getStudentId(), session.getItems(), currentUser);
        return completeDeskRenewalSession(
                session,
                "QR-DESK-" + (currentUser != null ? currentUser.getUsername() : "STAFF"),
                true
        );
    }

    private Map<String, Object> completeDeskRenewalSession(
            PendingDeskRenewalPayment session,
            String referenceCode,
            boolean isManual
    ) {
        synchronized (session) {
            if ("PAID".equals(session.getStatus())) {
                Map<String, Object> existing = new LinkedHashMap<>();
                existing.put("success", true);
                existing.put("matched", true);
                existing.put("alreadyProcessed", true);
                existing.put("sessionId", session.getSessionId());
                existing.put("status", "PAID");
                existing.put("paidAt", session.getPaidAt());
                existing.put("amount", session.getExpectedAmount());
                existing.put("completionResult", session.getCompletionResult());
                return existing;
            }

            String baseNote = session.getNote() != null ? session.getNote().trim() : "";
            String paymentTag = (isManual ? "Xác nhận chuyển khoản gia hạn tại quầy " : "SePay VietQR gia hạn tại quầy ")
                    + bankName
                    + (referenceCode != null && !referenceCode.isBlank() ? " (Ref: " + referenceCode + ")" : "");
            String finalNote = baseNote.isEmpty() ? paymentTag : baseNote + " | " + paymentTag;

            Map<String, Object> completionResult = borrowService.confirmDeskRenewal(
                    session.getStudentId(),
                    session.getItems(),
                    "TRANSFER",
                    finalNote,
                    session.getStaffUser()
            );

            session.setStatus("PAID");
            session.setPaidAt(LocalDateTime.now());
            session.setTransactionRef(referenceCode);
            session.setCompletionResult(completionResult);

            Map<String, Object> wsEvent = new LinkedHashMap<>();
            wsEvent.put("event", "DESK_RENEWAL_PAID");
            wsEvent.put("sessionId", session.getSessionId());
            wsEvent.put("studentCode", session.getStudentCode());
            wsEvent.put("totalAmount", session.getExpectedAmount());
            messagingTemplate.convertAndSend("/topic/orders", wsEvent);

            Map<String, Object> response = new LinkedHashMap<>();
            response.put("success", true);
            response.put("matched", true);
            response.put("sessionId", session.getSessionId());
            response.put("status", "PAID");
            response.put("amount", session.getExpectedAmount());
            response.put("paidAt", session.getPaidAt());
            response.put("completionResult", completionResult);
            return response;
        }
    }

    @Data
    private static class PendingDeskRenewalPayment {
        private String sessionId;
        private Long studentId;
        private String studentCode;
        private List<BorrowService.DeskRenewalItem> items;
        private String note;
        private User staffUser;
        private BigDecimal expectedAmount;
        private String transferContent;
        private String normalizedMatchKey;
        private String status;
        private LocalDateTime expiresAt;
        private String transactionRef;
        private LocalDateTime paidAt;
        private Map<String, Object> completionResult;
    }

    @Data
    private static class PendingReturnPayment {
        private String sessionId;
        private Long ticketId;
        private String ticketCode;
        private String actionType = "RETURN";
        private List<ReturnItemInspection> items;
        private String librarianNote;
        private String stationCampus;
        private Boolean includeAccountFines;
        private List<Long> settledFineIds;
        private List<Long> settledBorrowDetailIds;
        private BigDecimal expectedAmount;
        private BigDecimal lateFee;
        private BigDecimal damageFee;
        private BigDecimal accountFineAmount;
        private String transferContent;
        private String normalizedMatchKey;
        private String status;
        private String transactionRef;
        private LocalDateTime paidAt;
        private LocalDateTime expiresAt;
        private Map<String, Object> completionResult;
    }

    @Data
    private static class PendingOverdueFinePayment {
        private String sessionId;
        private Long userId;
        private String username;
        private String studentName;
        private List<Long> borrowDetailIds;
        private List<Map<String, Object>> items;
        private BigDecimal expectedAmount;
        private String transferContent;
        private String normalizedMatchKey;
        private String status;
        private String transactionRef;
        private LocalDateTime paidAt;
        private LocalDateTime graceUntil;
        private LocalDateTime expiresAt;
        private List<String> fineCodes;
    }

    @Data
    private static class PendingOnlineRenewalPayment {
        private String sessionId;
        private Long userId;
        private String username;
        private List<Long> borrowDetailIds;
        private List<Map<String, Object>> items;
        private BigDecimal expectedAmount;
        private String transferContent;
        private String normalizedMatchKey;
        private String status;
        private LocalDateTime expiresAt;
        private String transactionRef;
        private LocalDateTime paidAt;
        private List<Map<String, Object>> renewedItems;
        private List<String> receiptCodes;
    }
}
