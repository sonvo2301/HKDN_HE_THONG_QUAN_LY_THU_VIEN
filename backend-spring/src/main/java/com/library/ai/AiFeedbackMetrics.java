package com.library.ai;

public record AiFeedbackMetrics(
        long totalVotes,
        long helpfulVotes,
        long notHelpfulVotes,
        double helpfulRatePercent
) {
}
