package com.library.service;

import com.library.common.exception.BadRequestException;
import com.library.common.exception.ResourceNotFoundException;
import com.library.entity.Book;
import com.library.entity.BookCopy;
import com.library.entity.BorrowDetail;
import com.library.entity.User;
import com.library.enums.BookCondition;
import com.library.enums.BookCopyStatus;
import com.library.enums.BorrowDetailStatus;
import com.library.enums.BorrowOrderStatus;
import com.library.enums.CampusCode;
import com.library.enums.Role;
import com.library.repository.BookCopyRepository;
import com.library.repository.BookRepository;
import com.library.repository.BorrowDetailRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;

/**
 * Service quản lý từng bản sao vật lý (book_copies) cho các đầu sách trong thư viện:
 * - Tra cứu danh sách bản sao của đầu sách, lọc theo cơ sở/trạng thái, kèm thông tin người đang mượn
 * - Tra cứu 1 bản sao theo mã QR (BC-{bookId}-{campus}-{num})
 * - Cập nhật tình trạng vật lý đã lưu của từng bản sao
 * - Tạo danh sách tem QR (PNG Base64 Data URI qua ZXing) để in dán lên sách vật lý
 * - Tự động đồng bộ thêm/giảm bản sao khi thêm sách mới hoặc điều chỉnh tồn kho
 */
@Service
@RequiredArgsConstructor
public class BookCopyService {

    public static final int MAX_QR_LABELS_PER_BATCH = 100;

    private final BookCopyRepository bookCopyRepository;
    private final BookRepository bookRepository;
    private final BorrowDetailRepository borrowDetailRepository;
    private final QrService qrService;

    /**
     * Lấy danh sách bản sao của 1 đầu sách (có lọc cơ sở và trạng thái)
     */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> getCopiesByBook(
            Long bookId,
            String campus,
            BookCopyStatus status,
            User currentUser
    ) {
        return getCopiesByBook(bookId, campus, status != null ? status.name() : null, currentUser);
    }

    /**
     * Lấy danh sách bản sao của 1 đầu sách kèm trạng thái hiển thị đồng bộ với tồn kho thực tế và đơn giữ chỗ
     */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> getCopiesByBook(
            Long bookId,
            String campus,
            String status,
            User currentUser
    ) {
        Book book = bookRepository.findById(bookId)
                .orElseThrow(() -> new ResourceNotFoundException("Sách", "id", bookId));

        String effectiveCampus = null;
        if (currentUser != null && currentUser.getRole() == Role.LIBRARIAN) {
            effectiveCampus = CampusCode.resolveOrDefault(currentUser.getCampus(), null);
        } else if (campus != null && !campus.isBlank() && !"ALL".equalsIgnoreCase(campus.trim())) {
            effectiveCampus = CampusCode.resolveOrDefault(campus, null);
        }

        List<BookCopy> copies = (effectiveCampus != null)
                ? bookCopyRepository.findByBookIdAndCampusOrderByCopyNumberAsc(book.getId(), effectiveCampus)
                : bookCopyRepository.findByBookIdOrderByCopyNumberAsc(book.getId());

        // Đếm số cuốn đang đặt giữ chỗ (chưa gắn book_copy_id) theo từng cơ sở
        Map<String, Integer> pendingByCampus = new HashMap<>();
        List<Object[]> pendingRows = borrowDetailRepository.countPendingUnboundByBookGroupedByCampus(
                book.getId(),
                List.of(BorrowDetailStatus.BORROWING, BorrowDetailStatus.OVERDUE),
                List.of(BorrowOrderStatus.NEW, BorrowOrderStatus.PROCESSING, BorrowOrderStatus.READY_FOR_PICKUP)
        );
        for (Object[] row : pendingRows) {
            if (row != null && row.length >= 2 && row[0] != null && row[1] != null) {
                String campusKey = CampusCode.resolveOrDefault(row[0].toString(), null);
                int count = ((Number) row[1]).intValue();
                pendingByCampus.put(campusKey, count);
            }
        }

        // Tính displayStatus cho từng bản sao dựa trên tồn kho khả dụng và đơn giữ chỗ từng cơ sở
        Map<Long, String> displayStatusByCopyId = new HashMap<>();
        int effectiveBookAvail = book.getAvailableQuantity() != null ? Math.max(0, book.getAvailableQuantity()) : 0;

        Map<String, List<BookCopy>> availableByCampus = new LinkedHashMap<>();
        for (BookCopy copy : copies) {
            if (copy.getStatus() == BookCopyStatus.AVAILABLE) {
                String cKey = CampusCode.resolveOrDefault(copy.getCampus(), null);
                availableByCampus.computeIfAbsent(cKey, k -> new ArrayList<>()).add(copy);
            } else {
                displayStatusByCopyId.put(copy.getId(), copy.getStatus().name());
            }
        }

        for (Map.Entry<String, List<BookCopy>> entry : availableByCampus.entrySet()) {
            String campusKey = entry.getKey();
            List<BookCopy> campusCopies = entry.getValue();
            int campusFreeSlots = Math.min(Math.max(0, book.getCampusQuantity(campusKey)), effectiveBookAvail);
            int pendingSlots = pendingByCampus.getOrDefault(campusKey, 0);

            for (int idx = 0; idx < campusCopies.size(); idx++) {
                BookCopy c = campusCopies.get(idx);
                if (idx < campusFreeSlots) {
                    displayStatusByCopyId.put(c.getId(), "AVAILABLE");
                } else if (idx < campusFreeSlots + pendingSlots) {
                    displayStatusByCopyId.put(c.getId(), "RESERVED");
                } else {
                    displayStatusByCopyId.put(c.getId(), "UNAVAILABLE");
                }
            }
        }

        String normalizedStatusFilter = (status != null && !status.isBlank() && !"ALL".equalsIgnoreCase(status.trim()))
                ? status.trim().toUpperCase(Locale.ROOT)
                : null;

        List<BookCopy> filteredCopies = (normalizedStatusFilter != null)
                ? copies.stream()
                        .filter(c -> normalizedStatusFilter.equalsIgnoreCase(displayStatusByCopyId.getOrDefault(c.getId(), c.getStatus().name())))
                        .toList()
                : copies;

        List<Long> borrowedCopyIds = filteredCopies.stream()
                .filter(c -> c.getStatus() == BookCopyStatus.BORROWED)
                .map(BookCopy::getId)
                .toList();

        Map<Long, BorrowDetail> activeBorrowByCopyId = new HashMap<>();
        if (!borrowedCopyIds.isEmpty()) {
            List<BorrowDetail> activeDetails = borrowDetailRepository.findByBookCopyIdInAndStatusIn(
                    borrowedCopyIds,
                    List.of(BorrowDetailStatus.BORROWING, BorrowDetailStatus.OVERDUE)
            );
            for (BorrowDetail bd : activeDetails) {
                if (bd.getBookCopy() != null) {
                    activeBorrowByCopyId.putIfAbsent(bd.getBookCopy().getId(), bd);
                }
            }
        }

        return filteredCopies.stream()
                .map(copy -> {
                    Map<String, Object> dto = toCopyDto(copy, book, activeBorrowByCopyId.get(copy.getId()));
                    dto.put("displayStatus", displayStatusByCopyId.getOrDefault(copy.getId(), copy.getStatus().name()));
                    return dto;
                })
                .toList();
    }

    /**
     * Tra cứu 1 bản sao theo mã QR (BC-{bookId}-{campus}-{num})
     */
    @Transactional(readOnly = true)
    public Map<String, Object> lookupByCopyCode(String copyCode, User currentUser) {
        if (copyCode == null || copyCode.isBlank()) {
            throw new BadRequestException("Mã bản sao không được để trống");
        }
        String cleanCode = copyCode.trim().toUpperCase();
        BookCopy copy = bookCopyRepository.findByCopyCodeIgnoreCase(cleanCode)
                .orElseThrow(() -> new ResourceNotFoundException("Bản sao sách", "copyCode", cleanCode));

        BorrowDetail activeBorrow = null;
        if (copy.getStatus() == BookCopyStatus.BORROWED) {
            List<BorrowDetail> activeList = borrowDetailRepository.findByBookCopyIdInAndStatusIn(
                    List.of(copy.getId()),
                    List.of(BorrowDetailStatus.BORROWING, BorrowDetailStatus.OVERDUE)
            );
            if (!activeList.isEmpty()) {
                activeBorrow = activeList.get(0);
            }
        }

        Map<String, Object> dto = toCopyDto(copy, copy.getBook(), activeBorrow);
        if (currentUser != null && currentUser.getRole() == Role.LIBRARIAN) {
            String librarianCampus = CampusCode.resolveOrDefault(currentUser.getCampus(), null);
            boolean mismatch = !librarianCampus.equalsIgnoreCase(copy.getCampus());
            dto.put("campusMismatch", mismatch);
            if (mismatch) {
                dto.put("librarianCampus", librarianCampus);
                dto.put("librarianCampusLabel", CampusCode.getFullAddress(librarianCampus));
            }
        } else {
            dto.put("campusMismatch", false);
        }
        return dto;
    }

    /**
     * Thủ thư / Admin cập nhật tình trạng vật lý hiện tại của riêng 1 bản sao
     */
    @Transactional
    public Map<String, Object> updateCopyCondition(
            Long copyId,
            BookCondition primaryCondition,
            List<BookCondition> conditions,
            String conditionNote,
            User currentUser
    ) {
        BookCopy copy = bookCopyRepository.findByIdForUpdate(copyId)
                .orElseThrow(() -> new ResourceNotFoundException("Bản sao sách", "id", copyId));

        if (currentUser != null && currentUser.getRole() == Role.LIBRARIAN) {
            String librarianCampus = CampusCode.resolveOrDefault(currentUser.getCampus(), null);
            if (!librarianCampus.equalsIgnoreCase(copy.getCampus())) {
                throw new BadRequestException(String.format(
                        "Bạn thuộc %s nên không thể chỉnh sửa bản sao %s của %s",
                        CampusCode.getLabel(librarianCampus),
                        copy.getCopyCode(),
                        CampusCode.getLabel(copy.getCampus())
                ));
            }
        }

        List<BookCondition> normalized = normalizeCopyConditions(primaryCondition, conditions);
        BookCondition highest = BookCondition.getHighestSeverity(normalized);

        copy.setCurrentCondition(highest);
        copy.setCurrentConditions(BookCondition.toStorageString(normalized));
        copy.setConditionNote(conditionNote != null && !conditionNote.isBlank() ? conditionNote.trim() : null);

        BookCopy saved = bookCopyRepository.save(copy);
        return toCopyDto(saved, saved.getBook(), null);
    }

    /**
     * Sinh dữ liệu tem QR (Base64 PNG Data URI) để in dán lên sách vật lý (tối đa 100 tem/lần)
     */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> generateQrLabels(List<Long> copyIds, User currentUser) {
        if (copyIds == null || copyIds.isEmpty()) {
            throw new BadRequestException("Vui lòng chọn ít nhất 1 bản sao để in tem QR");
        }
        List<Long> distinctIds = copyIds.stream()
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        if (distinctIds.isEmpty()) {
            throw new BadRequestException("Danh sách mã bản sao cần in không hợp lệ");
        }
        if (distinctIds.size() > MAX_QR_LABELS_PER_BATCH) {
            throw new BadRequestException("Mỗi lần in tối đa " + MAX_QR_LABELS_PER_BATCH + " tem QR để đảm bảo hiệu năng");
        }

        List<BookCopy> copies = bookCopyRepository.findAllByIdInOrderByBookIdAscCopyNumberAsc(distinctIds);
        if (copies.isEmpty()) {
            throw new ResourceNotFoundException("Bản sao sách", "ids", distinctIds.toString());
        }

        String librarianCampus = (currentUser != null && currentUser.getRole() == Role.LIBRARIAN)
                ? CampusCode.resolveOrDefault(currentUser.getCampus(), null)
                : null;

        List<Map<String, Object>> labels = new ArrayList<>();
        for (BookCopy copy : copies) {
            if (librarianCampus != null && !librarianCampus.equalsIgnoreCase(copy.getCampus())) {
                continue;
            }
            Book book = copy.getBook();
            String qrBase64 = qrService.generateQrBase64FromContent(copy.getCopyCode());

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("copyId", copy.getId());
            item.put("copyCode", copy.getCopyCode());
            item.put("copyNumber", copy.getCopyNumber());
            item.put("campus", copy.getCampus());
            item.put("campusLabel", CampusCode.getLabel(copy.getCampus()));
            item.put("status", copy.getStatus().name());
            item.put("currentCondition", copy.getCurrentCondition().name());
            item.put("currentConditions", copy.getCurrentConditionList().stream().map(Enum::name).toList());
            item.put("conditionNote", copy.getConditionNote() != null ? copy.getConditionNote() : "");
            if (book != null) {
                item.put("bookId", book.getId());
                item.put("bookTitle", book.getTitle());
                item.put("documentCode", book.getDocumentCode() != null ? book.getDocumentCode() : ("BK-" + book.getId()));
                item.put("shelfLocation", book.getShelfLocation() != null ? book.getShelfLocation().name() : "A1");
            }
            item.put("qrDataUri", "data:image/png;base64," + qrBase64);
            labels.add(item);
        }

        if (labels.isEmpty()) {
            throw new BadRequestException("Không có bản sao hợp lệ nào thuộc cơ sở của bạn để in tem QR");
        }
        return labels;
    }

    /**
     * Tự động sinh đầy đủ bản sao cho 1 đầu sách mới tạo theo tồn kho CS1/CS2/CS3
     */
    @Transactional
    public void ensureCopiesForNewBook(Book book) {
        if (book == null || book.getId() == null) return;
        int c1 = book.getCampusQuantity("CS1");
        int c2 = book.getCampusQuantity("CS2");
        int c3 = book.getCampusQuantity("CS3");
        int total = book.getTotalQuantity() != null ? Math.max(0, book.getTotalQuantity()) : 0;
        int sum = c1 + c2 + c3;
        if (total > sum) {
            c1 += (total - sum);
        }
        syncCopiesForBookUpdate(book, c1, c2, c3);
    }

    /**
     * Đồng bộ thêm hoặc giảm bản sao theo chênh lệch từng cơ sở (delta > 0: sinh thêm; delta < 0: xóa bản AVAILABLE chưa mượn)
     */
    @Transactional
    public void syncCopiesForBookUpdate(Book book, int deltaCs1, int deltaCs2, int deltaCs3) {
        if (book == null || book.getId() == null) return;

        int nextNumber = Objects.requireNonNullElse(bookCopyRepository.findMaxCopyNumberByBookId(book.getId()), 0) + 1;
        List<BookCopy> toSave = new ArrayList<>();

        nextNumber = applyCampusDelta(book, "CS1", deltaCs1, nextNumber, toSave);
        nextNumber = applyCampusDelta(book, "CS2", deltaCs2, nextNumber, toSave);
        applyCampusDelta(book, "CS3", deltaCs3, nextNumber, toSave);

        if (!toSave.isEmpty()) {
            bookCopyRepository.saveAll(toSave);
        }
    }

    private int applyCampusDelta(Book book, String campus, int delta, int startNumber, List<BookCopy> toSave) {
        int nextNumber = startNumber;
        if (delta > 0) {
            for (int i = 0; i < delta; i++) {
                String candidateCode = BookCopy.formatCopyCode(book.getId(), book.getDocumentCode(), nextNumber);
                if (bookCopyRepository.findByCopyCodeIgnoreCase(candidateCode).isPresent()) {
                    String fallbackPrefix = (book.getDocumentCode() != null && !book.getDocumentCode().isBlank()
                            ? book.getDocumentCode().trim().replaceAll("\\s+", "").toUpperCase(Locale.ROOT)
                            : "UTH") + "-B" + book.getId();
                    candidateCode = BookCopy.formatCopyCode(book.getId(), fallbackPrefix, nextNumber);
                }
                BookCopy copy = BookCopy.builder()
                        .book(book)
                        .copyNumber(nextNumber)
                        .copyCode(candidateCode)
                        .campus(campus)
                        .status(BookCopyStatus.AVAILABLE)
                        .currentCondition(BookCondition.NORMAL)
                        .currentConditions(BookCondition.NORMAL.name())
                        .build();
                toSave.add(copy);
                nextNumber++;
            }
        } else if (delta < 0) {
            int removeCount = Math.abs(delta);
            long borrowedCount = bookCopyRepository.countByBookIdAndCampusAndStatus(
                    book.getId(), campus, BookCopyStatus.BORROWED);
            long availCount = bookCopyRepository.countByBookIdAndCampusAndStatus(
                    book.getId(), campus, BookCopyStatus.AVAILABLE);
            if (removeCount > availCount) {
                throw new BadRequestException(String.format(
                        "Không thể giảm %d bản tại %s vì hiện chỉ còn %d bản sẵn sàng (%d bản đang được sinh viên mượn)",
                        removeCount, CampusCode.getLabel(campus), availCount, borrowedCount
                ));
            }
            List<BookCopy> deletable = bookCopyRepository.findDeletableCopiesByBookAndCampus(
                    book.getId(), campus, BookCopyStatus.AVAILABLE);
            if (removeCount > deletable.size()) {
                throw new BadRequestException(String.format(
                        "Không thể giảm %d bản tại %s vì chỉ có %d bản sẵn sàng chưa có lịch sử mượn có thể xóa an toàn",
                        removeCount, CampusCode.getLabel(campus), deletable.size()
                ));
            }
            bookCopyRepository.deleteAll(deletable.subList(0, removeCount));
        }
        return nextNumber;
    }

    public static List<BookCondition> normalizeCopyConditions(
            BookCondition primaryCondition,
            List<BookCondition> conditions
    ) {
        List<BookCondition> raw = new ArrayList<>();
        if (conditions != null && !conditions.isEmpty()) {
            raw.addAll(conditions);
        } else if (primaryCondition != null) {
            raw.add(primaryCondition);
        }
        List<BookCondition> filtered = raw.stream()
                .filter(Objects::nonNull)
                .filter(c -> c != BookCondition.LOST)
                .distinct()
                .collect(Collectors.toList());
        if (filtered.isEmpty()) {
            return List.of(BookCondition.NORMAL);
        }
        if (filtered.size() > 1 && filtered.contains(BookCondition.NORMAL)) {
            filtered = filtered.stream().filter(c -> c != BookCondition.NORMAL).toList();
        }
        return filtered.isEmpty() ? List.of(BookCondition.NORMAL) : filtered;
    }

    public Map<String, Object> toCopyDto(BookCopy copy, Book book, BorrowDetail activeBorrow) {
        Map<String, Object> dto = new LinkedHashMap<>();
        dto.put("id", copy.getId());
        dto.put("copyCode", copy.getCopyCode());
        dto.put("copyNumber", copy.getCopyNumber());
        dto.put("campus", copy.getCampus());
        dto.put("campusLabel", CampusCode.getLabel(copy.getCampus()));
        dto.put("status", copy.getStatus().name());
        dto.put("currentCondition", copy.getCurrentCondition().name());
        dto.put("currentConditions", copy.getCurrentConditionList().stream().map(Enum::name).toList());
        dto.put("conditionNote", copy.getConditionNote() != null ? copy.getConditionNote() : "");
        dto.put("updatedAt", copy.getUpdatedAt());
        if (book != null) {
            dto.put("bookId", book.getId());
            dto.put("bookTitle", book.getTitle());
            dto.put("author", book.getAuthor());
            dto.put("documentCode", book.getDocumentCode() != null ? book.getDocumentCode() : ("BK-" + book.getId()));
            dto.put("shelfLocation", book.getShelfLocation() != null ? book.getShelfLocation().name() : "A1");
        }
        if (activeBorrow != null) {
            Map<String, Object> borrower = new LinkedHashMap<>();
            borrower.put("borrowDetailId", activeBorrow.getId());
            borrower.put("dueDate", activeBorrow.getDueDate());
            if (activeBorrow.getBorrowOrder() != null) {
                borrower.put("orderCode", activeBorrow.getBorrowOrder().getOrderCode());
                if (activeBorrow.getBorrowOrder().getUser() != null) {
                    borrower.put("studentCode", activeBorrow.getBorrowOrder().getUser().getUsername());
                    borrower.put("studentName", activeBorrow.getBorrowOrder().getUser().getFullName());
                }
            }
            dto.put("activeBorrow", borrower);
        }
        return dto;
    }
}
