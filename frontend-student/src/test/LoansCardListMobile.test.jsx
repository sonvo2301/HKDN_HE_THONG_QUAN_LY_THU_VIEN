import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import LoansCardListMobile from '../components/responsive/LoansCardListMobile';
import { borrowApi } from '../services/borrowApi';

vi.mock('../services/borrowApi', () => ({
  borrowApi: {
    getMyLoans: vi.fn().mockResolvedValue([]),
    getMyOrders: vi.fn().mockResolvedValue([]),
    getMyFines: vi.fn().mockResolvedValue([]),
    cancelBorrowOrder: vi.fn().mockResolvedValue({ success: true }),
  },
}));

vi.mock('../services/returnApi', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    MAX_RENEWALS_ALLOWED: 2,
    returnApi: {
      ...actual.returnApi,
      renewBook: vi.fn().mockResolvedValue({ success: true }),
      createReturnTicket: vi.fn().mockResolvedValue({ success: true, ticketCode: 'PT-UTH-2026-999' }),
      getMyReturnTickets: vi.fn().mockResolvedValue([]),
      cancelReturnTicket: vi.fn().mockResolvedValue({ success: true }),
    },
  };
});

describe('LoansCardListMobile Component (TV2 Mobile Web)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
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

  it('shows a data warning instead of reporting an empty account when the API fails', async () => {
    localStorage.setItem('token', 'valid-student-token');
    borrowApi.getMyLoans.mockRejectedValueOnce(new Error('Network Error'));

    render(
      <LoansCardListMobile
        onOpenQrModal={vi.fn()}
        onShowToast={vi.fn()}
        onOpenScheduleReturn={vi.fn()}
      />
    );

    expect(
      await screen.findByText(/Không thể xác minh hồ sơ mượn, phiếu trả hoặc tiền phạt/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Không tìm thấy tài liệu phù hợp với bộ lọc hiện tại.')
    ).not.toBeInTheDocument();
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

    expect(screen.getAllByText(/Đang gom sách/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /^Lịch$/i })).toBeInTheDocument();
  });

  it('displays BR01 unpaid fine warning banner when getMyFines returns UNPAID fines', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    borrowApi.getMyLoans.mockResolvedValueOnce([]);
    borrowApi.getMyFines.mockResolvedValueOnce([
      { id: 9, status: 'UNPAID', totalAmount: 25000 },
    ]);

    render(
      <LoansCardListMobile
        onOpenQrModal={vi.fn()}
        onShowToast={vi.fn()}
        onOpenScheduleReturn={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/khoản quá hạn \/ phạt/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/25\.000 VNĐ/i)).toBeInTheDocument();
  });

  it('supports Select All and Deselect All for active loan cards', async () => {
    borrowApi.getMyLoans.mockResolvedValueOnce([]);
    borrowApi.getMyFines.mockResolvedValueOnce([]);

    render(
      <LoansCardListMobile
        onOpenQrModal={vi.fn()}
        onShowToast={vi.fn()}
        onOpenScheduleReturn={vi.fn()}
      />
    );

    const selectAllBtn = await screen.findByRole('button', { name: /Chọn tất cả \(4\)/i });
    fireEvent.click(selectAllBtn);

    expect(screen.getByText('Đã chọn 4 tài liệu')).toBeInTheDocument();

    const deselectAllBtn = screen.getByRole('button', { name: /Bỏ chọn tất cả \(4\)/i });
    fireEvent.click(deselectAllBtn);

    expect(screen.queryByText('Đã chọn 4 tài liệu')).not.toBeInTheDocument();
  });

  it('deletes expired (overdue) loans with Undo, removes single loan, and removes individual book from pending order', async () => {
    borrowApi.getMyLoans.mockResolvedValueOnce([]);
    borrowApi.getMyFines.mockResolvedValueOnce([]);

    render(
      <LoansCardListMobile
        onOpenQrModal={vi.fn()}
        onShowToast={vi.fn()}
        onOpenScheduleReturn={vi.fn()}
      />
    );

    const overdueQuickBtn = await screen.findByRole('button', { name: /Xóa hết hạn \(1\)/i });
    fireEvent.click(overdueQuickBtn);
    const confirmOverdueBtn = screen.getByRole('button', { name: /Xác nhận xóa \(1\)\?/i });
    fireEvent.click(confirmOverdueBtn);

    await waitFor(() => {
      expect(
        screen.queryByText('Quản trị Logistics và Chuỗi cung ứng toàn cầu')
      ).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Hoàn tác/i }));
    await waitFor(() => {
      expect(
        screen.getByText('Quản trị Logistics và Chuỗi cung ứng toàn cầu')
      ).toBeInTheDocument();
    });

    const removePendingBookBtn = screen.getByRole('button', {
      name: /Xóa sách Nhập môn Trí tuệ nhân tạo & Học máy khỏi đơn/i,
    });
    fireEvent.click(removePendingBookBtn);
    expect(screen.getByText(/Sẵn sàng nhận \(1 cuốn\)/i)).toBeInTheDocument();

    const removeSingleBtn = screen.getByRole('button', {
      name: /Xóa Lập trình Python từ cơ bản đến nâng cao khỏi phiếu mượn/i,
    });
    fireEvent.click(removeSingleBtn);
    fireEvent.click(removeSingleBtn);

    await waitFor(() => {
      expect(
        screen.queryByText('Lập trình Python từ cơ bản đến nâng cao')
      ).not.toBeInTheDocument();
    });
  });

  it('hides sample pending order DH-UTH-2026-089 when authenticated user has empty API data', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    borrowApi.getMyLoans.mockResolvedValueOnce([]);
    borrowApi.getMyOrders.mockResolvedValueOnce([]);
    borrowApi.getMyFines.mockResolvedValueOnce([]);

    render(
      <LoansCardListMobile
        onOpenQrModal={vi.fn()}
        onShowToast={vi.fn()}
        onOpenScheduleReturn={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Không tìm thấy tài liệu phù hợp với bộ lọc hiện tại/i)
      ).toBeInTheDocument();
    });
    expect(screen.queryByText('DH-UTH-2026-089')).not.toBeInTheDocument();
    expect(screen.getByText('Chưa có đơn chờ')).toBeInTheDocument();
  });

  it('excludes RETURNED items when selecting all active loans', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    borrowApi.getMyLoans.mockResolvedValueOnce([
      {
        borrowDetailId: 11,
        bookId: 201,
        orderCode: 'DH-UTH-2026-201',
        orderStatus: 'BORROWED',
        status: 'BORROWED',
        title: 'Sách đang mượn hợp lệ',
        documentCode: 'CNTT-201',
        dueDate: '2099-12-30',
        borrowDate: '2026-12-01',
      },
      {
        borrowDetailId: 12,
        bookId: 202,
        orderCode: 'DH-UTH-2026-202',
        orderStatus: 'BORROWED',
        status: 'RETURNED',
        title: 'Sách đã trả trong cùng đơn',
        documentCode: 'CNTT-202',
        dueDate: '2099-12-30',
        actualReturnDate: '2026-12-08',
        borrowDate: '2026-12-01',
      },
    ]);

    render(
      <LoansCardListMobile
        onOpenQrModal={vi.fn()}
        onShowToast={vi.fn()}
        onOpenScheduleReturn={vi.fn()}
      />
    );

    const selectAllBtn = await screen.findByRole('button', { name: /Chọn tất cả \(1\)/i });
    fireEvent.click(selectAllBtn);

    expect(screen.getByText('Đã chọn 1 tài liệu')).toBeInTheDocument();
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes[1]).toBeDisabled();
    expect(screen.getByText('Đã trả thành công')).toBeInTheDocument();
    expect(screen.getByText('Đã trả: 08/12/2026')).toBeInTheDocument();
  });

  it('batch renews selected eligible active loans without crashing', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    const onShowToast = vi.fn();
    borrowApi.getMyLoans.mockResolvedValueOnce([
      {
        borrowDetailId: 11,
        bookId: 201,
        orderCode: 'DH-UTH-2026-201',
        orderStatus: 'BORROWED',
        status: 'BORROWED',
        title: 'Sách đang mượn hợp lệ',
        documentCode: 'CNTT-201',
        dueDate: '2099-12-30',
        borrowDate: '2026-12-01',
      },
    ]);
    borrowApi.getMyOrders.mockResolvedValueOnce([]);
    borrowApi.getMyFines.mockResolvedValueOnce([]);

    render(
      <LoansCardListMobile
        onOpenQrModal={vi.fn()}
        onShowToast={onShowToast}
        onOpenScheduleReturn={vi.fn()}
      />
    );

    const selectAllBtn = await screen.findByRole('button', { name: /Chọn tất cả \(1\)/i });
    fireEvent.click(selectAllBtn);

    const batchRenewBtn = screen.getAllByRole('button', { name: /^Gia hạn$/i })[0];
    fireEvent.click(batchRenewBtn);

    await waitFor(() => {
      expect(screen.getByText('Chọn hình thức gia hạn sách')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Gia hạn Online \(10\.000đ\/cuốn\)/i })).toBeInTheDocument();
      expect(screen.getAllByText('Sách đang mượn hợp lệ').length).toBeGreaterThanOrEqual(2);
    });
  });
});
