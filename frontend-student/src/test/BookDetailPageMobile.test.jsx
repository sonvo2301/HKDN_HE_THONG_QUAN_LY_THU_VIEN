import React from "react";
import { MemoryRouter } from "react-router-dom";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import BookDetailPageMobile from "../pages/BookDetailPageMobile";
import bookApi from "../services/bookApi";

vi.mock("../services/bookApi", () => {
  const mockBookApi = {
    getBookById: vi.fn(),
  };
  return {
    default: mockBookApi,
    bookApi: mockBookApi,
  };
});

const MOCK_BOOK = {
  id: 101,
  title: "Kiến trúc Phần mềm Hiện đại",
  author: "PGS.TS. Lê Văn Cường",
  category: "Công nghệ thông tin",
  documentType: "Giáo trình chính",
  code: "CNTT-KTPM-101",
  publishYear: 2025,
  availableQuantity: 4,
  totalQuantity: 10,
  cs1Quantity: 2,
  cs2Quantity: 2,
  cs3Quantity: 0,
  rating: "4.9",
  pages: 380,
  description:
    "Tài liệu thiết kế kiến trúc hệ thống phân tán và microservices.",
};

describe("BookDetailPageMobile Component (TV2 Mobile & Tablet)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("syncs live detail via bookApi.getBookById and switches across all 4 tabs", async () => {
    bookApi.getBookById.mockResolvedValueOnce({
      ...MOCK_BOOK,
      pages: 412,
      borrowCount: 256,
    });

    render(
      <MemoryRouter>
        <BookDetailPageMobile
          book={MOCK_BOOK}
          onBack={vi.fn()}
          onAddToCart={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Kiến trúc Phần mềm Hiện đại",
      }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(bookApi.getBookById).toHaveBeenCalledWith(101);
      expect(screen.getByText("412 trang")).toBeInTheDocument();
    });

    expect(
      screen.getByText(/Tóm tắt nội dung giáo trình/i),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText("Giáo trình chính").length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/\+45 ngày \(tối đa 1 lần\)/i)).toBeInTheDocument();
    expect(screen.getByText(/256 lượt mượn/i)).toBeInTheDocument();

    const tocTab = screen.getByRole("button", { name: /Mục lục/i });
    fireEvent.click(tocTab);
    expect(tocTab.className).toContain("bg-white");

    const copiesTab = screen.getByRole("button", { name: /Bản sao/i });
    fireEvent.click(copiesTab);
    expect(copiesTab.className).toContain("bg-white");
    expect(
      screen.getByText(/Sơ đồ kệ sách trực quan \(Shelf Map\)/i),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Còn 2 cuốn sẵn sàng/i).length).toBe(2);
    expect(screen.getByText(/Tạm hết tại cơ sở này/i)).toBeInTheDocument();
    expect(screen.getAllByText(/CNTT-KTPM-101/i).length).toBeGreaterThan(0);

    expect(
      screen.queryByRole("button", { name: /Đánh giá/i }),
    ).not.toBeInTheDocument();
  });

  it("handles Thêm giỏ mượn, Mượn ngay, and toggles Bookmark for authenticated user", async () => {
    bookApi.getBookById.mockResolvedValueOnce(MOCK_BOOK);
    localStorage.setItem("token", "test-jwt");
    localStorage.setItem(
      "user",
      JSON.stringify({ id: 99, username: "000000000001", fullName: "Test Student" }),
    );
    const onAddToCart = vi.fn();
    const onOpenCart = vi.fn();

    render(
      <MemoryRouter>
        <BookDetailPageMobile
          book={MOCK_BOOK}
          onBack={vi.fn()}
          onAddToCart={onAddToCart}
          onOpenCart={onOpenCart}
        />
      </MemoryRouter>,
    );

    const addCartBtn = screen.getByRole("button", { name: /Thêm giỏ mượn/i });
    fireEvent.click(addCartBtn);
    expect(onAddToCart).toHaveBeenCalledTimes(1);

    const borrowNowBtn = screen.getByRole("button", { name: /Mượn ngay/i });
    fireEvent.click(borrowNowBtn);
    expect(onAddToCart).toHaveBeenCalledTimes(2);
    expect(onOpenCart).toHaveBeenCalledTimes(1);

    const bookmarkBtn = screen.getByRole("button", {
      name: /Lưu sách quan tâm/i,
    });
    fireEvent.click(bookmarkBtn);

    const saved = JSON.parse(
      localStorage.getItem("uth_bookmarks_99") || "[]",
    );
    expect(saved).toContain(101);

    fireEvent.click(bookmarkBtn);
    const updated = JSON.parse(
      localStorage.getItem("uth_bookmarks_99") || "[]",
    );
    expect(updated).not.toContain(101);
  });

  it("invokes navigator.share when supported and falls back to clipboard when unavailable", async () => {
    bookApi.getBookById.mockResolvedValue(MOCK_BOOK);

    const shareMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", {
      configurable: true,
      writable: true,
      value: shareMock,
    });

    const { unmount } = render(
      <MemoryRouter>
        <BookDetailPageMobile
          book={MOCK_BOOK}
          onBack={vi.fn()}
          onAddToCart={vi.fn()}
        />
      </MemoryRouter>,
    );

    const shareBtn = screen.getByRole("button", { name: /Chia sẻ tài liệu/i });
    fireEvent.click(shareBtn);

    await waitFor(() => {
      expect(shareMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: expect.stringContaining("Kiến trúc Phần mềm Hiện đại"),
        }),
      );
    });

    unmount();

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      writable: true,
      value: { writeText: writeTextMock },
    });

    render(
      <MemoryRouter>
        <BookDetailPageMobile
          book={MOCK_BOOK}
          onBack={vi.fn()}
          onAddToCart={vi.fn()}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Chia sẻ tài liệu/i }));

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalled();
    });
  });

  it("renders 12-bay Shelf Map (A1-D3) and highlights short DB shelfLocation such as C2", async () => {
    const customShelfBook = { ...MOCK_BOOK, shelfLocation: "C2" };
    bookApi.getBookById.mockResolvedValueOnce(customShelfBook);

    render(
      <MemoryRouter>
        <BookDetailPageMobile
          book={customShelfBook}
          onBack={vi.fn()}
          onAddToCart={vi.fn()}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Bản sao/i }));

    await waitFor(() => {
      expect(screen.getByText("Kệ C2")).toBeInTheDocument();
    });
    expect(screen.getByText("D3")).toBeInTheDocument();
    expect(screen.getByText("Chính trị")).toBeInTheDocument();
  });

  it("disables borrow actions and shows Tạm hết bản sao when availableQuantity is 0", async () => {
    const outOfStockBook = { ...MOCK_BOOK, availableQuantity: 0 };
    bookApi.getBookById.mockResolvedValueOnce(outOfStockBook);
    const onAddToCart = vi.fn();

    render(
      <MemoryRouter>
        <BookDetailPageMobile
          book={outOfStockBook}
          onBack={vi.fn()}
          onAddToCart={onAddToCart}
        />
      </MemoryRouter>,
    );

    expect(
      screen.getAllByText("Tạm hết bản sao").length,
    ).toBeGreaterThanOrEqual(2);
    const outOfStockBtn = screen.getByRole("button", { name: /Tạm hết sách/i });
    const borrowNowBtn = screen.getByRole("button", { name: /Mượn ngay/i });
    expect(outOfStockBtn).toBeDisabled();
    expect(borrowNowBtn).toBeDisabled();

    fireEvent.click(outOfStockBtn);
    expect(onAddToCart).not.toHaveBeenCalled();
  });

  it("renders related books via MobileBookCard without Xem chi tiết or Hủy chọn badge, and exposes Header AI button", () => {
    const relatedBook = {
      ...MOCK_BOOK,
      id: 102,
      title: "Hệ thống Phân tán Thực chiến",
      code: "CNTT-HTPT-102",
    };
    bookApi.getBookById.mockResolvedValueOnce(MOCK_BOOK);
    const onSelectBook = vi.fn();
    const onOpenAi = vi.fn();

    render(
      <MemoryRouter>
        <BookDetailPageMobile
          book={MOCK_BOOK}
          allBooks={[MOCK_BOOK, relatedBook]}
          cartItems={[relatedBook]}
          onBack={vi.fn()}
          onAddToCart={vi.fn()}
          onRemoveFromCart={vi.fn()}
          onSelectBook={onSelectBook}
          onOpenAi={onOpenAi}
        />
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("button", { name: /Xem chi tiết/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Hủy chọn Hệ thống Phân tán Thực chiến/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("heading", { level: 3, name: "Hệ thống Phân tán Thực chiến" }),
    );
    expect(onSelectBook).toHaveBeenCalledWith(relatedBook);

    const aiBtn = screen.getByRole("button", { name: /Mở Trợ lý AI/i });
    fireEvent.click(aiBtn);
    expect(onOpenAi).toHaveBeenCalledTimes(1);
  });
});
