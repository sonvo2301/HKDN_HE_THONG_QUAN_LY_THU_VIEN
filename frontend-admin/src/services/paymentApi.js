import axiosClient from './axiosClient'

const paymentApi = {
  async createReturnTicketQr(ticketId, payload = {}) {
    try {
      const res = await axiosClient.post(`/payments/return-ticket/${ticketId}/qr`, payload)
      return res?.data || res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể tạo mã QR thanh toán')
    }
  },

  async getReturnTicketPaymentStatus(ticketId) {
    try {
      const res = await axiosClient.get(`/payments/return-ticket/${ticketId}/status`)
      return res?.data || res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể kiểm tra trạng thái thanh toán')
    }
  }
}

export default paymentApi
