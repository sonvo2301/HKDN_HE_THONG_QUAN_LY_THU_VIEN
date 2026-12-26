import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import LoanHistoryPage from '../pages/LoanHistoryPage';
import { borrowApi } from '../services/borrowApi';

vi.mock('../services/borrowApi', () => ({
  borrowApi: {
    getMyOrders: vi.fn(),
    getMyFines: vi.fn().mockResolvedValue([]),
  },
}));

describe('LoanHistoryPage Component (TV2 Mobile Web)', () => {
  const originalShare = navigator.share;
  const originalClipboard = navigator.clipboard;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: originalShare,
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      writable: true,
      value: originalClipboard,
    });
  });

  it('shows an empty history when the API returns no orders', async () => {
    borrowApi.getMyOrders.mockResolvedValueOnce([]);

    const { container } = render(
      <LoanHistoryPage onBorrowAgain={vi.fn()} onShowToast={vi.fn()} />
    );

    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);

    await waitFor(() => {
      expect(screen.getByText('Chưa có bản ghi lịch sử phù hợp.')).toBeInTheDocument();
    });
    expect(screen.queryByText('Giải tích 1 - Giáo trình Đại học GTVT')).not.toBeInTheDocument();
  });

  it('filters history records by status (LATE) and opens/shares electronic receipt modal', async () => {
    borrowApi.getMyOrders.mockResolvedValueOnce([
      {
        id: 61,
        orderCode: 'PM-UTH-2026-061',
        status: 'RETURNED',
        borrowDetails: [{
          id: 601,
          status: 'RETURNED',
          dueDate: '2026-10-24',
          actualReturnDate: '2026-10-23T09:00:00',
          book: { title: 'Giải tích 1 - Giáo trình Đại học GTVT', documentCode: 'CB-GT1-012' },
        }],
      },
      {
        id: 48,
        orderCode: 'PM-UTH-2026-048',
        status: 'RETURNED',
        borrowDetails: [{
          id: 480,
          status: 'RETURNED',
          dueDate: '2026-10-06',
          actualReturnDate: '2026-10-09T10:00:00',
          book: { title: 'Cơ sở dữ liệu phân tán & SQL Server', documentCode: 'CNTT-DB-009' },
        }],
      },
    ]);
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

  it('displays actualReturnTime from API orders and BR01 unpaid fine alert banner', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    borrowApi.getMyOrders.mockResolvedValueOnce([
      {
        id: 77,
        orderCode: 'DH-UTH-77',
        status: 'RETURNED',
        borrowDetails: [
          {
            id: 701,
            status: 'RETURNED',
            dueDate: '2026-12-20',
            actualReturnDate: '2026-12-08T14:35:00',
            book: {
              id: 5,
              title: 'Mạng máy tính UTH',
              documentCode: 'CNTT-NET-005',
              author: 'TS. Nguyễn Hải',
            },
          },
        ],
      },
    ]);
    borrowApi.getMyFines.mockResolvedValueOnce([
      { id: 1, status: 'UNPAID', totalAmount: 15000 },
    ]);

    const onNavigateLoans = vi.fn();
    render(
      <LoanHistoryPage
        onBorrowAgain={vi.fn()}
        onShowToast={vi.fn()}
        onNavigateLoans={onNavigateLoans}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Mạng máy tính UTH')).toBeInTheDocument();
    });
    expect(screen.getByText(/08\/12\/2026 · 14:35/i)).toBeInTheDocument();
    expect(screen.getByText(/lượt \(100%\)/i)).toBeInTheDocument();
    expect(screen.getByText('Dư nợ phạt hiện tại')).toBeInTheDocument();
    expect(screen.getByText('Cần nộp phạt (BR01)')).toBeInTheDocument();
    expect(
      screen.getByText(/Đang còn khoản phạt chưa thanh toán: 15\.000 VNĐ/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Mở Phiếu mượn/i }));
    expect(onNavigateLoans).toHaveBeenCalledTimes(1);
  });

  it('supports IN_PROGRESS status, hides Mượn lại on CANCELLED/IN_PROGRESS, and filters by campus', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    borrowApi.getMyOrders.mockResolvedValueOnce([
      {
        id: 'H-88',
        orderCode: 'DH-UTH-88',
        status: 'IN_PROGRESS',
        title: 'Kinh tế Vận tải CS2',
        code: 'KT-801',
        author: 'TS. Trần B',
        campus: 'Cơ sở 2 - Thủ Đức',
        campusCode: 'CS2',
        actualReturnDate: '—',
      },
      {
        id: 89,
        orderCode: 'DH-UTH-89',
        status: 'CANCELLED',
        pickupCampus: 'CS1',
        borrowDetails: [
          {
            id: 802,
            status: 'CANCELLED',
            book: {
              id: 9,
              title: 'Đơn đã hủy CS1',
              documentCode: 'CB-802',
              author: 'TS. Lê C',
            },
          },
        ],
      },
    ]);

    render(<LoanHistoryPage onBorrowAgain={vi.fn()} onShowToast={vi.fn()} />);

    expect(await screen.findByText('Kinh tế Vận tải CS2')).toBeInTheDocument();
    expect(screen.getByText('Đang xử lý / Mượn')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mượn lại/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /CS2 · Thủ Đức/i }));
    expect(screen.getByText('Kinh tế Vận tải CS2')).toBeInTheDocument();
    expect(screen.queryByText('Đơn đã hủy CS1')).not.toBeInTheDocument();
  });
});
