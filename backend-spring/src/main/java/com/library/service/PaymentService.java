package com.library.service;

import com.library.common.exception.BadRequestException;
import com.library.common.exception.ResourceNotFoundException;
import com.library.entity.Book;
import com.library.entity.BorrowDetail;
import com.library.entity.ReturnDetail;
import com.library.entity.ReturnTicket;
import com.library.enums.BookCondition;
import com.library.enums.CampusCode;
import com.library.enums.ReturnTicketStatus;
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
import java.time.temporal.ChronoUnit;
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
    private final SimpMessagingTemplate messagingTemplate;

    @Value("${app.payment.bank-id:TCB}")
    private String bankId;

    @Value("${app.payment.bank-name:Techcombank}")
    private String bankName;

    @Value("${app.payment.account-no:19077452603016}")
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

    @Transactional(readOnly = true)
    public Map<String, Object> createReturnTicketQr(
            Long ticketId,
            List<ReturnItemInspection> items,
            String librarianNote,
            String stationCampus
    ) {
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
                    copy.setBookCondition(item.getBookCondition());
                    copy.setDamageFee(item.getDamageFee());
                    copy.setNote(item.getNote());
                    savedInspections.add(copy);
                }
            }
        }

        LocalDate today = LocalDate.now();
        BigDecimal totalLateFee = BigDecimal.ZERO;
        BigDecimal totalDamageFee = BigDecimal.ZERO;

        for (ReturnDetail rd : ticket.getReturnDetails()) {
            BorrowDetail bd = rd.getBorrowDetail();
            Book book = bd.getBook();
            ReturnItemInspection inspection = inspectionMap.get(bd.getId());
            BookCondition borrowCondition = bd.getBorrowCondition();
            BookCondition condition = (inspection != null && inspection.getBookCondition() != null)
                    ? inspection.getBookCondition()
                    : borrowCondition;
            if (condition.getSeverityRank() < borrowCondition.getSeverityRank()) {
                throw new BadRequestException(String.format(
                        "Tình trạng sách '%s' lúc trả không thể tốt hơn tình trạng ban đầu lúc mượn",
                        book.getTitle()
                ));
            }
            BigDecimal damageFee = (inspection != null && inspection.getDamageFee() != null)
                    ? inspection.getDamageFee()
                    : BookCondition.calculateDefaultDamageFee(borrowCondition, condition);
            if (damageFee.compareTo(BigDecimal.ZERO) < 0) {
                throw new BadRequestException("Phụ thu hư hại không được âm");
            }

            int overdueDays = 0;
            if (bd.getDueDate() != null && today.isAfter(bd.getDueDate())) {
                overdueDays = (int) ChronoUnit.DAYS.between(bd.getDueDate(), today);
            }
            BigDecimal lateFee = ReturnService.LATE_FEE_PER_DAY.multiply(BigDecimal.valueOf(overdueDays));

            totalLateFee = totalLateFee.add(lateFee);
            totalDamageFee = totalDamageFee.add(damageFee);
        }

        BigDecimal totalFineAmount = totalLateFee.add(totalDamageFee);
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
        session.setExpectedAmount(totalFineAmount);
        session.setLateFee(totalLateFee);
        session.setDamageFee(totalDamageFee);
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
        result.put("status", session.getStatus());
        result.put("bankId", bankId);
        result.put("bankName", bankName);
        result.put("accountNo", accountNo);
        result.put("accountName", accountDisplayName);
        result.put("amount", totalFineAmount);
        result.put("lateFee", totalLateFee);
        result.put("damageFee", totalDamageFee);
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
            if (!expectedDigits.isEmpty() && !expectedDigits.equals(incomingDigits)) {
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

            Map<String, Object> completionResult = returnService.completeReturnTicket(
                    matchedSession.getTicketId(),
                    matchedSession.getItems(),
                    finalNote,
                    "TRANSFER",
                    matchedSession.getStationCampus()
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

    @Data
    private static class PendingReturnPayment {
        private String sessionId;
        private Long ticketId;
        private String ticketCode;
        private List<ReturnItemInspection> items;
        private String librarianNote;
        private String stationCampus;
        private BigDecimal expectedAmount;
        private BigDecimal lateFee;
        private BigDecimal damageFee;
        private String transferContent;
        private String normalizedMatchKey;
        private String status;
        private String transactionRef;
        private LocalDateTime paidAt;
        private LocalDateTime expiresAt;
        private Map<String, Object> completionResult;
    }
}
