import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import MobileApp from '../pages/MobileApp';
import bookApi from '../services/bookApi';
import borrowApi from '../services/borrowApi';
import authApi from '../services/authApi';

vi.mock('../services/bookApi', () => ({
  default: {
    getBooks: vi.fn(),
    getBookById: vi.fn(),
  },
}));

vi.mock('../services/borrowApi', () => ({
  default: {
    getMyLoans: vi.fn(),
    getMyFines: vi.fn(),
    checkStudentBorrowEligibility: vi.fn(),
    createBorrowOrder: vi.fn(),
  },
}));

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
    borrowApi.getMyLoans.mockResolvedValue([]);
    borrowApi.getMyFines.mockResolvedValue([]);
    authApi.getMe.mockResolvedValue(null);
  });

  it('renders 5-tab BottomNav, opens Account Drawer, and toggles Student QR Card', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileApp onLogout={vi.fn()} />
      </MemoryRouter>
    );

    const bottomNav = screen.getByRole('navigation', { name: /Điều hướng nhanh di động/i });
    expect(bottomNav).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Trang chủ$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Danh mục$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Phiếu mượn$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Lịch sử$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Tài khoản$/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Tài khoản$/i }));

    const qrToggleBtn = await screen.findByRole('button', { name: /Thẻ QR/i });
    fireEvent.click(qrToggleBtn);

    expect(screen.getByText(/Thẻ Thư Viện Số UTH/i)).toBeInTheDocument();
  });

  it('opens CartDrawerMobile from header cart button and hides BottomNav while cart is open', async () => {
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

    expect(
      screen.queryByRole('navigation', { name: /Điều hướng nhanh di động/i })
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
});
