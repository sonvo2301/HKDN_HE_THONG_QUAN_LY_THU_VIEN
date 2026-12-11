package com.library.service;

import com.library.common.exception.BadRequestException;
import com.library.common.exception.ResourceNotFoundException;
import com.library.entity.Book;
import com.library.entity.BorrowDetail;
import com.library.entity.BorrowOrder;
import com.library.entity.User;
import com.library.enums.BookCondition;
import com.library.enums.BorrowDetailStatus;
import com.library.enums.BorrowOrderStatus;
import com.library.enums.CampusCode;
import com.library.enums.FineStatus;
import com.library.enums.Role;
import com.library.repository.BorrowDetailRepository;
import com.library.repository.BorrowOrderRepository;
import com.library.repository.FineRepository;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Service xử lý toàn bộ nghiệp vụ Mượn sách, Tính hạn trả và Gia hạn trực tuyến
 * - Kiểm tra nợ phạt UNPAID, hạn mức tối đa 20 cuốn/sinh viên và chống đặt
 * trùng đầu sách
 * - Phối hợp với BookService thực hiện khóa bi quan (Pessimistic Lock) trừ/hoàn
 * tồn kho
 * - Tính toán hạn trả tiêu chuẩn (45 ngày) và gia hạn trực tuyến (+7 ngày, tối
 * đa 2 lần)
 */
@Service
@RequiredArgsConstructor
public class BorrowService {

    public static final int MAX_ACTIVE_BOOKS_PER_STUDENT = 20;
    public static final int STANDARD_BORROW_DAYS = 45;
    public static final int MAX_RENEWAL_COUNT = 2;
    public static final int RENEWAL_EXTENSION_DAYS = 7;

    private final BorrowOrderRepository borrowOrderRepository;
    private final BorrowDetailRepository borrowDetailRepository;
    private final FineRepository fineRepository;
    private final BookService bookService;
    private final QrService qrService;
    private final SimpMessagingTemplate messagingTemplate;

    /**
     * Tạo đơn đặt mượn sách trực tuyến cho Sinh viên
     */
    @Transactional
    public Map<String, Object> createBorrowOrder(
            User currentUser,
            List<Long> bookIds,
            LocalDate pickupDate,
            String note) {
        return createBorrowOrder(currentUser, bookIds, pickupDate, null, note);
    }

    /**
     * Tạo đơn đặt mượn sách trực tuyến cho Sinh viên tại một cơ sở tiếp nhận xác định (CS1/CS2/CS3)
     */
    @Transactional
    public Map<String, Object> createBorrowOrder(
            User currentUser,
            List<Long> bookIds,
            LocalDate pickupDate,
            String pickupCampus,
            String note) {
        return createBorrowOrder(currentUser, bookIds, pickupDate, pickupCampus, null, note);
    }

    /**
     * Tạo đơn đặt mượn sách trực tuyến cho Sinh viên tại một cơ sở tiếp nhận và khung giờ xác định
     */
    @Transactional
    public Map<String, Object> createBorrowOrder(
            User currentUser,
            List<Long> bookIds,
            LocalDate pickupDate,
            String pickupCampus,
            String pickupTimeSlot,
            String note) {
        if (currentUser == null) {
            throw new BadRequestException("Vui lòng đăng nhập để đặt mượn sách");
        }

        String resolvedCampus;
        if (pickupCampus != null && !pickupCampus.isBlank()) {
            resolvedCampus = CampusCode.normalize(pickupCampus);
            if (resolvedCampus == null) {
                throw new BadRequestException("Cơ sở tiếp nhận không hợp lệ. Vui lòng chọn Cơ sở 1, Cơ sở 2 hoặc Cơ sở 3");
            }
        } else {
            resolvedCampus = CampusCode.resolveOrDefault(null, note);
        }

        // 1. Chặn đặt mượn nếu sinh viên còn khoản phạt chưa thanh toán (UNPAID)
        if (fineRepository.existsByUserIdAndStatus(currentUser.getId(), FineStatus.UNPAID)) {
            throw new BadRequestException(
                    "Bạn đang có khoản phạt chưa thanh toán. Vui lòng hoàn tất nộp phạt trước khi mượn sách mới");
        }

        // 2. Kiểm tra ngày hẹn lấy sách hợp lệ (từ hôm nay đến tối đa 7 ngày tới) và khung giờ tiếp nhận
        LocalDate today = LocalDate.now();
        if (pickupDate.isBefore(today)) {
            throw new BadRequestException("Ngày hẹn lấy sách không được nhỏ hơn ngày hiện tại");
        }
        if (pickupDate.isAfter(today.plusDays(7))) {
            throw new BadRequestException("Ngày hẹn lấy sách chỉ được phép đặt trước tối đa 7 ngày");
        }
        validatePickupTimeSlot(pickupDate, resolvedCampus, pickupTimeSlot, note);

        List<Long> distinctBookIds = bookIds.stream().distinct().toList();

        // 3. Kiểm tra hạn mức mượn tối đa 20 cuốn cùng lúc của sinh viên
        long currentActiveCount = borrowDetailRepository.countActiveBorrowsByUser(
                currentUser.getId(),
                List.of(BorrowDetailStatus.BORROWING, BorrowDetailStatus.OVERDUE),
                List.of(BorrowOrderStatus.RETURNED, BorrowOrderStatus.CANCELLED));
        if (currentActiveCount + distinctBookIds.size() > MAX_ACTIVE_BOOKS_PER_STUDENT) {
            throw new BadRequestException(String.format(
                    "Mỗi sinh viên chỉ được mượn tối đa %d cuốn cùng lúc (Hiện đang giữ/đặt %d cuốn, yêu cầu thêm %d cuốn)",
                    MAX_ACTIVE_BOOKS_PER_STUDENT, currentActiveCount, distinctBookIds.size()));
        }

        // 4. Khởi tạo đơn mượn và tính hạn trả tiêu chuẩn
        String orderCode = generateOrderCode();
        LocalDate expectedDueDate = calculateStandardDueDate(pickupDate);

        BorrowOrder order = BorrowOrder.builder()
                .orderCode(orderCode)
                .user(currentUser)
                .pickupDate(pickupDate)
                .pickupCampus(resolvedCampus)
                .status(BorrowOrderStatus.NEW)
                .note(note)
                .build();

        List<Map<String, Object>> borrowedBooksInfo = new ArrayList<>();
        List<String> bookTitles = new ArrayList<>();

        // 5. Kiểm tra không mượn trùng sách đang giữ và trừ tồn kho đúng cơ sở bằng Pessimistic Write Lock
        for (Long bookId : distinctBookIds) {
            boolean alreadyHolding = borrowDetailRepository.existsActiveBookBorrowByUser(
                    currentUser.getId(),
                    bookId,
                    List.of(BorrowDetailStatus.BORROWING, BorrowDetailStatus.OVERDUE),
                    List.of(BorrowOrderStatus.RETURNED, BorrowOrderStatus.CANCELLED));
            if (alreadyHolding) {
                throw new BadRequestException("Bạn đang mượn hoặc đã đặt giữ cuốn sách ID=" + bookId + " rồi");
            }

            Book reservedBook = bookService.reserveBookForBorrow(bookId, resolvedCampus);

            BorrowDetail detail = BorrowDetail.builder()
                    .book(reservedBook)
                    .dueDate(expectedDueDate)
                    .renewalCount(0)
                    .status(BorrowDetailStatus.BORROWING)
                    .build();
            order.addDetail(detail);

            bookTitles.add(reservedBook.getTitle());
            Map<String, Object> bookInfo = new LinkedHashMap<>();
            bookInfo.put("id", reservedBook.getId());
            bookInfo.put("title", reservedBook.getTitle());
            bookInfo.put("documentCode", reservedBook.getDocumentCode() != null ? reservedBook.getDocumentCode() : "");
            bookInfo.put("shelfLocation", reservedBook.getShelfLocation() != null ? reservedBook.getShelfLocation().name() : "");
            bookInfo.put("pickupCampus", resolvedCampus);
            bookInfo.put("dueDate", expectedDueDate);
            borrowedBooksInfo.add(bookInfo);
        }

        BorrowOrder savedOrder = borrowOrderRepository.save(order);

        // 6. Sinh mã QR Base64 cho đơn mượn và phát thông báo WebSocket thời gian thực
        String qrBase64 = null;
        try {
            qrBase64 = "data:image/png;base64," +
                    qrService.generateBorrowQrBase64(savedOrder.getOrderCode(), currentUser.getUsername(), bookTitles);
        } catch (Exception ex) {
            try {
                qrBase64 = "data:image/png;base64," +
                        qrService.generateQrBase64FromContent(savedOrder.getOrderCode());
            } catch (Exception ignored) {
                qrBase64 = null;
            }
        }

        Map<String, Object> responseData = new LinkedHashMap<>();
        responseData.put("orderId", savedOrder.getId());
        responseData.put("orderCode", savedOrder.getOrderCode());
        responseData.put("status", savedOrder.getStatus().name());
        responseData.put("pickupDate", savedOrder.getPickupDate());
        responseData.put("pickupCampus", resolvedCampus);
        responseData.put("pickupCampusLabel", CampusCode.getFullAddress(resolvedCampus));
        responseData.put("expectedDueDate", expectedDueDate);
        responseData.put("qrCodeBase64", qrBase64);
        responseData.put("books", borrowedBooksInfo);

        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "NEW_BORROW_ORDER",
                "orderCode", savedOrder.getOrderCode(),
                "pickupCampus", resolvedCampus,
                "studentName", currentUser.getFullName(),
                "bookCount", borrowedBooksInfo.size()));

        return responseData;
    }

    /**
     * Tính hạn trả tiêu chuẩn (14 ngày kể từ ngày nhận sách)
     */
    public LocalDate calculateStandardDueDate(LocalDate pickupOrHandoverDate) {
        LocalDate baseDate = (pickupOrHandoverDate != null) ? pickupOrHandoverDate : LocalDate.now();
        return baseDate.plusDays(STANDARD_BORROW_DAYS);
    }

    /**
     * Gia hạn sách trực tuyến (+7 ngày, tối đa 2 lần khi sách chưa quá hạn)
     */
    @Transactional
    public Map<String, Object> renewBorrowedBook(Long borrowDetailId, User currentUser) {
        BorrowDetail detail = borrowDetailRepository.findById(borrowDetailId)
                .orElseThrow(() -> new ResourceNotFoundException("Chi tiết mượn sách", "id", borrowDetailId));

        if (!detail.getBorrowOrder().getUser().getId().equals(currentUser.getId())) {
            throw new BadRequestException("Bạn không có quyền gia hạn cuốn sách của người khác");
        }

        if (detail.getStatus() != BorrowDetailStatus.BORROWING) {
            throw new BadRequestException("Chỉ có thể gia hạn sách đang ở trạng thái Đang mượn (BORROWING)");
        }

        LocalDate today = LocalDate.now();
        if (detail.getDueDate() != null && detail.getDueDate().isBefore(today)) {
            throw new BadRequestException(
                    "Sách đã quá hạn trả, không thể gia hạn trực tuyến. Vui lòng mang sách lên quầy");
        }

        if (detail.getRenewalCount() >= MAX_RENEWAL_COUNT) {
            throw new BadRequestException(
                    "Cuốn sách này đã đạt giới hạn gia hạn tối đa (" + MAX_RENEWAL_COUNT + " lần)");
        }

        LocalDate oldDueDate = detail.getDueDate() != null ? detail.getDueDate() : today;
        LocalDate newDueDate = oldDueDate.plusDays(RENEWAL_EXTENSION_DAYS);

        detail.setDueDate(newDueDate);
        detail.setRenewalCount(detail.getRenewalCount() + 1);
        borrowDetailRepository.save(detail);

        Map<String, Object> responseData = new LinkedHashMap<>();
        responseData.put("borrowDetailId", detail.getId());
        responseData.put("bookTitle", detail.getBook().getTitle());
        responseData.put("oldDueDate", oldDueDate);
        responseData.put("newDueDate", newDueDate);
        responseData.put("renewalCount", detail.getRenewalCount());
        responseData.put("remainingRenewals", Math.max(0, MAX_RENEWAL_COUNT - detail.getRenewalCount()));
        return responseData;
    }

    /**
     * Lấy danh sách các cuốn sách sinh viên đang cầm kèm trạng thái cho phép gia
     * hạn (canRenew)
     */
    /**
     * Lấy danh sách chi tiết sách thuộc các đơn còn hiệu lực (chưa hoàn tất toàn
     * đơn / chưa hủy).
     * Các cuốn đã trả lẻ trong đơn trả một phần vẫn được trả về với status RETURNED
     * để UI hiển thị "Đã trả thành công".
     */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> getMyActiveLoans(User currentUser) {
        List<BorrowDetail> details = borrowDetailRepository
                .findByBorrowOrderUserIdOrderByCreatedAtDesc(currentUser.getId());
        LocalDate today = LocalDate.now();

        return details.stream()
                .filter(bd -> bd.getBorrowOrder() != null
                        && bd.getBorrowOrder().getStatus() != BorrowOrderStatus.RETURNED
                        && bd.getBorrowOrder().getStatus() != BorrowOrderStatus.CANCELLED)
                .map(bd -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    String pickupCampus = CampusCode.resolveOrDefault(
                            bd.getBorrowOrder().getPickupCampus(), bd.getBorrowOrder().getNote());
                    item.put("borrowDetailId", bd.getId());
                    item.put("orderCode", bd.getBorrowOrder().getOrderCode());
                    item.put("orderStatus", bd.getBorrowOrder().getStatus().name());
                    item.put("pickupCampus", pickupCampus);
                    item.put("campus", CampusCode.getFullAddress(pickupCampus));
                    item.put("bookId", bd.getBook().getId());
                    item.put("title", bd.getBook().getTitle());
                    item.put("author", bd.getBook().getAuthor());
                    item.put("coverImage", bd.getBook().getCoverImage());
                    item.put("borrowDate", bd.getCreatedAt().toLocalDate());
                    item.put("dueDate", bd.getDueDate());
                    item.put("actualReturnDate", bd.getActualReturnDate());
                    item.put("renewalCount", bd.getRenewalCount());
                    boolean canRenew = bd.getStatus() == BorrowDetailStatus.BORROWING
                            && bd.getRenewalCount() < MAX_RENEWAL_COUNT
                            && (bd.getDueDate() == null || !bd.getDueDate().isBefore(today));
                    item.put("canRenew", canRenew);
                    item.put("status", bd.getStatus().name());
                    item.put("borrowCondition", bd.getBorrowCondition().name());
                    item.put("borrowConditionNote", bd.getBorrowConditionNote());
                    return item;
                })
                .toList();
    }

    /**
     * Lấy danh sách các đơn mượn của sinh viên đang đăng nhập kèm mã QR riêng cho
     * từng đơn chờ nhận
     */
    @Transactional(readOnly = true)
    public List<BorrowOrder> getMyOrders(User currentUser) {
        List<BorrowOrder> orders = borrowOrderRepository.findByUserIdOrderByCreatedAtDesc(currentUser.getId());
        String fallbackStudentCode = currentUser.getUsername();

        for (BorrowOrder order : orders) {
            initializeOrderAssociations(order);
            BorrowOrderStatus status = order.getStatus();
            if (status == BorrowOrderStatus.NEW
                    || status == BorrowOrderStatus.PROCESSING
                    || status == BorrowOrderStatus.READY_FOR_PICKUP) {
                try {
                    List<String> titles = order.getBorrowDetails() != null
                            ? order.getBorrowDetails().stream()
                                    .map(d -> d.getBook() != null ? d.getBook().getTitle() : null)
                                    .filter(Objects::nonNull)
                                    .toList()
                            : List.of();
                    String studentCode = order.getUser() != null && order.getUser().getUsername() != null
                            ? order.getUser().getUsername()
                            : fallbackStudentCode;
                    order.setQrCodeBase64(qrService.generateBorrowQrBase64(order.getOrderCode(), studentCode, titles));
                } catch (Exception ignored) {
                    // Nếu tạo ảnh QR lỗi thì vẫn trả về danh sách đơn bình thường
                }
            }
        }
        return orders;
    }

    /**
     * Hủy đơn đặt mượn (khi chưa nhận sách) và hoàn trả số lượng khả dụng vào kho
     */
    @Transactional
    public BorrowOrder cancelBorrowOrder(Long orderId, User currentUser) {
        BorrowOrder order = borrowOrderRepository.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Đơn mượn", "id", orderId));

        boolean isStaff = currentUser.getRole() == Role.LIBRARIAN || currentUser.getRole() == Role.ADMIN;
        if (!isStaff && !order.getUser().getId().equals(currentUser.getId())) {
            throw new BadRequestException("Bạn không có quyền hủy đơn mượn này");
        }

        if (order.getStatus() == BorrowOrderStatus.BORROWED
                || order.getStatus() == BorrowOrderStatus.RETURNED
                || order.getStatus() == BorrowOrderStatus.CANCELLED) {
            throw new BadRequestException("Không thể hủy đơn mượn đang ở trạng thái: " + order.getStatus());
        }

        String campus = CampusCode.resolveOrDefault(order.getPickupCampus(), order.getNote());
        for (BorrowDetail detail : order.getBorrowDetails()) {
            if (detail.getStatus() != BorrowDetailStatus.RETURNED && detail.getStatus() != BorrowDetailStatus.LOST) {
                bookService.releaseBookToStock(detail.getBook(), false, campus);
                detail.setStatus(BorrowDetailStatus.RETURNED);
            }
        }

        order.setStatus(BorrowOrderStatus.CANCELLED);
        BorrowOrder saved = borrowOrderRepository.save(order);
        initializeOrderAssociations(saved);
        return saved;
    }

    /**
     * Tìm kiếm và lọc danh sách đơn mượn toàn hệ thống cho Thủ thư
     */
    @Transactional(readOnly = true)
    public Page<BorrowOrder> getAllBorrowOrders(String keyword, BorrowOrderStatus status, int page, int size) {
        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.max(size, 1), Sort.by("createdAt").descending());
        Page<BorrowOrder> orders = borrowOrderRepository.searchBorrowOrders(keyword, status, pageable);
        orders.getContent().forEach(order -> {
            if (order.getUser() != null) {
                order.getUser().getFullName();
            }
            if (order.getBorrowDetails() != null) {
                order.getBorrowDetails().forEach(detail -> {
                    if (detail.getBook() != null) {
                        detail.getBook().getTitle();
                    }
                });
            }
        });
        return orders;
    }

    /**
     * Thủ thư cập nhật tình trạng sách ban đầu lúc bàn giao/chuẩn bị đơn mượn
     */
    @Transactional
    public BorrowOrder updateBorrowConditions(Long orderId, List<BorrowConditionItem> items) {
        BorrowOrder order = borrowOrderRepository.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Đơn mượn", "id", orderId));

        if (order.getStatus() == BorrowOrderStatus.RETURNED || order.getStatus() == BorrowOrderStatus.CANCELLED) {
            throw new BadRequestException("Không thể chỉnh sửa tình trạng sách của đơn đã trả hoặc đã hủy");
        }

        applyBorrowConditions(order, items);
        BorrowOrder updated = borrowOrderRepository.save(order);
        initializeOrderAssociations(updated);

        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "ORDER_CONDITIONS_UPDATED",
                "orderCode", updated.getOrderCode(),
                "status", updated.getStatus().name()));

        return updated;
    }

    /**
     * Thủ thư cập nhật trạng thái đơn mượn (NEW -> PROCESSING -> READY_FOR_PICKUP -> BORROWED)
     */
    @Transactional
    public BorrowOrder updateOrderStatus(Long orderId, BorrowOrderStatus status) {
        return updateOrderStatus(orderId, status, null);
    }

    /**
     * Thủ thư cập nhật trạng thái đơn mượn kèm xác nhận tình trạng ban đầu của từng cuốn sách
     */
    @Transactional
    public BorrowOrder updateOrderStatus(Long orderId, BorrowOrderStatus status, List<BorrowConditionItem> items) {
        BorrowOrder order = borrowOrderRepository.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Đơn mượn", "id", orderId));

        if (items != null && !items.isEmpty()) {
            applyBorrowConditions(order, items);
        }

        BorrowOrderStatus previousStatus = order.getStatus();
        String campus = CampusCode.resolveOrDefault(order.getPickupCampus(), order.getNote());
        if (status == BorrowOrderStatus.CANCELLED && previousStatus != BorrowOrderStatus.CANCELLED) {
            if (previousStatus == BorrowOrderStatus.BORROWED || previousStatus == BorrowOrderStatus.RETURNED) {
                throw new BadRequestException("Không thể hủy đơn mượn đã bàn giao hoặc đã trả");
            }
            for (BorrowDetail detail : order.getBorrowDetails()) {
                if (detail.getStatus() != BorrowDetailStatus.RETURNED && detail.getStatus() != BorrowDetailStatus.LOST) {
                    bookService.releaseBookToStock(detail.getBook(), false, campus);
                    detail.setStatus(BorrowDetailStatus.RETURNED);
                }
            }
        } else if (status == BorrowOrderStatus.BORROWED && previousStatus != BorrowOrderStatus.BORROWED) {
            order.setActualPickupDate(LocalDateTime.now());
            LocalDate dueDate = calculateStandardDueDate(LocalDate.now());
            for (BorrowDetail detail : order.getBorrowDetails()) {
                detail.setDueDate(dueDate);
                detail.setStatus(BorrowDetailStatus.BORROWING);
            }
        } else if (status == BorrowOrderStatus.RETURNED && previousStatus != BorrowOrderStatus.RETURNED) {
            LocalDateTime now = LocalDateTime.now();
            for (BorrowDetail detail : order.getBorrowDetails()) {
                if (detail.getStatus() != BorrowDetailStatus.RETURNED && detail.getStatus() != BorrowDetailStatus.LOST) {
                    bookService.releaseBookToStock(detail.getBook(), false, campus);
                    detail.setStatus(BorrowDetailStatus.RETURNED);
                    detail.setActualReturnDate(now);
                }
            }
        }

        order.setStatus(status);
        BorrowOrder updated = borrowOrderRepository.save(order);
        initializeOrderAssociations(updated);

        messagingTemplate.convertAndSend("/topic/orders", Map.of(
                "event", "ORDER_STATUS_UPDATED",
                "orderCode", updated.getOrderCode(),
                "status", updated.getStatus().name()));

        return updated;
    }

    private void initializeOrderAssociations(BorrowOrder order) {
        if (order.getUser() != null) {
            order.getUser().getFullName();
        }
        if (order.getBorrowDetails() != null) {
            order.getBorrowDetails().forEach(detail -> {
                if (detail.getBook() != null) {
                    detail.getBook().getTitle();
                }
            });
        }
    }

    private void validatePickupTimeSlot(
            LocalDate pickupDate,
            String resolvedCampus,
            String pickupTimeSlot,
            String note) {
        String slotSource = (pickupTimeSlot != null && !pickupTimeSlot.isBlank())
                ? pickupTimeSlot.trim().toLowerCase(Locale.ROOT)
                : (note != null ? note.trim().toLowerCase(Locale.ROOT) : "");
        if (slotSource.isEmpty()) {
            return;
        }

        LocalTime slotStart = null;
        String slotLabel = null;
        if (slotSource.contains("morning") || slotSource.contains("08:00") || slotSource.contains("buổi sáng")) {
            slotStart = LocalTime.of(8, 0);
            slotLabel = "Buổi Sáng (08:00 – 11:30)";
        } else if (slotSource.contains("afternoon") || slotSource.contains("13:30") || slotSource.contains("buổi chiều")) {
            slotStart = LocalTime.of(13, 30);
            slotLabel = "Buổi Chiều (13:30 – 17:00)";
        } else if (slotSource.contains("evening") || slotSource.contains("17:30") || slotSource.contains("buổi tối")) {
            slotStart = LocalTime.of(17, 30);
            slotLabel = "Buổi Tối (17:30 – 20:00)";
            if (!"CS1".equals(resolvedCampus)) {
                throw new BadRequestException("Khung giờ buổi tối (17:30 – 20:00) chỉ áp dụng tại Cơ sở 1 (Bình Thạnh)");
            }
        }

        if (slotStart != null && LocalDate.now().equals(pickupDate) && !LocalTime.now().isBefore(slotStart)) {
            throw new BadRequestException(String.format(
                    "Khung giờ %s hôm nay đã qua giờ tiếp nhận (bắt đầu từ %s). Vui lòng chọn ca tiếp theo hoặc đặt sang ngày khác",
                    slotLabel, slotStart.toString()
            ));
        }
    }

    public static void applyBorrowConditions(BorrowOrder order, List<BorrowConditionItem> items) {
        if (order == null || items == null || items.isEmpty() || order.getBorrowDetails() == null) {
            return;
        }
        Map<Long, BorrowConditionItem> itemMap = new HashMap<>();
        for (BorrowConditionItem item : items) {
            if (item != null && item.getBorrowDetailId() != null) {
                itemMap.put(item.getBorrowDetailId(), item);
            }
        }
        for (BorrowDetail detail : order.getBorrowDetails()) {
            BorrowConditionItem req = itemMap.get(detail.getId());
            if (req != null) {
                BookCondition cond = (req.getBorrowCondition() != null) ? req.getBorrowCondition() : BookCondition.NORMAL;
                if (cond == BookCondition.LOST) {
                    throw new BadRequestException("Không thể xác nhận tình trạng 'Mất sách' lúc cho mượn");
                }
                detail.setBorrowCondition(cond);
                String trimmedNote = req.getBorrowConditionNote() != null ? req.getBorrowConditionNote().trim() : null;
                detail.setBorrowConditionNote(trimmedNote != null && trimmedNote.isEmpty() ? null : trimmedNote);
            }
        }
    }

    private String generateOrderCode() {
        String datePart = LocalDate.now().format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        int randomPart = 1000 + new Random().nextInt(9000);
        return "OD-" + datePart + "-" + randomPart;
    }

    @Data
    public static class BorrowConditionItem {
        private Long borrowDetailId;
        private BookCondition borrowCondition;
        private String borrowConditionNote;
    }
}
