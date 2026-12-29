package com.library.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.library.entity.Book;
import com.library.repository.BookRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AiServiceTest {

    @Mock
    private AiTextGenerator geminiClient;

    @Mock
    private BookRepository bookRepository;

    @Mock
    private AiChatFeedbackRepository feedbackRepository;

    private AiService aiService;

    @BeforeEach
    void setUp() {
        aiService = new AiService(geminiClient, bookRepository, feedbackRepository, new ObjectMapper());
    }

    @Test
    void onlyUsesBookReferencesLoadedFromTheDatabase() {
        Book book = Book.builder()
                .id(7L)
                .title("Quản trị chuỗi cung ứng")
                .author("Nguyễn Văn A")
                .category("Logistics & Quản lý chuỗi cung ứng")
                .documentCode("UTH-LOG-007")
                .documentType("Giáo trình chính")
                .availableQuantity(4)
                .totalQuantity(6)
                .cs1Quantity(2)
                .cs2Quantity(1)
                .cs3Quantity(1)
                .build();
        when(bookRepository.findAllById(List.of(7L, 999L))).thenReturn(List.of(book));
        when(geminiClient.generate(anyString(), anyList(), eq(768), isNull()))
                .thenReturn("Đây là sách đã xác minh.");

        AiChatResult result = aiService.chat(new AiChatRequest(
                "Tìm sách logistics",
                List.of(),
                List.of(7L, 999L)
        ));

        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(geminiClient).generate(prompt.capture(), anyList(), eq(768), isNull());
        assertThat(prompt.getValue()).contains("Quản trị chuỗi cung ứng", "UTH-LOG-007");
        assertThat(result.matchedBooks()).extracting(AiChatResult.BookReference::id).containsExactly(7L);
        assertThat(result.source()).isEqualTo("ai");
        assertThat(result.requestId()).isNotBlank();
    }

    @Test
    void doesNotSendPersonalQuestionsToGemini() {
        AiChatResult result = aiService.chat(new AiChatRequest(
                "Sách của tôi đang mượn",
                List.of(),
                List.of()
        ));

        assertThat(result.source()).isEqualTo("guardrail");
        assertThat(result.text()).contains("bảo vệ dữ liệu tài khoản");
        verifyNoInteractions(geminiClient, bookRepository);
    }

    @Test
    void asksForMoreBookDetailsWhenVerifiedSearchReturnsNoCandidates() {
        AiChatResult result = aiService.chat(new AiChatRequest(
                "Tìm sách logistics",
                List.of(),
                List.of()
        ));

        assertThat(result.source()).isEqualTo("instant");
        assertThat(result.text()).contains("tên sách, tác giả hoặc chuyên ngành");
        verifyNoInteractions(geminiClient);
    }

    @Test
    void sendsNaturalCrossCampusQuestionAndGreetingsToGemini() {
        when(geminiClient.generate(anyString(), anyList(), eq(768), isNull()))
                .thenReturn("Bạn vẫn đặt nhận sách tại CS3 được nhé!");

        AiChatResult campusResult = aiService.chat(new AiChatRequest(
                "hiện tại nếu tôi đang ngồi ở cơ sở 1 THÌ có lấy sách ở cơ sở 3 được không",
                List.of(),
                List.of()
        ));

        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(geminiClient).generate(prompt.capture(), anyList(), eq(768), isNull());
        assertThat(prompt.getValue())
                .contains("KHÔNG có dịch vụ tự động luân chuyển sách giữa các cơ sở")
                .contains("Quận 12");
        assertThat(campusResult.source()).isEqualTo("ai");
        assertThat(campusResult.text()).isEqualTo("Bạn vẫn đặt nhận sách tại CS3 được nhé!");

        AiChatResult greetingResult = aiService.chat(new AiChatRequest(
                "Chào bạn nhé",
                List.of(),
                List.of()
        ));
        assertThat(greetingResult.source()).isEqualTo("ai");
    }

    @Test
    void normalizesSearchIntentCategoryToTheAllowedCatalog() {
        when(geminiClient.generate(anyString(), anyList(), eq(250), eq("application/json")))
                .thenReturn("""
                        {"correctedQuery":"lập trình Python","keywords":["python","lập trình"],
                         "category":"Công nghệ thông tin","explanation":"Tìm sách CNTT"}
                        """);

        AiSearchIntentResult result = aiService.expandSearchIntent(
                new AiSearchIntentRequest("lap trinh phyton")
        );

        assertThat(result.success()).isTrue();
        assertThat(result.category()).isEqualTo("Công nghệ thông tin");
        assertThat(result.keywords()).containsExactly("python", "lập trình");
        assertThat(result.aiGenerated()).isTrue();
    }

    @Test
    void excludesPrivateHistoryAndItsAnswerFromTheModelPrompt() {
        when(geminiClient.generate(anyString(), anyList(), eq(768), isNull()))
                .thenReturn("Quy định mượn tối đa 20 cuốn.");

        aiService.chat(new AiChatRequest(
                "Quy định BR01 là gì?",
                List.of(
                        new AiChatRequest.ChatTurn("user", "Sách của tôi đang mượn là gì?"),
                        new AiChatRequest.ChatTurn("model", "Bạn đang mượn sách An toàn thông tin."),
                        new AiChatRequest.ChatTurn("user", "Em muốn biết quy định"),
                        new AiChatRequest.ChatTurn("model", "Mình có thể giải thích BR01.")
                ),
                List.of()
        ));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<Map<String, Object>>> contents = ArgumentCaptor.forClass(List.class);
        verify(geminiClient).generate(anyString(), contents.capture(), eq(768), isNull());
        assertThat(contents.getValue().toString())
                .doesNotContain("Sách của tôi", "An toàn thông tin")
                .contains("Em muốn biết quy định", "Mình có thể giải thích BR01.",
                        "Quy định BR01 là gì?");
    }

    @Test
    void reportsOnlyAggregatedRecentFeedback() {
        when(feedbackRepository.countByCreatedAtAfter(any(LocalDateTime.class))).thenReturn(8L);
        when(feedbackRepository.countByHelpfulTrueAndCreatedAtAfter(any(LocalDateTime.class))).thenReturn(6L);
        when(feedbackRepository.countByHelpfulFalseAndCreatedAtAfter(any(LocalDateTime.class))).thenReturn(2L);

        AiFeedbackMetrics metrics = aiService.getFeedbackMetrics();

        assertThat(metrics.totalVotes()).isEqualTo(8);
        assertThat(metrics.helpfulRatePercent()).isEqualTo(75.0);
    }
}
