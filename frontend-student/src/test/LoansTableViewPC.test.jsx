import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import LoansTableViewPC from '../components/responsive/LoansTableViewPC';
import borrowApi from '../services/borrowApi';
import returnApi from '../services/returnApi';

vi.mock('../services/borrowApi', () => ({
  default: {
    getMyLoans: vi.fn(),
    getMyOrders: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../services/returnApi', () => ({
  MAX_RENEWALS_ALLOWED: 2,
  computeConsolidatedReturnFinePreview: vi.fn(() => ({
    totalAmount: 0,
    accountFineAmount: 0,
    selectedLateFineAmount: 0,
    selectedDamageFeeAmount: 0,
  })),
  computeLoanOverdueForDate: vi.fn(() => ({
    overdueDays: 0,
    fineAmount: 0,
    todayOverdueDays: 0,
    extraDays: 0,
  })),
  default: {
    renewBook: vi.fn(),
    createReturnTicket: vi.fn(),
  },
}));

describe('LoansTableViewPC Component (TV3 Desktop Web)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    borrowApi.getMyLoans.mockResolvedValue([]);
  });

  it('hiển thị KPI và danh sách sách đang mượn với nút gia hạn cho sách hợp lệ và khóa sách quá hạn (BR03)', async () => {
    render(<LoansTableViewPC onOpenQrModal={vi.fn()} onShowToast={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getAllByText('Lập trình Python từ cơ bản đến nâng cao').length).toBeGreaterThan(0);
    });

    expect(screen.getAllByText('Quản trị Logistics và Chuỗi cung ứng toàn cầu').length).toBeGreaterThan(0);

    const renewButtons = screen.getAllByRole('button', { name: /Gia hạn/i });
    expect(renewButtons.length).toBeGreaterThan(0);

    const overdueBtn = screen.getByRole('button', { name: /^Quá hạn$/i });
    expect(overdueBtn).toBeDisabled();
  });

  it('gọi returnApi.renewBook và cập nhật hạn trả mới từ API khi bấm Gia hạn', async () => {
    returnApi.renewBook.mockResolvedValueOnce({
      success: true,
      newDueDate: '2026-12-20',
      renewalCount: 1,
    });
    const onShowToast = vi.fn();

    render(<LoansTableViewPC onOpenQrModal={vi.fn()} onShowToast={onShowToast} />);

    await waitFor(() => {
      expect(screen.getAllByText('Lập trình Python từ cơ bản đến nâng cao').length).toBeGreaterThan(0);
    });

    const activeRenewBtns = screen
      .getAllByRole('button', { name: /Gia hạn/i })
      .filter((btn) => !btn.disabled);

    fireEvent.click(activeRenewBtns[0]);

    await waitFor(() => {
      expect(returnApi.renewBook).toHaveBeenCalled();
      expect(screen.getAllByText('20/12/2026').length).toBeGreaterThan(0);
      expect(onShowToast).toHaveBeenCalledWith(expect.stringContaining('Gia hạn thành công'));
    });
  });

  it('mở modal hẹn trả sách (BR06) và hiển thị các sách đang mượn để chọn bên trong modal', async () => {
    render(<LoansTableViewPC onOpenQrModal={vi.fn()} onShowToast={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getAllByText('Lập trình Python từ cơ bản đến nâng cao').length).toBeGreaterThan(0);
    });

    expect(screen.queryAllByRole('checkbox').length).toBe(0);

    const scheduleBtn = screen.getByRole('button', { name: /Tạo phiếu hẹn trả/i });
    fireEvent.click(scheduleBtn);

    expect(screen.getByText('Đặt Lịch Hẹn Trả Sách Trực Tuyến')).toBeInTheDocument();

    const modalCheckboxes = screen.getAllByRole('checkbox');
    expect(modalCheckboxes.length).toBeGreaterThan(0);
    fireEvent.click(modalCheckboxes[0]);
    expect(modalCheckboxes[0]).toBeChecked();
  });
});
