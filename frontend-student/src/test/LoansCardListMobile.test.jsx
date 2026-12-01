import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import LoansCardListMobile from '../components/responsive/LoansCardListMobile';
import { borrowApi } from '../services/borrowApi';

vi.mock('../services/borrowApi', () => ({
  borrowApi: {
    getMyLoans: vi.fn(),
    getMyOrders: vi.fn().mockResolvedValue([]),
    cancelBorrowOrder: vi.fn().mockResolvedValue({ success: true }),
  },
}));

vi.mock('../services/returnApi', () => ({
  MAX_RENEWALS_ALLOWED: 2,
  returnApi: {
    renewBook: vi.fn().mockResolvedValue({ success: true }),
    createReturnTicket: vi.fn().mockResolvedValue({ success: true, ticketCode: 'PT-UTH-2026-999' }),
    getMyReturnTickets: vi.fn().mockResolvedValue([]),
  },
}));

describe('LoansCardListMobile Component (TV2 Mobile Web)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('displays Skeleton Loading while fetching loans and falls back to INITIAL_LOANS when API returns empty', async () => {
    borrowApi.getMyLoans.mockResolvedValueOnce([]);

    const { container } = render(
      <LoansCardListMobile
        onOpenQrModal={vi.fn()}
        onShowToast={vi.fn()}
        onOpenScheduleReturn={vi.fn()}
      />
    );

    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);

    await waitFor(() => {
      expect(
        screen.getByText('Lập trình Python từ cơ bản đến nâng cao')
      ).toBeInTheDocument();
    });
  });

  it('filters loans by search query and supports 2-tap pending order cancellation', async () => {
    borrowApi.getMyLoans.mockResolvedValueOnce([]);
    const onShowToast = vi.fn();

    render(
      <LoansCardListMobile
        onOpenQrModal={vi.fn()}
        onShowToast={onShowToast}
        onOpenScheduleReturn={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByText('Lập trình Python từ cơ bản đến nâng cao')
      ).toBeInTheDocument();
    });

    const searchInput = screen.getByPlaceholderText(/Tìm tên sách, mã sách/i);
    fireEvent.change(searchInput, { target: { value: 'Kinh tế học vi mô' } });

    expect(screen.getByText('Kinh tế học vi mô ứng dụng')).toBeInTheDocument();
    expect(
      screen.queryByText('Lập trình Python từ cơ bản đến nâng cao')
    ).not.toBeInTheDocument();

    // 2-tap cancel pending Pick & Go order
    const cancelBtn = screen.getByRole('button', { name: /Hủy đơn/i });
    fireEvent.click(cancelBtn);
    const confirmCancelBtn = screen.getByRole('button', { name: /Xác nhận hủy\?/i });
    fireEvent.click(confirmCancelBtn);

    await waitFor(() => {
      expect(screen.queryByText('DH-UTH-2026-089')).not.toBeInTheDocument();
    });
  });

  it('displays PROCESSING orders from backend with real orderCode in Pick & Go banner and .ics button', async () => {
    borrowApi.getMyLoans.mockResolvedValueOnce([]);
    borrowApi.getMyOrders.mockResolvedValueOnce([
      {
        id: 505,
        orderCode: 'DH-UTH-REAL-505',
        status: 'PROCESSING',
        campus: 'Cơ sở 1 - Võ Oanh',
        pickupDate: '2026-12-02',
        books: [{ title: 'Mạng máy tính', code: 'CNTT-NET-505' }],
      },
    ]);

    render(
      <LoansCardListMobile
        onOpenQrModal={vi.fn()}
        onShowToast={vi.fn()}
        onOpenScheduleReturn={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('DH-UTH-REAL-505').length).toBeGreaterThanOrEqual(2);
    });

    expect(screen.getByText(/Đang gom sách/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Lịch$/i })).toBeInTheDocument();
  });
});
