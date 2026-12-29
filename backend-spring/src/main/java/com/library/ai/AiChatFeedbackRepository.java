package com.library.ai;

import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDateTime;

public interface AiChatFeedbackRepository extends JpaRepository<AiChatFeedback, String> {

    long countByCreatedAtAfter(LocalDateTime createdAt);

    long countByHelpfulTrueAndCreatedAtAfter(LocalDateTime createdAt);

    long countByHelpfulFalseAndCreatedAtAfter(LocalDateTime createdAt);
}
