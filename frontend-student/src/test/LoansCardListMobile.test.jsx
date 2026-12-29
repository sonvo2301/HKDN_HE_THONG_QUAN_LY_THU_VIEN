import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import LoansCardListMobile from '../components/responsive/LoansCardListMobile';
import { borrowApi } from '../services/borrowApi';
import paymentApi from '../services/paymentApi';
import { getLocalIsoDate } from '../utils/campusStock';

vi.mock('../services/paymentApi', () => {
  const mockPaymentApi = {
    getMyStudentCardQr: vi.fn().mockResolvedValue({
      fullName: 'Nguyễn Văn An',
      studentCode: '225112000123',
      dataUri: 'data:image/png;base64,FAKEQR',
    }),
    createOnlineRenewalQr: vi.fn(),
    getOnlineRenewalStatus: vi.fn(),
    confirmOnlineRenewal: vi.fn(),
  };
  return {
    default: mockPaymentApi,
    paymentApi: mockPaymentApi,
  };
});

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
    MAX_RENEWALS_ALLOWED: 1,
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
      expect(screen.getAllByText('DH-UTH-REAL-505').length).toBeGreaterThanOrEqual(1);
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

  it('opens return schedule modal from header Hẹn trả sách button and supports selecting books inside modal', async () => {
    borrowApi.getMyLoans.mockResolvedValueOnce([]);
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
        screen.getByText('Lập trình Python từ cơ bản đến nâng cao')
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Hẹn trả sách/i }));
    expect(
      await screen.findByRole('dialog', { name: /Đặt lịch hẹn trả sách/i })
    ).toBeInTheDocument();
  });

  it('does not render client-side delete loan buttons and keeps pending order book removal working', async () => {
    borrowApi.getMyLoans.mockResolvedValueOnce([]);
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
        screen.getByText('Quản trị Logistics và Chuỗi cung ứng toàn cầu')
      ).toBeInTheDocument();
    });

    expect(
      screen.queryByRole('button', { name: /Xóa hết hạn/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Xóa .* khỏi phiếu mượn/i })
    ).not.toBeInTheDocument();

    const removePendingBookBtn = screen.getByRole('button', {
      name: /Xóa sách Nhập môn Trí tuệ nhân tạo & Học máy khỏi đơn/i,
    });
    fireEvent.click(removePendingBookBtn);
    expect(screen.getByText(/Sẵn sàng nhận \(1 cuốn\)/i)).toBeInTheDocument();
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
    expect(screen.queryByText(/Đơn chờ nhận & Phiếu hẹn trả/i)).not.toBeInTheDocument();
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

    await waitFor(() => {
      expect(screen.getByText('Sách đang mượn hợp lệ')).toBeInTheDocument();
      expect(screen.getByText('Đã trả: 08/12/2026')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Hẹn trả sách/i }));
    const dialog = await screen.findByRole('dialog', { name: /Đặt lịch hẹn trả sách/i });
    const checkboxes = dialog.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes.length).toBe(1);
    expect(dialog.textContent).toContain('Sách đang mượn hợp lệ');
    expect(dialog.textContent).not.toContain('Sách đã trả trong cùng đơn');
  });

  it('batch renews selected eligible active loans (+45 ngày) via RenewBooksModal and closes on Escape', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    const onShowToast = vi.fn();
    const onModalOpenChange = vi.fn();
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
        onModalOpenChange={onModalOpenChange}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Sách đang mượn hợp lệ')).toBeInTheDocument();
    });

    const batchRenewBtn = screen.getByRole('button', { name: /Gia hạn sách/i });
    fireEvent.click(batchRenewBtn);

    await waitFor(() => {
      expect(screen.getByText('Chọn hình thức gia hạn sách')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Gia hạn Online \(10\.000đ\/cuốn\)/i })).toBeInTheDocument();
      expect(screen.getAllByText('Sách đang mượn hợp lệ').length).toBeGreaterThanOrEqual(2);
      expect(onModalOpenChange).toHaveBeenCalledWith(true);
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByText('Chọn hình thức gia hạn sách')).not.toBeInTheDocument();
      expect(onModalOpenChange).toHaveBeenLastCalledWith(false);
    });
  });

  it('opens return schedule modal with accessible label Đặt lịch hẹn trả sách', async () => {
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
    ]);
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
      expect(screen.getByText('Sách đang mượn hợp lệ')).toBeInTheDocument();
    });

    const scheduleBtn = screen.getByRole('button', { name: /Hẹn trả sách/i });
    fireEvent.click(scheduleBtn);

    expect(
      await screen.findByRole('dialog', { name: /Đặt lịch hẹn trả sách/i })
    ).toBeInTheDocument();
  });

  it('clamps overdue-only return appointmentDate within [today, today + 3 days] and omits onOpenOverdueFineQr when unpaidFines > 0 without overdueLoans', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    const todayIso = getLocalIsoDate(0);
    const maxOverdueIso = getLocalIsoDate(3);

    borrowApi.getMyLoans.mockResolvedValueOnce([
      {
        borrowDetailId: 91,
        bookId: 301,
        orderCode: 'DH-UTH-2026-301',
        orderStatus: 'BORROWED',
        status: 'OVERDUE',
        title: 'Sách quá hạn cần hẹn trả',
        documentCode: 'LG-301',
        dueDate: '2020-01-01',
        borrowDate: '2019-11-15',
      },
    ]);
    borrowApi.getMyOrders.mockResolvedValueOnce([]);
    borrowApi.getMyFines.mockResolvedValueOnce([]);

    const { unmount } = render(
      <LoansCardListMobile
        onOpenQrModal={vi.fn()}
        onShowToast={vi.fn()}
        onOpenScheduleReturn={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Sách quá hạn cần hẹn trả')).toBeInTheDocument();
    });

    const scheduleBtn = screen.getByRole('button', { name: /Hẹn trả sách/i });
    fireEvent.click(scheduleBtn);

    const dialog = await screen.findByRole('dialog', { name: /Đặt lịch hẹn trả sách/i });
    const checkbox = dialog.querySelector('input[type="checkbox"]');
    fireEvent.click(checkbox);
    const dateInput = dialog.querySelector('input[type="date"]');
    expect(dateInput).toHaveAttribute('min', todayIso);
    expect(dateInput).toHaveAttribute('max', maxOverdueIso);
    expect(dateInput.value >= todayIso && dateInput.value <= maxOverdueIso).toBe(true);

    unmount();

    // Case 2: unpaidFines > 0 but overdueLoans.length === 0
    borrowApi.getMyLoans.mockResolvedValueOnce([
      {
        borrowDetailId: 92,
        bookId: 302,
        orderCode: 'DH-UTH-2026-302',
        orderStatus: 'BORROWED',
        status: 'BORROWED',
        title: 'Sách trong hạn nhưng tài khoản nợ phạt quầy',
        documentCode: 'CNTT-302',
        dueDate: '2099-12-30',
        borrowDate: '2026-12-01',
      },
    ]);
    borrowApi.getMyOrders.mockResolvedValueOnce([]);
    borrowApi.getMyFines.mockResolvedValueOnce([
      { id: 77, status: 'UNPAID', totalAmount: 30000 },
    ]);

    render(
      <LoansCardListMobile
        onOpenQrModal={vi.fn()}
        onShowToast={vi.fn()}
        onOpenScheduleReturn={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/30\.000 VNĐ/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Gia hạn sách/i }));

    await waitFor(() => {
      expect(screen.getByText('Chọn hình thức gia hạn sách')).toBeInTheDocument();
      expect(
        screen.getByText(/Bạn đang có sách quá hạn chưa thanh toán phạt/i)
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('button', { name: /Đóng phạt quá hạn qua QR/i })
    ).not.toBeInTheDocument();
  });

  it('renders return schedule modal via Portal with document code, renewal count, due date, and time slot chevron', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    borrowApi.getMyLoans.mockResolvedValueOnce([
      {
        borrowDetailId: 51,
        bookId: 501,
        orderCode: 'OD-UTH-2026-501',
        orderStatus: 'BORROWED',
        status: 'BORROWED',
        title: 'Giáo trình Mạng máy tính nâng cao và Bảo mật hệ thống',
        documentCode: 'CNTT-NET-501',
        renewalCount: 0,
        dueDate: '2099-12-20',
        borrowDate: '2026-11-05',
      },
    ]);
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
        screen.getByText('Giáo trình Mạng máy tính nâng cao và Bảo mật hệ thống')
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Hẹn trả sách/i }));

    const dialog = await screen.findByRole('dialog', { name: /Đặt lịch hẹn trả sách/i });
    expect(dialog.parentElement).toBe(document.body);
    expect(dialog.className).toContain('fixed');
    expect(dialog.className).toContain('z-[80]');
    expect(dialog.className).toContain('h-[100dvh]');

    // Không dùng "Đơn OD-..." mà hiện mã tài liệu + lượt gia hạn + hạn trả
    expect(dialog.textContent).not.toContain('Đơn OD-UTH-2026-501');
    expect(dialog.textContent).toContain('CNTT-NET-501');
    expect(dialog.textContent).toContain('Gia hạn: 0/1');
    expect(dialog.textContent).toContain('Hạn: 20/12/2099');

    // Ô khung giờ có appearance-none + icon mũi tên xuống bên phải
    const timeSelect = dialog.querySelector('select');
    expect(timeSelect).toBeTruthy();
    expect(timeSelect.className).toContain('appearance-none');
    expect(timeSelect.parentElement.querySelector('svg')).toBeTruthy();
  });

  it('renders desk renewal tab without blue MÃ QR SINH VIÊN label and places fullName + MSSV in one black-text row without teal box', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    paymentApi.getMyStudentCardQr.mockResolvedValueOnce({
      fullName: 'Trần Minh Quân',
      studentCode: '225112009999',
      dataUri: 'data:image/png;base64,FAKEQR',
    });
    borrowApi.getMyLoans.mockResolvedValueOnce([
      {
        borrowDetailId: 61,
        bookId: 601,
        orderCode: 'DH-UTH-2026-601',
        orderStatus: 'BORROWED',
        status: 'BORROWED',
        title: 'Kỹ thuật lập trình C++',
        documentCode: 'CNTT-CPP-601',
        dueDate: '2099-12-30',
        borrowDate: '2026-12-01',
      },
    ]);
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
      expect(screen.getByText('Kỹ thuật lập trình C++')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Gia hạn sách/i }));
    fireEvent.click(screen.getByRole('button', { name: /Gia hạn trực tiếp tại quầy/i }));

    await waitFor(() => {
      expect(paymentApi.getMyStudentCardQr).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Trần Minh Quân')).toBeInTheDocument();
      expect(screen.getByText('MSSV: 225112009999')).toBeInTheDocument();
    });

    expect(screen.queryByText(/^Mã QR sinh viên$/i)).not.toBeInTheDocument();

    const nameEl = screen.getByText('Trần Minh Quân');
    const mssvEl = screen.getByText('MSSV: 225112009999');
    expect(nameEl.parentElement).toBe(mssvEl.parentElement);
    expect(nameEl.parentElement.className).toContain('flex-nowrap');
    expect(nameEl.className).toContain('text-slate-900');
    expect(nameEl.className).toContain('truncate');
    expect(mssvEl.className).toContain('text-slate-900');
    expect(mssvEl.className).toContain('whitespace-nowrap');
    expect(mssvEl.className).not.toContain('bg-teal-50');
    expect(mssvEl.className).not.toContain('border-teal-200');
    const separatorEl = nameEl.parentElement.querySelector('[aria-hidden="true"]');
    expect(separatorEl?.className).toContain('text-slate-900');
  });

  it('falls back to stored student profile in desk renewal tab when QR API fails', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    localStorage.setItem(
      'user',
      JSON.stringify({ fullName: 'Lê Hoàng Nam', studentId: '225112008888' })
    );
    paymentApi.getMyStudentCardQr.mockRejectedValueOnce(new Error('QR offline'));
    borrowApi.getMyLoans.mockResolvedValueOnce([
      {
        borrowDetailId: 62,
        bookId: 602,
        orderCode: 'DH-UTH-2026-602',
        orderStatus: 'BORROWED',
        status: 'BORROWED',
        title: 'Nhập môn Hệ điều hành',
        documentCode: 'CNTT-OS-602',
        dueDate: '2099-12-30',
        borrowDate: '2026-12-01',
      },
    ]);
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
      expect(screen.getByText('Nhập môn Hệ điều hành')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Gia hạn sách/i }));
    fireEvent.click(screen.getByRole('button', { name: /Gia hạn trực tiếp tại quầy/i }));

    await waitFor(() => {
      expect(screen.getByText('Lê Hoàng Nam')).toBeInTheDocument();
      expect(screen.getByText('MSSV: 225112008888')).toBeInTheDocument();
    });
  });
});
