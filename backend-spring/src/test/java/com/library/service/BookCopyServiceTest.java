package com.library.service;

import com.library.common.exception.BadRequestException;
import com.library.entity.Book;
import com.library.entity.BookCopy;
import com.library.entity.User;
import com.library.enums.BookCondition;
import com.library.enums.BookCopyStatus;
import com.library.enums.Role;
import com.library.repository.BookCopyRepository;
import com.library.repository.BookRepository;
import com.library.repository.BorrowDetailRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.LongStream;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class BookCopyServiceTest {

    @Mock
    private BookCopyRepository bookCopyRepository;
    @Mock
    private BookRepository bookRepository;
    @Mock
    private BorrowDetailRepository borrowDetailRepository;
    @Mock
    private QrService qrService;

    private BookCopyService bookCopyService;

    @BeforeEach
    void setUp() {
        bookCopyService = new BookCopyService(bookCopyRepository, bookRepository, borrowDetailRepository, qrService);
    }

    @Test
    @SuppressWarnings("unchecked")
    void ensureCopiesForNewBook_generatesSequentialCopiesAcrossCampuses() {
        Book book = Book.builder()
                .id(10L)
                .documentCode("UTH-CNTT-006")
                .title("Java Core")
                .totalQuantity(4)
                .availableQuantity(4)
                .cs1Quantity(2)
                .cs2Quantity(1)
                .cs3Quantity(1)
                .build();
        when(bookCopyRepository.findMaxCopyNumberByBookId(10L)).thenReturn(0);
        when(bookCopyRepository.findByCopyCodeIgnoreCase(anyString())).thenReturn(Optional.empty());

        bookCopyService.ensureCopiesForNewBook(book);

        ArgumentCaptor<List<BookCopy>> captor = ArgumentCaptor.forClass(List.class);
        verify(bookCopyRepository).saveAll(captor.capture());
        List<BookCopy> saved = captor.getValue();
        assertEquals(4, saved.size());
        assertEquals("UTH-CNTT-006-BC001", saved.get(0).getCopyCode());
        assertEquals("UTH-CNTT-006-BC002", saved.get(1).getCopyCode());
        assertEquals("UTH-CNTT-006-BC003", saved.get(2).getCopyCode());
        assertEquals("UTH-CNTT-006-BC004", saved.get(3).getCopyCode());
        assertTrue(saved.stream().allMatch(c -> c.getStatus() == BookCopyStatus.AVAILABLE));
    }

    @Test
    void syncCopiesForBookUpdate_blocksReductionBelowBorrowedCopies() {
        Book book = Book.builder().id(10L).title("Java Core").build();
        when(bookCopyRepository.findMaxCopyNumberByBookId(10L)).thenReturn(3);
        when(bookCopyRepository.countByBookIdAndCampusAndStatus(10L, "CS1", BookCopyStatus.BORROWED)).thenReturn(2L);
        when(bookCopyRepository.countByBookIdAndCampusAndStatus(10L, "CS1", BookCopyStatus.AVAILABLE)).thenReturn(1L);

        assertThrows(BadRequestException.class, () -> bookCopyService.syncCopiesForBookUpdate(book, -2, 0, 0));
    }

    @Test
    void updateCopyCondition_blocksLibrarianFromAnotherCampus() {
        Book book = Book.builder().id(10L).title("Java Core").build();
        BookCopy copy = BookCopy.builder()
                .id(55L)
                .book(book)
                .copyCode("BC-10-CS2-003")
                .copyNumber(3)
                .campus("CS2")
                .status(BookCopyStatus.AVAILABLE)
                .build();
        User cs1Librarian = User.builder().id(2L).username("librarian1").role(Role.LIBRARIAN).campus("CS1").build();
        when(bookCopyRepository.findByIdForUpdate(55L)).thenReturn(Optional.of(copy));

        assertThrows(BadRequestException.class, () -> bookCopyService.updateCopyCondition(55L, BookCondition.TORN_COVER,
                List.of(BookCondition.TORN_COVER), "Rách bìa", cs1Librarian));
    }

    @Test
    void generateQrLabels_rejectsBatchOverLimitAndReturnsDataUri() {
        List<Long> tooMany = LongStream.rangeClosed(1, 101).boxed().toList();
        User admin = User.builder().id(1L).role(Role.ADMIN).build();
        assertThrows(BadRequestException.class, () -> bookCopyService.generateQrLabels(tooMany, admin));

        Book book = Book.builder().id(10L).title("Java Core").documentCode("IT-001").build();
        BookCopy copy = BookCopy.builder()
                .id(55L).book(book).copyCode("BC-10-CS1-001").copyNumber(1).campus("CS1")
                .status(BookCopyStatus.AVAILABLE).currentCondition(BookCondition.TORN_COVER)
                .currentConditions("TORN_COVER").build();
        when(bookCopyRepository.findAllByIdInOrderByBookIdAscCopyNumberAsc(List.of(55L))).thenReturn(List.of(copy));
        when(qrService.generateQrBase64FromContent("BC-10-CS1-001")).thenReturn("BASE64PNG");

        List<Map<String, Object>> labels = bookCopyService.generateQrLabels(List.of(55L), admin);
        assertEquals(1, labels.size());
        assertEquals("data:image/png;base64,BASE64PNG", labels.get(0).get("qrDataUri"));
        assertEquals("BC-10-CS1-001", labels.get(0).get("copyCode"));
    }
}
