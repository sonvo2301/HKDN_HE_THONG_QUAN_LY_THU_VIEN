package com.library.service;

import com.library.common.exception.BadRequestException;
import com.library.entity.*;
import com.library.enums.*;
import com.library.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.messaging.simp.SimpMessagingTemplate;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class CopyLifecycleFlowTest {

        @Mock
        private BorrowOrderRepository borrowOrderRepository;
        @Mock
        private BorrowDetailRepository borrowDetailRepository;
        @Mock
        private BookCopyRepository bookCopyRepository;
        @Mock
        private FineRepository fineRepository;
        @Mock
        private ReturnDetailRepository returnDetailRepository;
        @Mock
        private ReturnTicketRepository returnTicketRepository;
        @Mock
        private UserRepository userRepository;
        @Mock
        private BookService bookService;
        @Mock
        private QrService qrService;
        @Mock
        private EmailService emailService;
        @Mock
        private SimpMessagingTemplate messagingTemplate;

        private BorrowService borrowService;
        private ReturnService returnService;

        @BeforeEach
        void setUp() {
                borrowService = new BorrowService(
                                borrowOrderRepository,
                                borrowDetailRepository,
                                bookCopyRepository,
                                fineRepository,
                                returnDetailRepository,
                                returnTicketRepository,
                                userRepository,
                                bookService,
                                qrService,
                                messagingTemplate);
                returnService = new ReturnService(
                                returnTicketRepository,
                                returnDetailRepository,
                                borrowDetailRepository,
                                borrowOrderRepository,
                                bookCopyRepository,
                                fineRepository,
                                bookService,
                                qrService,
                                emailService,
                                messagingTemplate);
        }

        @Test
        void handover_bindsCopySyncsConditionAndRejectsDuplicateCopy() {
                Book book = Book.builder().id(10L).title("Java Core").build();
                User student = User.builder().id(5L).username("225112014512").fullName("SV A").role(Role.STUDENT)
                                .build();
                BorrowOrder order = BorrowOrder.builder()
                                .id(1L).orderCode("OD-20261222-1001").user(student)
                                .pickupCampus("CS1").status(BorrowOrderStatus.READY_FOR_PICKUP)
                                .build();
                BorrowDetail d1 = BorrowDetail.builder().id(101L).borrowOrder(order).book(book)
                                .status(BorrowDetailStatus.BORROWING).build();
                BorrowDetail d2 = BorrowDetail.builder().id(102L).borrowOrder(order).book(book)
                                .status(BorrowDetailStatus.BORROWING).build();
                order.setBorrowDetails(List.of(d1, d2));

                BookCopy copy2 = BookCopy.builder()
                                .id(202L).book(book).copyCode("BC-10-CS1-002").copyNumber(2).campus("CS1")
                                .status(BookCopyStatus.AVAILABLE).currentCondition(BookCondition.NORMAL).build();

                BorrowService.BorrowConditionItem i1 = new BorrowService.BorrowConditionItem();
                i1.setBorrowDetailId(101L);
                i1.setBookCopyId(202L);
                i1.setBorrowConditions(List.of(BookCondition.TORN_COVER));
                BorrowService.BorrowConditionItem i2 = new BorrowService.BorrowConditionItem();
                i2.setBorrowDetailId(102L);
                i2.setBookCopyId(202L);
                i2.setBorrowConditions(List.of(BookCondition.NORMAL));

                when(borrowOrderRepository.findById(1L)).thenReturn(Optional.of(order));
                when(bookCopyRepository.findByIdForUpdate(202L)).thenReturn(Optional.of(copy2));

                BadRequestException ex = assertThrows(BadRequestException.class,
                                () -> borrowService.updateOrderStatus(1L, BorrowOrderStatus.BORROWED, List.of(i1, i2)));
                assertTrue(ex.getMessage().contains("trùng lặp"));
        }

        @Test
        void verifyCopyForDeskRenewal_reportsWrongCopyWithExpectedAndScannedNumbers() {
                Book book = Book.builder().id(10L).title("Java Core").build();
                User student = User.builder().id(5L).username("225112014512").fullName("SV A").role(Role.STUDENT)
                                .build();
                User librarian = User.builder().id(2L).username("librarian1").role(Role.LIBRARIAN).campus("CS1")
                                .build();
                BorrowOrder order = BorrowOrder.builder().id(1L).orderCode("OD-1").user(student).pickupCampus("CS1")
                                .status(BorrowOrderStatus.BORROWED).build();

                BookCopy copy3 = BookCopy.builder().id(303L).book(book).copyCode("BC-10-CS1-003").copyNumber(3)
                                .campus("CS1").status(BookCopyStatus.BORROWED).build();
                BookCopy copy2 = BookCopy.builder().id(302L).book(book).copyCode("BC-10-CS1-002").copyNumber(2)
                                .campus("CS1").status(BookCopyStatus.AVAILABLE).build();
                BorrowDetail activeBd = BorrowDetail.builder().id(101L).borrowOrder(order).book(book).bookCopy(copy3)
                                .status(BorrowDetailStatus.BORROWING).renewalCount(0)
                                .dueDate(LocalDate.now().plusDays(10)).build();

                when(bookCopyRepository.findByCopyCodeIgnoreCase("BC-10-CS1-002")).thenReturn(Optional.of(copy2));
                when(borrowDetailRepository.findByBorrowOrderUserIdAndStatusIn(eq(5L), any()))
                                .thenReturn(List.of(activeBd));

                Map<String, Object> result = borrowService.verifyCopyForDeskRenewal(5L, "BC-10-CS1-002", librarian);
                assertEquals("WRONG_COPY", result.get("result"));
                assertEquals(3, result.get("expectedCopyNumber"));
                assertEquals(2, result.get("scannedCopyNumber"));
                assertTrue(String.valueOf(result.get("message")).contains("#3"));
                assertTrue(String.valueOf(result.get("message")).contains("#2"));
        }

        @Test
        void confirmDeskRenewal_uses3bFormulaAndAutoRemovesFromReturnTicket() {
                Book book1 = Book.builder().id(10L).title("Java Core").build();
                User student = User.builder().id(5L).username("225112014512").fullName("SV A").role(Role.STUDENT)
                                .build();
                User librarian = User.builder().id(2L).username("librarian1").role(Role.LIBRARIAN).campus("CS1")
                                .build();
                BorrowOrder order = BorrowOrder.builder().id(1L).orderCode("OD-1").user(student).pickupCampus("CS1")
                                .status(BorrowOrderStatus.BORROWED).build();
                BookCopy copy3 = BookCopy.builder().id(303L).book(book1).copyCode("BC-10-CS1-003").copyNumber(3)
                                .campus("CS1").status(BookCopyStatus.BORROWED).build();

                LocalDateTime originalCreated = LocalDateTime.of(2026, 11, 1, 9, 0);
                LocalDate originalDue = LocalDate.now().plusDays(10);
                BorrowDetail bd = BorrowDetail.builder()
                                .id(101L).borrowOrder(order).book(book1).bookCopy(copy3)
                                .status(BorrowDetailStatus.BORROWING).renewalCount(0)
                                .createdAt(originalCreated).dueDate(originalDue).build();

                ReturnTicket rt = ReturnTicket.builder()
                                .id(88L).ticketCode("RT-20261222-001").user(student).returnCampus("CS1")
                                .status(ReturnTicketStatus.PENDING_RETURN).build();
                ReturnDetail rd = ReturnDetail.builder().id(901L).returnTicket(rt).borrowDetail(bd).build();
                rt.setReturnDetails(new ArrayList<>(List.of(rd)));

                BorrowService.DeskRenewalItem item = new BorrowService.DeskRenewalItem();
                item.setBorrowDetailId(101L);
                item.setScannedCopyCode("BC-10-CS1-003");

                when(userRepository.findById(5L)).thenReturn(Optional.of(student));
                when(borrowDetailRepository.findById(101L)).thenReturn(Optional.of(bd));
                when(returnDetailRepository.findByBorrowDetailIdAndReturnTicketStatus(101L,
                                ReturnTicketStatus.PENDING_RETURN))
                                .thenReturn(List.of(rd));

                Map<String, Object> res = borrowService.confirmDeskRenewal(5L, List.of(item), null, null, librarian);

                // Option 3B: keeps original createdAt, extends oldDueDate + 45 days
                assertEquals(originalCreated, bd.getCreatedAt());
                assertEquals(originalDue.plusDays(45), bd.getDueDate());
                assertEquals(1, bd.getRenewalCount());
                // Last detail removed -> ticket cancelled
                assertEquals(ReturnTicketStatus.CANCELLED, rt.getStatus());
                verify(returnDetailRepository).delete(rd);
                assertEquals(List.of("RT-20261222-001"), res.get("cancelledReturnTickets"));
        }

        @Test
        void confirmDeskRenewal_partialRemovalKeepsReturnTicketPending() {
                Book book1 = Book.builder().id(10L).title("Java Core").build();
                Book book2 = Book.builder().id(11L).title("Spring Boot").build();
                User student = User.builder().id(5L).username("225112014512").fullName("SV A").role(Role.STUDENT)
                                .build();
                User librarian = User.builder().id(2L).username("librarian1").role(Role.LIBRARIAN).campus("CS1")
                                .build();
                BorrowOrder order = BorrowOrder.builder().id(1L).orderCode("OD-1").user(student).pickupCampus("CS1")
                                .status(BorrowOrderStatus.BORROWED).build();
                BookCopy copy1 = BookCopy.builder().id(301L).book(book1).copyCode("BC-10-CS1-001").copyNumber(1)
                                .campus("CS1").status(BookCopyStatus.BORROWED).build();
                BookCopy copy2 = BookCopy.builder().id(302L).book(book2).copyCode("BC-11-CS1-001").copyNumber(1)
                                .campus("CS1").status(BookCopyStatus.BORROWED).build();

                BorrowDetail bd1 = BorrowDetail.builder().id(101L).borrowOrder(order).book(book1).bookCopy(copy1)
                                .status(BorrowDetailStatus.BORROWING).renewalCount(0)
                                .dueDate(LocalDate.now().plusDays(10)).build();
                BorrowDetail bd2 = BorrowDetail.builder().id(102L).borrowOrder(order).book(book2).bookCopy(copy2)
                                .status(BorrowDetailStatus.BORROWING).renewalCount(0)
                                .dueDate(LocalDate.now().plusDays(10)).build();

                ReturnTicket rt = ReturnTicket.builder()
                                .id(89L).ticketCode("RT-20261222-002").user(student).returnCampus("CS1")
                                .status(ReturnTicketStatus.PENDING_RETURN).build();
                ReturnDetail rd1 = ReturnDetail.builder().id(911L).returnTicket(rt).borrowDetail(bd1).build();
                ReturnDetail rd2 = ReturnDetail.builder().id(912L).returnTicket(rt).borrowDetail(bd2).build();
                rt.setReturnDetails(new ArrayList<>(List.of(rd1, rd2)));

                BorrowService.DeskRenewalItem item = new BorrowService.DeskRenewalItem();
                item.setBorrowDetailId(101L);
                item.setScannedCopyCode("BC-10-CS1-001");

                when(userRepository.findById(5L)).thenReturn(Optional.of(student));
                when(borrowDetailRepository.findById(101L)).thenReturn(Optional.of(bd1));
                when(returnDetailRepository.findByBorrowDetailIdAndReturnTicketStatus(101L,
                                ReturnTicketStatus.PENDING_RETURN))
                                .thenReturn(List.of(rd1));

                Map<String, Object> res = borrowService.confirmDeskRenewal(5L, List.of(item), null, null, librarian);

                assertEquals(ReturnTicketStatus.PENDING_RETURN, rt.getStatus());
                assertEquals(1, rt.getReturnDetails().size());
                assertEquals(List.of("RT-20261222-002"), res.get("updatedReturnTickets"));
                assertTrue(((List<?>) res.get("cancelledReturnTickets")).isEmpty());
        }

        @Test
        void completeReturnTicket_rejectsWrongCopyAndSyncsConditionOnMatch() {
                Book book = Book.builder().id(10L).title("Java Core").build();
                User student = User.builder().id(5L).username("225112014512").fullName("SV A").role(Role.STUDENT)
                                .build();
                BorrowOrder order = BorrowOrder.builder().id(1L).orderCode("OD-1").user(student).pickupCampus("CS1")
                                .status(BorrowOrderStatus.BORROWED).build();
                BookCopy copy3 = BookCopy.builder()
                                .id(303L).book(book).copyCode("BC-10-CS1-003").copyNumber(3).campus("CS1")
                                .status(BookCopyStatus.BORROWED).currentCondition(BookCondition.NORMAL).build();
                BorrowDetail bd = BorrowDetail.builder()
                                .id(101L).borrowOrder(order).book(book).bookCopy(copy3)
                                .status(BorrowDetailStatus.BORROWING).borrowCondition(BookCondition.NORMAL)
                                .dueDate(LocalDate.now().plusDays(10)).build();
                order.setBorrowDetails(List.of(bd));

                ReturnTicket ticket = ReturnTicket.builder()
                                .id(88L).ticketCode("RT-1").user(student).returnCampus("CS1")
                                .scheduledReturnDate(LocalDate.now()).status(ReturnTicketStatus.PENDING_RETURN).build();
                ReturnDetail rd = ReturnDetail.builder().id(901L).returnTicket(ticket).borrowDetail(bd).build();
                ticket.setReturnDetails(List.of(rd));

                when(returnTicketRepository.findById(88L)).thenReturn(Optional.of(ticket));
                when(fineRepository.findByUserIdAndStatus(5L, FineStatus.UNPAID)).thenReturn(List.of());
                when(borrowDetailRepository.findByBorrowOrderUserIdOrderByCreatedAtDesc(5L)).thenReturn(List.of());

                ReturnService.ReturnItemInspection wrongInspection = new ReturnService.ReturnItemInspection();
                wrongInspection.setBorrowDetailId(101L);
                wrongInspection.setScannedCopyCode("BC-10-CS1-002");
                wrongInspection.setBookConditions(List.of(BookCondition.NORMAL));

                BadRequestException ex = assertThrows(BadRequestException.class,
                                () -> returnService.completeReturnTicket(88L, List.of(wrongInspection), null, null,
                                                "CS1", false, List.of(), List.of()));
                assertTrue(ex.getMessage().contains("BC-10-CS1-003"));

                // Now match copy and inspect TORN_COVER -> syncs back to BookCopy as AVAILABLE
                // + TORN_COVER
                ReturnService.ReturnItemInspection okInspection = new ReturnService.ReturnItemInspection();
                okInspection.setBorrowDetailId(101L);
                okInspection.setScannedCopyCode("BC-10-CS1-003");
                okInspection.setBookConditions(List.of(BookCondition.TORN_COVER));
                okInspection.setNote("Rách bìa trước");

                when(bookCopyRepository.findByIdForUpdate(303L)).thenReturn(Optional.of(copy3));
                when(fineRepository.existsByFineCode(any())).thenReturn(false);
                when(fineRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

                returnService.completeReturnTicket(88L, List.of(okInspection), null, "CASH", "CS1", false, List.of(),
                                List.of());

                assertEquals(BookCopyStatus.AVAILABLE, copy3.getStatus());
                assertEquals(BookCondition.TORN_COVER, copy3.getCurrentCondition());
                assertEquals("TORN_COVER", copy3.getCurrentConditions());
                assertEquals("Rách bìa trước", copy3.getConditionNote());
        }
}
