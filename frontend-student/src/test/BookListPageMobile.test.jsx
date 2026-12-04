import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import BookListPageMobile from '../pages/BookListPageMobile';
import { bookApi } from '../services/bookApi';
import mockPCBooks from '../mockPCBooks.json';

vi.mock('../services/bookApi', () => ({
  bookApi: {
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
  },
}));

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
    bookApi.getBooks.mockResolvedValueOnce({ content: mockPCBooks });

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

  it('renders Hủy chọn button on selected cards and Bỏ chọn tất cả bar', async () => {
    const onRemoveFromCart = vi.fn();
    const onClearCart = vi.fn();

    render(
      <BookListPageMobile
        books={mockPCBooks}
        cartItems={[mockPCBooks[0]]}
        onAddToCart={vi.fn()}
        onRemoveFromCart={onRemoveFromCart}
        onClearCart={onClearCart}
        onOpenCart={vi.fn()}
        onViewDetail={vi.fn()}
      />
    );

    const clearAllBtn = await screen.findByRole('button', { name: /Bỏ chọn tất cả/i });
    fireEvent.click(clearAllBtn);
    expect(onClearCart).toHaveBeenCalledTimes(1);

    const cancelBookBtn = screen.getByRole('button', {
      name: new RegExp(`Hủy chọn ${mockPCBooks[0].title}`, 'i'),
    });
    fireEvent.click(cancelBookBtn);
    expect(onRemoveFromCart).toHaveBeenCalledWith(mockPCBooks[0]);
  });
});
