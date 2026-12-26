import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import MobileApp from '../pages/MobileApp';
import bookApi from '../services/bookApi';
import borrowApi, { extractActiveBorrowedBookIds } from '../services/borrowApi';
import authApi from '../services/authApi';
import paymentApi from '../services/paymentApi';

function CurrentPath() {
  const { pathname } = useLocation();
  return <span data-testid="current-path">{pathname}</span>;
}

vi.mock('../services/bookApi', () => {
  const mockBookApi = {
    getBooks: vi.fn(),
    getBookById: vi.fn(),
    getCategoryStats: vi.fn(),
    getFilterStats: vi.fn(),
    getRecommendedBooks: vi.fn(),
    getCampusAvailability: vi.fn().mockResolvedValue({}),
  };
  return {
    default: mockBookApi,
    bookApi: mockBookApi,
    DEFAULT_UTH_CATEGORIES: [
      'Công nghệ thông tin',
      'Kinh tế vận tải & Khai thác vận tải',
      'Logistics & Quản lý chuỗi cung ứng',
    ],
  };
});

vi.mock('../services/borrowApi', () => {
  const mockBorrowApi = {
    getMyLoans: vi.fn(),
    getMyFines: vi.fn(),
    getMyOrders: vi.fn(),
    checkStudentBorrowEligibility: vi.fn(),
    createBorrowOrder: vi.fn(),
  };
  return {
    default: mockBorrowApi,
    borrowApi: mockBorrowApi,
    MAX_BOOKS_PER_STUDENT: 20,
    extractActiveBorrowedBookIds: vi.fn(() => []),
  };
});

vi.mock('../services/authApi', () => ({
  default: {
    getMe: vi.fn(),
  },
}));

vi.mock('../services/paymentApi', () => {
  const mockPaymentApi = {
    getMyStudentCardQr: vi.fn(),
  };
  return {
    default: mockPaymentApi,
    paymentApi: mockPaymentApi,
  };
});

describe('MobileApp Component (TV2 Mobile & Tablet Shell)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    window.scrollTo = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
    if (!window.matchMedia) {
      window.matchMedia = vi.fn().mockImplementation((query) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));
    }

    bookApi.getBooks.mockResolvedValue({ content: [] });
    bookApi.getCampusAvailability.mockResolvedValue({});
    bookApi.getCategoryStats.mockResolvedValue(null);
    bookApi.getFilterStats.mockResolvedValue(null);
    bookApi.getRecommendedBooks.mockResolvedValue({ content: [] });
    borrowApi.getMyLoans.mockResolvedValue([]);
    borrowApi.getMyFines.mockResolvedValue([]);
    borrowApi.getMyOrders.mockResolvedValue([]);
    authApi.getMe.mockResolvedValue(null);
    paymentApi.getMyStudentCardQr.mockResolvedValue({
      studentId: '225112000123',
      dataUri: 'data:image/png;base64,FAKEQR',
    });
  });

  it('mounts BottomNavMobile, opens single external Account Drawer, and loads real Student QR Card', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    localStorage.setItem(
      'user',
      JSON.stringify({ fullName: 'Sinh viên UTH', studentId: '225112000123' })
    );

    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileApp onLogout={vi.fn()} />
      </MemoryRouter>
    );

    expect(
      screen.getByRole('navigation', { name: /Thanh điều hướng di động/i })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Thanh điều hướng/i }));
    expect(screen.getByText('Thanh điều hướng hệ thống')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tài khoản sinh viên/i }));

    const qrToggleBtn = await screen.findByRole('button', { name: /Thẻ QR/i });
    fireEvent.click(qrToggleBtn);

    await waitFor(() => {
      expect(paymentApi.getMyStudentCardQr).toHaveBeenCalled();
      expect(
        screen.getByAltText(/Mã QR thẻ sinh viên 225112000123/i)
      ).toBeInTheDocument();
    });

    expect(screen.getByText(/Thẻ Thư Viện Số UTH/i)).toBeInTheDocument();
    expect(screen.getByText(/Huy hiệu Bạn đọc gương mẫu UTH/i)).toBeInTheDocument();
  });

  it('opens CartDrawerMobile from header cart button and hides BottomNavMobile while open', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileApp onLogout={vi.fn()} />
      </MemoryRouter>
    );

    expect(
      screen.getByRole('navigation', { name: /Thanh điều hướng di động/i })
    ).toBeInTheDocument();

    const cartBtn = screen.getByRole('button', { name: /Giỏ mượn sách/i });
    fireEvent.click(cartBtn);

    await waitFor(() => {
      expect(screen.getByText('Giỏ Mượn Giáo Trình')).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('navigation', { name: /Thanh điều hướng di động/i })
    ).not.toBeInTheDocument();
  });

  it('displays offline alert banner on offline event and restores state on online event', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileApp onLogout={vi.fn()} />
      </MemoryRouter>
    );

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });

    expect(
      screen.getByText(/Đang ở chế độ ngoại tuyến — Dữ liệu hiển thị từ bộ nhớ dự phòng an toàn/i)
    ).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => {
      expect(
        screen.queryByText(/Đang ở chế độ ngoại tuyến — Dữ liệu hiển thị từ bộ nhớ dự phòng an toàn/i)
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText('Đã khôi phục kết nối mạng!')).toBeInTheDocument();
  });

  it('shows empty notification state instead of sample alerts when authenticated student has no warnings', async () => {
    localStorage.setItem('token', 'real-jwt-token');

    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileApp onLogout={vi.fn()} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(borrowApi.getMyOrders).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Thông báo thư viện/i }));
    expect(screen.getByText('Không có thông báo mới')).toBeInTheDocument();
  });

  it('opens Library Rules modal and toggles persisted Email Reminder switch from Account Drawer', () => {
    localStorage.setItem('token', 'real-student-token');
    localStorage.setItem('user', JSON.stringify({ username: 'student-1', fullName: 'Sinh viên thử nghiệm' }));
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileApp onLogout={vi.fn()} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Tài khoản sinh viên/i }));

    const emailSwitch = screen.getByRole('switch', { name: /Thông báo nhắc hạn qua Email/i });
    expect(emailSwitch).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(emailSwitch);
    expect(emailSwitch).toHaveAttribute('aria-checked', 'false');
    expect(localStorage.getItem('uth_mobile_email_reminder')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: /Nội quy & Hướng dẫn mượn trả/i }));
    expect(screen.getByText(/Nội quy & Quy trình Pick & Go UTH/i)).toBeInTheDocument();
    expect(screen.getByText(/\+45 ngày\/lần/i)).toBeInTheDocument();
  });

  it('auto-removes already borrowed books from cart after syncing loans from API', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    localStorage.setItem(
      'uth_library_cart',
      JSON.stringify([
        { id: 101, title: 'Sách đang mượn', code: 'CNTT-101' },
        { id: 202, title: 'Sách chưa mượn', code: 'CNTT-202' },
      ])
    );
    extractActiveBorrowedBookIds.mockReturnValueOnce([101]);

    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileApp onLogout={vi.fn()} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(borrowApi.getMyLoans).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Giỏ mượn sách/i }));
    await waitFor(() => {
      expect(screen.getAllByText('Sách chưa mượn').length).toBeGreaterThan(0);
      expect(screen.queryByText('Sách đang mượn')).not.toBeInTheDocument();
    });
  });

  it('routes unauthenticated students to login when they tap the account button', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileApp onLogout={vi.fn()} />
        <CurrentPath />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Tài khoản sinh viên/i }));

    expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
  });

  it('requires login when an unauthenticated student opens their loans', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileApp onLogout={vi.fn()} />
        <CurrentPath />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Thanh điều hướng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Phiếu mượn' }));

    expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
  });

  it('requires login when an unauthenticated student opens loan history', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileApp onLogout={vi.fn()} />
        <CurrentPath />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Thanh điều hướng' }));
    fireEvent.click(screen.getByRole('button', { name: /Lịch sử & Phạt/ }));

    expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
  });
});
