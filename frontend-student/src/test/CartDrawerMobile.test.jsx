import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import CartDrawerMobile from '../components/responsive/CartDrawerMobile';
import borrowApi from '../services/borrowApi';

vi.mock('../services/borrowApi', () => ({
  MAX_BOOKS_PER_STUDENT: 20,
  default: {
    getActiveBorrowCount: vi.fn().mockResolvedValue(0),
    checkStudentBorrowEligibility: vi.fn().mockResolvedValue({ eligible: true }),
    createBorrowOrder: vi.fn(),
  },
}));

vi.mock('../services/bookApi', () => ({
  default: {
    getCampusAvailability: vi.fn().mockResolvedValue({}),
  },
  bookApi: {
    getCampusAvailability: vi.fn().mockResolvedValue({}),
  },
}));

const MOCK_ITEMS = [
  {
    id: 1,
    title: 'Nhập môn Trí tuệ nhân tạo',
    author: 'TS. Nguyễn Văn A',
    category: 'CNTT',
    code: 'CNTT-AI-001',
    availableQuantity: 5,
  },
  {
    id: 2,
    title: 'Cấu trúc dữ liệu & Giải thuật',
    author: 'PGS. Trần Thị B',
    category: 'KTPM',
    code: 'CNTT-DSA-002',
    availableQuantity: 3,
  },
];

describe('CartDrawerMobile Component (TV2 Mobile Bottom Sheet)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders books in Step 1 and shows Undo banner after removing an item', () => {
    const onRemoveItem = vi.fn();
    const onAddItem = vi.fn();

    render(
      <CartDrawerMobile
        isOpen
        onClose={vi.fn()}
        cartItems={MOCK_ITEMS}
        onRemoveItem={onRemoveItem}
        onAddItem={onAddItem}
      />
    );

    expect(screen.getByText('Giỏ Mượn Giáo Trình')).toBeInTheDocument();
    expect(screen.getByText('2/20')).toBeInTheDocument();

    const removeBtn = screen.getByRole('button', {
      name: /Xóa Nhập môn Trí tuệ nhân tạo khỏi giỏ/i,
    });
    fireEvent.click(removeBtn);

    expect(onRemoveItem).toHaveBeenCalledWith(1);
    expect(screen.getByText(/Đã xóa/i)).toBeInTheDocument();

    const undoBtn = screen.getByRole('button', { name: /Hoàn tác/i });
    fireEvent.click(undoBtn);
    expect(onAddItem).toHaveBeenCalledWith(MOCK_ITEMS[0]);
  });

  it('navigates to Step 2, selects campus and submits borrow order with NEW status and expectedDueDate', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-28T08:00:00'));

    borrowApi.checkStudentBorrowEligibility.mockResolvedValue({ eligible: true });
    borrowApi.createBorrowOrder.mockResolvedValueOnce({
      orderCode: 'DH-UTH-2026-888',
      status: 'NEW',
      expectedDueDate: '2026-06-05',
    });

    const onCheckoutSuccess = vi.fn();
    const onClose = vi.fn();

    render(
      <CartDrawerMobile
        isOpen
        onClose={onClose}
        cartItems={MOCK_ITEMS}
        onRemoveItem={vi.fn()}
        onCheckoutSuccess={onCheckoutSuccess}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Chọn điểm & giờ nhận/i }));

    expect(screen.getByText('Cơ sở nhận tài liệu')).toBeInTheDocument();
    expect(screen.getByText('Khuyên dùng')).toBeInTheDocument();
    expect(screen.getAllByText(/Đủ \d+\/2/i).length).toBeGreaterThanOrEqual(3);

    fireEvent.click(screen.getByRole('button', { name: /CS2/i }));
    fireEvent.click(screen.getByRole('button', { name: /Chiều/i }));

    fireEvent.click(screen.getByRole('button', { name: /Xác nhận & Tạo mã QR/i }));

    await waitFor(() => {
      expect(borrowApi.checkStudentBorrowEligibility).toHaveBeenCalledWith({ addingCount: 2 });
      expect(borrowApi.createBorrowOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          bookIds: [1, 2],
          pickupCampus: 'CS2',
          note: expect.stringContaining('Cơ sở 2'),
        })
      );
      expect(onCheckoutSuccess).toHaveBeenCalledWith(
        expect.objectContaining({
          orderCode: 'DH-UTH-2026-888',
          status: 'NEW',
          dueDate: '05/06/2026 (45 ngày)',
        })
      );
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('requires 2-tap confirmation for Xóa hết before calling onClearCart', () => {
    const onClearCart = vi.fn();

    render(
      <CartDrawerMobile
        isOpen
        onClose={vi.fn()}
        cartItems={MOCK_ITEMS}
        onRemoveItem={vi.fn()}
        onClearCart={onClearCart}
      />
    );

    const clearBtn = screen.getByRole('button', { name: 'Xóa hết' });
    fireEvent.click(clearBtn);
    expect(onClearCart).not.toHaveBeenCalled();

    const confirmBtn = screen.getByRole('button', { name: 'Xác nhận xóa?' });
    fireEvent.click(confirmBtn);
    expect(onClearCart).toHaveBeenCalledTimes(1);
  });

  it('closes safely on Escape from Step 2 and resets back to Step 1 when reopened', () => {
    const onClose = vi.fn();

    const { rerender } = render(
      <CartDrawerMobile
        isOpen
        onClose={onClose}
        cartItems={MOCK_ITEMS}
        onRemoveItem={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Chọn điểm & giờ nhận/i }));
    expect(screen.getByText('Cơ sở nhận tài liệu')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <CartDrawerMobile
        isOpen={false}
        onClose={onClose}
        cartItems={MOCK_ITEMS}
        onRemoveItem={vi.fn()}
      />
    );
    rerender(
      <CartDrawerMobile
        isOpen
        onClose={onClose}
        cartItems={MOCK_ITEMS}
        onRemoveItem={vi.fn()}
      />
    );

    expect(screen.queryByText('Cơ sở nhận tài liệu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Chọn điểm & giờ nhận/i })).toBeInTheDocument();
  });
});
