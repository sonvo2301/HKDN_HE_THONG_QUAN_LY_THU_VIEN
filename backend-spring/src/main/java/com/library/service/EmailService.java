package com.library.service;

import com.library.util.EmailTemplateHelper;
import jakarta.annotation.PostConstruct;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.mail.MailException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.Base64;
import java.util.Collections;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/*
 * Dịch vụ gửi email thông báo và nhắc nhở mượn trả sách cho hệ thống thư viện.
 * Cung cấp chức năng gửi mail thông báo đơn sẵn sàng lấy tại quầy và mail nhắc trả sách.
 */
@Service
public class EmailService {

    private static final Logger log = LoggerFactory.getLogger(EmailService.class);
    private static final String DEFAULT_FROM_EMAIL = "thuvienuth@gmail.com";
    private static final String QR_CID = "qrCodeImage";
    private static final Pattern INLINE_PNG_DATA_URI = Pattern
            .compile("src=\"data:image/png;base64,([A-Za-z0-9+/=\\r\\n]+)\"");

    private final JavaMailSender mailSender;
    private final EmailTemplateHelper emailTemplateHelper;

    @Value("${spring.mail.username:}")
    private String fromEmail = "";

    @Value("${spring.mail.password:}")
    private String mailPassword = "";

    public EmailService(JavaMailSender mailSender, EmailTemplateHelper emailTemplateHelper) {
        this.mailSender = mailSender;
        this.emailTemplateHelper = emailTemplateHelper;
    }

    @PostConstruct
    public void normalizeMailCredentials() {
        this.fromEmail = this.fromEmail != null ? this.fromEmail.trim() : "";
        this.mailPassword = this.mailPassword != null ? this.mailPassword.replaceAll("\\s+", "") : "";
        if (this.mailSender instanceof JavaMailSenderImpl impl) {
            if (impl.getUsername() != null) {
                impl.setUsername(impl.getUsername().trim());
            }
            if (impl.getPassword() != null) {
                impl.setPassword(impl.getPassword().replaceAll("\\s+", ""));
            }
        }
        if (isMailConfigured()) {
            log.info("SMTP đã cấu hình với tài khoản: {}", this.fromEmail);
        } else {
            log.warn("SMTP chưa cấu hình MAIL_USERNAME / MAIL_PASSWORD trong môi trường.");
        }
    }

    public boolean isMailConfigured() {
        return fromEmail != null && !fromEmail.isBlank()
                && mailPassword != null && !mailPassword.isBlank();
    }

    public boolean isSmtpConfigured() {
        return isMailConfigured();
    }

    /*
     * Gửi email HTML đồng bộ (hỗ trợ đính kèm ảnh QR inline CID cho Gmail/Outlook).
     */
    public void sendHtmlEmailSync(String to, String subject, String htmlContent) {
        if (!isMailConfigured()) {
            throw new IllegalStateException(
                    "Máy chủ chưa cấu hình Gmail SMTP (MAIL_USERNAME / MAIL_PASSWORD trong file .env).");
        }
        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(
                    message, MimeMessageHelper.MULTIPART_MODE_MIXED_RELATED, "UTF-8");

            String effectiveFrom = (fromEmail != null && !fromEmail.isBlank())
                    ? fromEmail.trim()
                    : DEFAULT_FROM_EMAIL;
            helper.setFrom(effectiveFrom);
            helper.setTo(to.trim());
            helper.setSubject(subject);

            // Chuyen data:image/png;base64 thanh dinh kem inline CID de Gmail/Outlook hien
            // thi anh QR
            String processedHtml = htmlContent;
            byte[] inlineQrBytes = null;
            if (htmlContent != null) {
                Matcher matcher = INLINE_PNG_DATA_URI.matcher(htmlContent);
                if (matcher.find()) {
                    try {
                        String rawBase64 = matcher.group(1).replaceAll("\\s+", "");
                        byte[] decoded = Base64.getDecoder().decode(rawBase64);
                        if (decoded.length > 0) {
                            inlineQrBytes = decoded;
                            processedHtml = matcher.replaceFirst("src=\"cid:" + QR_CID + "\"");
                        }
                    } catch (IllegalArgumentException ignored) {
                        // Giu nguyen HTML goc neu chuoi base64 gia lap khong giai ma duoc
                    }
                }
            }

            helper.setText(processedHtml, true);
            if (inlineQrBytes != null) {
                helper.addInline(QR_CID, new ByteArrayResource(inlineQrBytes), "image/png");
            }

            mailSender.send(message);
            log.info("Đã gửi email thành công tới: {}", to);
        } catch (MessagingException | MailException e) {
            log.error("Lỗi khi gửi email tới {}: {}", to, e.getMessage());
            throw new IllegalStateException("Không thể gửi email tới " + to + ": " + e.getMessage(), e);
        }
    }

    /*
     * Gửi email xác nhận đăng ký tài khoản sinh viên Thư viện UTH.
     */
    public void sendRegistrationVerificationEmail(
            String toEmail,
            String studentName,
            String studentId,
            String verifyUrl) {
        String subject = "Xác nhận đăng ký tài khoản Thư viện UTH";
        String safeName = escapeHtml(studentName != null ? studentName : "Sinh viên");
        String safeId = escapeHtml(studentId != null ? studentId : "");
        String safeUrl = escapeHtml(verifyUrl);

        String html = """
                <div style="font-family: Arial, Helvetica, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
                  <div style="background: #00666B; padding: 24px 28px; color: #ffffff;">
                    <h2 style="margin: 0; font-size: 20px;">Thư viện Đại học GTVT TP.HCM (UTH)</h2>
                    <p style="margin: 6px 0 0; font-size: 13px; color: #ccfbf1;">Xác nhận đăng ký tài khoản sinh viên</p>
                  </div>
                  <div style="padding: 28px; color: #1e293b; font-size: 14px; line-height: 1.65;">
                    <p style="margin-top: 0;">Xin chào <strong>%s</strong> (MSSV: <strong>%s</strong>),</p>
                    <p>Cảm ơn bạn đã đăng ký tài khoản tại <strong>Hệ thống Thư viện Trực tuyến UTH</strong>. Vui lòng nhấn vào nút bên dưới để xác nhận địa chỉ email và hoàn tất đăng ký:</p>
                    <div style="text-align: center; margin: 28px 0;">
                      <a href="%s" style="display: inline-block; background: #00666B; color: #ffffff; text-decoration: none; font-weight: bold; padding: 13px 28px; border-radius: 10px; font-size: 15px;">
                        Xác nhận đăng ký tài khoản
                      </a>
                    </div>
                    <p style="font-size: 12.5px; color: #64748b;">Liên kết xác nhận có hiệu lực trong vòng <strong>30 phút</strong>. Nếu nút trên không hoạt động, bạn có thể sao chép đường dẫn sau vào trình duyệt:</p>
                    <p style="font-size: 12px; word-break: break-all; color: #0f766e; background: #f0fdfa; padding: 10px 12px; border-radius: 8px; border: 1px solid #99f6e4;">%s</p>
                    <p style="font-size: 12px; color: #94a3b8; margin-bottom: 0;">Nếu bạn không thực hiện đăng ký này, vui lòng bỏ qua email.</p>
                  </div>
                  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 14px 28px; text-align: center; font-size: 12px; color: #64748b;">
                    Email hỗ trợ: <a href="mailto:thuvienuth@gmail.com" style="color: #00666B; text-decoration: none; font-weight: 600;">thuvienuth@gmail.com</a> | Hotline: (028) 3899 2862
                  </div>
                </div>
                """
                .formatted(safeName, safeId, safeUrl, safeUrl);

        sendHtmlEmailSync(toEmail, subject, html);
    }

    private String escapeHtml(String input) {
        if (input == null)
            return "";
        return input.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;");
    }

    /*
     * Gửi email HTML bất đồng bộ đến địa chỉ người nhận.
     */
    @Async
    public void sendHtmlEmail(String to, String subject, String htmlContent) {
        if (to == null || to.isBlank()) {
            log.warn("Bỏ qua gửi email vì địa chỉ người nhận bị trống (subject={})", subject);
            return;
        }
        if (!isMailConfigured()) {
            log.warn("Bỏ qua gửi email tới {} vì chưa cấu hình MAIL_USERNAME / MAIL_PASSWORD", to);
            return;
        }
        try {
            sendHtmlEmailSync(to, subject, htmlContent);
        } catch (RuntimeException e) {
            log.error("Lỗi khi gửi email tới {}: {}", to, e.getMessage());
        }
    }

    /*
     * Gửi email thử nghiệm theo loại mẫu (ORDER_READY, DUE_REMINDER, OVERDUE,
     * RETURN_CONFIRMATION).
     */
    public void sendTestEmailSync(String toEmail, String type, String qrDataUri) {
        String normalizedType = (type != null && !type.isBlank()) ? type.trim().toUpperCase() : "ORDER_READY";
        List<EmailTemplateHelper.BookItem> sampleBooks = List.of(
                new EmailTemplateHelper.BookItem("Giáo Trình Cấu Trúc Dữ Liệu & Giải Thuật", "IT-001", 1));
        String today = LocalDate.now().toString();
        switch (normalizedType) {
            case "DUE_REMINDER" -> {
                String subject = "[TEST] Nhắc nhở: Sắp đến hạn trả sách đơn #1001 - Thư viện UTH";
                String html = emailTemplateHelper.buildDueReminderHtml(
                        "Sinh viên UTH (Test)", "sv2026", 1001L, LocalDate.now().plusDays(1).toString(), 1,
                        sampleBooks);
                sendHtmlEmailSync(toEmail, subject, html);
            }
            case "OVERDUE" -> {
                String subject = "[TEST] CẢNH BÁO QUÁ HẠN: Vui lòng hoàn trả sách đơn #1001 - Thư viện UTH";
                String html = emailTemplateHelper.buildOverdueReminderHtml(
                        "Sinh viên UTH (Test)", "sv2026", 1001L, LocalDate.now().minusDays(2).toString(), 2, 10000L,
                        sampleBooks);
                sendHtmlEmailSync(toEmail, subject, html);
            }
            case "RETURN_CONFIRMATION" -> {
                String subject = "[TEST] Xác nhận trả sách thành công #1001 - Thư viện UTH";
                String html = emailTemplateHelper.buildReturnNoticeHtml(
                        "Sinh viên UTH (Test)", "sv2026", 1001L, today, sampleBooks, 0L, "");
                sendHtmlEmailSync(toEmail, subject, html);
            }
            default -> {
                String subject = "[TEST] Đơn mượn sách #1001 đã sẵn sàng nhận tại quầy - Thư viện UTH";
                String html = emailTemplateHelper.buildOrderReadyNoticeHtml(
                        "Sinh viên UTH (Test)", "sv2026", 1001L, today + " (giữ sách tối đa 48 giờ)", sampleBooks,
                        qrDataUri);
                sendHtmlEmailSync(toEmail, subject, html);
            }
        }
    }

    /*
     * Gửi mail thông báo đơn mượn sách đã được thủ thư soạn sẵn sàng để sinh viên
     * đến nhận.
     */
    @Async
    public void sendOrderReadyNotice(
            String toEmail,
            String studentName,
            String studentId,
            Long orderId,
            String pickupDeadline,
            List<EmailTemplateHelper.BookItem> books,
            String qrDataUri) {
        try {
            String subject = "Đơn mượn sách #" + orderId + " đã sẵn sàng nhận tại quầy - Thư viện UTH";
            String html = emailTemplateHelper.buildOrderReadyNoticeHtml(
                    studentName, studentId, orderId, pickupDeadline, books, qrDataUri);

            sendHtmlEmail(toEmail, subject, html);
        } catch (Exception e) {
            log.error("Lỗi khi tạo/gửi email sẵn sàng nhận sách cho đơn #{} tới {}: {}", orderId, toEmail, e.getMessage(), e);
        }
    }

    /*
     * Gửi mail thông báo đơn sẵn sàng nhận sách với danh sách tên sách đơn giản.
     */
    public void sendOrderReadyNoticeSimple(
            String toEmail,
            String studentName,
            String studentId,
            Long orderId,
            String pickupDeadline,
            List<String> bookTitles,
            String qrDataUri) {

        List<EmailTemplateHelper.BookItem> books = convertToBookItems(bookTitles);
        sendOrderReadyNotice(toEmail, studentName, studentId, orderId, pickupDeadline, books, qrDataUri);
    }

    /*
     * Gửi mail nhắc nhở khi đơn mượn sách sắp đến hạn trả.
     */
    @Async
    public void sendDueReminder(
            String toEmail,
            String studentName,
            String studentId,
            Long orderId,
            String dueDate,
            int daysRemaining,
            List<EmailTemplateHelper.BookItem> books) {
        try {
            String subject = "Nhắc nhở: Sắp đến hạn trả sách đơn #" + orderId + " - Thư viện UTH";
            String html = emailTemplateHelper.buildDueReminderHtml(
                    studentName, studentId, orderId, dueDate, daysRemaining, books);

            sendHtmlEmail(toEmail, subject, html);
        } catch (Exception e) {
            log.error("Lỗi khi tạo/gửi email nhắc hạn cho đơn #{} tới {}: {}", orderId, toEmail, e.getMessage(), e);
        }
    }

    /*
     * Gửi mail nhắc nhở hạn trả với danh sách tên sách đơn giản.
     */
    public void sendDueReminderSimple(
            String toEmail,
            String studentName,
            String studentId,
            Long orderId,
            String dueDate,
            int daysRemaining,
            List<String> bookTitles) {

        List<EmailTemplateHelper.BookItem> books = convertToBookItems(bookTitles);
        sendDueReminder(toEmail, studentName, studentId, orderId, dueDate, daysRemaining, books);
    }

    /*
     * Gửi mail cảnh báo sách đã quá hạn trả và thông báo tiền phạt phát sinh.
     */
    @Async
    public void sendOverdueReminder(
            String toEmail,
            String studentName,
            String studentId,
            Long orderId,
            String dueDate,
            int overdueDays,
            long estimatedFine,
            List<EmailTemplateHelper.BookItem> books) {
        try {
            String subject = "CẢNH BÁO QUÁ HẠN: Vui lòng hoàn trả sách đơn #" + orderId + " - Thư viện UTH";
            String html = emailTemplateHelper.buildOverdueReminderHtml(
                    studentName, studentId, orderId, dueDate, overdueDays, estimatedFine, books);

            sendHtmlEmail(toEmail, subject, html);
        } catch (Exception e) {
            log.error("Lỗi khi tạo/gửi email cảnh báo quá hạn cho đơn #{} tới {}: {}", orderId, toEmail, e.getMessage(), e);
        }
    }

    /*
     * Gửi thông báo mượn sách (tương thích phương thức cũ).
     */
    public void sendBorrowNotice(
            String toEmail,
            String studentName,
            String studentId,
            Long orderId,
            String dueDate,
            List<EmailTemplateHelper.BookItem> books,
            String qrDataUri) {

        sendOrderReadyNotice(toEmail, studentName, studentId, orderId, dueDate, books, qrDataUri);
    }

    /*
     * Gửi email xác nhận sinh viên đã hoàn tất thủ tục trả sách tại quầy.
     */
    @Async
    public void sendReturnConfirmation(
            String toEmail,
            String studentName,
            String studentId,
            Long orderId,
            String returnDate,
            List<EmailTemplateHelper.BookItem> books,
            long fineAmount,
            String fineReason) {
        try {
            String subject = "Xác nhận trả sách thành công #" + orderId + " - Thư viện UTH";
            String html = emailTemplateHelper.buildReturnNoticeHtml(
                    studentName, studentId, orderId, returnDate, books, fineAmount, fineReason);

            sendHtmlEmail(toEmail, subject, html);
        } catch (Exception e) {
            log.error("Lỗi khi tạo/gửi email xác nhận trả sách cho đơn #{} tới {}: {}", orderId, toEmail, e.getMessage(), e);
        }
    }

    /*
     * Chuyển đổi danh sách tiêu đề sách thành danh sách đối tượng BookItem.
     */
    private List<EmailTemplateHelper.BookItem> convertToBookItems(List<String> bookTitles) {
        if (bookTitles == null || bookTitles.isEmpty()) {
            return Collections.emptyList();
        }
        return bookTitles.stream()
                .map(EmailTemplateHelper.BookItem::new)
                .toList();
    }
}
