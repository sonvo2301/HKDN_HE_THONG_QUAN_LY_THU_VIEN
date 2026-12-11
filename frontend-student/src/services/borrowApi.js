import axiosClient from './axiosClient';
import { normalizeCampusCode, getCampusInfo } from '../utils/campusStock';

/**
 * Service API Quản lý Mượn Sách & Quy tắc Nghiệp vụ BR01 - BR08 (TV3 - Desktop & Mobile)
 * Kết nối REST API sang Spring Boot:
 * - Gọi API tạo đơn mượn: POST /api/borrows/create
 * - Kiểm tra điều kiện nợ phạt (BR01) & hạn mức 20 cuốn: GET /api/operations/fines/my-fines & GET /api/borrows/my-loans
 * - Khóa tồn kho bi quan PESSIMISTIC_WRITE đảm bảo không bị quá bán khi đồng thời đặt mượn
 * - Sinh mã QR nhận sách quầy Pick & Go trong thời hạn giữ chỗ 48h (BR05)
 * - Tra cứu hồ sơ mượn hiện hành: GET /api/borrows/my-loans & GET /api/borrows/my-orders
 * - Hủy đơn mượn khi chưa nhận sách: POST /api/borrows/{orderId}/cancel
 */

export const MAX_BOOKS_PER_STUDENT = 20; // Quy định BR01

export function countActiveBorrowDetails(loans = []) {
  if (!Array.isArray(loans)) return 0;
  return loans.filter((l) => {
    if (!l) return false;
    if (l.orderStatus === 'RETURNED' || l.orderStatus === 'CANCELLED') return false;
    if (l.status === 'RETURNED' || l.status === 'LOST') return false;
    return !l.status || l.status === 'BORROWING' || l.status === 'OVERDUE';
  }).length;
}

export function extractActiveBorrowedBookIds(loans = []) {
  if (!Array.isArray(loans)) return [];
  const ids = [];
  const seen = new Set();
  loans.forEach((l) => {
    if (!l) return;
    if (l.orderStatus === 'RETURNED' || l.orderStatus === 'CANCELLED') return;
    if (l.status === 'RETURNED' || l.status === 'LOST') return;
    if (l.status && l.status !== 'BORROWING' && l.status !== 'OVERDUE') return;
    const rawId = l.bookId ?? l.book?.id;
    if (rawId === undefined || rawId === null || rawId === '') return;
    const key = String(rawId);
    if (!seen.has(key)) {
      seen.add(key);
      ids.push(key);
    }
  });
  return ids;
}

export function isLoanActivelyOverdue(loan) {
  if (!loan) return false;
  if (loan.orderStatus !== 'BORROWED') return false;
  if (loan.status === 'RETURNED' || loan.status === 'LOST') return false;
  if (loan.overdueGraceActive) {
    const graceUntilTs = loan.overdueGraceUntil ? Date.parse(String(loan.overdueGraceUntil)) : 0;
    if (!graceUntilTs || graceUntilTs > Date.now()) {
      return false;
    }
  }
  if (loan.activelyOverdue === true) return true;
  if (loan.status === 'OVERDUE') return true;
  if (loan.dueDate) {
    const dueStr = String(loan.dueDate).slice(0, 10);
    const due = new Date(dueStr);
    const today = new Date();
    due.setHours(0, 0, 0, 0);
    today.setHours(0, 0, 0, 0);
    if (!Number.isNaN(due.getTime()) && due.getTime() < today.getTime()) {
      return true;
    }
  }
  return false;
}

export const borrowApi = {
  /**
   * Tạo đơn đặt mượn sách trực tuyến mới
   * Backend Spring Boot xử lý:
   * - Kiểm tra nợ phạt UNPAID (chặn nếu vi phạm BR01)
   * - Khóa bi quan PESSIMISTIC_WRITE trừ tồn kho availableQuantity
   * - Sinh mã QR Base64 để quét tại quầy Pick & Go
   * 
   * @param {Object} data - Dữ liệu yêu cầu đặt mượn
   * @param {Array<number>} data.bookIds - Danh sách ID các cuốn sách
   * @param {string} data.pickupDate - Ngày hẹn lấy sách (YYYY-MM-DD)
   * @param {string} [data.note] - Ghi chú sinh viên (ví dụ cơ sở hẹn lấy)
   * @returns {Promise<Object>} Chi tiết đơn mượn kèm mã QR
   */
  async createBorrowOrder(data) {
    const { bookIds = [], pickupDate, pickupCampus = 'CS1', pickupTimeSlot = '', note = '' } = data;
    const normalizedCampus = normalizeCampusCode(pickupCampus || note) || 'CS1';
    const campusInfo = getCampusInfo(normalizedCampus);

    if (!Array.isArray(bookIds) || bookIds.length === 0) {
      throw new Error('Vui lòng chọn ít nhất 1 cuốn sách vào giỏ mượn');
    }

    if (bookIds.length > MAX_BOOKS_PER_STUDENT) {
      throw new Error(`Vượt quá hạn mức mượn tối đa ${MAX_BOOKS_PER_STUDENT} cuốn / sinh viên (Quy định BR01)`);
    }

    if (!pickupDate) {
      throw new Error('Vui lòng chọn ngày hẹn nhận tài liệu tại quầy');
    }

    const payload = {
      bookIds: bookIds.map((id) => Number(id)),
      pickupDate,
      pickupCampus: normalizedCampus,
      ...(pickupTimeSlot ? { pickupTimeSlot: String(pickupTimeSlot).trim() } : {}),
      note: note.trim(),
    };

    try {
      const response = await axiosClient.post('/borrows/create', payload);
      const result = response?.data || response;
      const resCampus = normalizeCampusCode(result.pickupCampus) || normalizedCampus;
      return {
        success: true,
        orderId: result.orderId,
        orderCode: result.orderCode,
        status: result.status || 'NEW',
        pickupDate: result.pickupDate || pickupDate,
        pickupCampus: resCampus,
        pickupCampusLabel: result.pickupCampusLabel || getCampusInfo(resCampus).fullName,
        expectedDueDate: result.expectedDueDate,
        qrCodeBase64: result.qrCodeBase64,
        books: result.books || [],
        message: result.message || 'Đặt mượn sách thành công! Vui lòng lưu mã QR để nhận sách tại quầy.',
      };
    } catch (error) {
      console.warn('[borrowApi.createBorrowOrder] Lỗi từ Backend, xử lý chế độ dự phòng:', error.message || error);

      // Nếu lỗi trả về từ máy chủ là lỗi nghiệp vụ (ví dụ có nợ phạt hoặc hết sách), quăng lỗi ra UI
      if (error?.message && !error.message.includes('kết nối đến máy chủ')) {
        throw error;
      }

      // Mô phỏng tạo đơn mượn thành công khi Backend Spring Boot chưa chạy (Chế độ mô phỏng sinh viên)
      const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const randomPart = Math.floor(1000 + Math.random() * 9000);
      const mockOrderCode = `OD-${datePart}-${randomPart}`;

      return {
        success: true,
        orderId: Date.now(),
        orderCode: mockOrderCode,
        status: 'NEW',
        pickupDate,
        pickupCampus: normalizedCampus,
        pickupCampusLabel: campusInfo.fullName,
        note,
        qrCodeBase64: null, // Sẽ render bằng thư viện SVG/Canvas trên UI nếu chưa có base64
        books: bookIds.map((id) => ({ id, pickupCampus: normalizedCampus })),
        isOfflineSimulation: true,
        message: 'Đã tạo đơn mượn Pick & Go (Chế độ mô phỏng dữ liệu cục bộ)',
      };
    }
  },

  /**
   * Kiểm tra điều kiện đủ điều kiện mượn sách của sinh viên theo quy định BR01:
   * 1. Không có biên lai phạt trễ hạn chưa nộp (UNPAID)
   * 2. Tổng số sách đang giữ + đang đặt chưa vượt quá 20 cuốn
   * 
   * @param {Object} [options]
   * @param {number} [options.addingCount=0] - Số cuốn dự kiến mượn thêm
   * @returns {Promise<{ eligible: boolean, unpaidFines: Array, activeBorrowCount: number, remainingQuota: number, reason?: string }>}
   */
  async checkStudentBorrowEligibility(options = {}) {
    const { addingCount = 0 } = options;

    let unpaidFines = [];
    let activeLoans = [];

    try {
      // 1. Kiểm tra nợ phạt sinh viên
      const fineResponse = await axiosClient.get('/operations/fines/my-fines');
      const fineData = fineResponse?.data || fineResponse;
      if (Array.isArray(fineData)) {
        unpaidFines = fineData.filter((f) => f.status === 'UNPAID');
      }
    } catch (error) {
      console.warn('[borrowApi.checkEligibility] Không thể lấy danh sách phạt:', error.message);
    }

    try {
      // 2. Kiểm tra các cuốn đang mượn / đặt giữ
      const loansResponse = await axiosClient.get('/borrows/my-loans');
      const loansData = loansResponse?.data || loansResponse;
      if (Array.isArray(loansData)) {
        activeLoans = loansData.filter(
          (l) =>
            l &&
            l.orderStatus !== 'RETURNED' &&
            l.orderStatus !== 'CANCELLED' &&
            l.status !== 'RETURNED' &&
            l.status !== 'LOST' &&
            (!l.status || l.status === 'BORROWING' || l.status === 'OVERDUE')
        );
      }
    } catch (error) {
      console.warn('[borrowApi.checkEligibility] Không thể lấy danh sách mượn:', error.message);
    }

    const activeBorrowCount = activeLoans.length;
    const remainingQuota = Math.max(0, MAX_BOOKS_PER_STUDENT - activeBorrowCount);

    // Kiểm tra nợ phạt (Backend Fine entity dùng trường totalAmount)
    if (unpaidFines.length > 0) {
      const totalUnpaid = unpaidFines.reduce(
        (sum, f) => sum + (Number(f.totalAmount ?? f.amount ?? 0) || 0),
        0
      );
      return {
        eligible: false,
        blockedByOverdue: true,
        unpaidFines,
        overdueLoans: [],
        totalOverdueFine: totalUnpaid,
        activeBorrowCount,
        remainingQuota,
        reason: `Bạn có ${unpaidFines.length} khoản phạt chưa thanh toán (${totalUnpaid.toLocaleString('vi-VN')} đ). Vui lòng hoàn tất nộp phạt trước khi mượn sách mới (BR01).`,
      };
    }

    // Kiểm tra có bất kỳ cuốn sách nào đang quá hạn chưa đóng phạt (hoặc quá 24h sau đóng phạt)
    const overdueLoans = activeLoans.filter(isLoanActivelyOverdue);
    if (overdueLoans.length > 0) {
      const totalOverdueFine = overdueLoans.reduce(
        (sum, l) => sum + (Number(l.fineAmount ?? 0) || 0),
        0
      );
      return {
        eligible: false,
        blockedByOverdue: true,
        unpaidFines: [],
        overdueLoans,
        totalOverdueFine,
        activeBorrowCount,
        remainingQuota,
        reason: `Bạn đang có ${overdueLoans.length} cuốn sách quá hạn${totalOverdueFine > 0 ? ` (tạm tính ${totalOverdueFine.toLocaleString('vi-VN')} đ)` : ''}. Toàn bộ chức năng tạo đơn mượn mới và gia hạn bị khóa cho tới khi bạn đóng phạt qua mã QR và gia hạn hoặc trả sách trong vòng 24 giờ.`,
      };
    }

    // Kiểm tra vượt hạn mức
    if (activeBorrowCount + addingCount > MAX_BOOKS_PER_STUDENT) {
      return {
        eligible: false,
        blockedByOverdue: false,
        unpaidFines: [],
        overdueLoans: [],
        totalOverdueFine: 0,
        activeBorrowCount,
        remainingQuota,
        reason: `Vượt hạn mức mượn sách tối đa ${MAX_BOOKS_PER_STUDENT} cuốn. Hiện bạn đang giữ ${activeBorrowCount} cuốn, chỉ có thể mượn thêm tối đa ${remainingQuota} cuốn (BR01).`,
      };
    }

    return {
      eligible: true,
      blockedByOverdue: false,
      unpaidFines: [],
      overdueLoans: [],
      totalOverdueFine: 0,
      activeBorrowCount,
      remainingQuota,
    };
  },

  /**
   * Đếm chính xác số cuốn đang mượn / đặt giữ chiếm hạn mức BR01 (tối đa 20 cuốn)
   * @returns {Promise<number>}
   */
  async getActiveBorrowCount() {
    const state = await this.getActiveBorrowState();
    return state.activeBorrowCount;
  },

  /**
   * Trả về đồng thời số cuốn đang giữ và danh sách ID sách đang mượn / đặt giữ
   * @returns {Promise<{ activeBorrowCount: number, borrowedBookIds: Array<string> }>}
   */
  async getActiveBorrowState() {
    if (typeof window !== 'undefined') {
      const token = localStorage.getItem('token') || localStorage.getItem('accessToken');
      if (!token || token === 'demo-offline-jwt-token') {
        return { activeBorrowCount: 0, borrowedBookIds: [] };
      }
    }
    const list = await this.getMyLoans();
    return {
      activeBorrowCount: countActiveBorrowDetails(list),
      borrowedBookIds: extractActiveBorrowedBookIds(list),
    };
  },

  /**
   * Lấy danh sách các cuốn sách sinh viên hiện đang mượn
   * @returns {Promise<Array>} Danh sách sách kèm trạng thái gia hạn (canRenew, renewalCount, dueDate)
   */
  async getMyLoans() {
    try {
      const response = await axiosClient.get('/borrows/my-loans');
      const list = response?.data || response;
      if (Array.isArray(list)) {
        return list.filter(
          (item) => item?.orderStatus !== 'RETURNED' && item?.orderStatus !== 'CANCELLED'
        );
      }
      return [];
    } catch (error) {
      console.warn('[borrowApi.getMyLoans] Fallback dữ liệu rỗng:', error.message);
      return [];
    }
  },

  /**
   * Lấy lịch sử các đơn đặt mượn của sinh viên
   */
  async getMyOrders() {
    try {
      const response = await axiosClient.get('/borrows/my-orders');
      const list = response?.data || response;
      if (Array.isArray(list)) {
        return list;
      }
      return [];
    } catch (error) {
      console.warn('[borrowApi.getMyOrders] Fallback dữ liệu rỗng:', error.message);
      return [];
    }
  },

  /**
   * Lấy danh sách biên lai tiền phạt của sinh viên đang đăng nhập
   */
  async getMyFines() {
    try {
      const response = await axiosClient.get('/operations/fines/my-fines');
      const list = response?.data || response;
      if (Array.isArray(list)) {
        return list;
      }
      return [];
    } catch (error) {
      console.warn('[borrowApi.getMyFines] Fallback danh sách rỗng:', error.message);
      return [];
    }
  },

  /**
   * Hủy đơn mượn khi chưa nhận sách (Backend tự động cộng hoàn lại số lượng khả dụng vào kho)
   * @param {number|string} orderId - ID đơn mượn
   */
  async cancelBorrowOrder(orderId) {
    try {
      const response = await axiosClient.post(`/borrows/${orderId}/cancel`);
      return response?.data || response;
    } catch (error) {
      console.warn(`[borrowApi.cancelBorrowOrder] Lỗi khi hủy đơn #${orderId}:`, error.message);
      throw error;
    }
  },
};

export default borrowApi;
