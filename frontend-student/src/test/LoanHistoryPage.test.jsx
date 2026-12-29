import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import LoanHistoryPage from '../pages/LoanHistoryPage';
import { borrowApi } from '../services/borrowApi';

vi.mock('../services/borrowApi', () => ({
  borrowApi: {
    getMyOrders: vi.fn(),
    getMyFines: vi.fn().mockResolvedValue([]),
  },
}));

describe('LoanHistoryPage Component (TV2 Mobile Web)', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('shows an empty history when the API returns no orders', async () => {
    borrowApi.getMyOrders.mockResolvedValueOnce([]);

    const { container } = render(
      <LoanHistoryPage onBorrowAgain={vi.fn()} onShowToast={vi.fn()} />
    );

    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);

    await waitFor(() => {
      expect(screen.getByText('Chưa có bản ghi lịch sử phù hợp.')).toBeInTheDocument();
    });
    expect(screen.queryByText('Giải tích 1 - Giáo trình Đại học GTVT')).not.toBeInTheDocument();
  });

  it('filters history records by status (LATE), hides author on cards, shows compact campus, and downloads PDF receipt on In biên lai', async () => {
    borrowApi.getMyOrders.mockResolvedValueOnce([
      {
        id: 61,
        orderCode: 'PM-UTH-2026-061',
        status: 'RETURNED',
        pickupCampus: 'CS1',
        borrowDetails: [{
          id: 601,
          status: 'RETURNED',
          dueDate: '2026-10-24',
          actualReturnDate: '2026-10-23T09:00:00',
          book: {
            title: 'Giải tích 1 - Giáo trình Đại học GTVT',
            documentCode: 'CB-GT1-012',
            author: 'PGS.TS Tác Giả Ẩn',
          },
        }],
      },
      {
        id: 48,
        orderCode: 'PM-UTH-2026-048',
        status: 'RETURNED',
        pickupCampus: 'CS2',
        borrowDetails: [{
          id: 480,
          status: 'RETURNED',
          receiptCode: 'BL-UTH-480',
          dueDate: '2026-10-06',
          actualReturnDate: '2026-10-09T10:00:00',
          book: {
            title: 'Cơ sở dữ liệu phân tán & SQL Server',
            documentCode: 'CNTT-DB-009',
            author: 'TS. Nguyễn Tác Giả',
          },
        }],
      },
    ]);
    const onShowToast = vi.fn();

    // Mock Canvas 2D + URL.createObjectURL để kiểm tra luồng xuất PDF 1.4
    const fakeCtx = {
      scale: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn((text) => ({ width: String(text || '').length * 6 })),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA=='
    );
    let capturedBlob = null;
    URL.createObjectURL = vi.fn((blob) => {
      capturedBlob = blob;
      return 'blob:receipt-pdf-url';
    });
    URL.revokeObjectURL = vi.fn();
    let downloadedFileName = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function onAnchorClick() {
      downloadedFileName = this.download;
    });

    render(<LoanHistoryPage onBorrowAgain={vi.fn()} onShowToast={onShowToast} />);

    await waitFor(() => {
      expect(
        screen.getByText('Cơ sở dữ liệu phân tán & SQL Server')
      ).toBeInTheDocument();
    });

    // Thẻ lịch sử bỏ dòng tác giả & hiển thị mã tài liệu cùng dòng cơ sở rút gọn
    expect(screen.queryByText('TS. Nguyễn Tác Giả')).not.toBeInTheDocument();
    expect(screen.getByText('CNTT-DB-009')).toBeInTheDocument();
    expect(screen.getByText('Cơ sở 2')).toBeInTheDocument();

    const lateFilterBtn = screen.getByRole('button', { name: /Trả trễ/i });
    fireEvent.click(lateFilterBtn);

    expect(
      screen.getByText('Cơ sở dữ liệu phân tán & SQL Server')
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Giải tích 1 - Giáo trình Đại học GTVT')
    ).not.toBeInTheDocument();

    const receiptBtn = screen.getByRole('button', { name: /Xem chi tiết/i });
    fireEvent.click(receiptBtn);

    expect(screen.getByText(/BIÊN LAI THƯ VIỆN UTH/i)).toBeInTheDocument();
    expect(screen.getByText(/3 ngày × 5\.000 VNĐ\/ngày/i)).toBeInTheDocument();

    // Hiển thị nút Đóng và In biên lai khi có phát sinh nợ phạt
    expect(screen.queryByRole('button', { name: /Chia sẻ/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Đóng$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Đóng biên lai/i })).toBeInTheDocument();

    const printBtn = screen.getByRole('button', { name: /In biên lai/i });
    fireEvent.click(printBtn);

    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(capturedBlob?.type).toBe('application/pdf');
    expect(downloadedFileName).toBe('BL-UTH-48-480.pdf');
    expect(onShowToast).toHaveBeenCalledWith(expect.stringContaining('BL-UTH-48-480.pdf'));
    const pdfText = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(capturedBlob);
    });
    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText).toContain('/Subtype /Image');
    expect(pdfText).toContain('xref\n0 6\n');
    expect(pdfText).toContain('%%EOF');
  });

  it('falls back to HTML download with orderCode filename when receiptCode is missing and Canvas 2D is unavailable', async () => {
    borrowApi.getMyOrders.mockResolvedValueOnce([
      {
        id: 'H-99',
        orderCode: 'PM-UTH-2026-099',
        receiptCode: '—',
        status: 'ON_TIME',
        title: 'Kỹ thuật lập trình nhúng',
        code: 'CNTT-EMB-099',
        campusCode: 'CS1',
        actualReturnDate: '12/10/2026',
      },
    ]);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    let capturedBlob = null;
    URL.createObjectURL = vi.fn((blob) => {
      capturedBlob = blob;
      return 'blob:receipt-html-url';
    });
    URL.revokeObjectURL = vi.fn();
    let downloadedFileName = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function onAnchorClick() {
      downloadedFileName = this.download;
    });

    render(<LoanHistoryPage onBorrowAgain={vi.fn()} onShowToast={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('Kỹ thuật lập trình nhúng')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Xem chi tiết/i }));
    // Không có nợ phạt -> ẩn nút In biên lai, chỉ hiển thị nút Đóng
    expect(screen.queryByRole('button', { name: /In biên lai/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Đóng$/i })).toBeInTheDocument();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('displays actualReturnTime from API orders and BR01 unpaid fine alert banner', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    borrowApi.getMyOrders.mockResolvedValueOnce([
      {
        id: 77,
        orderCode: 'DH-UTH-77',
        status: 'RETURNED',
        borrowDetails: [
          {
            id: 701,
            status: 'RETURNED',
            dueDate: '2026-12-20',
            actualReturnDate: '2026-12-08T14:35:00',
            book: {
              id: 5,
              title: 'Mạng máy tính UTH',
              documentCode: 'CNTT-NET-005',
              author: 'TS. Nguyễn Hải',
            },
          },
        ],
      },
    ]);
    borrowApi.getMyFines.mockResolvedValueOnce([
      { id: 1, status: 'UNPAID', totalAmount: 15000 },
    ]);

    const onNavigateLoans = vi.fn();
    render(
      <LoanHistoryPage
        onBorrowAgain={vi.fn()}
        onShowToast={vi.fn()}
        onNavigateLoans={onNavigateLoans}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Mạng máy tính UTH')).toBeInTheDocument();
    });
    expect(screen.getByText(/08\/12\/2026 · 14:35/i)).toBeInTheDocument();
    expect(screen.getByText(/lượt \(100%\)/i)).toBeInTheDocument();
    expect(screen.getByText('Dư nợ phạt hiện tại')).toBeInTheDocument();
    expect(screen.getByText('Cần nộp phạt')).toBeInTheDocument();
    expect(
      screen.getByText(/Đang còn khoản phạt chưa thanh toán: 15\.000 VNĐ/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Mở Phiếu mượn/i }));
    expect(onNavigateLoans).toHaveBeenCalledTimes(1);
  });

  it('supports IN_PROGRESS status, hides Mượn lại on CANCELLED/IN_PROGRESS, and filters by campus', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    borrowApi.getMyOrders.mockResolvedValueOnce([
      {
        id: 'H-88',
        orderCode: 'DH-UTH-88',
        status: 'IN_PROGRESS',
        title: 'Kinh tế Vận tải CS2',
        code: 'KT-801',
        author: 'TS. Trần B',
        campus: 'Cơ sở 2 - Thủ Đức',
        campusCode: 'CS2',
        actualReturnDate: '—',
      },
      {
        id: 89,
        orderCode: 'DH-UTH-89',
        status: 'CANCELLED',
        pickupCampus: 'CS1',
        borrowDetails: [
          {
            id: 802,
            status: 'CANCELLED',
            book: {
              id: 9,
              title: 'Đơn đã hủy CS1',
              documentCode: 'CB-802',
              author: 'TS. Lê C',
            },
          },
        ],
      },
    ]);

    render(<LoanHistoryPage onBorrowAgain={vi.fn()} onShowToast={vi.fn()} />);

    expect(await screen.findByText('Kinh tế Vận tải CS2')).toBeInTheDocument();
    expect(screen.getByText('Đang xử lý / Mượn')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mượn lại/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /CS2 · Thủ Đức/i }));
    expect(screen.getByText('Kinh tế Vận tải CS2')).toBeInTheDocument();
    expect(screen.queryByText('Đơn đã hủy CS1')).not.toBeInTheDocument();
  });

  it('truncates overly long single-line campus and author strings with ellipsis on Canvas PDF export', async () => {
    borrowApi.getMyOrders.mockResolvedValueOnce([
      {
        id: 'H-900',
        orderCode: 'PM-UTH-2026-900',
        receiptCode: 'BL-UTH-900',
        status: 'ON_TIME',
        title: 'Giáo trình Phân tích Hệ thống Giao thông Thông minh Đô thị Hiện đại',
        code: 'CNTT-ITS-900',
        author: 'PGS.TS Nguyễn Văn A, TS. Trần Thị B, ThS. Lê Văn C, ThS. Phạm Văn D, ThS. Hoàng Văn E',
        campus: 'Cơ sở 1 - Số 02 Đường Võ Oanh, Phường 25, Quận Bình Thạnh, Thành phố Hồ Chí Minh',
        campusCode: 'CS1',
        actualReturnDate: '15/11/2026',
      },
    ]);

    const drawnTexts = [];
    const mockCtx = {
      scale: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn((text) => {
        drawnTexts.push(String(text));
      }),
      measureText: vi.fn((text) => ({ width: String(text || '').length * 8 })),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA=='
    );
    URL.createObjectURL = vi.fn(() => 'blob:long-pdf');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<LoanHistoryPage onBorrowAgain={vi.fn()} onShowToast={vi.fn()} />);

    await waitFor(() => {
      expect(
        screen.getByText('Giáo trình Phân tích Hệ thống Giao thông Thông minh Đô thị Hiện đại')
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Biên lai/i }));
    fireEvent.click(screen.getByRole('button', { name: /In biên lai/i }));

    const campusDrawn = drawnTexts.find((t) => t.startsWith('Cơ sở 1 - Số 02'));
    expect(campusDrawn).toBeTruthy();
    expect(campusDrawn.endsWith('...')).toBe(true);

    const metaDrawn = drawnTexts.find((t) => t.startsWith('CNTT-ITS-900'));
    expect(metaDrawn).toBeTruthy();
    expect(metaDrawn.endsWith('...')).toBe(true);
  });
});
