package com.library.ai;

import com.fasterxml.jackson.databind.JsonNode;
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
import java.util.List;
import java.util.Map;

import static org.springframework.http.HttpStatus.BAD_GATEWAY;
import static org.springframework.http.HttpStatus.GATEWAY_TIMEOUT;
import static org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE;

@Component
@Slf4j
public class GeminiClient implements AiTextGenerator {

    private final RestClient restClient;

    @Value("${ai.gemini.api-key:}")
    private String apiKey;

    @Value("${ai.gemini.model:gemini-3.5-flash-lite}")
    private String model;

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
        if (apiKey == null || apiKey.isBlank()) {
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "Dịch vụ AI chưa được cấu hình.");
        }

        Map<String, Object> generationConfig = new LinkedHashMap<>();
        boolean isJsonMode = responseMimeType != null && !responseMimeType.isBlank();
        generationConfig.put("temperature", isJsonMode ? 0.2 : 0.7);
        generationConfig.put("topP", 0.9);
        generationConfig.put("maxOutputTokens", maxOutputTokens);
        if (isJsonMode) {
            generationConfig.put("responseMimeType", responseMimeType);
        }

        Map<String, Object> payload = Map.of(
                "system_instruction", Map.of("parts", List.of(Map.of("text", systemInstruction))),
                "contents", contents,
                "generationConfig", generationConfig
        );
        var uri = UriComponentsBuilder
                .fromUriString("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent")
                .buildAndExpand(model)
                .encode()
                .toUri();

        try {
            JsonNode response = restClient.post()
                    .uri(uri)
                    .header("x-goog-api-key", apiKey)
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
            log.warn("Gemini API returned HTTP {} for model {}", exception.getStatusCode().value(), model);
            throw new ResponseStatusException(BAD_GATEWAY, "Dịch vụ AI hiện không khả dụng.");
        } catch (ResourceAccessException exception) {
            throw new ResponseStatusException(GATEWAY_TIMEOUT, "Dịch vụ AI phản hồi quá thời gian.");
        }
    }
}
