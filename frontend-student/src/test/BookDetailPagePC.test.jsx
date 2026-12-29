import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import BookDetailPagePC from '../components/pages/BookDetailPage';
import mockPCBooks from '../mockPCBooks.json';

describe('BookDetailPage Component (TV3 Desktop Web)', () => {
  const sampleBook = mockPCBooks[0];

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('hiển thị thông tin chi tiết sách 2 cột, lưu bookmark theo tài khoản và thêm vào giỏ mượn', () => {
    localStorage.setItem('token', 'test-jwt');
    localStorage.setItem(
      'user',
      JSON.stringify({ id: 99, username: '000000000001', fullName: 'Test Student' })
    );
    const onAddToCart = vi.fn();
    const onOpenCart = vi.fn();

    render(
      <MemoryRouter>
        <BookDetailPagePC
          book={sampleBook}
          onBack={vi.fn()}
          onAddToCart={onAddToCart}
          isInCart={false}
          onOpenCart={onOpenCart}
          allBooks={mockPCBooks}
          onSelectBook={vi.fn()}
        />
      </MemoryRouter>
    );

    expect(screen.getAllByText(sampleBook.title).length).toBeGreaterThan(0);
    expect(screen.getByText('Khả dụng tại 3 Cơ sở UTH')).toBeInTheDocument();

    const bookmarkBtn = screen.getByRole('button', { name: /Quan tâm/i });
    fireEvent.click(bookmarkBtn);
    expect(screen.getByRole('button', { name: /Đã lưu/i })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('uth_bookmarks_99'))).toContain(sampleBook.id);

    const addBtns = screen.getAllByRole('button', { name: /^Thêm vào giỏ$/i });
    fireEvent.click(addBtns[0]);
    expect(onAddToCart).toHaveBeenCalledWith(sampleBook);
  });

  it('hiển thị thông báo thân thiện khi không tìm thấy tài liệu', () => {
    const onBack = vi.fn();
    render(
      <MemoryRouter>
        <BookDetailPagePC book={null} onBack={onBack} />
      </MemoryRouter>
    );

    expect(screen.getByText('Không tìm thấy tài liệu này')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Quay lại danh sách tài liệu/i }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
