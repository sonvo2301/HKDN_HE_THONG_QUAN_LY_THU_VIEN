import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/bookApi', () => ({
  default: {
    getBooks: vi.fn(),
    getFilterStats: vi.fn(),
    getRecommendedBooks: vi.fn(),
  },
}));

vi.mock('../services/borrowApi', () => ({
  default: {
    getMyLoans: vi.fn(),
    getMyOrders: vi.fn(),
    getMyFines: vi.fn(),
    checkStudentBorrowEligibility: vi.fn(),
  },
}));

vi.mock('../services/returnApi', () => ({
  default: {
    getMyReturnTickets: vi.fn(),
  },
}));

vi.mock('../services/axiosClient', () => ({
  default: {
    post: vi.fn(),
  },
}));

import bookApi from '../services/bookApi';
import borrowApi from '../services/borrowApi';
import returnApi from '../services/returnApi';
import axiosClient from '../services/axiosClient';
import { sendMessageToAI } from '../services/aiChatService';

describe('aiChatService (Đồng bộ RAG & Hệ thống UTH)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    axiosClient.post.mockRejectedValue(new Error('AI backend unavailable'));
    localStorage.clear();

    bookApi.getFilterStats.mockResolvedValue({
      totalBooks: 2000,
      categories: [
        { category: 'Công nghệ thông tin', count: 250 },
        { category: 'Logistics & Quản lý chuỗi cung ứng', count: 180 },
      ],
      documentTypes: [
        { key: 'Giáo trình chính', label: 'Giáo trình chính', count: 1200 },
        { key: 'Sách tham khảo', label: 'Sách tham khảo', count: 500 },
        { key: 'Sách chuyên ngành', label: 'Sách chuyên ngành', count: 300 },
      ],
      campuses: [
        { key: 'CS1', label: 'Cơ sở 1 (Bình Thạnh)', count: 1400 },
        { key: 'CS2', label: 'Cơ sở 2 (Thủ Đức)', count: 900 },
        { key: 'CS3', label: 'Cơ sở 3 (Quận 12)', count: 700 },
      ],
    });
    bookApi.getRecommendedBooks.mockResolvedValue({ content: [], isFallback: true });
  });

  it('truy vấn trực tiếp backend theo chuyên ngành Logistics khi sinh viên tìm sách logistics', async () => {
    const logisticsBook = {
      id: 301,
      code: 'UTH-LOG-001',
      documentCode: 'UTH-LOG-001',
      title: 'Quản trị chuỗi cung ứng toàn cầu',
      author: 'PGS.TS Lê Hoàng',
      category: 'Logistics & Quản lý chuỗi cung ứng',
      documentType: 'Giáo trình chính',
      shelfLocation: 'B1',
      availableQuantity: 7,
      totalQuantity: 10,
      cs1Quantity: 3,
      cs2Quantity: 3,
      cs3Quantity: 1,
    };

    bookApi.getBooks.mockResolvedValue({
      content: [logisticsBook],
      totalElements: 1,
      isFallback: false,
    });
    axiosClient.post.mockResolvedValueOnce({
      data: {
        requestId: 'chat-301',
        text: 'Có sách Quản trị chuỗi cung ứng toàn cầu.',
        matchedBooks: [logisticsBook],
        source: 'ai',
        generatedAt: '2026-12-25T10:00:00',
      },
    });

    const result = await sendMessageToAI([], 'Tìm giúp mình sách logistics');

    expect(bookApi.getBooks).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'Logistics & Quản lý chuỗi cung ứng',
      })
    );
    expect(result.text).toContain('Quản trị chuỗi cung ứng toàn cầu');
    expect(result.text).toContain('Kệ B1');
    expect(result.text).toContain('CS1: 3, CS2: 3, CS3: 1');
    expect(result.matchedBooks).toHaveLength(1);
    expect(result.matchedBooks[0].id).toBe(301);
    expect(axiosClient.post).toHaveBeenCalledWith('/ai/chat', {
      message: 'Tìm giúp mình sách logistics',
      history: [],
      bookIds: [301],
    });
  });

  it('yêu cầu đăng nhập khi hỏi thông tin cá nhân lúc chưa đăng nhập', async () => {
    bookApi.getBooks.mockResolvedValue({ content: [], isFallback: true });

    const result = await sendMessageToAI([], 'Sách của tôi đang mượn là gì?');

    expect(result.text).toContain('/login');
    expect(result.isPrivate).toBe(true);
    expect(axiosClient.post).not.toHaveBeenCalled();
  });

  it('hiển thị đúng dữ liệu cá nhân (sách đang mượn, đơn Pick & Go, phiếu hẹn trả, nợ phạt) khi đã đăng nhập', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    localStorage.setItem(
      'user',
      JSON.stringify({
        id: 10,
        username: '2251120001',
        fullName: 'Nguyễn Minh Quân',
        major: 'Công nghệ thông tin',
      })
    );

    bookApi.getBooks.mockResolvedValue({ content: [], isFallback: true });
    borrowApi.getMyLoans.mockResolvedValue([
      {
        borrowDetailId: 55,
        orderCode: 'OD-20261201-1001',
        title: 'An toàn và bảo mật thông tin',
        dueDate: '2027-01-15',
        renewalCount: 1,
        canRenew: true,
        status: 'BORROWING',
      },
    ]);
    borrowApi.getMyOrders.mockResolvedValue([
      {
        id: 88,
        orderCode: 'OD-20261205-2026',
        status: 'READY_FOR_PICKUP',
        pickupDate: '2026-12-06',
      },
    ]);
    borrowApi.getMyFines.mockResolvedValue([]);
    borrowApi.checkStudentBorrowEligibility.mockResolvedValue({
      eligible: true,
      activeBorrowCount: 1,
      remainingQuota: 19,
    });
    returnApi.getMyReturnTickets.mockResolvedValue([
      {
        id: 9,
        ticketCode: 'RT-20261205-4455',
        scheduledReturnDate: '2026-12-10',
        status: 'PENDING_RETURN',
      },
    ]);

    const loansReply = await sendMessageToAI([], 'Sách của tôi đang mượn');
    expect(loansReply.text).toContain('1/20 cuốn');
    expect(loansReply.text).toContain('An toàn và bảo mật thông tin');
    expect(loansReply.text).toContain('/loans');
    expect(loansReply.isPrivate).toBe(true);
    expect(axiosClient.post).not.toHaveBeenCalled();

    const orderReply = await sendMessageToAI([], 'Đơn đặt mượn của tôi');
    expect(orderReply.text).toContain('OD-20261205-2026');
    expect(orderReply.text).toContain('READY_FOR_PICKUP');

    const ticketReply = await sendMessageToAI([], 'Phiếu hẹn trả của tôi');
    expect(ticketReply.text).toContain('RT-20261205-4455');
  });

  it('không khẳng định tài khoản rỗng khi không tải được dữ liệu cá nhân', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    localStorage.setItem('user', JSON.stringify({ username: '2251120001', fullName: 'SV Test' }));
    bookApi.getBooks.mockResolvedValue({ content: [], isFallback: true });
    borrowApi.getMyLoans.mockRejectedValue(new Error('Network Error'));

    const reply = await sendMessageToAI([], 'Sách của tôi đang mượn là gì?');

    expect(reply.text).toContain('chưa thể tải dữ liệu tài khoản');
    expect(reply.text).not.toContain('không có sách nào đang mượn');
  });

  it('không nhầm câu hỏi quy định phạt chung thành kiểm tra phạt cá nhân dù đang đăng nhập', async () => {
    localStorage.setItem('token', 'real-jwt-token');
    localStorage.setItem('user', JSON.stringify({ id: 10, username: '2251120001', fullName: 'SV Test' }));
    bookApi.getBooks.mockResolvedValue({ content: [], isFallback: true });
    borrowApi.getMyLoans.mockResolvedValue([]);
    borrowApi.getMyOrders.mockResolvedValue([]);
    borrowApi.getMyFines.mockResolvedValue([]);
    borrowApi.checkStudentBorrowEligibility.mockResolvedValue({
      eligible: true,
      activeBorrowCount: 0,
      remainingQuota: 20,
    });
    returnApi.getMyReturnTickets.mockResolvedValue([]);

    const reply = await sendMessageToAI([], 'Phạt trễ hạn bao nhiêu tiền?');
    expect(reply.text).toContain('5.000 VNĐ');
    expect(reply.text).not.toContain('BR04');
  });

  it('gửi câu hỏi tự nhiên liên cơ sở trực tiếp tới Gemini thay vì chặn bằng FAQ cứng nhắc', async () => {
    bookApi.getBooks.mockResolvedValue({ content: [], isFallback: true });
    axiosClient.post.mockResolvedValueOnce({
      data: {
        requestId: 'chat-campus-1',
        text: 'Được nhé! Bạn chỉ cần chọn cơ sở nhận là CS3 khi đặt Pick & Go rồi qua CS3 lấy sách.',
        matchedBooks: [],
        source: 'ai',
        generatedAt: '2026-12-29T11:30:00',
      },
    });

    const reply = await sendMessageToAI(
      [],
      'hiện tại nếu tôi đang ngồi ở cơ sở 1 THÌ có lấy sách ở cơ sở 3 được không'
    );

    expect(axiosClient.post).toHaveBeenCalledWith(
      '/ai/chat',
      expect.objectContaining({
        message: 'hiện tại nếu tôi đang ngồi ở cơ sở 1 THÌ có lấy sách ở cơ sở 3 được không',
      })
    );
    expect(reply.source).toBe('ai');
    expect(reply.text).toContain('CS3');
    expect(reply.text).not.toContain('Bạn muốn hỏi về quy định mượn, gia hạn');
  });

  it('khi backend offline, câu hỏi lấy sách liên cơ sở trả lời đúng quy định thay vì liệt kê sách ngẫu nhiên', async () => {
    bookApi.getBooks.mockResolvedValue({ content: [], isFallback: true });
    axiosClient.post.mockRejectedValueOnce(new Error('Network Error'));

    const reply = await sendMessageToAI(
      [],
      'hiện tại nếu tôi đang ngồi ở cơ sở 1 THÌ có lấy sách ở cơ sở 3 được không'
    );

    expect(reply.source).toBe('fallback');
    expect(reply.text).toContain('luân chuyển');
    expect(reply.text).toContain('CS3');
    expect(reply.text).not.toContain('Kết quả tra cứu trong kho sách');
    expect(reply.matchedBooks).toEqual([]);
  });
});
