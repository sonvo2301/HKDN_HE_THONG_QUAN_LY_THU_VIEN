package com.library.ai;

import java.util.List;
import java.util.Map;

public interface AiTextGenerator {

    String generate(
            String systemInstruction,
            List<Map<String, Object>> contents,
            int maxOutputTokens,
            String responseMimeType
    );
}
