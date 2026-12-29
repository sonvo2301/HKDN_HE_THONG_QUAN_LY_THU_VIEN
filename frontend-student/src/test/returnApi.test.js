import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  returnApi,
  LATE_FINE_PER_DAY,
  MAX_RENEWALS_ALLOWED,
  RENEWAL_DAYS,
} from '../services/returnApi';
import axiosClient from '../services/axiosClient';

vi.mock('../services/axiosClient', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

describe('returnApi (TV3 Student Frontend)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('tuân thủ hằng số nghiệp vụ BR03 & BR04', () => {
    expect(LATE_FINE_PER_DAY).toBe(5000);
    expect(MAX_RENEWALS_ALLOWED).toBe(1);
    expect(RENEWAL_DAYS).toBe(45);
  });

  it('truyền lỗi tải phiếu hẹn trả thay vì trả mảng rỗng', async () => {
    axiosClient.get.mockRejectedValueOnce(new Error('Network Error'));

    await expect(returnApi.getMyReturnTickets()).rejects.toThrow('Network Error');
  });

  it('tính tiền phạt trễ hạn chính xác theo công thức BR04 (5.000đ/ngày)', () => {
    const onTime = returnApi.calculateEstimatedFine('2026-12-10', '2026-12-10');
    expect(onTime.isOverdue).toBe(false);
    expect(onTime.overdueDays).toBe(0);
    expect(onTime.fineAmount).toBe(0);

    const late = returnApi.calculateEstimatedFine('2026-12-01', '2026-12-05');
    expect(late.isOverdue).toBe(true);
    expect(late.overdueDays).toBe(4);
    expect(late.fineAmount).toBe(20000);
  });

  it('gia hạn sách trực tuyến thành công qua POST /borrows/{id}/renew', async () => {
    axiosClient.post.mockResolvedValueOnce({
      data: {
        borrowDetailId: 201,
        oldDueDate: '2026-12-01',
        newDueDate: '2026-12-08',
        renewalCount: 1,
      },
    });

    const res = await returnApi.renewBook(201);
    expect(axiosClient.post).toHaveBeenCalledWith('/borrows/201/renew');
    expect(res.success).toBe(true);
    expect(res.newDueDate).toBe('2026-12-08');
    expect(res.renewalCount).toBe(1);
  });

  it('không giả lập gia hạn khi API mất kết nối', async () => {
    const networkError = new Error('Không thể kết nối đến máy chủ thư viện');
    axiosClient.post.mockRejectedValueOnce(networkError);

    await expect(returnApi.renewBook(201)).rejects.toBe(networkError);
  });

  it('tạo phiếu hẹn trả sớm thành công với mã QR trả sách', async () => {
    axiosClient.post.mockResolvedValueOnce({
      data: {
        ticketId: 501,
        ticketCode: 'RT-20261130-1001',
        scheduledReturnDate: '2026-12-03',
        status: 'PENDING_RETURN',
        qrCodeBase64: 'data:image/png;base64,RETURN_QR',
        books: [{ borrowDetailId: 201, title: 'Python' }],
      },
    });

    const res = await returnApi.createReturnTicket({
      borrowDetailIds: [201],
      scheduledReturnDate: '2026-12-03',
    });

    expect(res.success).toBe(true);
    expect(res.ticketCode).toBe('RT-20261130-1001');
    expect(res.qrCodeBase64).toBe('data:image/png;base64,RETURN_QR');
  });

  it('không giả lập phiếu hẹn trả khi API mất kết nối', async () => {
    const networkError = new Error('Không thể kết nối đến máy chủ thư viện');
    axiosClient.post.mockRejectedValueOnce(networkError);

    await expect(
      returnApi.createReturnTicket({
        borrowDetailIds: [201],
        scheduledReturnDate: '2026-12-03',
      })
    ).rejects.toBe(networkError);
  });
});
