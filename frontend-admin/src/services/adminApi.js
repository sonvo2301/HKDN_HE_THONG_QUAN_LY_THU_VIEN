import axiosClient from './axiosClient'

/* Danh sách 12 vị trí kệ chuẩn khớp 1-1 với 12 nhóm tài liệu UTH (ShelfLocation) */
const DEFAULT_SHELVES = [
  { code: 'A1', groupCode: 'CNTT', categoryName: 'Công nghệ thông tin', description: 'Kệ A1 - Tầng 1 (Công nghệ thông tin)' },
  { code: 'A2', groupCode: 'DDT', categoryName: 'Kỹ thuật điện, Điện tử & Tự động hóa', description: 'Kệ A2 - Tầng 1 (Kỹ thuật điện, Điện tử & Tự động hóa)' },
  { code: 'A3', groupCode: 'CK', categoryName: 'Kỹ thuật cơ khí & Ô tô - Tàu thủy', description: 'Kệ A3 - Tầng 1 (Kỹ thuật cơ khí & Ô tô - Tàu thủy)' },
  { code: 'B1', groupCode: 'LOG', categoryName: 'Logistics & Quản lý chuỗi cung ứng', description: 'Kệ B1 - Tầng 2 (Logistics & Quản lý chuỗi cung ứng)' },
  { code: 'B2', groupCode: 'KTVT', categoryName: 'Kinh tế vận tải & Khai thác vận tải', description: 'Kệ B2 - Tầng 2 (Kinh tế vận tải & Khai thác vận tải)' },
  { code: 'B3', groupCode: 'HH', categoryName: 'Hàng hải & Khoa học hàng hải', description: 'Kệ B3 - Tầng 2 (Hàng hải & Khoa học hàng hải)' },
  { code: 'C1', groupCode: 'CT', categoryName: 'Công trình giao thông & Xây dựng', description: 'Kệ C1 - Tầng 3 (Công trình giao thông & Xây dựng)' },
  { code: 'C2', groupCode: 'KTXD', categoryName: 'Kinh tế xây dựng & Quản lý dự án', description: 'Kệ C2 - Tầng 3 (Kinh tế xây dựng & Quản lý dự án)' },
  { code: 'C3', groupCode: 'MT', categoryName: 'Kỹ thuật & Quản lý môi trường', description: 'Kệ C3 - Tầng 3 (Kỹ thuật & Quản lý môi trường)' },
  { code: 'D1', groupCode: 'KHCB', categoryName: 'Khoa học cơ bản & Tài liệu khác', description: 'Kệ D1 - Tầng 4 (Khoa học cơ bản & Tài liệu khác)' },
  { code: 'D2', groupCode: 'NN', categoryName: 'Ngoại ngữ & Kỹ năng xã hội', description: 'Kệ D2 - Tầng 4 (Ngoại ngữ & Kỹ năng xã hội)' },
  { code: 'D3', groupCode: 'LLCT', categoryName: 'Lý luận chính trị & Pháp luật', description: 'Kệ D3 - Tầng 4 (Lý luận chính trị & Pháp luật)' },
]

function normalizeVietnamese(input) {
  if (!input || typeof input !== 'string') return ''
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
}

const SHELF_KEYWORD_RULES = [
  { code: 'C2', keywords: ['kinh te xay dung', 'quan ly du an'] },
  { code: 'B3', keywords: ['hang hai', 'dieu khien tau'] },
  { code: 'B2', keywords: ['kinh te', 'khai thac van tai', 'quan tri', 'tai chinh', 'ke toan'] },
  { code: 'C1', keywords: ['cong trinh', 'cau duong', 'giao thong'] },
  { code: 'C2', keywords: ['xay dung', 'kien truc'] },
  { code: 'A1', keywords: ['cong nghe thong tin', 'cntt', 'phan mem', 'may tinh', 'tri tue nhan tao'] },
  { code: 'A2', keywords: ['dien', 'tu dong hoa', 'vien thong'] },
  { code: 'A3', keywords: ['co khi', 'dong luc', 'o to', 'tau thuy'] },
  { code: 'B1', keywords: ['logistics', 'chuoi cung ung', 'cang bien'] },
  { code: 'C3', keywords: ['moi truong', 'an toan'] },
  { code: 'D1', keywords: ['khoa hoc co ban', 'tai lieu khac', 'toan', 'vat ly', 'hoa hoc'] },
  { code: 'D2', keywords: ['ngoai ngu', 'tieng anh', 'anh van', 'ky nang xa hoi'] },
  { code: 'D3', keywords: ['ly luan', 'chinh tri', 'phap luat', 'mac', 'ho chi minh'] },
]

/*
 * Suy luận mã vị trí kệ (A1..D3) từ tên chuyên ngành/thể loại sách.
 */
export function resolveShelfByCategory(category, shelves = DEFAULT_SHELVES) {
  const normalized = normalizeVietnamese(category)
  if (!normalized) return 'A1'

  const activeShelves = Array.isArray(shelves) && shelves.length > 0 ? shelves : DEFAULT_SHELVES
  const exact = activeShelves.find(
    (s) =>
      normalizeVietnamese(s.categoryName) === normalized ||
      (s.groupCode && s.groupCode.toLowerCase() === normalized)
  )
  if (exact) return exact.code

  for (const rule of SHELF_KEYWORD_RULES) {
    if (rule.keywords.some((kw) => normalized.includes(kw))) {
      return rule.code
    }
  }
  return 'A1'
}

/* Dữ liệu mẫu danh mục sách trong kho thư viện UTH */
const initialInventory = [
  {
    id: 1,
    code: 'UTH-CNTT-0101',
    isbn: '978-604-0-12345-1',
    title: 'Kỹ thuật lập trình Java nâng cao',
    author: 'Trần Minh Quân',
    category: 'Công nghệ thông tin',
    shelfLocation: 'Kệ A-02-03',
    totalCopies: 15,
    availableCopies: 10,
    status: 'AVAILABLE',
  },
  {
    id: 2,
    code: 'UTH-CNTT-0102',
    isbn: '978-604-0-12346-8',
    title: 'Thiết kế hệ thống vi dịch vụ với Spring Boot',
    author: 'Lê Hồng Phúc',
    category: 'Công nghệ thông tin',
    shelfLocation: 'Kệ A-04-01',
    totalCopies: 12,
    availableCopies: 5,
    status: 'AVAILABLE',
  },
  {
    id: 3,
    code: 'UTH-CSDL-0205',
    isbn: '978-604-0-23456-2',
    title: 'Nhập môn Cơ sở dữ liệu và MySQL',
    author: 'Phạm Văn Tuấn',
    category: 'Công nghệ thông tin',
    shelfLocation: 'Kệ B-01-02',
    totalCopies: 20,
    availableCopies: 14,
    status: 'AVAILABLE',
  },
  {
    id: 4,
    code: 'UTH-LOG-0301',
    isbn: '978-604-0-34567-3',
    title: 'Quản trị chuỗi cung ứng và logistics cảng biển',
    author: 'Đỗ Mạnh Hùng',
    category: 'Logistics & Cảng biển',
    shelfLocation: 'Kệ C-02-05',
    totalCopies: 18,
    availableCopies: 8,
    status: 'AVAILABLE',
  },
  {
    id: 5,
    code: 'UTH-LUAT-0302',
    isbn: '978-604-0-34568-0',
    title: 'Luật Hàng hải quốc tế',
    author: 'Nguyễn Thu Hương',
    category: 'Logistics & Cảng biển',
    shelfLocation: 'Kệ C-03-02',
    totalCopies: 10,
    availableCopies: 0,
    status: 'OUT_OF_STOCK',
  },
  {
    id: 6,
    code: 'UTH-CAUDUONG-0401',
    isbn: '978-604-0-45678-4',
    title: 'Thiết kế cầu đường hiện đại',
    author: 'Hoàng Văn Đức',
    category: 'Kỹ thuật Cầu đường',
    shelfLocation: 'Kệ D-01-04',
    totalCopies: 14,
    availableCopies: 6,
    status: 'AVAILABLE',
  },
  {
    id: 7,
    code: 'UTH-TOAN-0501',
    isbn: '978-604-0-56789-5',
    title: 'Giải tích toán học dành cho kỹ sư',
    author: 'Vũ Đình Cự',
    category: 'Khoa học cơ bản',
    shelfLocation: 'Kệ E-01-01',
    totalCopies: 25,
    availableCopies: 21,
    status: 'AVAILABLE',
  },
  {
    id: 8,
    code: 'UTH-CNTT-0105',
    isbn: '978-604-0-12349-9',
    title: 'Kiến trúc máy tính và Hợp ngữ',
    author: 'Nguyễn Thanh Hải',
    category: 'Công nghệ thông tin',
    shelfLocation: 'Kệ A-01-02',
    totalCopies: 8,
    availableCopies: 0,
    status: 'OUT_OF_STOCK',
  },
]

let localInventory = [...initialInventory]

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
   * Cập nhật số lượng nhập kho cho một đầu sách (cộng thêm số bản sách nhập mới vào DB theo cơ sở).
   */
  async stockInBook(id, { quantity, stockCampus = '', campusAllocation = null, note = '' }) {
    const current = await this.getBookById(id)
    const added = Number(quantity) || 0
    const newTotal = (Number(current.totalCopies ?? current.totalQuantity) || 0) + added
    const newAvailable = (Number(current.availableCopies ?? current.availableQuantity) || 0) + added
    const payload = {
      ...current,
      totalCopies: newTotal,
      availableCopies: newAvailable,
      stockCampus: stockCampus || undefined,
      note
    }
    if (stockCampus === 'SPLIT' && campusAllocation) {
      payload.addCs1 = Number(campusAllocation.cs1) || 0
      payload.addCs2 = Number(campusAllocation.cs2) || 0
      payload.addCs3 = Number(campusAllocation.cs3) || 0
    }
    // Bỏ qua các trường csXQuantity cũ để Backend tự cộng dồn đúng vào stockCampus (hoặc theo addCs1/addCs2/addCs3) và sinh thêm book_copies
    delete payload.cs1Quantity
    delete payload.cs2Quantity
    delete payload.cs3Quantity
    return this.updateBook(id, payload)
  },

  /*
   * Xóa một đầu sách khỏi danh mục kho DB.
   */
  async deleteBook(id) {
    const res = await axiosClient.delete(`/admin/inventory/${id}`)
    return res?.data || res
  },

  /*
   * Lấy danh sách các thể loại sách từ Backend, gộp cùng 12 chuyên ngành chuẩn UTH.
   */
  async getCategories() {
    const defaultCategories = DEFAULT_SHELVES.map((s) => s.categoryName)
    try {
      const res = await axiosClient.get('/books/categories')
      const list = res?.data ?? res
      if (Array.isArray(list) && list.length > 0) {
        return Array.from(new Set([...list, ...defaultCategories].filter(Boolean)))
      }
    } catch (error) {
      console.warn('Sử dụng danh mục chuyên ngành mặc định:', error.message)
    }
    return defaultCategories
  },

  /*
   * Lấy danh sách 12 vị trí kệ sách (ShelfLocation) từ Backend, fallback mặc định khi offline.
   */
  async getShelves() {
    try {
      const res = await axiosClient.get('/books/shelves')
      const list = res?.data ?? res
      return Array.isArray(list) && list.length > 0 ? list : DEFAULT_SHELVES
    } catch (error) {
      console.warn('Sử dụng danh sách kệ sách mặc định:', error.message)
      return DEFAULT_SHELVES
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

  /*
   * Tạo tài khoản Thủ thư mới trong Database (/api/admin/librarians) (Chỉ ADMIN).
   */
  async createLibrarian(payload) {
    const res = await axiosClient.post('/admin/librarians', payload)
    return res?.data || res
  },

  /*
   * Cập nhật thông tin & cơ sở trực của tài khoản Thủ thư (Chỉ ADMIN).
   */
  async updateLibrarian(id, payload) {
    const res = await axiosClient.put(`/admin/librarians/${id}`, payload)
    return res?.data || res
  },

  /*
   * Xóa tài khoản người dùng khỏi Database (/api/admin/librarians/{id}) (Chỉ ADMIN).
   */
  async deleteUser(id) {
    const res = await axiosClient.delete(`/admin/librarians/${id}`)
    return res?.data || res
  },
}

export default adminApi
