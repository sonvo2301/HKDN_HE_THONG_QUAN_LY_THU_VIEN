import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import MobileApp from '../pages/MobileApp';
import bookApi from '../services/bookApi';
import borrowApi from '../services/borrowApi';
import authApi from '../services/authApi';

vi.mock('../services/bookApi', () => {
  const mockBookApi = {
    getBooks: vi.fn(),
    getBookById: vi.fn(),
    getCategoryStats: vi.fn(),
    getFilterStats: vi.fn(),
    getRecommendedBooks: vi.fn(),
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
  };
});

vi.mock('../services/authApi', () => ({
  default: {
    getMe: vi.fn(),
  },
}));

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
    bookApi.getCategoryStats.mockResolvedValue(null);
    bookApi.getFilterStats.mockResolvedValue(null);
    bookApi.getRecommendedBooks.mockResolvedValue({ content: [] });
    borrowApi.getMyLoans.mockResolvedValue([]);
    borrowApi.getMyFines.mockResolvedValue([]);
    borrowApi.getMyOrders.mockResolvedValue([]);
    authApi.getMe.mockResolvedValue(null);
  });

  it('renders header menu without bottom nav, opens Account Drawer, and toggles Student QR Card & badge', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileApp onLogout={vi.fn()} />
      </MemoryRouter>
    );

    expect(
      screen.queryByRole('navigation', { name: /Điều hướng nhanh di động/i })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Thanh điều hướng/i }));
    expect(screen.getByText('Thanh điều hướng hệ thống')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tài khoản sinh viên/i }));

    const qrToggleBtn = await screen.findByRole('button', { name: /Thẻ QR/i });
    fireEvent.click(qrToggleBtn);

    expect(screen.getByText(/Thẻ Thư Viện Số UTH/i)).toBeInTheDocument();
    expect(screen.getByText(/Huy hiệu Bạn đọc gương mẫu UTH/i)).toBeInTheDocument();
  });

  it('opens CartDrawerMobile from header cart button', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileApp onLogout={vi.fn()} />
      </MemoryRouter>
    );

    const cartBtn = screen.getByRole('button', { name: /Giỏ mượn sách/i });
    fireEvent.click(cartBtn);

    await waitFor(() => {
      expect(screen.getByText('Giỏ Mượn Giáo Trình')).toBeInTheDocument();
    });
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
});
