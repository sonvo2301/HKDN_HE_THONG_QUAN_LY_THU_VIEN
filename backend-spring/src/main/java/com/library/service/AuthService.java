package com.library.service;

import com.library.common.exception.BadRequestException;
import com.library.common.exception.ResourceNotFoundException;
import com.library.config.JwtProvider;
import com.library.entity.User;
import com.library.enums.Role;
import com.library.enums.UserStatus;
import com.library.repository.UserRepository;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * Service xử lý nghiệp vụ Xác thực, Đăng ký tài khoản và Cấp phát JWT Token
 * Phân quyền 2 vai trò: STUDENT (Sinh viên) và LIBRARIAN (Thủ thư kiêm Quản trị viên)
 */
@Service
@RequiredArgsConstructor
public class AuthService {

    private static final String SAMPLE_PLACEHOLDER_HASH = "$2a$10$abcdefghijklmnopqrstuvwxyzABCDEFGH";
    private static final Pattern STUDENT_ID_12_DIGITS = Pattern.compile("^\\d{12}$");
    private static final Pattern UTH_STUDENT_EMAIL = Pattern.compile("^[A-Za-z0-9._%+-]+@ut\\.edu\\.vn$", Pattern.CASE_INSENSITIVE);
    private static final Pattern STRONG_PASSWORD = Pattern.compile("^(?=.*[A-Z])(?=.*[a-z])(?=.*\\d).{8,}$");
    private static final int VERIFICATION_EXPIRY_MINUTES = 30;

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtProvider jwtProvider;

    @Autowired(required = false)
    private EmailService emailService;

    @Value("${app.student-url:https://uth-library-student.vercel.app}")
    private String defaultStudentUrl = "https://uth-library-student.vercel.app";

    private final Map<String, PendingRegistration> pendingRegistrations = new ConcurrentHashMap<>();

    @Data
    private static class PendingRegistration {
        private String token;
        private String username;
        private String encodedPassword;
        private String fullName;
        private String email;
        private String phone;
        private String major;
        private String verifyBaseUrl;
        private LocalDateTime createdAt;
        private LocalDateTime expiresAt;
        private volatile boolean verified;
    }

    /**
     * Xác thực đăng nhập (hỗ trợ đăng nhập bằng username hoặc email) và cấp phát JWT Token
     */
    @Transactional
    public Map<String, Object> login(String usernameOrEmail, String rawPassword) {
        String identifier = usernameOrEmail.trim();

        User user = userRepository.findByUsername(identifier)
                .or(() -> userRepository.findByEmail(identifier.toLowerCase()))
                .orElseThrow(() -> new BadRequestException("Tên đăng nhập hoặc mật khẩu không chính xác"));

        if (user.getStatus() == UserStatus.LOCKED) {
            throw new BadRequestException("Tài khoản của bạn đã bị khóa. Vui lòng liên hệ Thủ thư để được hỗ trợ");
        }

        boolean isValidPassword = verifyPasswordAndUpgradeIfSeed(user, rawPassword);
        if (!isValidPassword) {
            throw new BadRequestException("Tên đăng nhập hoặc mật khẩu không chính xác");
        }

        return issueAuthResponse(user);
    }

    /**
     * Đăng ký tài khoản Sinh viên mới (tương thích chữ ký 5 tham số cũ)
     */
    @Transactional
    public Map<String, Object> register(
            String username,
            String rawPassword,
            String fullName,
            String email,
            String phone
    ) {
        return register(username, rawPassword, fullName, email, phone, null);
    }

    /**
     * Đăng ký tài khoản Sinh viên mới (Mặc định Role = STUDENT, Status = ACTIVE)
     * kèm chuyên ngành đào tạo (tùy chọn) và tự động cấp JWT Token
     */
    @Transactional
    public Map<String, Object> register(
            String username,
            String rawPassword,
            String fullName,
            String email,
            String phone,
            String major
    ) {
        String cleanUsername = username.trim();
        String cleanEmail = email.trim().toLowerCase();
        String normalizedMajor = normalizeMajor(major);

        if (userRepository.existsByUsername(cleanUsername)) {
            throw new BadRequestException("Tên đăng nhập (MSSV) '" + cleanUsername + "' đã tồn tại");
        }

        if (userRepository.existsByEmail(cleanEmail)) {
            throw new BadRequestException("Email '" + cleanEmail + "' đã được sử dụng");
        }

        User newUser = User.builder()
                .username(cleanUsername)
                .password(passwordEncoder.encode(rawPassword))
                .fullName(fullName.trim())
                .email(cleanEmail)
                .phone(phone != null ? phone.trim() : null)
                .major(normalizedMajor)
                .role(Role.STUDENT)
                .status(UserStatus.ACTIVE)
                .build();

        User savedUser = userRepository.save(newUser);
        return issueAuthResponse(savedUser);
    }

    /**
     * Khởi tạo đăng ký tài khoản Sinh viên kèm gửi email xác nhận về địa chỉ @ut.edu.vn.
     * Tài khoản chỉ được kích hoạt và lưu vào CSDL sau khi sinh viên bấm xác nhận trong email.
     */
    public Map<String, Object> initiateRegistration(
            String username,
            String rawPassword,
            String fullName,
            String email,
            String phone,
            String major,
            String verifyBaseUrl
    ) {
        cleanExpiredPendingRegistrations();

        String cleanUsername = username != null ? username.trim() : "";
        String cleanEmail = email != null ? email.trim().toLowerCase() : "";
        String cleanFullName = fullName != null ? fullName.trim() : "";
        String normalizedMajor = normalizeMajor(major);

        if (!STUDENT_ID_12_DIGITS.matcher(cleanUsername).matches()) {
            throw new BadRequestException("Mã số sinh viên phải gồm đúng 12 chữ số");
        }
        if (!UTH_STUDENT_EMAIL.matcher(cleanEmail).matches()) {
            throw new BadRequestException("Email sinh viên phải có đuôi @ut.edu.vn (VD: 225112000123@ut.edu.vn)");
        }
        if (cleanFullName.isEmpty()) {
            throw new BadRequestException("Họ và tên không được để trống");
        }
        if (rawPassword == null || !STRONG_PASSWORD.matcher(rawPassword).matches()) {
            throw new BadRequestException("Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường và số");
        }
        if (normalizedMajor == null) {
            throw new BadRequestException("Vui lòng chọn chuyên ngành đào tạo");
        }
        if (userRepository.existsByUsername(cleanUsername)) {
            throw new BadRequestException("Mã số sinh viên '" + cleanUsername + "' đã được đăng ký");
        }
        if (userRepository.existsByEmail(cleanEmail)) {
            throw new BadRequestException("Email '" + cleanEmail + "' đã được sử dụng");
        }

        // Xóa yêu cầu chờ xác nhận cũ (nếu có) của cùng MSSV hoặc Email
        pendingRegistrations.entrySet().removeIf(entry -> {
            PendingRegistration p = entry.getValue();
            return !p.isVerified()
                    && (cleanUsername.equalsIgnoreCase(p.getUsername()) || cleanEmail.equalsIgnoreCase(p.getEmail()));
        });

        String token = UUID.randomUUID().toString().replace("-", "");
        String baseOrigin = normalizeVerifyBaseUrl(verifyBaseUrl);
        String verifyUrl = baseOrigin + "/register?verifyToken=" + token;

        PendingRegistration pending = new PendingRegistration();
        pending.setToken(token);
        pending.setUsername(cleanUsername);
        pending.setEncodedPassword(passwordEncoder.encode(rawPassword));
        pending.setFullName(cleanFullName);
        pending.setEmail(cleanEmail);
        pending.setPhone(phone != null && !phone.trim().isEmpty() ? phone.trim() : null);
        pending.setMajor(normalizedMajor);
        pending.setVerifyBaseUrl(baseOrigin);
        pending.setCreatedAt(LocalDateTime.now());
        pending.setExpiresAt(LocalDateTime.now().plusMinutes(VERIFICATION_EXPIRY_MINUTES));
        pending.setVerified(false);

        if (emailService == null) {
            throw new BadRequestException("Dịch vụ gửi email chưa sẵn sàng trên máy chủ.");
        }
        try {
            emailService.sendRegistrationVerificationEmail(cleanEmail, cleanFullName, cleanUsername, verifyUrl);
        } catch (IllegalStateException ex) {
            throw new BadRequestException(ex.getMessage());
        }

        pendingRegistrations.put(token, pending);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("requiresEmailVerification", true);
        result.put("verificationToken", token);
        result.put("username", cleanUsername);
        result.put("fullName", cleanFullName);
        result.put("email", cleanEmail);
        result.put("expiresInMinutes", VERIFICATION_EXPIRY_MINUTES);
        result.put("message", "Đã gửi email xác nhận tới " + cleanEmail + ". Vui lòng mở hộp thư và nhấn xác nhận để hoàn tất đăng ký.");
        return result;
    }

    /**
     * Xác nhận đăng ký khi sinh viên bấm vào liên kết trong email -> Tạo tài khoản thật trong CSDL.
     */
    @Transactional
    public Map<String, Object> verifyRegistrationEmail(String token) {
        cleanExpiredPendingRegistrations();
        String cleanToken = token != null ? token.trim() : "";
        PendingRegistration pending = pendingRegistrations.get(cleanToken);
        if (pending == null) {
            throw new BadRequestException("Liên kết xác nhận không hợp lệ hoặc đã hết hạn. Vui lòng đăng ký lại.");
        }

        if (pending.isVerified()) {
            Map<String, Object> alreadyDone = new LinkedHashMap<>();
            alreadyDone.put("verified", true);
            alreadyDone.put("username", pending.getUsername());
            alreadyDone.put("fullName", pending.getFullName());
            alreadyDone.put("email", pending.getEmail());
            alreadyDone.put("message", "Tài khoản đã được xác nhận thành công! Bạn có thể đăng nhập ngay.");
            return alreadyDone;
        }

        if (pending.getExpiresAt().isBefore(LocalDateTime.now())) {
            pendingRegistrations.remove(cleanToken);
            throw new BadRequestException("Liên kết xác nhận đã hết hạn (quá 30 phút). Vui lòng đăng ký lại.");
        }

        if (userRepository.existsByUsername(pending.getUsername())) {
            pending.setVerified(true);
            throw new BadRequestException("Mã số sinh viên '" + pending.getUsername() + "' đã được đăng ký trước đó.");
        }
        if (userRepository.existsByEmail(pending.getEmail())) {
            pending.setVerified(true);
            throw new BadRequestException("Email '" + pending.getEmail() + "' đã được sử dụng trước đó.");
        }

        User newUser = User.builder()
                .username(pending.getUsername())
                .password(pending.getEncodedPassword())
                .fullName(pending.getFullName())
                .email(pending.getEmail())
                .phone(pending.getPhone())
                .major(pending.getMajor())
                .role(Role.STUDENT)
                .status(UserStatus.ACTIVE)
                .build();
        userRepository.save(newUser);

        pending.setVerified(true);
        pending.setExpiresAt(LocalDateTime.now().plusMinutes(15));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("verified", true);
        result.put("username", newUser.getUsername());
        result.put("fullName", newUser.getFullName());
        result.put("email", newUser.getEmail());
        result.put("message", "Đăng ký tài khoản thành công! Email đã được xác nhận.");
        return result;
    }

    /**
     * Kiểm tra trạng thái xác nhận email (để trang đăng ký đang mở tự cập nhật ngay khi người dùng bấm xác nhận).
     */
    public Map<String, Object> getRegistrationStatus(String token) {
        cleanExpiredPendingRegistrations();
        String cleanToken = token != null ? token.trim() : "";
        PendingRegistration pending = pendingRegistrations.get(cleanToken);
        Map<String, Object> result = new LinkedHashMap<>();
        if (pending == null) {
            result.put("status", "EXPIRED");
            return result;
        }
        if (pending.isVerified()) {
            result.put("status", "VERIFIED");
            result.put("username", pending.getUsername());
            result.put("fullName", pending.getFullName());
            result.put("email", pending.getEmail());
            return result;
        }
        if (pending.getExpiresAt().isBefore(LocalDateTime.now())) {
            pendingRegistrations.remove(cleanToken);
            result.put("status", "EXPIRED");
            return result;
        }
        result.put("status", "PENDING");
        result.put("username", pending.getUsername());
        result.put("fullName", pending.getFullName());
        result.put("email", pending.getEmail());
        return result;
    }

    /**
     * Gửi lại email xác nhận cho yêu cầu đăng ký đang chờ.
     */
    public Map<String, Object> resendRegistrationEmail(String token) {
        cleanExpiredPendingRegistrations();
        String cleanToken = token != null ? token.trim() : "";
        PendingRegistration pending = pendingRegistrations.get(cleanToken);
        if (pending == null) {
            throw new BadRequestException("Phiên đăng ký không tồn tại hoặc đã hết hạn. Vui lòng điền lại biểu mẫu đăng ký.");
        }
        if (pending.isVerified()) {
            Map<String, Object> done = new LinkedHashMap<>();
            done.put("status", "VERIFIED");
            done.put("message", "Tài khoản đã được xác nhận thành công!");
            return done;
        }
        pending.setExpiresAt(LocalDateTime.now().plusMinutes(VERIFICATION_EXPIRY_MINUTES));
        String verifyUrl = pending.getVerifyBaseUrl() + "/register?verifyToken=" + pending.getToken();
        if (emailService == null) {
            throw new BadRequestException("Dịch vụ gửi email chưa sẵn sàng trên máy chủ.");
        }
        try {
            emailService.sendRegistrationVerificationEmail(
                    pending.getEmail(), pending.getFullName(), pending.getUsername(), verifyUrl);
        } catch (IllegalStateException ex) {
            throw new BadRequestException(ex.getMessage());
        }
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("status", "PENDING");
        res.put("email", pending.getEmail());
        res.put("message", "Đã gửi lại email xác nhận tới " + pending.getEmail());
        return res;
    }

    private String normalizeVerifyBaseUrl(String raw) {
        if (raw != null && !raw.isBlank()) {
            String trimmed = raw.trim().replaceAll("/+$", "");
            if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
                return trimmed;
            }
        }
        return (defaultStudentUrl != null ? defaultStudentUrl.trim().replaceAll("/+$", "") : "https://uth-library-student.vercel.app");
    }

    private void cleanExpiredPendingRegistrations() {
        LocalDateTime now = LocalDateTime.now();
        pendingRegistrations.entrySet().removeIf(entry -> entry.getValue().getExpiresAt().isBefore(now));
    }

    /**
     * Cập nhật thông tin hồ sơ cá nhân của người dùng hiện tại (không cho tự đổi username/MSSV, email, role, status)
     */
    @Transactional
    public Map<String, Object> updateProfile(User currentUser, String fullName, String phone, String major) {
        if (currentUser == null || currentUser.getId() == null) {
            throw new ResourceNotFoundException("Không tìm thấy phiên đăng nhập hiện tại");
        }
        User user = userRepository.findById(currentUser.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài khoản người dùng"));

        String cleanName = fullName != null ? fullName.trim() : "";
        if (cleanName.isEmpty()) {
            throw new BadRequestException("Họ và tên không được để trống");
        }
        if (cleanName.length() > 100) {
            throw new BadRequestException("Họ và tên không được vượt quá 100 ký tự");
        }
        String cleanPhone = phone != null ? phone.trim() : "";
        if (cleanPhone.length() > 20) {
            throw new BadRequestException("Số điện thoại không được vượt quá 20 ký tự");
        }

        user.setFullName(cleanName);
        user.setPhone(cleanPhone.isEmpty() ? null : cleanPhone);
        if (major != null) {
            String normalizedMajor = normalizeMajor(major);
            if (normalizedMajor != null && normalizedMajor.length() > 100) {
                throw new BadRequestException("Tên chuyên ngành không được vượt quá 100 ký tự");
            }
            user.setMajor(normalizedMajor);
        }

        User saved = userRepository.save(user);
        return buildUserSummary(saved);
    }

    /**
     * Đổi mật khẩu tài khoản hiện tại (bắt buộc xác thực mật khẩu cũ)
     */
    @Transactional
    public void changePassword(User currentUser, String currentPassword, String newPassword) {
        if (currentUser == null || currentUser.getId() == null) {
            throw new ResourceNotFoundException("Không tìm thấy phiên đăng nhập hiện tại");
        }
        User user = userRepository.findById(currentUser.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài khoản người dùng"));

        if (!verifyPasswordAndUpgradeIfSeed(user, currentPassword)) {
            throw new BadRequestException("Mật khẩu hiện tại không chính xác");
        }
        if (newPassword == null || !STRONG_PASSWORD.matcher(newPassword).matches()) {
            throw new BadRequestException("Mật khẩu mới phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường và số");
        }
        if (passwordEncoder.matches(newPassword, user.getPassword())) {
            throw new BadRequestException("Mật khẩu mới không được trùng với mật khẩu hiện tại");
        }

        user.setPassword(passwordEncoder.encode(newPassword));
        userRepository.save(user);
    }

    /**
     * Cập nhật chuyên ngành đào tạo của người dùng hiện tại
     */
    @Transactional
    public Map<String, Object> updateMajor(User currentUser, String major) {
        if (currentUser == null || currentUser.getId() == null) {
            throw new ResourceNotFoundException("Không tìm thấy phiên đăng nhập hiện tại");
        }
        User user = userRepository.findById(currentUser.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài khoản người dùng"));

        String normalizedMajor = normalizeMajor(major);
        if (normalizedMajor != null && normalizedMajor.length() > 100) {
            throw new BadRequestException("Tên chuyên ngành không được vượt quá 100 ký tự");
        }
        user.setMajor(normalizedMajor);
        User saved = userRepository.save(user);
        return buildUserSummary(saved);
    }

    private String normalizeMajor(String major) {
        if (major == null) {
            return null;
        }
        String trimmed = major.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    /**
     * Cấp phát JWT Token và đóng gói thông tin phản hồi chuẩn cho Client
     */
    public Map<String, Object> issueAuthResponse(User user) {
        String token = jwtProvider.generateToken(user);

        Map<String, Object> responseData = new LinkedHashMap<>();
        responseData.put("token", token);
        responseData.put("tokenType", "Bearer");
        responseData.put("user", buildUserSummary(user));
        return responseData;
    }

    /**
     * Trích xuất thông tin hồ sơ người dùng hiện tại (ẩn trường password)
     */
    public Map<String, Object> buildUserSummary(User user) {
        if (user == null) {
            throw new ResourceNotFoundException("Không tìm thấy phiên đăng nhập hiện tại");
        }
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", user.getId());
        map.put("username", user.getUsername());
        map.put("fullName", user.getFullName());
        map.put("email", user.getEmail());
        map.put("phone", user.getPhone());
        map.put("major", user.getMajor());
        String effectiveCampus = user.getCampus();
        if (user.getRole() == Role.LIBRARIAN && (effectiveCampus == null || effectiveCampus.isBlank())) {
            effectiveCampus = "CS1";
        }
        map.put("campus", effectiveCampus);
        map.put("role", user.getRole().name());
        map.put("status", user.getStatus().name());
        return map;
    }

    /**
     * Kiểm tra mật khẩu bằng BCrypt.
     * Nếu tài khoản trong CSDL đang dùng chuỗi hash mẫu của schema.sql và người dùng nhập '123456',
     * tự động nâng cấp sang chuỗi băm BCrypt thật trong CSDL.
     */
    private boolean verifyPasswordAndUpgradeIfSeed(User user, String rawPassword) {
        String storedPassword = user.getPassword();
        if (storedPassword == null) {
            return false;
        }

        if (passwordEncoder.matches(rawPassword, storedPassword)) {
            return true;
        }

        // Hỗ trợ tài khoản seed mẫu trong schema.sql (mật khẩu mặc định: 123456)
        if (SAMPLE_PLACEHOLDER_HASH.equals(storedPassword) && "123456".equals(rawPassword)) {
            user.setPassword(passwordEncoder.encode(rawPassword));
            userRepository.save(user);
            return true;
        }

        // Hỗ trợ trường hợp mật khẩu lưu dạng plain text khi test thủ công trong SSMS
        if (!storedPassword.startsWith("$2a$") && storedPassword.equals(rawPassword)) {
            user.setPassword(passwordEncoder.encode(rawPassword));
            userRepository.save(user);
            return true;
        }

        return false;
    }
}
