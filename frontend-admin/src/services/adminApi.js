import axiosClient from './axiosClient'

/*
 * Dịch vụ API quản lý danh mục và kho sách dành cho thủ thư.
 * Kết nối trực tiếp tới Database qua Backend (/api/admin/inventory).
 */
const adminApi = {
  /*
   * Lấy danh sách đầu sách thật trong kho từ DB có hỗ trợ tìm kiếm và lọc theo thể loại.
   */
  async getInventory(params = {}) {
    try {
      const res = await axiosClient.get('/admin/inventory', { params })
      const list = Array.isArray(res) ? res : res?.data || []
      return Array.isArray(list) ? list : []
    } catch (error) {
      console.error('Lỗi tải danh mục kho sách từ DB:', error.message)
      return []
    }
  },

  /*
   * Lấy thông tin chi tiết một đầu sách theo ID từ DB.
   */
  async getBookById(id) {
    const res = await axiosClient.get(`/admin/inventory/${id}`)
    return res?.data || res
  },

  /*
   * Thêm đầu sách mới vào kho tài liệu trong DB.
   */
  async createBook(bookData) {
    const res = await axiosClient.post('/admin/inventory', bookData)
    return res?.data || res
  },

  /*
   * Cập nhật thông tin đầu sách, vị trí kệ và số lượng trong kho DB.
   */
  async updateBook(id, updateData) {
    const res = await axiosClient.put(`/admin/inventory/${id}`, updateData)
    return res?.data || res
  },

  /*
   * Cập nhật số lượng nhập kho cho một đầu sách (cộng thêm số bản sách nhập mới vào DB).
   */
  async stockInBook(id, { quantity, note = '' }) {
    const current = await this.getBookById(id)
    const added = Number(quantity) || 0
    const newTotal = (Number(current.totalCopies ?? current.totalQuantity) || 0) + added
    const newAvailable = (Number(current.availableCopies ?? current.availableQuantity) || 0) + added
    return this.updateBook(id, {
      ...current,
      totalCopies: newTotal,
      availableCopies: newAvailable,
      note
    })
  },

  /*
   * Xóa một đầu sách khỏi danh mục kho DB.
   */
  async deleteBook(id) {
    const res = await axiosClient.delete(`/admin/inventory/${id}`)
    return res?.data || res
  },

  /*
   * Lấy danh sách các thể loại sách thực tế đang có trong Database.
   */
  async getCategories() {
    try {
      const books = await this.getInventory()
      const uniqueCategories = Array.from(
        new Set(books.map((b) => b.category).filter(Boolean))
      )
      return uniqueCategories
    } catch (error) {
      console.error('Lỗi tải danh sách thể loại từ DB:', error.message)
      return []
    }
  },

  /*
   * Lấy danh sách tài khoản người dùng từ Database (/api/admin/users).
   */
  async getUsers(params = {}) {
    try {
      const queryParams = {
        keyword: params.keyword?.trim() || undefined,
        role: params.role && params.role !== 'ALL' ? params.role : undefined,
        status: params.status && params.status !== 'ALL' ? params.status : undefined,
        page: params.page ?? 0,
        size: params.size ?? 100
      }
      const res = await axiosClient.get('/admin/users', { params: queryParams })
      const payload = res?.data ?? res
      const list = Array.isArray(payload?.content)
        ? payload.content
        : Array.isArray(payload)
          ? payload
          : []
      return {
        users: list,
        totalElements: payload?.totalElements ?? list.length,
        totalPages: payload?.totalPages ?? 1
      }
    } catch (error) {
      console.error('Lỗi tải danh sách người dùng từ DB:', error.message)
      return { users: [], totalElements: 0, totalPages: 1 }
    }
  },

  /*
   * Khóa hoặc mở khóa tài khoản người dùng trong Database (/api/admin/users/{id}/status).
   */
  async updateUserStatus(id, status) {
    const res = await axiosClient.patch(`/admin/users/${id}/status`, null, {
      params: { status }
    })
    return res?.data || res
  },
}

export default adminApi
