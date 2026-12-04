import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import LoanHistoryPage from '../pages/LoanHistoryPage';
import { borrowApi } from '../services/borrowApi';

vi.mock('../services/borrowApi', () => ({
  borrowApi: {
    getMyOrders: vi.fn(),
  },
}));

describe('LoanHistoryPage Component (TV2 Mobile Web)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows Skeleton Loading initially and falls back to INITIAL_HISTORY when API returns empty', async () => {
    borrowApi.getMyOrders.mockResolvedValueOnce([]);

    const { container } = render(
      <LoanHistoryPage onBorrowAgain={vi.fn()} onShowToast={vi.fn()} />
    );

    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);

    await waitFor(() => {
      expect(
        screen.getByText('Giải tích 1 - Giáo trình Đại học GTVT')
      ).toBeInTheDocument();
    });
  });

  it('filters history records by status (LATE) and opens/shares electronic receipt modal', async () => {
    borrowApi.getMyOrders.mockResolvedValueOnce([]);
    const onShowToast = vi.fn();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      writable: true,
      value: { writeText: writeTextMock },
    });

    render(<LoanHistoryPage onBorrowAgain={vi.fn()} onShowToast={onShowToast} />);

    await waitFor(() => {
      expect(
        screen.getByText('Cơ sở dữ liệu phân tán & SQL Server')
      ).toBeInTheDocument();
    });

    const lateFilterBtn = screen.getByRole('button', { name: /Trả trễ/i });
    fireEvent.click(lateFilterBtn);

    expect(
      screen.getByText('Cơ sở dữ liệu phân tán & SQL Server')
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Giải tích 1 - Giáo trình Đại học GTVT')
    ).not.toBeInTheDocument();

    const receiptBtn = screen.getByRole('button', { name: /Biên lai/i });
    fireEvent.click(receiptBtn);

    expect(screen.getByText(/BIÊN LAI THƯ VIỆN UTH/i)).toBeInTheDocument();
    expect(screen.getByText(/3 ngày × 5\.000 VNĐ\/ngày/i)).toBeInTheDocument();

    const shareBtn = screen.getByRole('button', { name: /Chia sẻ/i });
    fireEvent.click(shareBtn);

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalled();
    });
  });
});
