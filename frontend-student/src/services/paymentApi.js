import axiosClient from './axiosClient';

/**
 * Service gọi API thanh toán trực tuyến VietQR Techcombank cho tiền phạt quá hạn của Sinh viên.
 */
export const paymentApi = {
  /**
   * Tạo phiên thanh toán VietQR cho toàn bộ hoặc một số sách quá hạn của sinh viên đang đăng nhập.
   * @param {Array<number>} [borrowDetailIds]
   */
  async createOverdueFineQr(borrowDetailIds = []) {
    const ids = Array.isArray(borrowDetailIds)
      ? borrowDetailIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
      : [];
    const response = await axiosClient.post('/payments/overdue-fine/qr', {
      ...(ids.length > 0 ? { borrowDetailIds: ids } : {}),
    });
    return response?.data || response;
  },

  /**
   * Kiểm tra trạng thái phiên thanh toán QR (SePay webhook tự cập nhật PAID).
   */
  async getOverdueFinePaymentStatus(sessionId) {
    if (!sessionId) return null;
    const response = await axiosClient.get(`/payments/overdue-fine/${sessionId}/status`);
    return response?.data || response;
  },

  /**
   * Xác nhận thủ công hoàn tất chuyển khoản (chỉ khả dụng khi môi trường chưa cấu hình SePay webhook key).
   */
  async confirmOverdueFinePayment(sessionId) {
    if (!sessionId) {
      throw new Error('Mã phiên thanh toán không hợp lệ');
    }
    const response = await axiosClient.post(`/payments/overdue-fine/${sessionId}/confirm`);
    return response?.data || response;
  },
};

export default paymentApi;
