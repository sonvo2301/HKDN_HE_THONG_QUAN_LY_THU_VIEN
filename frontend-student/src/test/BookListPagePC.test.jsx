import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import BookListPagePC from '../components/pages/BookListPagePC';
import bookApi from '../services/bookApi';
import mockPCBooks from '../mockPCBooks.json';

vi.mock('../services/bookApi', () => ({
  default: {
    getBooks: vi.fn(),
  },
}));

vi.mock('../services/aiSearchService', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    expandQueryWithAI: vi.fn().mockResolvedValue({ success: false }),
  };
});

describe('BookListPagePC Component (TV3 Desktop Web)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('hiển thị danh sách sách từ API khi backend kết nối thành công', async () => {
    bookApi.getBooks.mockResolvedValueOnce({
      content: mockPCBooks.slice(0, 4),
      page: 0,
      size: 12,
      totalElements: 4,
      totalPages: 1,
      isFallback: false,
    });

    render(
      <BookListPagePC
        books={mockPCBooks}
        cartItems={[]}
        onAddToCart={vi.fn()}
        onViewDetail={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(mockPCBooks[0].title)).toBeInTheDocument();
    });
  });

  it('hiển thị trạng thái rỗng đúng khi backend trả về mảng [] (0 kết quả) thay vì fallback dữ liệu giả', async () => {
    bookApi.getBooks.mockResolvedValue({
      content: [],
      page: 0,
      size: 12,
      totalElements: 0,
      totalPages: 0,
      isFallback: false,
    });

    render(
      <BookListPagePC
        books={mockPCBooks}
        cartItems={[]}
        searchQuery="khong_co_ket_qua_xyz"
        setSearchQuery={vi.fn()}
        onAddToCart={vi.fn()}
        onViewDetail={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/Không tìm thấy tài liệu phù hợp/i)).toBeInTheDocument();
    });
  });

  it('cho phép lọc cục bộ khi dùng dữ liệu fallback và bấm từ khóa tìm nhanh', async () => {
    bookApi.getBooks.mockResolvedValue({
      content: mockPCBooks.slice(0, 4),
      totalElements: 4,
      isFallback: true,
    });

    render(
      <BookListPagePC
        books={mockPCBooks}
        cartItems={[]}
        onAddToCart={vi.fn()}
        onViewDetail={vi.fn()}
      />
    );

    const quickBtn = screen.getByRole('button', { name: 'Kinh tế vi mô' });
    fireEvent.click(quickBtn);

    await waitFor(() => {
      expect(screen.getAllByText(/Kinh tế học vi mô/i).length).toBeGreaterThan(0);
    });
  });

  it('lọc theo chuyên ngành ở FilterSidebarPC mà không bị undefined key', async () => {
    const setSelectedCategory = vi.fn();
    bookApi.getBooks.mockResolvedValue({
      content: mockPCBooks.slice(0, 4),
      totalElements: 4,
      isFallback: true,
    });

    render(
      <BookListPagePC
        books={mockPCBooks}
        cartItems={[]}
        selectedCategory="ALL"
        setSelectedCategory={setSelectedCategory}
        onAddToCart={vi.fn()}
        onViewDetail={vi.fn()}
      />
    );

    const catBtn = screen.getByRole('button', { name: /^KINH TẾ\s*\d+$/i });
    fireEvent.click(catBtn);
    expect(setSelectedCategory).toHaveBeenCalledWith('KINH TẾ');
  });
});
