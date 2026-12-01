package com.library.service;

import com.library.common.exception.BadRequestException;
import com.library.common.exception.ResourceNotFoundException;
import com.library.entity.Book;
import com.library.enums.ShelfLocation;
import com.library.repository.BookRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Service xử lý toàn bộ nghiệp vụ Quản lý Kho sách (Book Catalog & Inventory)
 * - Tra cứu đa tiêu chí, lọc chuyên ngành, vị trí kệ và phân trang
 * - Kiểm tra số lượng khả dụng và khóa bi quan (Pessimistic Lock) khi giữ/hoàn sách
 * - CRUD đầu sách dành cho Thủ thư (LIBRARIAN)
 */
@Service
@RequiredArgsConstructor
public class BookService {

    private static final Set<String> ALLOWED_SORT_FIELDS = Set.of(
            "id", "title", "author", "category", "publishYear", "totalQuantity", "availableQuantity", "createdAt"
    );
    private static final List<String> STANDARD_DOCUMENT_TYPES = List.of(
            "Giáo trình chính", "Sách tham khảo", "Sách chuyên ngành"
    );
    private static final Set<String> ALLOWED_CAMPUSES = Set.of("CS1", "CS2", "CS3");

    private final BookRepository bookRepository;

    /**
     * Tra cứu sách đa điều kiện kết hợp phân trang và sắp xếp
     */
    @Transactional(readOnly = true)
    public Map<String, Object> searchBooks(
            String search,
            String keyword,
            String category,
            ShelfLocation shelfLocation,
            Boolean onlyAvailable,
            int page,
            int size,
            String sortBy,
            String sortDir
    ) {
        return searchBooks(
                search, keyword, category, shelfLocation,
                null, null, onlyAvailable, page, size, sortBy, sortDir
        );
    }

    /**
     * Tra cứu sách đa điều kiện kèm lọc hình thức tài liệu và cơ sở lưu trữ
     */
    @Transactional(readOnly = true)
    public Map<String, Object> searchBooks(
            String search,
            String keyword,
            String category,
            ShelfLocation shelfLocation,
            String documentType,
            String campus,
            Boolean onlyAvailable,
            int page,
            int size,
            String sortBy,
            String sortDir
    ) {
        String effectiveKeyword = (search != null && !search.isBlank()) ? search.trim() :
                                  (keyword != null && !keyword.isBlank()) ? keyword.trim() : null;
        String effectiveCategory = (category != null && !category.isBlank() && !category.equalsIgnoreCase("ALL"))
                ? category.trim()
                : null;
        String effectiveDocumentType = (documentType != null && !documentType.isBlank() && !documentType.equalsIgnoreCase("ALL"))
                ? documentType.trim()
                : null;
        String normalizedCampus = campus != null ? campus.trim().toUpperCase() : "";
        String effectiveCampus = ALLOWED_CAMPUSES.contains(normalizedCampus) ? normalizedCampus : null;

        String requestedSort = (sortBy != null && !sortBy.isBlank()) ? sortBy.trim() : "id";
        String sortField = ALLOWED_SORT_FIELDS.contains(requestedSort) ? requestedSort : "id";
        Sort sort = "desc".equalsIgnoreCase(sortDir)
                ? Sort.by(sortField).descending()
                : Sort.by(sortField).ascending();
        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.max(size, 1), sort);

        Page<Book> bookPage = bookRepository.searchBooks(
                effectiveKeyword,
                effectiveCategory,
                shelfLocation,
                effectiveDocumentType,
                effectiveCampus,
                onlyAvailable,
                pageable
        );

        Map<String, Object> responseData = new LinkedHashMap<>();
        responseData.put("content", bookPage.getContent());
        responseData.put("page", bookPage.getNumber());
        responseData.put("size", bookPage.getSize());
        responseData.put("totalElements", bookPage.getTotalElements());
        responseData.put("totalPages", bookPage.getTotalPages());
        return responseData;
    }

    /**
     * Lấy thông tin chi tiết 1 cuốn sách theo ID
     */
    @Transactional(readOnly = true)
    public Book getBookById(Long id) {
        return bookRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Sách", "id", id));
    }

    /**
     * Lấy danh sách tất cả chuyên ngành hiện có trong kho sách
     */
    @Transactional(readOnly = true)
    public List<String> getAllCategories() {
        return bookRepository.findAllCategories();
    }

    /**
     * Thống kê số lượng đầu sách theo từng chuyên ngành trong kho
     */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> getCategoryStats() {
        return bookRepository.countBooksByCategory().stream()
                .map(row -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("category", String.valueOf(row[0]));
                    item.put("count", ((Number) row[1]).longValue());
                    return item;
                })
                .toList();
    }

    /**
     * Thống kê tổng hợp phục vụ bộ lọc: chuyên ngành, hình thức tài liệu và 3 cơ sở UTH
     */
    @Transactional(readOnly = true)
    public Map<String, Object> getFilterStats() {
        List<Map<String, Object>> categoryItems = getCategoryStats();
        long totalBooks = bookRepository.count();

        Map<String, Long> typeCountMap = new LinkedHashMap<>();
        for (String standardType : STANDARD_DOCUMENT_TYPES) {
            typeCountMap.put(standardType, 0L);
        }
        for (Object[] row : bookRepository.countBooksByDocumentType()) {
            String typeName = String.valueOf(row[0]);
            long cnt = ((Number) row[1]).longValue();
            typeCountMap.merge(typeName, cnt, Long::sum);
        }

        List<Map<String, Object>> documentTypes = typeCountMap.entrySet().stream()
                .map(entry -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("key", entry.getKey());
                    item.put("label", entry.getKey());
                    item.put("count", entry.getValue());
                    return item;
                })
                .toList();

        List<Map<String, Object>> campuses = List.of(
                buildCampusStat("CS1", "Cơ sở 1 (Bình Thạnh)", bookRepository.countByCs1QuantityGreaterThan(0)),
                buildCampusStat("CS2", "Cơ sở 2 (Thủ Đức)", bookRepository.countByCs2QuantityGreaterThan(0)),
                buildCampusStat("CS3", "Cơ sở 3 (Quận 12)", bookRepository.countByCs3QuantityGreaterThan(0))
        );

        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("totalBooks", totalBooks);
        stats.put("categories", categoryItems);
        stats.put("documentTypes", documentTypes);
        stats.put("campuses", campuses);
        return stats;
    }

    private Map<String, Object> buildCampusStat(String code, String label, long count) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("key", code);
        item.put("label", label);
        item.put("count", count);
        return item;
    }

    /**
     * Lấy danh sách toàn bộ mã kệ sách (ShelfLocation) kèm mô tả vị trí tầng/khu
     */
    public List<Map<String, String>> getAllShelfLocations() {
        return Arrays.stream(ShelfLocation.values())
                .map(shelf -> Map.of(
                        "code", shelf.name(),
                        "groupCode", shelf.getGroupCode(),
                        "categoryName", shelf.getCategoryName(),
                        "description", shelf.getDescription()
                ))
                .toList();
    }

    /**
     * Kiểm tra một cuốn sách có còn bản khả dụng để mượn hay không
     */
    @Transactional(readOnly = true)
    public boolean isBookAvailable(Long bookId) {
        Book book = getBookById(bookId);
        return book.getAvailableQuantity() != null && book.getAvailableQuantity() > 0;
    }

    /**
     * Khóa bản ghi sách (Pessimistic Write Lock), kiểm tra số lượng khả dụng và trừ 1 cuốn khi đặt mượn
     */
    @Transactional
    public Book reserveBookForBorrow(Long bookId) {
        Book book = bookRepository.findByIdForUpdate(bookId)
                .orElseThrow(() -> new ResourceNotFoundException("Sách", "id", bookId));

        if (book.getAvailableQuantity() == null || book.getAvailableQuantity() <= 0) {
            throw new BadRequestException("Sách '" + book.getTitle() + "' hiện đã hết bản khả dụng trong kho");
        }

        book.setAvailableQuantity(book.getAvailableQuantity() - 1);
        decrementBestCampus(book);
        return bookRepository.save(book);
    }

    /**
     * Hoàn trả sách về kho khi sinh viên trả sách hoặc hủy đơn (hoặc giảm tổng kho nếu mất sách)
     */
    @Transactional
    public Book releaseBookToStock(Book book, boolean isLost) {
        if (isLost) {
            int newTotal = Math.max(0, (book.getTotalQuantity() != null ? book.getTotalQuantity() : 1) - 1);
            book.setTotalQuantity(newTotal);
            if (book.getAvailableQuantity() != null && book.getAvailableQuantity() > newTotal) {
                book.setAvailableQuantity(newTotal);
                clampCampusTotals(book, newTotal);
            }
        } else {
            int currentAvail = book.getAvailableQuantity() != null ? book.getAvailableQuantity() : 0;
            int total = book.getTotalQuantity() != null ? book.getTotalQuantity() : currentAvail + 1;
            int nextAvail = Math.min(total, currentAvail + 1);
            if (nextAvail > currentAvail) {
                book.setCs1Quantity((book.getCs1Quantity() != null ? book.getCs1Quantity() : 0) + 1);
            }
            book.setAvailableQuantity(nextAvail);
        }
        return bookRepository.save(book);
    }

    private void decrementBestCampus(Book book) {
        int c1 = book.getCs1Quantity() != null ? book.getCs1Quantity() : 0;
        int c2 = book.getCs2Quantity() != null ? book.getCs2Quantity() : 0;
        int c3 = book.getCs3Quantity() != null ? book.getCs3Quantity() : 0;
        if (c1 >= c2 && c1 >= c3 && c1 > 0) {
            book.setCs1Quantity(c1 - 1);
        } else if (c2 >= c3 && c2 > 0) {
            book.setCs2Quantity(c2 - 1);
        } else if (c3 > 0) {
            book.setCs3Quantity(c3 - 1);
        }
    }

    private void clampCampusTotals(Book book, int maxTotal) {
        int c1 = book.getCs1Quantity() != null ? book.getCs1Quantity() : 0;
        int c2 = book.getCs2Quantity() != null ? book.getCs2Quantity() : 0;
        int c3 = book.getCs3Quantity() != null ? book.getCs3Quantity() : 0;
        int sum = c1 + c2 + c3;
        while (sum > maxTotal && (c1 > 0 || c2 > 0 || c3 > 0)) {
            if (c1 >= c2 && c1 >= c3 && c1 > 0) c1--;
            else if (c2 >= c3 && c2 > 0) c2--;
            else if (c3 > 0) c3--;
            sum--;
        }
        book.setCs1Quantity(c1);
        book.setCs2Quantity(c2);
        book.setCs3Quantity(c3);
    }

    /**
     * Thêm mới 1 đầu sách vào kho (Dành cho Thủ thư - LIBRARIAN)
     */
    @Transactional
    public Book createBook(Book bookRequest) {
        if (bookRequest.getDocumentCode() != null && !bookRequest.getDocumentCode().isBlank()) {
            String code = bookRequest.getDocumentCode().trim();
            if (bookRepository.existsByDocumentCode(code)) {
                throw new BadRequestException("Mã tài liệu '" + code + "' đã tồn tại trong kho");
            }
            bookRequest.setDocumentCode(code);
        }

        if (bookRequest.getTotalQuantity() == null || bookRequest.getTotalQuantity() < 0) {
            throw new BadRequestException("Tổng số lượng sách không được âm");
        }

        if (bookRequest.getAvailableQuantity() == null) {
            bookRequest.setAvailableQuantity(bookRequest.getTotalQuantity());
        }

        if (bookRequest.getAvailableQuantity() < 0
                || bookRequest.getAvailableQuantity() > bookRequest.getTotalQuantity()) {
            throw new BadRequestException("Số lượng khả dụng phải từ 0 đến tổng số lượng sách trong kho");
        }

        if (bookRequest.getShelfLocation() == null) {
            bookRequest.setShelfLocation(ShelfLocation.resolve(bookRequest.getDocumentCode(), bookRequest.getCategory()));
        }

        if (bookRequest.getDocumentType() == null || bookRequest.getDocumentType().isBlank()) {
            bookRequest.setDocumentType("Giáo trình chính");
        }

        syncCampusQuantities(bookRequest, bookRequest.getAvailableQuantity());
        return bookRepository.save(bookRequest);
    }

    /**
     * Đồng bộ số lượng khả dụng về 3 cơ sở CS1/CS2/CS3 nếu chưa được chỉ định riêng
     */
    public static void syncCampusQuantities(Book book, int available) {
        int c1 = book.getCs1Quantity() != null ? book.getCs1Quantity() : 0;
        int c2 = book.getCs2Quantity() != null ? book.getCs2Quantity() : 0;
        int c3 = book.getCs3Quantity() != null ? book.getCs3Quantity() : 0;
        if (c1 == 0 && c2 == 0 && c3 == 0 && available > 0) {
            int base = available / 3;
            int rem = available % 3;
            book.setCs1Quantity(base + (rem >= 1 ? 1 : 0));
            book.setCs2Quantity(base + (rem >= 2 ? 1 : 0));
            book.setCs3Quantity(base);
        } else {
            book.setCs1Quantity(Math.max(0, c1));
            book.setCs2Quantity(Math.max(0, c2));
            book.setCs3Quantity(Math.max(0, c3));
        }
    }

    /**
     * Cập nhật thông tin đầu sách, vị trí kệ và số lượng tồn kho (Dành cho Thủ thư - LIBRARIAN)
     */
    @Transactional
    public Book updateBook(Long id, Book bookRequest) {
        Book existingBook = getBookById(id);

        if (bookRequest.getDocumentCode() != null && !bookRequest.getDocumentCode().isBlank()) {
            String newCode = bookRequest.getDocumentCode().trim();
            bookRepository.findByDocumentCode(newCode).ifPresent(found -> {
                if (!found.getId().equals(id)) {
                    throw new BadRequestException("Mã tài liệu '" + newCode + "' đã thuộc về một đầu sách khác");
                }
            });
            existingBook.setDocumentCode(newCode);
        }

        Integer newTotal = bookRequest.getTotalQuantity() != null
                ? bookRequest.getTotalQuantity()
                : existingBook.getTotalQuantity();
        Integer newAvailable = bookRequest.getAvailableQuantity() != null
                ? bookRequest.getAvailableQuantity()
                : existingBook.getAvailableQuantity();

        if (newAvailable > newTotal) {
            throw new BadRequestException("Số lượng khả dụng không được vượt quá tổng số lượng trong kho");
        }

        existingBook.setTitle(bookRequest.getTitle().trim());
        existingBook.setAuthor(bookRequest.getAuthor().trim());
        existingBook.setCategory(bookRequest.getCategory().trim());
        if (bookRequest.getDocumentType() != null && !bookRequest.getDocumentType().isBlank()) {
            existingBook.setDocumentType(bookRequest.getDocumentType().trim());
        }
        if (bookRequest.getShelfLocation() != null) {
            existingBook.setShelfLocation(bookRequest.getShelfLocation());
        }
        existingBook.setPublisher(bookRequest.getPublisher());
        existingBook.setPublishYear(bookRequest.getPublishYear());
        existingBook.setDescription(bookRequest.getDescription());
        existingBook.setCoverImage(bookRequest.getCoverImage());
        existingBook.setTotalQuantity(newTotal);
        existingBook.setAvailableQuantity(newAvailable);
        if (bookRequest.getCs1Quantity() != null) existingBook.setCs1Quantity(Math.max(0, bookRequest.getCs1Quantity()));
        if (bookRequest.getCs2Quantity() != null) existingBook.setCs2Quantity(Math.max(0, bookRequest.getCs2Quantity()));
        if (bookRequest.getCs3Quantity() != null) existingBook.setCs3Quantity(Math.max(0, bookRequest.getCs3Quantity()));

        return bookRepository.save(existingBook);
    }

    /**
     * Xóa đầu sách khỏi danh mục kho (Dành cho Thủ thư - LIBRARIAN)
     */
    @Transactional
    public void deleteBook(Long id) {
        Book existingBook = getBookById(id);
        bookRepository.delete(existingBook);
    }
}
