import axiosClient from './axiosClient'

const bookCopyApi = {
  async getByBook(bookId, params = {}) {
    const query = {
      campus: params.campus && params.campus !== 'ALL' ? params.campus : undefined,
      status: params.status && params.status !== 'ALL' ? params.status : undefined,
    }
    const res = await axiosClient.get(`/book-copies/book/${bookId}`, { params: query })
    const data = res?.data ?? res
    return Array.isArray(data) ? data : []
  },

  async lookup(copyCode) {
    const clean = String(copyCode || '').trim().toUpperCase()
    if (!clean) throw new Error('Mã bản sao không được để trống')
    try {
      const res = await axiosClient.get(`/book-copies/lookup/${encodeURIComponent(clean)}`)
      return res?.data ?? res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || `Không tìm thấy mã bản sao ${clean}`)
    }
  },

  async updateCondition(copyId, { currentCondition, currentConditions, conditionNote }) {
    try {
      const res = await axiosClient.put(`/book-copies/${copyId}/condition`, {
        currentCondition,
        currentConditions,
        conditionNote,
      })
      return res?.data ?? res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể cập nhật tình trạng bản sao')
    }
  },

  async getQrLabels(copyIds = []) {
    try {
      const res = await axiosClient.post('/book-copies/qr-labels', { copyIds })
      const data = res?.data ?? res
      return Array.isArray(data) ? data : []
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể tạo tem QR bản sao')
    }
  },
}

export default bookCopyApi
