import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import HomePage from '../pages/HomePage';
import bookApi from '../services/bookApi';

vi.mock('../services/bookApi', async (importOriginal) => {
  const actual = await importOriginal();
  const mockBookApi = {
    getBooks: vi.fn(),
    getCategoryStats: vi.fn(),
    getRecommendedBooks: vi.fn(),
  };
  return {
    ...actual,
    default: mockBookApi,
    bookApi: mockBookApi,
  };
});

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
    bookApi.getCategoryStats.mockResolvedValue(null);
    bookApi.getRecommendedBooks.mockResolvedValue({ content: MOCK_API_BOOKS.slice(0, 4) });
  });

  it('shows skeleton loading while fetching and falls back safely when API rejects', async () => {
    let rejectPromise;
    bookApi.getBooks.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectPromise = reject;
      })
    );

    render(<HomePage onAddToCart={vi.fn()} onViewDetail={vi.fn()} />);

    expect(screen.getAllByTestId('book-card-skeleton').length).toBeGreaterThan(0);

    rejectPromise(new Error('Network offline'));

    await waitFor(() => {
      expect(screen.queryAllByTestId('book-card-skeleton').length).toBe(0);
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

    const quickChip = screen.getByRole('button', { name: 'Lập trình' });
    fireEvent.click(quickChip);

    expect(onQuickSearch).toHaveBeenCalledWith('Lập trình');
  });

  it('filters recommended books when clicking category recommendation tab', async () => {
    bookApi.getBooks.mockResolvedValueOnce({ content: MOCK_API_BOOKS });

    render(<HomePage onAddToCart={vi.fn()} onViewDetail={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getAllByText('Nhập môn Trí tuệ Nhân tạo').length).toBeGreaterThan(0);
    });

    const econTab = screen.getByRole('button', { name: 'Kinh tế vận tải' });
    fireEvent.click(econTab);

    expect(econTab.className).toContain('bg-[#00666B]');
    await waitFor(() => {
      expect(bookApi.getRecommendedBooks).toHaveBeenCalledWith({
        category: 'Kinh tế vận tải & Khai thác vận tải',
        size: 4,
      });
    });
  });

  it('renders Recently Viewed strip and opens book detail in 1 tap', async () => {
    bookApi.getBooks.mockResolvedValueOnce({ content: MOCK_API_BOOKS });
    const onViewDetail = vi.fn();

    render(
      <HomePage
        onAddToCart={vi.fn()}
        onViewDetail={onViewDetail}
        recentlyViewedBooks={[MOCK_API_BOOKS[0]]}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Sách vừa xem gần đây')).toBeInTheDocument();
    });

    const recentSection = screen.getByLabelText('Sách vừa xem gần đây');
    const recentBtn = recentSection.querySelector('button');
    expect(recentBtn).toBeTruthy();

    fireEvent.click(recentBtn);
    expect(onViewDetail).toHaveBeenCalledWith(MOCK_API_BOOKS[0]);
  });

  it('renders 3 UTH campuses explorer and filters books by campus in 1 tap', async () => {
    bookApi.getBooks.mockResolvedValueOnce({ content: MOCK_API_BOOKS });
    const onSelectCampus = vi.fn();

    render(
      <HomePage
        onAddToCart={vi.fn()}
        onViewDetail={vi.fn()}
        onSelectCampus={onSelectCampus}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Hệ Thống 3 Cơ Sở Thư Viện UTH')).toBeInTheDocument();
    });

    const cs1Btn = screen.getByRole('button', { name: /Xem sách tại CS1/i });
    fireEvent.click(cs1Btn);

    expect(onSelectCampus).toHaveBeenCalledWith('CS1');
  });

  it('renders 12 UTH categories fallback and reuses preloadedBooks without duplicate getBooks call', () => {
    const onShowToast = vi.fn();
    render(
      <HomePage
        preloadedBooks={[
          ...MOCK_API_BOOKS,
          { ...MOCK_API_BOOKS[0], id: 99, title: 'Sách hết hàng', availableQuantity: 0 },
        ]}
        isLoadingBooks={false}
        onAddToCart={vi.fn()}
        onViewDetail={vi.fn()}
        onShowToast={onShowToast}
      />
    );

    expect(bookApi.getBooks).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Lý luận chính trị & Pháp luật/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hàng hải & Khoa học hàng hải/i })).toBeInTheDocument();
  });

  it('hides Chi tiết / Xem chi tiết and Hủy chọn buttons on Spotlight & book cards, opening detail on card click', () => {
    const onViewDetail = vi.fn();
    const onAddToCart = vi.fn();
    const onRemoveFromCart = vi.fn();

    render(
      <HomePage
        preloadedBooks={MOCK_API_BOOKS}
        isLoadingBooks={false}
        cartItems={[MOCK_API_BOOKS[0]]}
        onAddToCart={onAddToCart}
        onRemoveFromCart={onRemoveFromCart}
        onViewDetail={onViewDetail}
      />
    );

    // Không còn nút Chi tiết / Xem chi tiết / Hủy chọn
    expect(screen.queryByRole('button', { name: /^Chi tiết$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Xem chi tiết/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hủy chọn/i })).not.toBeInTheDocument();

    // Ấn bản tiêu điểm đã trong giỏ hiển thị Đã trong giỏ (disabled)
    const inCartButtons = screen.getAllByRole('button', { name: /Đã trong giỏ/i });
    expect(inCartButtons.length).toBeGreaterThanOrEqual(1);
    inCartButtons.forEach((btn) => expect(btn).toBeDisabled());

    // Bấm vào toàn bộ khối Ấn bản tiêu điểm mở chi tiết sách
    const spotlightLabel = screen.getByText('Ấn bản tiêu điểm');
    fireEvent.click(spotlightLabel);
    expect(onViewDetail).toHaveBeenCalledWith(MOCK_API_BOOKS[0]);
    expect(onRemoveFromCart).not.toHaveBeenCalled();

    // Bấm nút Thêm vào giỏ trên thẻ sách khác không kích hoạt mở chi tiết
    onViewDetail.mockClear();
    const addBtns = screen.getAllByRole('button', { name: /Thêm vào giỏ/i });
    fireEvent.click(addBtns[0]);
    expect(onAddToCart).toHaveBeenCalledTimes(1);
    expect(onViewDetail).not.toHaveBeenCalled();
  });
});
