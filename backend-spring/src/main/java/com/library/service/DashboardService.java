package com.library.service;

import com.library.common.exception.BadRequestException;
import com.library.common.exception.ResourceNotFoundException;
import com.library.entity.Book;
import com.library.entity.User;
import com.library.enums.*;
import com.library.repository.*;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * Service xử lý toàn bộ nghiệp vụ Thống kê Dashboard, Quản lý Kho sách, Quản lý Sinh viên
 * và Quản lý / Phân quyền Thủ thư (chỉ dành cho ADMIN)
 */
@Service
@RequiredArgsConstructor
public class DashboardService {

    private final BookRepository bookRepository;
    private final UserRepository userRepository;
    private final BorrowOrderRepository borrowOrderRepository;
    private final BorrowDetailRepository borrowDetailRepository;
    private final ReturnTicketRepository returnTicketRepository;
    private final FineRepository fineRepository;
    private final PasswordEncoder passwordEncoder;
    private final BookCopyService bookCopyService;

    @Autowired(required = false)
    private SimpMessagingTemplate messagingTemplate;

    private void broadcastLibraryEvent(String event, Map<String, Object> extra) {
        if (messagingTemplate == null) return;
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("event", event);
            if (extra != null) payload.putAll(extra);
            messagingTemplate.convertAndSend("/topic/orders", payload);
        } catch (Exception ignored) {
            // Khong lam gian doan giao dich DB neu broadcast WebSocket gap su co tam thoi
        }
    }

    // ==================== 1. DASHBOARD OVERVIEW & ANALYTICS ====================

    /**
     * Tổng hợp toàn bộ chỉ số KPI, thống kê đơn mượn/trả, tiền phạt và dữ liệu biểu đồ cho Dashboard
     */
    @Transactional(readOnly = true)
    public Map<String, Object> getDashboardOverview() {
        return getDashboardOverview(null);
    }

    /**
     * Tổng hợp toàn bộ chỉ số KPI theo cơ sở (nếu campus != null) hoặc toàn hệ thống (ADMIN).
     */
    @Transactional(readOnly = true)
    public Map<String, Object> getDashboardOverview(String campus) {
        String effectiveCampus = (campus != null && !campus.isBlank() && !"ALL".equalsIgnoreCase(campus.trim()))
                ? CampusCode.resolveOrDefault(campus, null)
                : null;
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("scopeCampus", effectiveCampus);

        // 1. Thống kê Kho sách
        long totalTitles = bookRepository.count();
        long totalCopies = bookRepository.sumTotalQuantity();
        long availableCopies = bookRepository.sumAvailableQuantity();
        long outOfStockTitles = bookRepository.countByAvailableQuantityEquals(0);

        stats.put("totalBookTitles", totalTitles);
        stats.put("totalPhysicalBooks", totalCopies);
        stats.put("totalCopies", totalCopies);
        stats.put("availableBooks", availableCopies);
        stats.put("availableCopies", availableCopies);
        stats.put("borrowedCopies", Math.max(0, totalCopies - availableCopies));
        stats.put("outOfStockTitles", outOfStockTitles);

        // 2. Thống kê Người dùng (3 vai trò: STUDENT, LIBRARIAN, ADMIN)
        stats.put("totalStudents", userRepository.countByRole(Role.STUDENT));
        stats.put("totalLibrarians", userRepository.countByRole(Role.LIBRARIAN));
        stats.put("totalAdmins", userRepository.countByRole(Role.ADMIN));
        stats.put("lockedUsersCount", userRepository.countByStatus(UserStatus.LOCKED));

        // 3. Thống kê Đơn mượn & Phiếu trả theo trạng thái (lọc đúng theo cơ sở với Thủ thư)
        long newOrders = borrowOrderRepository.countByStatusAndCampus(BorrowOrderStatus.NEW, effectiveCampus);
        long processingOrders = borrowOrderRepository.countByStatusAndCampus(BorrowOrderStatus.PROCESSING, effectiveCampus);
        long readyOrders = borrowOrderRepository.countByStatusAndCampus(BorrowOrderStatus.READY_FOR_PICKUP, effectiveCampus);
        long borrowedOrders = borrowOrderRepository.countByStatusAndCampus(BorrowOrderStatus.BORROWED, effectiveCampus);
        long returnedOrders = borrowOrderRepository.countByStatusAndCampus(BorrowOrderStatus.RETURNED, effectiveCampus);
        long cancelledOrders = borrowOrderRepository.countByStatusAndCampus(BorrowOrderStatus.CANCELLED, effectiveCampus);

        stats.put("newOrdersCount", newOrders);
        stats.put("processingOrdersCount", processingOrders);
        stats.put("readyForPickupCount", readyOrders);
        stats.put("activeBorrowedOrdersCount", borrowedOrders);
        stats.put("returnedOrdersCount", returnedOrders);
        stats.put("cancelledOrdersCount", cancelledOrders);

        long borrowingBooksCount = borrowDetailRepository.countActiveBorrowedBooksByCampus(
                BorrowOrderStatus.BORROWED,
                List.of(BorrowDetailStatus.BORROWING, BorrowDetailStatus.OVERDUE),
                effectiveCampus);
        long overdueBooksCount = borrowDetailRepository.countOverdueBooksByCampus(
                BorrowOrderStatus.BORROWED,
                BorrowDetailStatus.OVERDUE,
                BorrowDetailStatus.BORROWING,
                LocalDate.now(),
                effectiveCampus);

        stats.put("borrowingItemsCount", borrowingBooksCount);
        stats.put("overdueItemsCount", overdueBooksCount);
        stats.put("pendingReturnTicketsCount", returnTicketRepository.countByStatus(ReturnTicketStatus.PENDING_RETURN));

        // 4. Thống kê Tài chính Tiền phạt
        stats.put("unpaidFinesCount", fineRepository.countByStatus(FineStatus.UNPAID));
        stats.put("paidFinesCount", fineRepository.countByStatus(FineStatus.PAID));
        stats.put("unpaidFinesTotal", fineRepository.sumTotalAmountByStatus(FineStatus.UNPAID));
        stats.put("collectedFinesTotal", fineRepository.sumTotalAmountByStatus(FineStatus.PAID));

        // 5. Top 5 đầu sách được mượn nhiều nhất
        List<Map<String, Object>> topBooks = borrowDetailRepository.findTopBorrowedBooks(PageRequest.of(0, 5))
                .stream()
                .map(row -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("id", row[0]);
                    item.put("code", row[1]);
                    item.put("title", row[2]);
                    item.put("author", row[3]);
                    item.put("category", row[4]);
                    item.put("borrowCount", row[5]);
                    return item;
                })
                .toList();
        stats.put("topBorrowedBooks", topBooks);

        // 6. Phân bổ sách theo chuyên ngành (Dữ liệu vẽ biểu đồ Recharts)
        List<Map<String, Object>> categoryStats = bookRepository.findAll()
                .stream()
                .collect(Collectors.groupingBy(
                        b -> b.getCategory() != null ? b.getCategory() : "Khác",
                        Collectors.summarizingInt(b -> b.getTotalQuantity() != null ? b.getTotalQuantity() : 0)
                ))
                .entrySet()
                .stream()
                .map(e -> Map.<String, Object>of(
                        "category", e.getKey(),
                        "titleCount", e.getValue().getCount(),
                        "totalCopies", e.getValue().getSum()
                ))
                .toList();
        stats.put("categoryDistribution", categoryStats);

        // 7. Phân bổ đơn mượn theo trạng thái (Dữ liệu biểu đồ tròn/cột)
        List<Map<String, Object>> orderStatusDistribution = List.of(
                Map.of("status", "NEW", "label", "Đơn mới", "count", newOrders),
                Map.of("status", "PROCESSING", "label", "Đang chuẩn bị", "count", processingOrders),
                Map.of("status", "READY_FOR_PICKUP", "label", "Chờ nhận sách", "count", readyOrders),
                Map.of("status", "BORROWED", "label", "Đang mượn", "count", borrowedOrders),
                Map.of("status", "RETURNED", "label", "Đã trả", "count", returnedOrders),
                Map.of("status", "CANCELLED", "label", "Đã hủy", "count", cancelledOrders)
        );
        stats.put("orderStatusDistribution", orderStatusDistribution);

        return stats;
    }

    // ==================== 2. QUẢN LÝ KHO SÁCH ADMIN (INVENTORY) ====================

    @Transactional(readOnly = true)
    public List<Map<String, Object>> getInventory(String search, String category, String status) {
        String effectiveCategory = (category != null && !category.equalsIgnoreCase("ALL")) ? category.trim() : null;
        Boolean onlyAvailable = "AVAILABLE".equalsIgnoreCase(status) ? true : null;

        List<Book> books = bookRepository.searchBooks(
                search,
                effectiveCategory,
                null,
                null,
                null,
                onlyAvailable,
                PageRequest.of(0, 5000, Sort.by("id").ascending())
        ).getContent();

        if ("OUT_OF_STOCK".equalsIgnoreCase(status)) {
            books = books.stream()
                    .filter(b -> b.getAvailableQuantity() == null || b.getAvailableQuantity() <= 0)
                    .toList();
        }

        return books.stream()
                .map(this::toInventoryDto)
                .toList();
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getInventoryBookById(Long id) {
        Book book = bookRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Sách", "id", id));
        return toInventoryDto(book);
    }

    @Transactional
    public Map<String, Object> createInventoryBook(InventoryBookRequest request) {
        return createInventoryBook(request, null);
    }

    @Transactional
    public Map<String, Object> createInventoryBook(InventoryBookRequest request, User currentUser) {
        if (request.getTitle() == null || request.getTitle().isBlank()) {
            throw new BadRequestException("Tên đầu sách không được để trống");
        }

        int total = request.getTotalCopies() != null ? request.getTotalCopies()
                  : (request.getTotalQuantity() != null ? request.getTotalQuantity() : 1);
        int available = request.getAvailableCopies() != null ? request.getAvailableCopies()
                      : (request.getAvailableQuantity() != null ? request.getAvailableQuantity() : total);

        if (available > total) {
            throw new BadRequestException("Số lượng khả dụng không được lớn hơn tổng số lượng trong kho");
        }

        String docCode = (request.getCode() != null && !request.getCode().isBlank())
                ? request.getCode().trim()
                : request.getDocumentCode();

        String resolvedCategory = request.getCategory() != null && !request.getCategory().isBlank()
                ? request.getCategory().trim()
                : "Công nghệ thông tin";

        String resolvedDocType = request.getDocumentType() != null && !request.getDocumentType().isBlank()
                ? request.getDocumentType().trim()
                : "Giáo trình chính";

        int c1 = request.getCs1Quantity() != null ? Math.max(0, request.getCs1Quantity()) : 0;
        int c2 = request.getCs2Quantity() != null ? Math.max(0, request.getCs2Quantity()) : 0;
        int c3 = request.getCs3Quantity() != null ? Math.max(0, request.getCs3Quantity()) : 0;

        String requestedCampus = resolveRequestedStockCampus(request.getStockCampus(), currentUser);
        if (c1 == 0 && c2 == 0 && c3 == 0 && available > 0 && requestedCampus != null) {
            if ("CS1".equals(requestedCampus)) c1 = available;
            else if ("CS2".equals(requestedCampus)) c2 = available;
            else if ("CS3".equals(requestedCampus)) c3 = available;
        }

        Book book = Book.builder()
                .title(request.getTitle().trim())
                .author(request.getAuthor() != null && !request.getAuthor().isBlank() ? request.getAuthor().trim() : "Chưa rõ")
                .category(resolvedCategory)
                .documentCode(docCode)
                .documentType(resolvedDocType)
                .shelfLocation(parseShelfLocation(request.getShelfLocation(), docCode, resolvedCategory))
                .publisher(request.getPublisher())
                .publishYear(request.getPublishYear())
                .description(request.getDescription())
                .coverImage(request.getCoverImage())
                .totalQuantity(total)
                .availableQuantity(available)
                .cs1Quantity(c1)
                .cs2Quantity(c2)
                .cs3Quantity(c3)
                .build();

        BookService.syncCampusQuantities(book, available);
        Book saved = bookRepository.save(book);
        bookCopyService.ensureCopiesForNewBook(saved);
        broadcastLibraryEvent("INVENTORY_UPDATED", Map.of("bookId", saved.getId(), "action", "CREATE"));
        return toInventoryDto(saved);
    }

    @Transactional
    public Map<String, Object> updateInventoryBook(Long id, InventoryBookRequest request) {
        return updateInventoryBook(id, request, null);
    }

    @Transactional
    public Map<String, Object> updateInventoryBook(Long id, InventoryBookRequest request, User currentUser) {
        Book book = bookRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Sách", "id", id));

        int oldTotal = book.getTotalQuantity() != null ? book.getTotalQuantity() : 0;
        int oldCs1 = book.getCampusQuantity("CS1");
        int oldCs2 = book.getCampusQuantity("CS2");
        int oldCs3 = book.getCampusQuantity("CS3");

        if (request.getTitle() != null && !request.getTitle().isBlank()) {
            book.setTitle(request.getTitle().trim());
        }
        if (request.getAuthor() != null && !request.getAuthor().isBlank()) {
            book.setAuthor(request.getAuthor().trim());
        }
        if (request.getCategory() != null && !request.getCategory().isBlank()) {
            book.setCategory(request.getCategory().trim());
        }
        if (request.getCode() != null || request.getDocumentCode() != null) {
            book.setDocumentCode(request.getCode() != null ? request.getCode().trim() : request.getDocumentCode().trim());
        }
        if (request.getDocumentType() != null && !request.getDocumentType().isBlank()) {
            book.setDocumentType(request.getDocumentType().trim());
        }
        if (request.getShelfLocation() != null) {
            book.setShelfLocation(parseShelfLocation(request.getShelfLocation(), book.getDocumentCode(), book.getCategory()));
        }
        if (request.getTotalCopies() != null || request.getTotalQuantity() != null) {
            book.setTotalQuantity(request.getTotalCopies() != null ? request.getTotalCopies() : request.getTotalQuantity());
        }
        if (request.getAvailableCopies() != null || request.getAvailableQuantity() != null) {
            book.setAvailableQuantity(request.getAvailableCopies() != null ? request.getAvailableCopies() : request.getAvailableQuantity());
        }

        boolean hasCampusAddDelta = request.getAddCs1() != null
                || request.getAddCs2() != null
                || request.getAddCs3() != null;

        boolean explicitCampusQty = request.getCs1Quantity() != null
                || request.getCs2Quantity() != null
                || request.getCs3Quantity() != null;

        if (hasCampusAddDelta) {
            int a1 = Objects.requireNonNullElse(request.getAddCs1(), 0);
            int a2 = Objects.requireNonNullElse(request.getAddCs2(), 0);
            int a3 = Objects.requireNonNullElse(request.getAddCs3(), 0);
            if (a1 < 0 || a2 < 0 || a3 < 0) {
                throw new BadRequestException("Số lượng phân bổ từng cơ sở không được là số âm");
            }
            int allocSum = a1 + a2 + a3;
            int newTotal = book.getTotalQuantity() != null ? book.getTotalQuantity() : oldTotal;
            int totalDelta = newTotal - oldTotal;
            if (allocSum <= 0 || totalDelta <= 0) {
                throw new BadRequestException("Số lượng nhập kho phải lớn hơn 0");
            }
            if (allocSum > totalDelta) {
                throw new BadRequestException(String.format(
                        "Tổng phân bổ 3 cơ sở (%d) không được vượt quá tổng số lượng nhập kho mới (%d)",
                        allocSum, totalDelta
                ));
            }
            if (allocSum != totalDelta) {
                throw new BadRequestException(String.format(
                        "Tổng phân bổ 3 cơ sở (%d) phải bằng đúng tổng số lượng nhập kho mới (%d)",
                        allocSum, totalDelta
                ));
            }
            if (currentUser != null && currentUser.getRole() == Role.LIBRARIAN) {
                String librarianCampus = CampusCode.resolveOrDefault(currentUser.getCampus(), null);
                boolean hasOtherCampus = (!"CS1".equals(librarianCampus) && a1 > 0)
                        || (!"CS2".equals(librarianCampus) && a2 > 0)
                        || (!"CS3".equals(librarianCampus) && a3 > 0);
                if (hasOtherCampus) {
                    throw new BadRequestException("Thủ thư chỉ được phép phân bổ sách nhập kho vào cơ sở của mình (" + CampusCode.getLabel(librarianCampus) + ")");
                }
            }
            book.setCs1Quantity(oldCs1 + a1);
            book.setCs2Quantity(oldCs2 + a2);
            book.setCs3Quantity(oldCs3 + a3);
        } else if (explicitCampusQty) {
            if (request.getCs1Quantity() != null) book.setCs1Quantity(Math.max(0, request.getCs1Quantity()));
            if (request.getCs2Quantity() != null) book.setCs2Quantity(Math.max(0, request.getCs2Quantity()));
            if (request.getCs3Quantity() != null) book.setCs3Quantity(Math.max(0, request.getCs3Quantity()));
        } else {
            int newTotal = book.getTotalQuantity() != null ? book.getTotalQuantity() : oldTotal;
            int totalDelta = newTotal - oldTotal;
            if (totalDelta > 0) {
                String targetCampus = resolveRequestedStockCampus(request.getStockCampus(), currentUser);
                if (targetCampus != null) {
                    book.setCampusQuantity(targetCampus, book.getCampusQuantity(targetCampus) + totalDelta);
                } else {
                    int base = totalDelta / 3;
                    int rem = totalDelta % 3;
                    book.setCs1Quantity(oldCs1 + base + (rem >= 1 ? 1 : 0));
                    book.setCs2Quantity(oldCs2 + base + (rem >= 2 ? 1 : 0));
                    book.setCs3Quantity(oldCs3 + base);
                }
            } else if (totalDelta < 0) {
                int toRemove = Math.abs(totalDelta);
                String targetCampus = resolveRequestedStockCampus(request.getStockCampus(), currentUser);
                if (currentUser != null && currentUser.getRole() == Role.LIBRARIAN && targetCampus != null) {
                    int ownQty = book.getCampusQuantity(targetCampus);
                    if (ownQty < toRemove) {
                        throw new BadRequestException(String.format(
                                "Không thể giảm %d bản vì %s hiện chỉ còn %d bản khả dụng",
                                toRemove, CampusCode.getLabel(targetCampus), ownQty
                        ));
                    }
                    book.setCampusQuantity(targetCampus, ownQty - toRemove);
                } else if (targetCampus != null && book.getCampusQuantity(targetCampus) >= toRemove) {
                    book.setCampusQuantity(targetCampus, book.getCampusQuantity(targetCampus) - toRemove);
                } else {
                    int c1 = oldCs1;
                    int c2 = oldCs2;
                    int c3 = oldCs3;
                    while (toRemove > 0 && (c1 > 0 || c2 > 0 || c3 > 0)) {
                        if (c1 >= c2 && c1 >= c3 && c1 > 0) c1--;
                        else if (c2 >= c3 && c2 > 0) c2--;
                        else if (c3 > 0) c3--;
                        toRemove--;
                    }
                    book.setCs1Quantity(c1);
                    book.setCs2Quantity(c2);
                    book.setCs3Quantity(c3);
                }
            }
        }

        if (book.getAvailableQuantity() > book.getTotalQuantity()) {
            throw new BadRequestException("Số lượng khả dụng không được vượt quá tổng số lượng trong kho");
        }

        int deltaCs1 = book.getCampusQuantity("CS1") - oldCs1;
        int deltaCs2 = book.getCampusQuantity("CS2") - oldCs2;
        int deltaCs3 = book.getCampusQuantity("CS3") - oldCs3;

        Book saved = bookRepository.save(book);
        if (deltaCs1 != 0 || deltaCs2 != 0 || deltaCs3 != 0) {
            bookCopyService.syncCopiesForBookUpdate(saved, deltaCs1, deltaCs2, deltaCs3);
        }
        broadcastLibraryEvent("INVENTORY_UPDATED", Map.of("bookId", saved.getId(), "action", "UPDATE"));
        return toInventoryDto(saved);
    }

    private String resolveRequestedStockCampus(String stockCampus, User currentUser) {
        if (currentUser != null && currentUser.getRole() == Role.LIBRARIAN) {
            return CampusCode.resolveOrDefault(currentUser.getCampus(), null);
        }
        if (stockCampus != null && !stockCampus.isBlank() && !"SPLIT".equalsIgnoreCase(stockCampus.trim()) && !"ALL".equalsIgnoreCase(stockCampus.trim())) {
            return CampusCode.normalize(stockCampus);
        }
        return null;
    }

    @Transactional
    public void deleteInventoryBook(Long id) {
        Book book = bookRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Sách", "id", id));
        bookRepository.delete(book);
        broadcastLibraryEvent("INVENTORY_UPDATED", Map.of("bookId", id, "action", "DELETE"));
    }

    // ==================== 3. QUẢN LÝ NGƯỜI DÙNG (LIBRARIAN & ADMIN) ====================

    @Transactional(readOnly = true)
    public Page<User> getUsers(String keyword, Role role, UserStatus status, int page, int size) {
        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.max(size, 1), Sort.by("createdAt").descending());
        return userRepository.searchUsers(keyword, role, status, pageable);
    }

    /**
     * Khóa / Mở khóa tài khoản người dùng
     * - LIBRARIAN chỉ được khóa/mở khóa tài khoản STUDENT
     * - ADMIN được khóa/mở khóa cả STUDENT và LIBRARIAN (nhưng không thể tự khóa chính mình)
     */
    @Transactional
    public User updateUserStatus(Long id, UserStatus status, User currentUser) {
        User targetUser = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Người dùng", "id", id));

        if (currentUser != null && targetUser.getId().equals(currentUser.getId())) {
            throw new BadRequestException("Bạn không thể tự khóa tài khoản của chính mình");
        }

        if (currentUser != null && currentUser.getRole() == Role.LIBRARIAN && targetUser.getRole() != Role.STUDENT) {
            throw new BadRequestException("Thủ thư chỉ có quyền khóa/mở khóa tài khoản Sinh viên");
        }

        targetUser.setStatus(status);
        User saved = userRepository.save(targetUser);
        broadcastLibraryEvent("USERS_UPDATED", Map.of("userId", saved.getId(), "action", "STATUS"));
        return saved;
    }

    // ==================== 4. QUẢN LÝ THỦ THƯ & PHÂN QUYỀN (CHỈ DÀNH CHO ADMIN) ====================

    /**
     * Lấy danh sách tài khoản Thủ thư (có tìm kiếm và lọc trạng thái)
     */
    @Transactional(readOnly = true)
    public Page<User> getLibrarians(String keyword, UserStatus status, int page, int size) {
        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.max(size, 1), Sort.by("createdAt").descending());
        return userRepository.searchUsers(keyword, Role.LIBRARIAN, status, pageable);
    }

    /**
     * Admin thêm mới một tài khoản Thủ thư (hoặc Admin mới)
     */
    @Transactional
    public User createLibrarian(CreateLibrarianRequest request) {
        String cleanUsername = request.getUsername().trim();
        String cleanEmail = request.getEmail().trim().toLowerCase();

        if (userRepository.existsByUsername(cleanUsername)) {
            throw new BadRequestException("Tên đăng nhập '" + cleanUsername + "' đã tồn tại");
        }
        if (userRepository.existsByEmail(cleanEmail)) {
            throw new BadRequestException("Email '" + cleanEmail + "' đã được sử dụng");
        }

        Role assignedRole = (request.getRole() != null) ? request.getRole() : Role.LIBRARIAN;
        if (assignedRole == Role.STUDENT) {
            throw new BadRequestException("Chức năng này dùng để tạo tài khoản Thủ thư (LIBRARIAN) hoặc Quản trị viên (ADMIN)");
        }

        String resolvedCampus = (assignedRole == Role.LIBRARIAN)
                ? CampusCode.resolveOrDefault(request.getCampus(), null)
                : null;

        User librarian = User.builder()
                .username(cleanUsername)
                .password(passwordEncoder.encode(request.getPassword()))
                .fullName(request.getFullName().trim())
                .email(cleanEmail)
                .phone(request.getPhone() != null ? request.getPhone().trim() : null)
                .campus(resolvedCampus)
                .role(assignedRole)
                .status(UserStatus.ACTIVE)
                .build();

        User saved = userRepository.save(librarian);
        broadcastLibraryEvent("USERS_UPDATED", Map.of("userId", saved.getId(), "action", "CREATE_LIBRARIAN"));
        return saved;
    }

    /**
     * Admin cập nhật thông tin tài khoản Thủ thư
     */
    @Transactional
    public User updateLibrarian(Long id, UpdateLibrarianRequest request) {
        User librarian = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Thủ thư", "id", id));

        if (librarian.getRole() == Role.STUDENT) {
            throw new BadRequestException("Tài khoản ID=" + id + " là Sinh viên, không phải Thủ thư");
        }

        if (request.getFullName() != null && !request.getFullName().isBlank()) {
            librarian.setFullName(request.getFullName().trim());
        }

        if (request.getEmail() != null && !request.getEmail().isBlank()) {
            String newEmail = request.getEmail().trim().toLowerCase();
            userRepository.findByEmail(newEmail).ifPresent(existing -> {
                if (!existing.getId().equals(id)) {
                    throw new BadRequestException("Email '" + newEmail + "' đã thuộc về tài khoản khác");
                }
            });
            librarian.setEmail(newEmail);
        }

        if (request.getPhone() != null) {
            librarian.setPhone(request.getPhone().trim());
        }

        if (request.getStatus() != null) {
            librarian.setStatus(request.getStatus());
        }

        if (request.getCampus() != null && !request.getCampus().isBlank()) {
            librarian.setCampus(
                    librarian.getRole() == Role.LIBRARIAN
                            ? CampusCode.resolveOrDefault(request.getCampus(), null)
                            : null
            );
        }

        if (request.getPassword() != null && !request.getPassword().isBlank()) {
            if (request.getPassword().length() < 6) {
                throw new BadRequestException("Mật khẩu mới phải từ 6 ký tự trở lên");
            }
            librarian.setPassword(passwordEncoder.encode(request.getPassword()));
        }

        User saved = userRepository.save(librarian);
        broadcastLibraryEvent("USERS_UPDATED", Map.of("userId", saved.getId(), "action", "UPDATE_LIBRARIAN"));
        return saved;
    }

    /**
     * Admin xóa tài khoản Thủ thư khỏi hệ thống
     */
    @Transactional
    public void deleteLibrarian(Long id, User currentAdmin) {
        User target = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Thủ thư", "id", id));

        if (currentAdmin != null && target.getId().equals(currentAdmin.getId())) {
            throw new BadRequestException("Bạn không thể tự xóa tài khoản Quản trị viên đang đăng nhập");
        }

        if (target.getRole() == Role.ADMIN && userRepository.countByRole(Role.ADMIN) <= 1) {
            throw new BadRequestException("Không thể xóa Quản trị viên cuối cùng của hệ thống");
        }

        userRepository.delete(target);
        broadcastLibraryEvent("USERS_UPDATED", Map.of("userId", id, "action", "DELETE"));
    }

    /**
     * Admin phân quyền / thay đổi vai trò của bất kỳ người dùng nào (STUDENT <-> LIBRARIAN <-> ADMIN)
     */
    @Transactional
    public User updateUserRole(Long id, Role newRole, User currentAdmin) {
        User target = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Người dùng", "id", id));

        if (currentAdmin != null && target.getId().equals(currentAdmin.getId()) && newRole != Role.ADMIN) {
            throw new BadRequestException("Bạn không thể tự hạ quyền ADMIN của chính mình");
        }

        if (target.getRole() == Role.ADMIN && newRole != Role.ADMIN && userRepository.countByRole(Role.ADMIN) <= 1) {
            throw new BadRequestException("Hệ thống phải giữ lại ít nhất 1 tài khoản ADMIN");
        }

        target.setRole(newRole);
        User saved = userRepository.save(target);
        broadcastLibraryEvent("USERS_UPDATED", Map.of("userId", saved.getId(), "action", "ROLE"));
        return saved;
    }

    /**
     * Admin đặt lại mật khẩu cho tài khoản Thủ thư
     */
    @Transactional
    public void resetLibrarianPassword(Long id, String newPassword) {
        if (newPassword == null || newPassword.length() < 6) {
            throw new BadRequestException("Mật khẩu mới phải có ít nhất 6 ký tự");
        }
        User target = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Thủ thư", "id", id));

        target.setPassword(passwordEncoder.encode(newPassword));
        userRepository.save(target);
    }

    // ==================== Helper Methods & DTOs ====================

    public Map<String, Object> toInventoryDto(Book book) {
        Map<String, Object> map = new LinkedHashMap<>();
        int total = book.getTotalQuantity() != null ? book.getTotalQuantity() : 0;
        int available = book.getAvailableQuantity() != null ? book.getAvailableQuantity() : 0;

        map.put("id", book.getId());
        map.put("code", book.getDocumentCode() != null ? book.getDocumentCode() : "UTH-" + book.getId());
        map.put("documentCode", book.getDocumentCode());
        map.put("documentType", book.getDocumentType() != null ? book.getDocumentType() : "Giáo trình chính");
        map.put("isbn", book.getDocumentCode() != null ? book.getDocumentCode() : "N/A");
        map.put("title", book.getTitle());
        map.put("author", book.getAuthor());
        map.put("category", book.getCategory());
        map.put("shelfLocation", book.getShelfLocation() != null ? book.getShelfLocation().name() : "A1");
        map.put("shelfDescription", book.getShelfLocation() != null ? book.getShelfLocation().getDescription() : "");
        map.put("totalCopies", total);
        map.put("totalQuantity", total);
        map.put("availableCopies", available);
        map.put("availableQuantity", available);
        map.put("cs1Quantity", book.getCs1Quantity() != null ? book.getCs1Quantity() : 0);
        map.put("cs2Quantity", book.getCs2Quantity() != null ? book.getCs2Quantity() : 0);
        map.put("cs3Quantity", book.getCs3Quantity() != null ? book.getCs3Quantity() : 0);
        map.put("status", available > 0 ? "AVAILABLE" : "OUT_OF_STOCK");
        return map;
    }

    private ShelfLocation parseShelfLocation(String rawShelf, String documentCode, String category) {
        if (rawShelf != null && !rawShelf.isBlank()) {
            String normalized = rawShelf.trim().toUpperCase();
            for (ShelfLocation loc : ShelfLocation.values()) {
                if (normalized.equals(loc.name()) || normalized.equals(loc.getGroupCode())) {
                    return loc;
                }
            }
            for (ShelfLocation loc : ShelfLocation.values()) {
                if (normalized.contains(loc.name())) {
                    return loc;
                }
            }
        }
        return ShelfLocation.resolve(documentCode, category);
    }

    @Data
    public static class InventoryBookRequest {
        private String title;
        private String author;
        private String category;
        private String code;
        private String documentCode;
        private String documentType;
        private String isbn;
        private String shelfLocation;
        private String publisher;
        private Integer publishYear;
        private String description;
        private String coverImage;
        private Integer totalCopies;
        private Integer totalQuantity;
        private Integer availableCopies;
        private Integer availableQuantity;
        private Integer cs1Quantity;
        private Integer cs2Quantity;
        private Integer cs3Quantity;
        private Integer addCs1;
        private Integer addCs2;
        private Integer addCs3;
        private String stockCampus;
    }

    @Data
    public static class CreateLibrarianRequest {
        @NotBlank(message = "Tên đăng nhập không được để trống")
        @Size(min = 3, max = 50, message = "Tên đăng nhập phải từ 3 đến 50 ký tự")
        private String username;

        @NotBlank(message = "Mật khẩu không được để trống")
        @Size(min = 6, max = 100, message = "Mật khẩu phải có ít nhất 6 ký tự")
        private String password;

        @NotBlank(message = "Họ và tên không được để trống")
        private String fullName;

        @NotBlank(message = "Email không được để trống")
        @Email(message = "Email không đúng định dạng")
        private String email;

        private String phone;

        private String campus;

        // Mặc định LIBRARIAN; ADMIN có thể chỉ định Role.ADMIN nếu cần tạo thêm Quản trị viên
        private Role role = Role.LIBRARIAN;
    }

    @Data
    public static class UpdateLibrarianRequest {
        private String fullName;

        @Email(message = "Email không đúng định dạng")
        private String email;

        private String phone;
        private String campus;
        private UserStatus status;
        private String password;
    }
}
