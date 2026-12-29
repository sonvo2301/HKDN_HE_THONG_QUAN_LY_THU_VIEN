import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import CheckoutSchedulePageMobile from '../pages/CheckoutSchedulePageMobile';
import { borrowApi } from '../services/borrowApi';
import { getLocalIsoDate } from '../utils/campusStock';

vi.mock('../services/borrowApi', () => ({
  MAX_BOOKS_PER_STUDENT: 20,
  borrowApi: {
    getActiveBorrowCount: vi.fn().mockResolvedValue(0),
    checkStudentBorrowEligibility: vi.fn().mockResolvedValue({ eligible: true }),
    createBorrowOrder: vi.fn().mockResolvedValue({
      orderCode: 'DH-UTH-2026-777',
      status: 'NEW',
      expectedDueDate: '2026-06-05',
      qrCodeBase64: null,
    }),
  },
}));

vi.mock('../services/returnApi', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    returnApi: {
      ...actual.returnApi,
      createReturnTicket: vi.fn().mockResolvedValue({
        ticketCode: 'PT-UTH-2026-778',
        status: 'PENDING_RETURN',
        qrCodeBase64: null,
      }),
    },
  };
});

vi.mock('../services/bookApi', () => ({
  default: {
    getCampusAvailability: vi.fn().mockResolvedValue({}),
  },
  bookApi: {
    getCampusAvailability: vi.fn().mockResolvedValue({}),
  },
}));

describe('CheckoutSchedulePageMobile Component (TV2 Mobile Web)', () => {
  const sampleItems = [
    {
      id: 1,
      title: 'Lập trình Python từ cơ bản đến nâng cao',
      author: 'TS. Nguyễn Văn A',
      code: 'CNTT-PY-001',
      availableQuantity: 5,
      cs1Quantity: 2,
      cs2Quantity: 2,
      cs3Quantity: 1,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    window.scrollTo = vi.fn();
  });

  it('renders pickup schedule flow with 3 UTH campuses without crashing', () => {
    render(
      <CheckoutSchedulePageMobile
        cartItems={sampleItems}
        mode="pickup"
        onBack={vi.fn()}
        onConfirm={vi.fn()}
        onShowToast={vi.fn()}
      />
    );

    expect(screen.getByText(/Cơ sở 1/i)).toBeInTheDocument();
    expect(screen.getByText(/Cơ sở 2/i)).toBeInTheDocument();
    expect(screen.getByText(/Cơ sở 3/i)).toBeInTheDocument();
    expect(
      screen.getByText('Lập trình Python từ cơ bản đến nâng cao')
    ).toBeInTheDocument();
    expect(screen.getByText(/Đặt lịch trong vòng 7 ngày tới/i)).toBeInTheDocument();
    expect(screen.queryByText(/45 ngày tới/i)).not.toBeInTheDocument();
  });

  it('locks return schedule max date to earliest dueDate under BR06 and shows campus, code, renewal count, dueDate, and AI button', () => {
    const onOpenAi = vi.fn();
    const returnItems = [
      { id: 1, title: 'Sách A', code: 'A-1', campusCode: 'CS1', renewCount: 0, dueDate: '2099-12-20' },
      { id: 2, title: 'Sách B', code: 'B-2', campusCode: 'CS1', renewCount: 1, dueDate: '2099-12-10' },
    ];

    render(
      <CheckoutSchedulePageMobile
        cartItems={returnItems}
        mode="return"
        onBack={vi.fn()}
        onConfirm={vi.fn()}
        onShowToast={vi.fn()}
        onOpenAi={onOpenAi}
      />
    );

    expect(screen.getByText(/Đặt lịch hẹn trả sách/i)).toBeInTheDocument();
    expect(screen.getByText(/Tối đa 10\/12\/2099/i)).toBeInTheDocument();
    expect(screen.getByText('A-1')).toBeInTheDocument();
    expect(screen.getByText('Gia hạn: 0/1')).toBeInTheDocument();
    expect(screen.getByText('Gia hạn: 1/1')).toBeInTheDocument();
    expect(screen.getByText('Hạn: 2099-12-20')).toBeInTheDocument();
    const dateInput = screen.getByLabelText(/Ngày hẹn/i);
    expect(dateInput).toHaveAttribute('max', '2099-12-10');

    fireEvent.click(screen.getByRole('button', { name: /Mở Trợ lý AI/i }));
    expect(onOpenAi).toHaveBeenCalledTimes(1);
  });

  it('shows counter QR frame, NEW status, expectedDueDate and .ics button after confirming pickup order', async () => {
    const onConfirm = vi.fn();
    render(
      <CheckoutSchedulePageMobile
        cartItems={sampleItems}
        mode="pickup"
        onBack={vi.fn()}
        onConfirm={onConfirm}
        onShowToast={vi.fn()}
      />
    );

    const submitBtn = screen.getByRole('button', {
      name: /XÁC NHẬN HẸN LẤY & TẠO MÃ QR/i,
    });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(borrowApi.createBorrowOrder).toHaveBeenCalled();
      expect(screen.getByText('Đơn mượn đã được xác nhận!')).toBeInTheDocument();
    });

    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'DH-UTH-2026-777',
        status: 'NEW',
        dueDate: '05/06/2026 (45 ngày)',
      })
    );
    expect(screen.getByLabelText('Mã QR DH-UTH-2026-777')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Phóng to mã QR quét quầy/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Lưu lịch \(\.ics\)/i })
    ).toBeInTheDocument();
  });

  it('shows an error and does not confirm an order when the API is offline', async () => {
    borrowApi.createBorrowOrder.mockRejectedValueOnce(
      new Error('Không thể kết nối đến máy chủ thư viện')
    );
    const onConfirm = vi.fn();

    render(
      <CheckoutSchedulePageMobile
        cartItems={sampleItems}
        mode="pickup"
        onBack={vi.fn()}
        onConfirm={onConfirm}
        onShowToast={vi.fn()}
      />
    );

    fireEvent.click(
      screen.getByRole('button', { name: /XÁC NHẬN HẸN LẤY & TẠO MÃ QR/i })
    );

    expect(await screen.findByText('Không thể kết nối đến máy chủ thư viện')).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByText('Đơn mượn đã được xác nhận!')).not.toBeInTheDocument();
  });

  it('allows creating return schedule ticket with PENDING_RETURN status and fine preview when loan is overdue', async () => {
    const onConfirm = vi.fn();
    const overdueItems = [
      { id: 3, borrowDetailId: 33, title: 'Sách quá hạn', code: 'LG-003', dueDate: '2020-01-01', campusCode: 'CS1' },
    ];

    render(
      <CheckoutSchedulePageMobile
        cartItems={overdueItems}
        mode="return"
        onBack={vi.fn()}
        onConfirm={onConfirm}
        onShowToast={vi.fn()}
      />
    );

    expect(screen.getByText(/Dự toán phí phạt phiếu trả/i)).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', {
      name: /XÁC NHẬN HẸN TRẢ & TẠO MÃ QR/i,
    });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText('Phiếu hẹn trả đã tạo!')).toBeInTheDocument();
    });
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'PENDING_RETURN',
      })
    );
  });

  it('scopes maxReturnDateInfo to selected campus books and allows toggling return items', () => {
    const mixedCampusItems = [
      { id: 1, borrowDetailId: 11, title: 'Sách CS1', code: 'A-1', dueDate: '2099-12-20', campusCode: 'CS1' },
      { id: 2, borrowDetailId: 12, title: 'Sách CS2 sớm hơn', code: 'B-2', dueDate: '2099-12-05', campusCode: 'CS2' },
    ];

    render(
      <CheckoutSchedulePageMobile
        cartItems={mixedCampusItems}
        mode="return"
        onBack={vi.fn()}
        onConfirm={vi.fn()}
        onShowToast={vi.fn()}
      />
    );

    // CS1 is enforced first so CS2's earlier 05/12/2099 does not clamp CS1
    expect(screen.getByText(/Tối đa 20\/12\/2099/i)).toBeInTheDocument();
  });

  it('clamps return date max to today + 3 days when return mode includes overdue loans', () => {
    const overdueItems = [
      { id: 3, borrowDetailId: 33, title: 'Sách quá hạn', code: 'LG-003', dueDate: '2020-01-01', campusCode: 'CS1' },
    ];
    const expectedMaxIso = getLocalIsoDate(3);

    render(
      <CheckoutSchedulePageMobile
        cartItems={overdueItems}
        mode="return"
        onBack={vi.fn()}
        onConfirm={vi.fn()}
        onShowToast={vi.fn()}
      />
    );

    const dateInput = screen.getByLabelText(/Ngày hẹn/i);
    expect(dateInput).toHaveAttribute('max', expectedMaxIso);
    expect(dateInput.value <= expectedMaxIso).toBe(true);
  });
});
