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
 * Cung cấp chức năng tra cứu, thêm mới, cập nhật số lượng tổng và số lượng khả dụng.
 */
const adminApi = {
  /*
   * Lấy danh sách đầu sách trong kho có hỗ trợ tìm kiếm và lọc theo thể loại.
   */
  async getInventory(params = {}) {
    try {
      return await axiosClient.get('/admin/inventory', { params })
    } catch (error) {
      console.warn('Sử dụng dữ liệu mẫu cho danh mục kho sách:', error.message)
      let list = [...localInventory]

      if (params.category && params.category !== 'ALL') {
        list = list.filter((item) => item.category === params.category)
      }

      if (params.search) {
        const keyword = params.search.toLowerCase()
        list = list.filter(
          (item) =>
            item.title.toLowerCase().includes(keyword) ||
            item.author.toLowerCase().includes(keyword) ||
            item.code.toLowerCase().includes(keyword) ||
            item.shelfLocation.toLowerCase().includes(keyword)
        )
      }

      if (params.status && params.status !== 'ALL') {
        list = list.filter((item) => item.status === params.status)
      }

      return list
    }
  },

  /*
   * Lấy thông tin chi tiết một đầu sách theo ID.
   */
  async getBookById(id) {
    try {
      return await axiosClient.get(`/admin/inventory/${id}`)
    } catch (error) {
      const found = localInventory.find((item) => String(item.id) === String(id))
      if (!found) throw new Error('Không tìm thấy sách trong kho')
      return found
    }
  },

  /*
   * Thêm đầu sách mới vào kho tài liệu.
   */
  async createBook(bookData) {
    try {
      return await axiosClient.post('/admin/inventory', bookData)
    } catch (error) {
      console.warn('Mô phỏng thêm đầu sách mới:', error.message)
      const newBook = {
        id: Date.now(),
        code: bookData.code || `UTH-BOOK-${Math.floor(1000 + Math.random() * 9000)}`,
        title: bookData.title,
        author: bookData.author || 'Chưa rõ',
        coverImage: bookData.coverImage || 'https://picsum.photos/400/600?random=1',
        category: bookData.category || 'Công nghệ thông tin',
        shelfLocation: bookData.shelfLocation || 'Kệ A-01-01',
        totalCopies: Number(bookData.totalCopies) || 1,
        availableCopies: Number(bookData.availableCopies) || Number(bookData.totalCopies) || 1,
        status: (Number(bookData.availableCopies) || Number(bookData.totalCopies)) > 0 ? 'AVAILABLE' : 'OUT_OF_STOCK',
      }
      localInventory = [newBook, ...localInventory]
      return newBook
    }
  },

  /*
   * Cập nhật thông tin đầu sách, vị trí kệ và số lượng trong kho.
   */
  async updateBook(id, updateData) {
    try {
      return await axiosClient.put(`/admin/inventory/${id}`, updateData)
    } catch (error) {
      console.warn(`Mô phỏng cập nhật đầu sách #${id}:`, error.message)
      localInventory = localInventory.map((item) => {
        if (String(item.id) === String(id)) {
          const total = updateData.totalCopies !== undefined ? Number(updateData.totalCopies) : item.totalCopies
          const available = updateData.availableCopies !== undefined ? Number(updateData.availableCopies) : item.availableCopies
          return {
            ...item,
            ...updateData,
            totalCopies: total,
            availableCopies: available,
            status: available > 0 ? 'AVAILABLE' : 'OUT_OF_STOCK',
          }
        }
        return item
      })
      return localInventory.find((item) => String(item.id) === String(id))
    }
  },

  /*
   * Cập nhật số lượng nhập kho cho một đầu sách (cộng thêm số bản sách nhập mới).
   */
  async stockInBook(id, { quantity, note = '' }) {
    try {
      return await axiosClient.post(`/admin/inventory/${id}/stock-in`, { quantity, note })
    } catch (error) {
      console.warn(`Mô phỏng nhập kho đầu sách #${id}:`, error.message)
      const book = localInventory.find((item) => String(item.id) === String(id))
      if (!book) throw new Error('Không tìm thấy đầu sách')
      const added = Number(quantity) || 0
      const newTotal = (Number(book.totalCopies) || 0) + added
      const newAvailable = (Number(book.availableCopies) || 0) + added
      return this.updateBook(id, {
        totalCopies: newTotal,
        availableCopies: newAvailable,
        lastStockInNote: note,
        lastStockInDate: new Date().toLocaleDateString('vi-VN'),
      })
    }
  },

  /*
   * Xóa một đầu sách khỏi danh mục kho.
   */
  async deleteBook(id) {
    try {
      return await axiosClient.delete(`/admin/inventory/${id}`)
    } catch (error) {
      console.warn(`Mô phỏng xóa đầu sách #${id}:`, error.message)
      localInventory = localInventory.filter((item) => String(item.id) !== String(id))
      return { success: true, message: 'Đã xóa đầu sách thành công' }
    }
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
}

export default adminApi
