package com.library.config;

import com.library.entity.User;
import com.library.enums.Role;
import com.library.enums.UserStatus;
import com.library.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Tài khoản sinh viên tạm thời để kiểm thử (tắt bằng app.test-account.enabled=false hoặc xóa file này khi lên production).
 * - MSSV / Username: 000000000001
 * - Email:           test.student@ut.edu.vn
 * - Mật khẩu:        Test@1234
 */
@Component
@ConditionalOnProperty(name = "app.test-account.enabled", havingValue = "true", matchIfMissing = true)
@RequiredArgsConstructor
@Slf4j
public class TestStudentBootstrap implements ApplicationRunner {

    public static final String TEST_USERNAME = "000000000001";
    public static final String TEST_EMAIL = "test.student@ut.edu.vn";
    public static final String TEST_PASSWORD_RAW = "Test@1234";

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        try {
            if (userRepository.existsByUsername(TEST_USERNAME) || userRepository.existsByEmail(TEST_EMAIL)) {
                return;
            }
            User testStudent = User.builder()
                    .username(TEST_USERNAME)
                    .password(passwordEncoder.encode(TEST_PASSWORD_RAW))
                    .fullName("Sinh viên Kiểm thử (TEST)")
                    .email(TEST_EMAIL)
                    .phone("0900000001")
                    .major("Công nghệ thông tin")
                    .role(Role.STUDENT)
                    .status(UserStatus.ACTIVE)
                    .build();
            userRepository.save(testStudent);
            log.info("Đã tạo tài khoản sinh viên kiểm thử tạm thời: {} ({})", TEST_USERNAME, TEST_EMAIL);
        } catch (Exception ex) {
            log.warn("Không thể tạo tài khoản sinh viên kiểm thử: {}", ex.getMessage());
        }
    }
}
