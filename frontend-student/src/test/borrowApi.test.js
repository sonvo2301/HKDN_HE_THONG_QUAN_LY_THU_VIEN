import { describe, it, expect, vi, beforeEach } from 'vitest';
import { borrowApi, MAX_BOOKS_PER_STUDENT } from '../services/borrowApi';
import axiosClient from '../services/axiosClient';

vi.mock('../services/axiosClient', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

describe('borrowApi (TV3 Student Frontend)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('chặn mượn sách theo BR01 và cộng đúng totalAmount từ Fine entity khi có nợ phạt UNPAID', async () => {
    axiosClient.get.mockImplementation((url) => {
      if (url === '/operations/fines/my-fines') {
        return Promise.resolve({
          data: [
            { id: 1, status: 'UNPAID', totalAmount: 15000 },
            { id: 2, status: 'UNPAID', totalAmount: 10000 },
            { id: 3, status: 'PAID', totalAmount: 50000 },
          ],
        });
      }
      if (url === '/borrows/my-loans') {
        return Promise.resolve({ data: [] });
      }
      return Promise.resolve({ data: [] });
    });

    const result = await borrowApi.checkStudentBorrowEligibility({ addingCount: 1 });

    expect(result.eligible).toBe(false);
    expect(result.unpaidFines).toHaveLength(2);
    expect(result.reason).toContain('25.000');
    expect(result.reason).not.toContain('BR01');
  });

  it('chặn mượn khi tổng sách đang giữ + sách đặt thêm vượt quá 20 cuốn (BR01)', async () => {
    axiosClient.get.mockImplementation((url) => {
      if (url === '/operations/fines/my-fines') {
        return Promise.resolve({ data: [] });
      }
      if (url === '/borrows/my-loans') {
        return Promise.resolve({
          data: Array.from({ length: 19 }, (_, idx) => ({
            id: idx + 1,
            status: idx === 2 ? 'OVERDUE' : 'BORROWING',
          })),
        });
      }
      return Promise.resolve({ data: [] });
    });

    const result = await borrowApi.checkStudentBorrowEligibility({ addingCount: 2 });

    expect(MAX_BOOKS_PER_STUDENT).toBe(20);
    expect(result.eligible).toBe(false);
    expect(result.activeBorrowCount).toBe(19);
    expect(result.remainingQuota).toBe(1);
    expect(result.reason).toContain('Vượt hạn mức');
  });

  it.each([
    ['/operations/fines/my-fines', '/borrows/my-loans'],
    ['/borrows/my-loans'],
  ])('không cho phép mượn khi không xác minh được dữ liệu %s', async (...failedUrlArgs) => {
    const failedUrl = failedUrlArgs[0];
    axiosClient.get.mockImplementation((url) => {
      if (url === failedUrl) {
        return Promise.reject(new Error('Network Error'));
      }
      return Promise.resolve({ data: [] });
    });

    await expect(borrowApi.checkStudentBorrowEligibility()).rejects.toThrow('Network Error');
  });

  it('từ chối kiểm tra điều kiện khi backend trả dữ liệu không đúng định dạng', async () => {
    axiosClient.get.mockResolvedValueOnce({ data: { items: [] } });

    await expect(borrowApi.checkStudentBorrowEligibility()).rejects.toThrow(
      'Không thể xác minh khoản phạt của bạn'
    );
  });

  it('tạo đơn mượn thành công qua API và trả về orderCode + qrCodeBase64', async () => {
    axiosClient.post.mockResolvedValueOnce({
      data: {
        orderId: 101,
        orderCode: 'OD-20261130-1001',
        status: 'NEW',
        pickupDate: '2026-12-01',
        qrCodeBase64: 'data:image/png;base64,MOCK_QR',
        books: [{ id: 1, title: 'Lập trình Python' }],
      },
    });

    const res = await borrowApi.createBorrowOrder({
      bookIds: [1],
      pickupDate: '2026-12-01',
      note: 'Cơ sở 1',
    });

    expect(res.success).toBe(true);
    expect(res.orderCode).toBe('OD-20261130-1001');
    expect(res.qrCodeBase64).toBe('data:image/png;base64,MOCK_QR');
  });

  it('không giả lập tạo đơn thành công khi API mất kết nối', async () => {
    const networkError = new Error('Không thể kết nối đến máy chủ thư viện');
    axiosClient.post.mockRejectedValueOnce(networkError);

    await expect(
      borrowApi.createBorrowOrder({
        bookIds: [1],
        pickupDate: '2026-12-01',
      })
    ).rejects.toBe(networkError);
  });

  it('lấy danh sách tiền phạt và truyền lỗi mạng thay vì giả vờ không có khoản phạt', async () => {
    axiosClient.get.mockResolvedValueOnce({
      data: [{ id: 10, fineCode: 'FN-01', totalAmount: 20000, status: 'UNPAID' }],
    });

    const fines = await borrowApi.getMyFines();
    expect(fines).toHaveLength(1);
    expect(fines[0].totalAmount).toBe(20000);

    axiosClient.get.mockRejectedValueOnce(new Error('Network Error'));
    await expect(borrowApi.getMyFines()).rejects.toThrow('Network Error');
  });

  it('từ chối payload sai định dạng thay vì coi như không có sách đang mượn', async () => {
    axiosClient.get.mockResolvedValueOnce({ data: { items: [] } });

    await expect(borrowApi.getMyLoans()).rejects.toThrow(
      'Dữ liệu sách đang mượn không đúng định dạng.'
    );
  });
});
