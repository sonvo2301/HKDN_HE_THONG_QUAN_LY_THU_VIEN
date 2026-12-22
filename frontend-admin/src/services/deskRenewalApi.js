import axiosClient from './axiosClient'

const deskRenewalApi = {
  async lookupStudent(studentCode) {
    const clean = String(studentCode || '').trim()
    if (!clean) throw new Error('Vui lòng nhập hoặc quét mã số sinh viên')
    try {
      const res = await axiosClient.get(`/borrows/desk-renewal/student/${encodeURIComponent(clean)}`)
      return res?.data ?? res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không tìm thấy sinh viên')
    }
  },

  async verifyCopy(studentId, copyCode) {
    const clean = String(copyCode || '').trim().toUpperCase()
    if (!clean) throw new Error('Vui lòng quét hoặc nhập mã bản sách')
    try {
      const res = await axiosClient.post('/borrows/desk-renewal/verify-copy', {
        studentId,
        copyCode: clean,
      })
      return res?.data ?? res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể đối chiếu mã bản sách')
    }
  },

  async confirmRenewal({ studentId, items, paymentMethod = null, note = '' }) {
    try {
      const res = await axiosClient.post('/borrows/desk-renewal/confirm', {
        studentId,
        items,
        paymentMethod,
        note,
      })
      return res?.data ?? res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể hoàn tất gia hạn tại quầy')
    }
  },

  async createPaymentQr({ studentId, items, note = '' }) {
    try {
      const res = await axiosClient.post('/payments/desk-renewal/qr', {
        studentId,
        items,
        note,
      })
      return res?.data ?? res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể tạo mã QR thanh toán phí trễ hạn')
    }
  },

  async getPaymentQrStatus(sessionId) {
    if (!sessionId) return null
    const res = await axiosClient.get(`/payments/desk-renewal/${encodeURIComponent(sessionId)}/status`)
    return res?.data ?? res
  },

  async confirmPaymentQrManually(sessionId) {
    try {
      const res = await axiosClient.post(`/payments/desk-renewal/${encodeURIComponent(sessionId)}/confirm`)
      return res?.data ?? res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể xác nhận chuyển khoản')
    }
  },
}

export default deskRenewalApi
