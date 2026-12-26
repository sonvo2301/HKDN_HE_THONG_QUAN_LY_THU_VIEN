package com.library.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.library.common.response.ApiResponse;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.config.annotation.authentication.configuration.AuthenticationConfiguration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;

/**
 * Cấu hình Bảo mật Spring Security 6, CORS và Phân quyền RBAC 2 vai trò:
 * - STUDENT: Tra cứu sách, đặt mượn, gia hạn, tạo phiếu hẹn trả mã QR, xem lịch sử & tiền phạt cá nhân
 * - LIBRARIAN: Quản lý kho sách, duyệt đơn, quét QR bàn giao/nhận trả tại quầy, thu phí phạt và xem Dashboard
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
@RequiredArgsConstructor
public class SecurityConfig {

    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final ObjectMapper objectMapper;

    @Value("${app.cors.allowed-origins:http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174,https://*.vercel.app,https://*.onrender.com,https://*.up.railway.app,https://*.trycloudflare.com,https://*.ngrok-free.app,https://*.ngrok-free.dev,https://*.ngrok.io,http://192.168.*:*}")
    private List<String> allowedOrigins;

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public AuthenticationManager authenticationManager(AuthenticationConfiguration authConfig) throws Exception {
        return authConfig.getAuthenticationManager();
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
            .csrf(AbstractHttpConfigurer::disable)
            .cors(cors -> cors.configurationSource(corsConfigurationSource()))
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .exceptionHandling(ex -> ex
                .authenticationEntryPoint((request, response, authException) -> {
                    response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                    response.setCharacterEncoding(StandardCharsets.UTF_8.name());
                    response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                    ApiResponse<Void> body = ApiResponse.error(401, "Vui lòng đăng nhập để thực hiện thao tác này");
                    response.getWriter().write(objectMapper.writeValueAsString(body));
                })
                .accessDeniedHandler((request, response, accessDeniedException) -> {
                    response.setStatus(HttpServletResponse.SC_FORBIDDEN);
                    response.setCharacterEncoding(StandardCharsets.UTF_8.name());
                    response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                    ApiResponse<Void> body = ApiResponse.error(403, "Bạn không có quyền truy cập tài nguyên này");
                    response.getWriter().write(objectMapper.writeValueAsString(body));
                })
            )
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                // 1. Các Endpoint công khai (Đăng nhập, Đăng ký, Xác nhận email, WebSocket STOMP, QR, Xem danh mục sách)
                .requestMatchers(
                        "/api/auth/login",
                        "/api/auth/register",
                        "/api/auth/verify-email",
                        "/api/auth/register/status",
                        "/api/auth/register/resend"
                ).permitAll()
                .requestMatchers(HttpMethod.POST, "/api/ai/chat", "/api/ai/search-intent", "/api/ai/feedback").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/ai/metrics").hasRole("ADMIN")
                .requestMatchers("/api/qr/my-student-card").authenticated()
                .requestMatchers("/api/qr/**", "/api/scanner/**", "/api/payments/webhook/**").permitAll()
                .requestMatchers("/ws/**", "/ws-qr/**", "/ws-raw/**").permitAll()
                .requestMatchers("/swagger.json", "/v3/api-docs/**", "/swagger-ui/**").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/books/**").permitAll()

                // 2. Endpoint tra cứu phạt, đóng phạt quá hạn & gia hạn online qua QR cho cả STUDENT, LIBRARIAN và ADMIN
                .requestMatchers(
                        "/api/operations/fines/my-fines",
                        "/api/payments/overdue-fine/**",
                        "/api/payments/online-renewal/**"
                ).hasAnyRole("STUDENT", "LIBRARIAN", "ADMIN")

                // 3. Các Endpoint quản lý Thủ thư & Phân quyền (CHỈ DÀNH RIÊNG CHO ADMIN)
                .requestMatchers("/api/admin/librarians/**", "/api/admin/users/*/role").hasRole("ADMIN")

                // 4. Các Endpoint dành cho Thủ thư và Quản trị viên (LIBRARIAN & ADMIN)
                .requestMatchers(HttpMethod.POST, "/api/books/**").hasAnyRole("LIBRARIAN", "ADMIN")
                .requestMatchers(HttpMethod.PUT, "/api/books/**").hasAnyRole("LIBRARIAN", "ADMIN")
                .requestMatchers(HttpMethod.DELETE, "/api/books/**").hasAnyRole("LIBRARIAN", "ADMIN")
                .requestMatchers("/api/book-copies/**").hasAnyRole("LIBRARIAN", "ADMIN")
                .requestMatchers("/api/admin/**", "/api/dashboard/**", "/api/operations/**", "/api/payments/**").hasAnyRole("LIBRARIAN", "ADMIN")

                // 5. Các Endpoint nghiệp vụ Mượn / Trả / Tiền phạt (STUDENT, LIBRARIAN và ADMIN)
                .requestMatchers("/api/borrows/**", "/api/returns/**", "/api/fines/**", "/api/users/**")
                    .hasAnyRole("STUDENT", "LIBRARIAN", "ADMIN")

                // 4. Tất cả request còn lại yêu cầu đã đăng nhập
                .anyRequest().authenticated()
            )
            .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOriginPatterns(allowedOrigins);
        configuration.setAllowedMethods(Arrays.asList("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("*"));
        configuration.setExposedHeaders(List.of("Authorization"));
        configuration.setAllowCredentials(true);
        configuration.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}

