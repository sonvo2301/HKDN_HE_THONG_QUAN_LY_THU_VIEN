package com.library.config;

import com.library.entity.User;
import com.library.enums.CampusCode;
import com.library.enums.Role;
import com.library.enums.UserStatus;
import com.library.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * Tự động đảm bảo có sẵn 3 tài khoản Thủ thư đại diện 3 cơ sở (CS1, CS2, CS3)
 * và gán cơ sở mặc định cho các tài khoản Thủ thư cũ chưa có cột campus.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class LibrarianCampusBootstrap implements ApplicationRunner {

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        try {
            migrateLegacyUsername("thuthu_cs1", "librarian1", "librarian1@uth.edu.vn");
            migrateLegacyUsername("thuthu_cs2", "librarian2", "librarian2@uth.edu.vn");
            migrateLegacyUsername("thuthu_cs3", "librarian3", "librarian3@uth.edu.vn");

            ensureCampusLibrarian("librarian1", "Thủ thư Cơ sở 1 (Bình Thạnh)", "librarian1@uth.edu.vn", "0901000001", "CS1");
            ensureCampusLibrarian("librarian2", "Thủ thư Cơ sở 2 (Thủ Đức)", "librarian2@uth.edu.vn", "0901000002", "CS2");
            ensureCampusLibrarian("librarian3", "Thủ thư Cơ sở 3 (Quận 12)", "librarian3@uth.edu.vn", "0901000003", "CS3");

            List<User> allUsers = userRepository.findAll();
            for (User u : allUsers) {
                if (u.getRole() == Role.LIBRARIAN && (u.getCampus() == null || u.getCampus().isBlank())) {
                    u.setCampus(inferCampusFromUsername(u.getUsername()));
                    userRepository.save(u);
                }
            }
        } catch (Exception ex) {
            log.warn("Không thể khởi tạo dữ liệu cơ sở cho Thủ thư: {}", ex.getMessage());
        }
    }

    private void migrateLegacyUsername(String oldUsername, String newUsername, String newEmail) {
        if (userRepository.existsByUsername(newUsername)) {
            return;
        }
        userRepository.findByUsername(oldUsername).ifPresent(oldUser -> {
            oldUser.setUsername(newUsername);
            if (!userRepository.existsByEmail(newEmail)) {
                oldUser.setEmail(newEmail);
            }
            userRepository.save(oldUser);
            log.info("Đã đổi tên tài khoản Thủ thư {} -> {}", oldUsername, newUsername);
        });
    }

    private void ensureCampusLibrarian(String username, String fullName, String email, String phone, String campus) {
        String normalizedCampus = CampusCode.resolveOrDefault(campus, null);
        userRepository.findByUsername(username).ifPresentOrElse(existing -> {
            boolean changed = false;
            if (existing.getRole() != Role.LIBRARIAN) {
                existing.setRole(Role.LIBRARIAN);
                changed = true;
            }
            if (!normalizedCampus.equalsIgnoreCase(existing.getCampus())) {
                existing.setCampus(normalizedCampus);
                changed = true;
            }
            if (changed) {
                userRepository.save(existing);
            }
        }, () -> {
            if (userRepository.existsByEmail(email)) {
                return;
            }
            User librarian = User.builder()
                    .username(username)
                    .password(passwordEncoder.encode("123456"))
                    .fullName(fullName)
                    .email(email)
                    .phone(phone)
                    .campus(normalizedCampus)
                    .role(Role.LIBRARIAN)
                    .status(UserStatus.ACTIVE)
                    .build();
            userRepository.save(librarian);
            log.info("Đã tạo tài khoản Thủ thư {} cho cơ sở {}", username, normalizedCampus);
        });
    }

    private String inferCampusFromUsername(String username) {
        if (username == null) return "CS1";
        String lower = username.toLowerCase();
        if (lower.contains("cs2") || lower.endsWith("2")) return "CS2";
        if (lower.contains("cs3") || lower.endsWith("3")) return "CS3";
        return "CS1";
    }
}
