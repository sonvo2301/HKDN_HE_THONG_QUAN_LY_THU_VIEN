package com.library.ai;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDateTime;

@Entity
@Table(name = "ai_chat_feedback")
@Getter
@Setter
@NoArgsConstructor
public class AiChatFeedback {

    @Id
    @Column(name = "request_id", length = 36, nullable = false)
    private String requestId;

    @Column(name = "helpful", nullable = false)
    private boolean helpful;

    @Column(name = "source", length = 20, nullable = false)
    private String source;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    public AiChatFeedback(String requestId, boolean helpful, String source) {
        this.requestId = requestId;
        this.helpful = helpful;
        this.source = source;
        this.createdAt = LocalDateTime.now();
    }
}
