import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import HomePage from '../pages/HomePage';
import bookApi from '../services/bookApi';

vi.mock('../services/bookApi', () => ({
  default: {
    getBooks: vi.fn(),
  },
}));

const MOCK_API_BOOKS = [
  {
    id: 1,
    title: 'Nhập môn Trí tuệ Nhân tạo',
    author: 'TS. Nguyễn Văn An',
    category: 'CÔNG NGHỆ THÔNG TIN',
    code: 'CNTT-AI-001',
    publishYear: 2025,
    availableQuantity: 4,
    rating: '4.9',
    description: 'Giáo trình AI cơ bản cho sinh viên UTH.',
  },
  {
    id: 2,
    title: 'Cấu trúc Dữ liệu & Giải thuật',
    author: 'PGS. Trần Thị Bình',
    category: 'CÔNG NGHỆ THÔNG TIN',
    code: 'CNTT-DSA-002',
    publishYear: 2024,
    availableQuantity: 3,
    rating: '4.8',
  },
  {
    id: 3,
    title: 'Quản trị Chuỗi Cung Ứng Cảng Biển',
    author: 'TS. Lê Hoàng Nam',
    category: 'LOGISTICS & VẬN TẢI',
    code: 'LOG-SCM-003',
    publishYear: 2025,
    availableQuantity: 6,
    rating: '4.7',
  },
  {
    id: 4,
    title: 'Tiếng Anh Chuyên Ngành Hàng Hải',
    author: 'ThS. Phạm Minh Thư',
    category: 'NGOẠI NGỮ',
    code: 'ENG-MAR-004',
    publishYear: 2023,
    availableQuantity: 2,
    rating: '4.6',
  },
  {
    id: 5,
    title: 'Kinh tế Vi mô Ứng dụng UTH',
    author: 'PGS.TS. Đặng Quốc Huy',
    category: 'KINH TẾ',
    code: 'KT-VM-005',
    publishYear: 2024,
    availableQuantity: 5,
    rating: '4.8',
  },
  {
    id: 6,
    title: 'Cơ sở Dữ liệu Phân tán',
    author: 'TS. Vũ Thanh Tùng',
    category: 'CÔNG NGHỆ THÔNG TIN',
    code: 'CNTT-DB-006',
    publishYear: 2025,
    availableQuantity: 7,
    rating: '4.9',
  },
];

describe('HomePage Component (TV2 Mobile & Tablet)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows skeleton loading while fetching and falls back safely when API rejects', async () => {
    let rejectPromise;
    bookApi.getBooks.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectPromise = reject;
      })
    );

    const { container } = render(<HomePage onAddToCart={vi.fn()} onViewDetail={vi.fn()} />);

    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);

    rejectPromise(new Error('Network offline'));

    await waitFor(() => {
      expect(container.querySelectorAll('.animate-pulse').length).toBe(0);
    });

    expect(screen.getByText(/Tiêu Điểm & Sách Mới Cập Nhật/i)).toBeInTheDocument();
  });

  it('submits Hero search form and triggers quick keyword chips', async () => {
    bookApi.getBooks.mockResolvedValueOnce({ content: MOCK_API_BOOKS });
    const onQuickSearch = vi.fn();

    render(
      <HomePage
        onAddToCart={vi.fn()}
        onViewDetail={vi.fn()}
        onQuickSearch={onQuickSearch}
      />
    );

    await waitFor(() => {
      expect(bookApi.getBooks).toHaveBeenCalledWith({ size: 50 });
    });

    const searchInput = screen.getByPlaceholderText(/Tìm sách, tác giả hay giáo trình/i);
    fireEvent.change(searchInput, { target: { value: 'Cấu trúc dữ liệu' } });

    const submitBtn = screen.getByRole('button', { name: /^Tìm kiếm$/i });
    fireEvent.click(submitBtn);

    expect(onQuickSearch).toHaveBeenCalledWith('Cấu trúc dữ liệu');

    const pythonChip = screen.getByRole('button', { name: /Lập trình Python/i });
    fireEvent.click(pythonChip);

    expect(onQuickSearch).toHaveBeenCalledWith('Lập trình Python');
  });

  it('filters recommended books when clicking category recommendation tab', async () => {
    bookApi.getBooks.mockResolvedValueOnce({ content: MOCK_API_BOOKS });

    render(<HomePage onAddToCart={vi.fn()} onViewDetail={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('Nhập môn Trí tuệ Nhân tạo')).toBeInTheDocument();
    });

    const econTab = screen.getByRole('button', { name: /Kinh tế & Quản trị/i });
    fireEvent.click(econTab);

    expect(econTab.className).toContain('bg-[#00666B]');
    expect(screen.getByText('Kinh tế Vi mô Ứng dụng UTH')).toBeInTheDocument();
  });

  it('renders Recently Viewed strip and adds Course Combo in 1 tap', async () => {
    bookApi.getBooks.mockResolvedValueOnce({ content: MOCK_API_BOOKS });
    const onAddBatchToCart = vi.fn();

    render(
      <HomePage
        onAddToCart={vi.fn()}
        onAddBatchToCart={onAddBatchToCart}
        onViewDetail={vi.fn()}
        recentlyViewedBooks={[MOCK_API_BOOKS[0]]}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Sách vừa xem gần đây')).toBeInTheDocument();
    });

    expect(screen.getByText('Combo Giáo Trình Học Phần UTH')).toBeInTheDocument();
    const comboBtns = screen.getAllByRole('button', { name: /Mượn trọn bộ/i });
    expect(comboBtns.length).toBeGreaterThan(0);

    fireEvent.click(comboBtns[0]);
    expect(onAddBatchToCart).toHaveBeenCalledTimes(1);
  });
});
