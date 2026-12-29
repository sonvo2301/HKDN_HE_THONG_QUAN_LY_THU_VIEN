import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import BookListPageMobile from '../pages/BookListPageMobile';
import { bookApi } from '../services/bookApi';
import mockPCBooks from '../mockPCBooks.json';

vi.mock('../services/bookApi', async (importOriginal) => {
  const actual = await importOriginal();
  const mockBookApi = {
    getBooks: vi.fn(),
    getFilterStats: vi.fn().mockResolvedValue({
      totalBooks: 2000,
      hasCategoryCounts: true,
      categories: [{ category: 'Công nghệ thông tin', count: 250 }],
      documentTypes: [{ key: 'Giáo trình chính', label: 'Giáo trình chính', count: 1200 }],
      campuses: [
        { key: 'CS1', label: 'Cơ sở 1 (Bình Thạnh)', count: 1400 },
        { key: 'CS2', label: 'Cơ sở 2 (Thủ Đức)', count: 900 },
        { key: 'CS3', label: 'Cơ sở 3 (Quận 12)', count: 700 },
      ],
    }),
  };
  return {
    ...actual,
    default: mockBookApi,
    bookApi: mockBookApi,
  };
});

describe('BookListPageMobile Component (TV2 Mobile Web)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders BookCardSkeleton while loading and falls back to mockPCBooks on API failure', async () => {
    bookApi.getBooks.mockRejectedValueOnce(new Error('Network offline'));

    const { container } = render(
      <BookListPageMobile
        onAddToCart={vi.fn()}
        onViewDetail={vi.fn()}
        cartItems={[]}
      />
    );

    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);

    await waitFor(() => {
      expect(screen.getByText(mockPCBooks[0].title)).toBeInTheDocument();
    });
  });

  it('supports Vietnamese accent-insensitive smart search (matchBookSmart)', async () => {
    bookApi.getBooks.mockResolvedValue({ content: mockPCBooks });

    render(
      <BookListPageMobile
        onAddToCart={vi.fn()}
        onViewDetail={vi.fn()}
        cartItems={[]}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(mockPCBooks[0].title)).toBeInTheDocument();
    });

    const searchInput = screen.getByPlaceholderText(/Tìm tên giáo trình/i);
    fireEvent.change(searchInput, { target: { value: 'lap trinh python' } });

    expect(
      screen.getAllByText(/Lập trình Python cơ bản/i).length
    ).toBeGreaterThan(0);

    const openCampusFilterBtn = screen.getByRole('button', { name: /Tất cả cơ sở/i });
    fireEvent.click(openCampusFilterBtn);

    const campusChip = screen.getByRole('button', { name: /Cơ sở 1/i });
    fireEvent.click(campusChip);
    expect(campusChip.className).toContain('border-[#00666b]');
  });

  it('keeps local smart search (Cntt) and category mapping working when bookApi returns fallback empty data', async () => {
    bookApi.getBooks.mockResolvedValue({
      content: [],
      totalElements: 0,
      isFallback: true,
    });

    render(
      <BookListPageMobile
        searchQuery="Cntt"
        selectedCategory="KINH TẾ"
        onSearchChange={vi.fn()}
        onSelectCategory={vi.fn()}
        onAddToCart={vi.fn()}
        onViewDetail={vi.fn()}
        cartItems={[]}
      />
    );

    const keepSearchBtn = await screen.findByRole('button', {
      name: /Tìm "Cntt" trên toàn bộ kho sách/i,
    });
    expect(keepSearchBtn).toBeInTheDocument();
  });

  it('matches alias keywords (Cntt) and full category names locally', async () => {
    render(
      <BookListPageMobile
        books={mockPCBooks}
        searchQuery="Cntt"
        onAddToCart={vi.fn()}
        onViewDetail={vi.fn()}
        cartItems={[]}
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Lập trình Python cơ bản/i).length).toBeGreaterThan(0);
    });
  });

  it('renders Đã trong giỏ disabled state on selected cards and enforces out-of-stock guard in compact and grid modes', async () => {
    bookApi.getFilterStats.mockResolvedValueOnce(null);
    const onAddToCart = vi.fn();
    const onShowToast = vi.fn();
    const booksWithZero = [
      mockPCBooks[0],
      { ...mockPCBooks[1], availableQuantity: 0, cs1Quantity: 0, cs2Quantity: 0, cs3Quantity: 0 },
    ];

    render(
      <BookListPageMobile
        books={booksWithZero}
        cartItems={[mockPCBooks[0]]}
        onAddToCart={onAddToCart}
        onShowToast={onShowToast}
        onViewDetail={vi.fn()}
      />
    );

    const inCartBtn = await screen.findByRole('button', { name: /Đã trong giỏ/i });
    expect(inCartBtn).toBeDisabled();

    // Khi chưa lọc gì, khung trạng thái bộ lọc màu xanh không hiển thị
    expect(screen.queryByRole('region', { name: /Trạng thái bộ lọc đang áp dụng/i })).not.toBeInTheDocument();

    // 12 UTH categories fallback inside FilterModalMobile
    fireEvent.click(screen.getByRole('button', { name: /Mở bộ lọc nâng cao/i }));
    expect(screen.getByRole('button', { name: /Lý luận chính trị & Pháp luật/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Đóng bộ lọc/i }));

    // Grid mode disables out-of-stock button directly with Hết bản khả dụng label
    const gridOutOfStockBtn = screen.getByRole('button', { name: /Hết bản khả dụng/i });
    expect(gridOutOfStockBtn).toBeDisabled();
    fireEvent.click(gridOutOfStockBtn);
    expect(onAddToCart).not.toHaveBeenCalled();

    // Compact mode disables out-of-stock button directly and has no Xem chi tiết / Chi tiết button
    fireEvent.click(screen.getByRole('button', { name: /Xem dạng danh sách gọn/i }));
    const outOfStockBtn = screen.getByRole('button', { name: /Hết bản khả dụng/i });
    expect(outOfStockBtn).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Xem chi tiết|^Chi tiết$/i })).not.toBeInTheDocument();
  });

  it('opens detail on clicking book card in grid and compact modes without Xem chi tiết button, and stops propagation on Thêm vào giỏ', () => {
    const onAddToCart = vi.fn();
    const onViewDetail = vi.fn();

    render(
      <BookListPageMobile
        books={mockPCBooks.slice(0, 2)}
        cartItems={[]}
        onAddToCart={onAddToCart}
        onViewDetail={onViewDetail}
      />
    );

    expect(screen.queryByRole('button', { name: /Xem chi tiết|^Chi tiết$/i })).not.toBeInTheDocument();

    // Bấm vào ô thẻ sách (grid) mở chi tiết (click và phím Enter)
    const firstCardTitle = screen.getByText(mockPCBooks[0].title);
    fireEvent.click(firstCardTitle);
    expect(onViewDetail).toHaveBeenCalledWith(mockPCBooks[0]);
    onViewDetail.mockClear();
    fireEvent.keyDown(firstCardTitle.closest('article'), { key: 'Enter' });
    expect(onViewDetail).toHaveBeenCalledWith(mockPCBooks[0]);

    // Bấm nút Thêm vào giỏ không mở chi tiết
    onViewDetail.mockClear();
    const addBtns = screen.getAllByRole('button', { name: /Thêm vào giỏ/i });
    fireEvent.click(addBtns[0]);
    expect(onAddToCart).toHaveBeenCalledWith(mockPCBooks[0]);
    expect(onViewDetail).not.toHaveBeenCalled();

    // Chuyển sang compact mode: vẫn không có nút Chi tiết và bấm thẻ mở chi tiết
    fireEvent.click(screen.getByRole('button', { name: /Xem dạng danh sách gọn/i }));
    expect(screen.queryByRole('button', { name: /Xem chi tiết|^Chi tiết$/i })).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('heading', { level: 3, name: mockPCBooks[1].title })
    );
    expect(onViewDetail).toHaveBeenCalledWith(mockPCBooks[1]);
  });

  it('still calls bookApi.getBooks when preloadedBooks is passed and maps newest/available sorts to backend fields', async () => {
    bookApi.getBooks.mockResolvedValue({
      content: mockPCBooks,
      totalElements: mockPCBooks.length,
    });

    render(
      <BookListPageMobile
        preloadedBooks={mockPCBooks}
        isLoadingBooks={false}
        onAddToCart={vi.fn()}
        onViewDetail={vi.fn()}
        cartItems={[]}
      />
    );

    await waitFor(() => {
      expect(bookApi.getBooks).toHaveBeenCalledWith(
        expect.objectContaining({
          sortBy: 'id',
          sortDir: 'asc',
        })
      );
    });

    const sortSelect = screen.getByLabelText(/Sắp xếp kết quả/i);
    fireEvent.change(sortSelect, { target: { value: 'newest' } });

    await waitFor(() => {
      expect(bookApi.getBooks).toHaveBeenCalledWith(
        expect.objectContaining({
          sortBy: 'publishYear',
          sortDir: 'desc',
        })
      );
    });

    fireEvent.change(sortSelect, { target: { value: 'available' } });

    await waitFor(() => {
      expect(bookApi.getBooks).toHaveBeenCalledWith(
        expect.objectContaining({
          sortBy: 'availableQuantity',
          sortDir: 'desc',
        })
      );
    });
  });
});
