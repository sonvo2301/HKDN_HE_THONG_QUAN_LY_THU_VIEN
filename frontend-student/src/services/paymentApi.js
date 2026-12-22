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

  /**
   * Tạo mã VietQR MB Bank thanh toán gia hạn online (+45 ngày, 10.000đ/cuốn/lần).
   * @param {Array<number>} borrowDetailIds
   */
  async createOnlineRenewalQr(borrowDetailIds = []) {
    const ids = Array.isArray(borrowDetailIds)
      ? borrowDetailIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
      : [];
    const response = await axiosClient.post('/payments/online-renewal/qr', {
      borrowDetailIds: ids,
    });
    return response?.data || response;
  },

  /**
   * Kiểm tra trạng thái thanh toán QR gia hạn online (SePay tự cập nhật PAID).
   */
  async getOnlineRenewalStatus(sessionId) {
    if (!sessionId) return null;
    const response = await axiosClient.get(`/payments/online-renewal/${sessionId}/status`);
    return response?.data || response;
  },

  /**
   * Xác nhận thủ công gia hạn online (chỉ bật khi chưa cấu hình SePay webhook key).
   */
  async confirmOnlineRenewal(sessionId) {
    if (!sessionId) {
      throw new Error('Mã phiên gia hạn không hợp lệ');
    }
    const response = await axiosClient.post(`/payments/online-renewal/${sessionId}/confirm`);
    return response?.data || response;
  },

  /**
   * Lấy mã QR thẻ sinh viên (STU|{MSSV}) để thủ thư quét khi gia hạn trực tiếp tại quầy.
   */
  async getMyStudentCardQr() {
    const response = await axiosClient.get('/qr/my-student-card');
    return response?.data || response;
  },
};

export default paymentApi;
