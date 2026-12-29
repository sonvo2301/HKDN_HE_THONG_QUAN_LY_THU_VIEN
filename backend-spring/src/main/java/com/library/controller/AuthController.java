package com.library.controller;

import com.library.common.response.ApiResponse;
import com.library.entity.User;
import com.library.service.AuthService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * Controller xử lý Xác thực & Định danh người dùng (JWT Authentication)
 * Hỗ trợ 2 vai trò: STUDENT (Sinh viên) và LIBRARIAN (Thủ thư kiêm Quản trị viên)
 */
@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private final AuthService authService;

    /**
     * Đăng nhập hệ thống và nhận chuỗi JWT Bearer Token
     */
    @PostMapping("/login")
    public ResponseEntity<ApiResponse<Map<String, Object>>> login(@Valid @RequestBody LoginRequest request) {
        Map<String, Object> responseData = authService.login(request.getUsername(), request.getPassword());
        return ResponseEntity.ok(ApiResponse.success("Đăng nhập thành công", responseData));
    }

    /**
     * Đăng ký tài khoản Sinh viên mới kèm gửi email xác nhận về địa chỉ @ut.edu.vn
     */
    @PostMapping("/register")
    public ResponseEntity<ApiResponse<Map<String, Object>>> register(@Valid @RequestBody RegisterRequest request) {
        Map<String, Object> responseData = authService.initiateRegistration(
                request.getUsername(),
                request.getPassword(),
                request.getFullName(),
                request.getEmail(),
                request.getPhone(),
                request.getMajor(),
                request.getVerifyBaseUrl()
        );
        return ResponseEntity.status(HttpStatus.ACCEPTED)
                .body(ApiResponse.success(
                        (String) responseData.getOrDefault("message", "Vui lòng kiểm tra email để xác nhận đăng ký"),
                        responseData));
    }

    /**
     * Xác nhận đăng ký từ liên kết trong email sinh viên
     */
    @GetMapping("/verify-email")
    public ResponseEntity<ApiResponse<Map<String, Object>>> verifyEmail(@RequestParam String token) {
        Map<String, Object> result = authService.verifyRegistrationEmail(token);
        return ResponseEntity.ok(ApiResponse.success(
                (String) result.getOrDefault("message", "Xác nhận email thành công"),
                result));
    }

    /**
     * Kiểm tra trạng thái xác nhận email để trang đăng ký tự động báo thành công ngay khi sinh viên bấm xác nhận
     */
    @GetMapping("/register/status")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getRegistrationStatus(@RequestParam String token) {
        Map<String, Object> status = authService.getRegistrationStatus(token);
        return ResponseEntity.ok(ApiResponse.success("Trạng thái xác nhận đăng ký", status));
    }

    /**
     * Gửi lại email xác nhận đăng ký
     */
    @PostMapping("/register/resend")
    public ResponseEntity<ApiResponse<Map<String, Object>>> resendRegistrationEmail(
            @RequestBody Map<String, String> body
    ) {
        String token = body != null ? body.get("token") : null;
        Map<String, Object> result = authService.resendRegistrationEmail(token);
        return ResponseEntity.ok(ApiResponse.success(
                (String) result.getOrDefault("message", "Đã gửi lại email xác nhận"),
                result));
    }

    /**
     * Lấy thông tin cá nhân của người dùng hiện đang đăng nhập từ JWT Token
     */
    @GetMapping("/me")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getCurrentUser(@AuthenticationPrincipal User currentUser) {
        Map<String, Object> userSummary = authService.buildUserSummary(currentUser);
        return ResponseEntity.ok(ApiResponse.success("Thông tin tài khoản hiện tại", userSummary));
    }

    /**
     * Cập nhật thông tin hồ sơ cá nhân của người dùng đang đăng nhập
     */
    @PatchMapping("/me")
    public ResponseEntity<ApiResponse<Map<String, Object>>> updateCurrentUserProfile(
            @AuthenticationPrincipal User currentUser,
            @Valid @RequestBody UpdateProfileRequest request
    ) {
        Map<String, Object> userSummary = authService.updateProfile(
                currentUser,
                request.getFullName(),
                request.getPhone(),
                request.getMajor()
        );
        return ResponseEntity.ok(ApiResponse.success("Cập nhật thông tin tài khoản thành công", userSummary));
    }

    /**
     * Đổi mật khẩu của người dùng đang đăng nhập
     */
    @PostMapping("/change-password")
    public ResponseEntity<ApiResponse<Void>> changePassword(
            @AuthenticationPrincipal User currentUser,
            @Valid @RequestBody ChangePasswordRequest request
    ) {
        authService.changePassword(currentUser, request.getCurrentPassword(), request.getNewPassword());
        return ResponseEntity.ok(ApiResponse.success("Đổi mật khẩu thành công", null));
    }

    /**
     * Cập nhật chuyên ngành đào tạo của sinh viên đang đăng nhập
     */
    @PatchMapping("/me/major")
    public ResponseEntity<ApiResponse<Map<String, Object>>> updateCurrentUserMajor(
            @AuthenticationPrincipal User currentUser,
            @Valid @RequestBody UpdateMajorRequest request
    ) {
        Map<String, Object> userSummary = authService.updateMajor(currentUser, request.getMajor());
        return ResponseEntity.ok(ApiResponse.success("Cập nhật chuyên ngành thành công", userSummary));
    }

    // ==================== DTO Request Classes ====================

    @Data
    public static class LoginRequest {
        @NotBlank(message = "Tên đăng nhập không được để trống")
        private String username;

        @NotBlank(message = "Mật khẩu không được để trống")
        private String password;
    }

    @Data
    public static class UpdateProfileRequest {
        @NotBlank(message = "Họ và tên không được để trống")
        @Size(max = 100, message = "Họ và tên tối đa 100 ký tự")
        private String fullName;

        @Size(max = 20, message = "Số điện thoại tối đa 20 ký tự")
        private String phone;

        @Size(max = 100, message = "Chuyên ngành tối đa 100 ký tự")
        private String major;
    }

    @Data
    public static class ChangePasswordRequest {
        @NotBlank(message = "Vui lòng nhập mật khẩu hiện tại")
        private String currentPassword;

        @NotBlank(message = "Vui lòng nhập mật khẩu mới")
        @Size(min = 8, max = 100, message = "Mật khẩu mới phải từ 8 ký tự trở lên")
        private String newPassword;
    }

    @Data
    public static class UpdateMajorRequest {
        @NotBlank(message = "Chuyên ngành đào tạo không được để trống")
        @Size(max = 100, message = "Chuyên ngành tối đa 100 ký tự")
        private String major;
    }

    @Data
    public static class RegisterRequest {
        @NotBlank(message = "Mã số sinh viên không được để trống")
        @Pattern(regexp = "^\\d{12}$", message = "Mã số sinh viên phải gồm đúng 12 chữ số")
        private String username;

        @NotBlank(message = "Mật khẩu không được để trống")
        @Size(min = 8, max = 100, message = "Mật khẩu phải từ 8 ký tự trở lên")
        private String password;

        @NotBlank(message = "Họ và tên không được để trống")
        private String fullName;

        @NotBlank(message = "Email không được để trống")
        @Email(message = "Email không đúng định dạng")
        @Pattern(regexp = "^[A-Za-z0-9._%+-]+@ut\\.edu\\.vn$", flags = Pattern.Flag.CASE_INSENSITIVE, message = "Email sinh viên phải có đuôi @ut.edu.vn")
        private String email;

        private String phone;

        @NotBlank(message = "Chuyên ngành đào tạo không được để trống")
        @Size(max = 100, message = "Chuyên ngành tối đa 100 ký tự")
        private String major;

        private String verifyBaseUrl;
    }
}
