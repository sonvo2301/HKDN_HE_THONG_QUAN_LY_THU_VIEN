package com.library.config;

import com.library.entity.BookCopy;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;

class BookCopyBootstrapTest {

    @Test
    void formatCopyCode_padsUnder1000AndPreservesLargeNumbers() {
        assertEquals("BC-42-CS1-002", BookCopy.formatCopyCode(42L, "CS1", 2));
        assertEquals("BC-42-CS2-1005", BookCopy.formatCopyCode(42L, "cs2", 1005));
    }

    @Test
    void computeCampusCopyTargets_preservesLegacyCs2LoanAllocation() {
        int[] targets = BookCopyBootstrap.computeCampusCopyTargets(3, 1, 0, 1, 0, 1, 0);
        assertArrayEquals(new int[]{1, 1, 1}, targets);
    }

    @Test
    void computeCampusCopyTargets_assignsUnallocatedRemainderToCs1() {
        int[] targets = BookCopyBootstrap.computeCampusCopyTargets(5, 1, 1, 1, 0, 0, 0);
        assertArrayEquals(new int[]{3, 1, 1}, targets);
    }

    @Test
    void computeCampusCopyTargets_zeroStockProducesZeroCopies() {
        int[] targets = BookCopyBootstrap.computeCampusCopyTargets(0, 0, 0, 0, 0, 0, 0);
        assertArrayEquals(new int[]{0, 0, 0}, targets);
    }
}
