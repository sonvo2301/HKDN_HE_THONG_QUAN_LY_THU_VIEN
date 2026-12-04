import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import LoanHistoryTableViewPC from '../components/responsive/LoanHistoryTableViewPC';
import borrowApi from '../services/borrowApi';

vi.mock('../services/borrowApi', () => ({
  default: {
    getMyOrders: vi.fn(),
    getMyFines: vi.fn(),
  },
}));

describe('LoanHistoryTableViewPC Component (TV3 Desktop Web)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('tính tỷ lệ đúng hạn an toàn (không bị Infinity%) và hiển thị đúng dư nợ phạt thật từ API', async () => {
    borrowApi.getMyOrders.mockResolvedValueOnce([
      {
        id: 1,
        orderCode: 'OD-20261110-0001',
        status: 'RETURNED',
        pickupDate: '2026-11-01',
        updatedAt: '2026-11-10T09:00:00',
        borrowDetails: [
          {
            dueDate: '2026-11-15',
            actualReturnDate: '2026-11-10T09:00:00',
            status: 'RETURNED',
            book: { id: 10, title: 'Giáo trình Giải tích', documentCode: 'CB-01' },
          },
        ],
      },
    ]);
    borrowApi.getMyFines.mockResolvedValueOnce([
      { id: 1, status: 'UNPAID', totalAmount: 25000 },
    ]);

    render(<LoanHistoryTableViewPC onBorrowAgain={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('Giáo trình Giải tích')).toBeInTheDocument();
    });

    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.queryByText(/Infinity/i)).not.toBeInTheDocument();
    expect(screen.getByText(/25\.000 đ/)).toBeInTheDocument();
    expect(screen.getByText('Cần nộp phạt (BR01)')).toBeInTheDocument();
  });

  it('mở modal Biên nhận điện tử và gọi onBorrowAgain khi bấm Mượn lại', async () => {
    borrowApi.getMyOrders.mockResolvedValueOnce([]);
    borrowApi.getMyFines.mockResolvedValueOnce([]);
    const onBorrowAgain = vi.fn();

    render(<LoanHistoryTableViewPC onBorrowAgain={onBorrowAgain} />);

    await waitFor(() => {
      expect(borrowApi.getMyOrders).toHaveBeenCalled();
    });

    const receiptBtns = screen.getAllByRole('button', { name: /Biên lai/i });
    fireEvent.click(receiptBtns[0]);
    expect(screen.getByText('Biên Nhận Mượn Trả Tài Liệu')).toBeInTheDocument();

    const closeBtn = screen.getByRole('button', { name: /^Đóng$/i });
    fireEvent.click(closeBtn);

    const borrowAgainBtns = screen.getAllByRole('button', { name: /Mượn lại/i });
    fireEvent.click(borrowAgainBtns[0]);
    expect(onBorrowAgain).toHaveBeenCalledTimes(1);
  });
});
