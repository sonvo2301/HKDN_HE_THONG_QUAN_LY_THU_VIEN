import axiosClient from './axiosClient';
import mockPCBooks from '../mockPCBooks.json';
import { matchBookSmart } from './aiSearchService';
import { logWarn } from '../utils/logger';
import { getBookCoverColor } from '../utils/bookCoverTheme';

export const DEFAULT_UTH_CATEGORIES = [
  'Công nghệ thông tin',
  'Kỹ thuật điện, Điện tử & Tự động hóa',
  'Kỹ thuật cơ khí & Ô tô - Tàu thủy',
  'Logistics & Quản lý chuỗi cung ứng',
  'Kinh tế vận tải & Khai thác vận tải',
  'Hàng hải & Khoa học hàng hải',
  'Công trình giao thông & Xây dựng',
  'Kinh tế xây dựng & Quản lý dự án',
  'Kỹ thuật & Quản lý môi trường',
  'Khoa học cơ bản & Tài liệu khác',
  'Ngoại ngữ & Kỹ năng xã hội',
  'Lý luận chính trị & Pháp luật',
];

const DEFAULT_DOCUMENT_TYPES = [
  'Giáo trình chính',
  'Sách tham khảo',
  'Sách chuyên ngành',
];

const DEFAULT_CAMPUSES = [
  { key: 'CS1', label: 'Cơ sở 1 (Bình Thạnh)' },
  { key: 'CS2', label: 'Cơ sở 2 (Thủ Đức)' },
  { key: 'CS3', label: 'Cơ sở 3 (Quận 12)' },
];

// Đồng bộ tồn kho 3 cơ sở (ưu tiên số liệu thật cs1Quantity/cs2Quantity/cs3Quantity từ DB)
function computeCampusStock(book) {
  const hasRealCampusData =
    book.cs1Quantity !== undefined && book.cs1Quantity !== null ||
    book.cs2Quantity !== undefined && book.cs2Quantity !== null ||
    book.cs3Quantity !== undefined && book.cs3Quantity !== null;

  if (hasRealCampusData) {
    return {
      CS1: Math.max(0, Number(book.cs1Quantity) || 0),
      CS2: Math.max(0, Number(book.cs2Quantity) || 0),
      CS3: Math.max(0, Number(book.cs3Quantity) || 0),
    };
  }

  const avail = Math.max(0, Number(book.availableQuantity ?? 0));
  const base = Math.floor(avail / 3);
  const rem = avail % 3;
  return {
    CS1: base + (rem >= 1 ? 1 : 0),
    CS2: base + (rem >= 2 ? 1 : 0),
    CS3: base,
  };
}

/**
 * Service API kho sách & giáo trình học thuật UTH (dùng chung Desktop & Mobile)
 * Kết nối REST API sang Spring Boot (/api/books):
 * - Tìm kiếm toàn văn (search / keyword)
 * - Phân trang chuẩn máy tính (page, size)
 * - Lọc đa chiều: Chuyên ngành (category), Vị trí kệ (shelfLocation), Tình trạng tồn kho (onlyAvailable)
 * - Sắp xếp đa tiêu chí: Mới nhất, còn sẵn nhiều nhất, mượn nhiều nhất, tên sách
 * - Cơ chế Fallback tự động sang mockPCBooks khi Backend chưa khởi động
 */

// Hàm chuẩn hóa dữ liệu đầu sách từ Backend sang giao diện UI
export const normalizeBook = (book) => {
  if (!book) return null;
  const shelfLoc = book.shelfLocation || 'A1';
  const inferredCampus =
    book.campusCode ||
    book.campus ||
    (typeof shelfLoc === 'string' && shelfLoc.startsWith('CS') ? shelfLoc.slice(0, 3) : 'CS1');
  const resolvedDocType =
    book.documentType ||
    (DEFAULT_DOCUMENT_TYPES.includes(book.type) ? book.type : 'Giáo trình chính');
  const resolvedPhysicalType =
    ['PRINT', 'ELECTRONIC', 'DIGITAL'].includes(String(book.type || '').toUpperCase())
      ? String(book.type).toUpperCase()
      : 'PRINT';
  const campusStock = computeCampusStock(book);

  return {
    id: book.id,
    title: book.title || 'Chưa có tiêu đề',
    author: book.author || 'Chưa rõ tác giả',
    category: book.category || 'TỔNG HỢP',
    documentType: resolvedDocType,
    type: resolvedPhysicalType,
    code: book.documentCode || book.code || `UTH-BK-${book.id}`,
    documentCode: book.documentCode || book.code || `UTH-BK-${book.id}`,
    totalQuantity: book.totalQuantity ?? book.quantity ?? 1,
    quantity: book.quantity ?? book.totalQuantity ?? 1,
    availableQuantity: book.availableQuantity ?? 1,
    cs1Quantity: campusStock.CS1,
    cs2Quantity: campusStock.CS2,
    cs3Quantity: campusStock.CS3,
    campusStock,
    coverImage:
      book.coverImage ||
      'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&q=80&w=400',
    coverTheme: {
      ...(book.coverTheme && typeof book.coverTheme === 'object' ? book.coverTheme : {}),
      bg: getBookCoverColor({
        category: book.category,
        shelfLocation: shelfLoc,
        location: book.location || shelfLoc,
        documentCode: book.documentCode || book.code,
      }),
    },
    publishYear: book.publishYear || 2024,
    publisher: book.publisher || 'NXB Đại học Giao thông Vận tải',
    shelfLocation: shelfLoc,
    location: book.location || shelfLoc,
    description: book.description || 'Tài liệu giáo trình chính quy phục vụ đào tạo tại Thư viện UTH.',
    borrowCount: book.borrowCount || 0,
    pageCount: book.pageCount || book.pages || 250,
    campus: inferredCampus,
    campusCode: inferredCampus,
    isNew: book.isNew ?? (book.publishYear >= 2023),
  };
};

export const bookApi = {
  /**
   * Lấy danh sách sách có phân trang và bộ lọc nâng cao
   * @param {Object} params - Tham số truy vấn (search, category, onlyAvailable, page, size, sortBy, sortDir)
   * @returns {Promise<{ content: Array, page: number, size: number, totalElements: number, totalPages: number }>}
   */
  async getBooks(params = {}) {
    const {
      search = '',
      keyword = '',
      category = 'ALL',
      shelfLocation,
      documentType = 'ALL',
      type,
      campus = 'ALL',
      onlyAvailable = false,
      page = 0,
      size = 12,
      sortBy = 'id',
      sortDir = 'asc',
    } = params;

    // Chuẩn bị query params gửi lên Spring Boot
    const queryParams = {
      page: Math.max(0, page),
      size: Math.max(1, size),
      sortBy,
      sortDir,
    };

    const effectiveSearch = (search || keyword || '').trim();
    if (effectiveSearch) {
      queryParams.search = effectiveSearch;
    }

    if (category && category !== 'ALL') {
      queryParams.category = category;
    }

    if (shelfLocation && shelfLocation !== 'ALL') {
      queryParams.shelfLocation = shelfLocation;
    }

    const effectiveDocType = documentType !== 'ALL' ? documentType : (type || 'ALL');
    if (effectiveDocType && effectiveDocType !== 'ALL') {
      queryParams.documentType = effectiveDocType;
    }

    if (campus && campus !== 'ALL') {
      queryParams.campus = campus;
    }

    if (onlyAvailable) {
      queryParams.onlyAvailable = true;
    }

    try {
      const response = await axiosClient.get('/books', { params: queryParams });
      
      // Backend bọc trong ApiResponse<Map<String, Object>>
      const data = response?.data || response;
      if (data && Array.isArray(data.content)) {
        return {
          content: data.content.map(normalizeBook),
          page: data.page ?? page,
          size: data.size ?? size,
          totalElements: data.totalElements ?? data.content.length,
          totalPages: data.totalPages ?? Math.ceil((data.totalElements || data.content.length) / size),
          isFallback: false,
        };
      }
      
      if (Array.isArray(data)) {
        return {
          content: data.map(normalizeBook),
          page: 0,
          size: data.length,
          totalElements: data.length,
          totalPages: 1,
          isFallback: false,
        };
      }

      throw new Error('Dữ liệu trả về từ máy chủ không đúng định dạng');
    } catch (error) {
      logWarn('[bookApi.getBooks] Dùng dữ liệu fallback mockPCBooks:', error.message);

      // Xử lý bộ lọc trên mockPCBooks khi offline
      let filtered = [...mockPCBooks];

      if (effectiveSearch) {
        filtered = filtered.filter((b) => matchBookSmart(b, effectiveSearch).matched);
      }

      if (category && category !== 'ALL') {
        filtered = filtered.filter((b) => b.category === category);
      }

      if (effectiveDocType && effectiveDocType !== 'ALL') {
        filtered = filtered.filter((b) => (b.documentType || b.type || 'Giáo trình chính') === effectiveDocType);
      }

      if (campus && campus !== 'ALL') {
        filtered = filtered.filter((b) => computeCampusStock(b)[campus] > 0);
      }

      if (onlyAvailable) {
        filtered = filtered.filter((b) => (b.availableQuantity ?? 0) > 0);
      }

      // Sắp xếp
      filtered.sort((a, b) => {
        if (sortBy === 'newest') return (b.publishYear || 0) - (a.publishYear || 0);
        if (sortBy === 'available') return (b.availableQuantity || 0) - (a.availableQuantity || 0);
        if (sortBy === 'borrowCount') return (b.borrowCount || 0) - (a.borrowCount || 0);
        if (sortBy === 'title') return (a.title || '').localeCompare(b.title || '');
        return sortDir === 'asc' ? a.id - b.id : b.id - a.id;
      });

      const totalElements = filtered.length;
      const totalPages = Math.max(1, Math.ceil(totalElements / size));
      const startIndex = page * size;
      const pagedContent = filtered.slice(startIndex, startIndex + size).map(normalizeBook);

      return {
        content: pagedContent,
        page,
        size,
        totalElements,
        totalPages,
        isFallback: true,
      };
    }
  },

  /**
   * Lấy chi tiết một cuốn sách theo ID
   * @param {number|string} id - Mã định danh sách
   */
  async getBookById(id) {
    try {
      const response = await axiosClient.get(`/books/${id}`);
      const rawBook = response?.data || response;
      return normalizeBook(rawBook);
    } catch (error) {
      logWarn(`[bookApi.getBookById] Dùng mock cho sách ID #${id}:`, error.message);
      const found = mockPCBooks.find((b) => String(b.id) === String(id));
      if (!found) {
        throw new Error(`Không tìm thấy cuốn sách có mã #${id}`);
      }
      return normalizeBook(found);
    }
  },

  /**
   * Kiểm tra tồn kho khả dụng của danh sách sách theo cơ sở tiếp nhận (CS1, CS2, CS3)
   * @param {Array<number|string>} bookIds
   * @param {string|null} [campus=null]
   * @returns {Promise<Object<string, Object>>} Map theo bookId -> thông tin tồn kho 3 cơ sở
   */
  async getCampusAvailability(bookIds = [], campus = null) {
    const cleanIds = Array.isArray(bookIds)
      ? Array.from(new Set(bookIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)))
      : [];
    if (cleanIds.length === 0) return {};

    try {
      const response = await axiosClient.get('/books/campus-availability', {
        params: {
          bookIds: cleanIds.join(','),
          ...(campus ? { campus } : {}),
        },
      });
      const data = response?.data || response;
      const items = Array.isArray(data?.items) ? data.items : [];
      const map = {};
      items.forEach((item) => {
        if (item && item.id !== undefined && item.id !== null) {
          map[String(item.id)] = item;
        }
      });
      return map;
    } catch (error) {
      logWarn('[bookApi.getCampusAvailability] Dùng tồn kho cục bộ:', error.message);
      return {};
    }
  },

  /**
   * Lấy danh sách toàn bộ các chuyên ngành đào tạo UTH
   */
  async getCategories() {
    try {
      const response = await axiosClient.get('/books/categories');
      const list = response?.data || response;
      if (Array.isArray(list) && list.length > 0) {
        return list;
      }
      throw new Error('Danh mục chuyên ngành rỗng');
    } catch (error) {
      logWarn('[bookApi.getCategories] Dùng mock categories:', error.message);
      const uniqueCats = Array.from(new Set(mockPCBooks.map((b) => b.category).filter(Boolean)));
      return uniqueCats.length > 0 ? uniqueCats : DEFAULT_UTH_CATEGORIES;
    }
  },

  /**
   * Lấy thống kê số lượng sách theo toàn bộ chuyên ngành từ Backend (/api/books/categories/stats)
   * Fallback lần lượt sang /api/books/categories rồi danh sách 12 chuyên ngành chuẩn UTH
   */
  async getCategoryStats() {
    try {
      const response = await axiosClient.get('/books/categories/stats');
      const items = response?.data || response;
      if (Array.isArray(items) && items.length > 0) {
        const normalized = items
          .filter((item) => item && item.category)
          .map((item) => ({
            category: item.category,
            count: Number(item.count) || 0,
          }));
        if (normalized.length > 0) {
          const totalCount = normalized.reduce((sum, item) => sum + item.count, 0);
          return { items: normalized, totalCount, hasCounts: true };
        }
      }
    } catch (error) {
      logWarn('[bookApi.getCategoryStats] Không lấy được stats, chuyển sang /books/categories:', error.message);
    }

    try {
      const response = await axiosClient.get('/books/categories');
      const list = response?.data || response;
      if (Array.isArray(list) && list.length > 0) {
        return {
          items: list.filter(Boolean).map((category) => ({ category })),
          totalCount: undefined,
          hasCounts: false,
        };
      }
    } catch (error) {
      logWarn('[bookApi.getCategoryStats] Dùng danh sách chuyên ngành chuẩn UTH:', error.message);
    }

    return {
      items: DEFAULT_UTH_CATEGORIES.map((category) => ({ category })),
      totalCount: undefined,
      hasCounts: false,
    };
  },

  /**
   * Lấy thống kê tổng hợp bộ lọc (chuyên ngành, hình thức tài liệu, 3 cơ sở UTH)
   */
  async getFilterStats() {
    try {
      const response = await axiosClient.get('/books/filter-stats');
      const data = response?.data || response;
      if (data && Array.isArray(data.categories)) {
        const categories = data.categories
          .filter((item) => item && item.category)
          .map((item) => ({
            category: item.category,
            count: Number(item.count) || 0,
          }));
        const totalBooks = Number(data.totalBooks) || categories.reduce((s, c) => s + c.count, 0);
        const documentTypes = Array.isArray(data.documentTypes) && data.documentTypes.length > 0
          ? data.documentTypes
          : DEFAULT_DOCUMENT_TYPES.map((t) => ({ key: t, label: t }));
        const campuses = Array.isArray(data.campuses) && data.campuses.length > 0
          ? data.campuses
          : DEFAULT_CAMPUSES;
        return {
          totalBooks,
          categories,
          hasCategoryCounts: categories.length > 0,
          documentTypes,
          campuses,
        };
      }
    } catch (error) {
      logWarn('[bookApi.getFilterStats] Fallback sang getCategoryStats:', error.message);
    }

    const catStats = await this.getCategoryStats();
    return {
      totalBooks: catStats.totalCount,
      categories: catStats.items,
      hasCategoryCounts: catStats.hasCounts,
      documentTypes: DEFAULT_DOCUMENT_TYPES.map((t) => ({ key: t, label: t })),
      campuses: DEFAULT_CAMPUSES,
    };
  },

  /**
   * Lấy danh sách toàn bộ mã vị trí kệ sách (ShelfLocation)
   */
  async getShelves() {
    try {
      const response = await axiosClient.get('/books/shelves');
      return response?.data || response;
    } catch (error) {
      logWarn('[bookApi.getShelves] Dùng mock shelves:', error.message);
      return [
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
      ];
    }
  },

  /**
   * Lấy danh sách sách đề xuất theo chuyên ngành sinh viên hoặc chủ đề quan tâm
   * @param {{ category?: string, size?: number }} params
   */
  async getRecommendedBooks({ category, size = 4 } = {}) {
    const cleanCategory =
      category && category !== 'ALL' ? String(category).trim() : null;
    try {
      const params = { size };
      if (cleanCategory) {
        params.category = cleanCategory;
      }
      const response = await axiosClient.get('/books/recommended', { params });
      const data = response?.data || response || {};
      const list = Array.isArray(data.content) ? data.content.map(normalizeBook) : [];
      return {
        content: list,
        reason:
          data.reason ||
          (cleanCategory
            ? `Những giáo trình và tài liệu nổi bật ngành ${cleanCategory}`
            : 'Những đầu sách tiêu biểu, có sẵn trên toàn hệ thống thư viện UTH'),
        effectiveCategory: data.effectiveCategory || cleanCategory || null,
        userMajor: data.userMajor || null,
        isPersonalized: Boolean(data.isPersonalized),
        isFallback: false,
      };
    } catch (error) {
      logWarn('[bookApi.getRecommendedBooks] Backend chưa phản hồi, dùng dữ liệu mẫu:', error.message);
      const pool = mockPCBooks
        .map(normalizeBook)
        .filter((b) => {
          if (!cleanCategory) return true;
          return (b.category || '').toLowerCase() === cleanCategory.toLowerCase();
        })
        .sort((a, b) => (b.borrowCount || 0) - (a.borrowCount || 0))
        .slice(0, size);

      return {
        content: pool,
        reason: cleanCategory
          ? `Những giáo trình và tài liệu nổi bật ngành ${cleanCategory}`
          : 'Những đầu sách tiêu biểu tại Thư viện UTH',
        effectiveCategory: cleanCategory,
        userMajor: null,
        isPersonalized: false,
        isFallback: true,
      };
    }
  },

  /**
   * Tìm kiếm nhanh tài liệu theo từ khóa
   */
  async search(keyword, extraParams = {}) {
    return this.getBooks({ ...extraParams, search: keyword });
  },
};

export default bookApi;
