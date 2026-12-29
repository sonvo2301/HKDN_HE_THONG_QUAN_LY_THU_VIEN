package com.library.ai;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.springframework.http.HttpStatus.BAD_GATEWAY;
import static org.springframework.http.HttpStatus.GATEWAY_TIMEOUT;
import static org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE;

@Component
@Slf4j
public class GeminiClient implements AiTextGenerator {

    private final RestClient restClient;

    @Value("${ai.gemini.api-key:}")
    private String apiKey;

    @Value("${VITE_GEMINI_API_KEY:}")
    private String fallbackViteApiKey;

    @Value("${ai.gemini.model:gemini-2.5-flash-lite}")
    private String model;

    private String resolveApiKey() {
        if (apiKey != null && !apiKey.isBlank()) {
            return apiKey.trim();
        }
        if (fallbackViteApiKey != null && !fallbackViteApiKey.isBlank()) {
            return fallbackViteApiKey.trim();
        }
        return "";
    }

    @PostConstruct
    public void logAiConfiguration() {
        String resolvedKey = resolveApiKey();
        if (resolvedKey.isEmpty()) {
            log.warn("Gemini AI chưa cấu hình GEMINI_API_KEY (hoặc VITE_GEMINI_API_KEY).");
            return;
        }
        String mode = resolvedKey.startsWith("AQ.") ? "Vertex AI Express" : "Gemini AI Studio";
        log.info("Gemini AI đã sẵn sàng — chế độ: {}, model cấu hình: {}", mode, model);
    }

    public GeminiClient() {
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(20));
        this.restClient = RestClient.builder()
                .requestFactory(requestFactory)
                .build();
    }

    @Override
    public String generate(
            String systemInstruction,
            List<Map<String, Object>> contents,
            int maxOutputTokens,
            String responseMimeType
    ) {
        String resolvedKey = resolveApiKey();
        if (resolvedKey.isEmpty()) {
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "Dịch vụ AI chưa được cấu hình.");
        }

        boolean isVertexExpressKey = resolvedKey.startsWith("AQ.");
        String endpointType = isVertexExpressKey ? "Vertex AI Express" : "Gemini AI Studio";
        String endpointTemplate = isVertexExpressKey
                ? "https://aiplatform.googleapis.com/v1/publishers/google/models/{model}:generateContent"
                : "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent";

        Map<String, Object> generationConfig = new LinkedHashMap<>();
        boolean isJsonMode = responseMimeType != null && !responseMimeType.isBlank();
        generationConfig.put("temperature", isJsonMode ? 0.2 : 0.7);
        generationConfig.put("topP", 0.9);
        generationConfig.put("maxOutputTokens", maxOutputTokens);
        if (isJsonMode) {
            generationConfig.put("responseMimeType", responseMimeType);
        }

        String systemFieldKey = isVertexExpressKey ? "systemInstruction" : "system_instruction";
        Map<String, Object> payload = Map.of(
                systemFieldKey, Map.of("parts", List.of(Map.of("text", systemInstruction))),
                "contents", contents,
                "generationConfig", generationConfig
        );

        Set<String> candidateModels = new LinkedHashSet<>();
        if (model != null && !model.isBlank() && !"gemini-3.5-flash-lite".equalsIgnoreCase(model.trim())) {
            candidateModels.add(model.trim());
        }
        candidateModels.add("gemini-2.5-flash-lite");
        candidateModels.add("gemini-2.5-flash");
        candidateModels.add("gemini-2.0-flash-lite");
        candidateModels.add("gemini-2.0-flash");

        for (String candidateModel : candidateModels) {
            var uri = UriComponentsBuilder
                    .fromUriString(endpointTemplate)
                    .buildAndExpand(candidateModel)
                    .encode()
                    .toUri();

            try {
                JsonNode response = restClient.post()
                        .uri(uri)
                        .header("x-goog-api-key", resolvedKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(payload)
                        .retrieve()
                        .body(JsonNode.class);
                JsonNode parts = response == null
                        ? null
                        : response.path("candidates").path(0).path("content").path("parts");
                if (parts == null || !parts.isArray()) {
                    throw new ResponseStatusException(BAD_GATEWAY, "AI không trả về nội dung hợp lệ.");
                }
                StringBuilder answer = new StringBuilder();
                for (JsonNode part : parts) {
                    if (part.path("thought").asBoolean(false)) {
                        continue;
                    }
                    if (part.hasNonNull("text")) {
                        answer.append(part.get("text").asText());
                    }
                }
                String result = answer.toString().trim();
                if (result.isEmpty()) {
                    throw new ResponseStatusException(BAD_GATEWAY, "AI không trả về nội dung.");
                }
                return result;
            } catch (RestClientResponseException exception) {
                int statusCode = exception.getStatusCode().value();
                String bodySnippet = exception.getResponseBodyAsString();
                if (bodySnippet != null && bodySnippet.length() > 300) {
                    bodySnippet = bodySnippet.substring(0, 300) + "...";
                }
                log.warn("{} returned HTTP {} for model {}: {}",
                        endpointType, statusCode, candidateModel, bodySnippet);
                if (statusCode == 404) {
                    continue;
                }
                throw new ResponseStatusException(BAD_GATEWAY, "Dịch vụ AI hiện không khả dụng.");
            } catch (ResourceAccessException exception) {
                throw new ResponseStatusException(GATEWAY_TIMEOUT, "Dịch vụ AI phản hồi quá thời gian.");
            }
        }

        throw new ResponseStatusException(BAD_GATEWAY, "Dịch vụ AI hiện không khả dụng.");
    }
}
