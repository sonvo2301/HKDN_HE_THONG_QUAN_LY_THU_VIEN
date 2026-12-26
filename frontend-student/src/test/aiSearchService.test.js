import { beforeEach, describe, it, expect, vi } from 'vitest';
import axiosClient from '../services/axiosClient';
import {
  UTH_CATEGORIES,
  removeVietnameseAccents,
  levenshteinDistance,
  isTokenMatch,
  matchBookSmart,
  normalizeUthCategory,
  extractCleanSearchTerms,
  expandQueryWithAI,
} from '../services/aiSearchService';

vi.mock('../services/axiosClient', () => ({
  default: {
    post: vi.fn(),
  },
}));

describe('aiSearchService (Tìm kiếm Thông minh Bằng AI & Fuzzy Matching)', () => {
  beforeEach(() => {
    axiosClient.post.mockRejectedValue(new Error('AI backend unavailable'));
  });

  const sampleBook = {
    id: 1,
    title: 'Lập trình Python từ cơ bản đến nâng cao',
    author: 'Nguyễn Văn A',
    documentCode: 'UTH-CNTT-001',
    category: 'Công nghệ thông tin',
    shelfLocation: 'A1',
    documentType: 'Giáo trình chính',
    description: 'Giáo trình toàn diện về ngôn ngữ lập trình Python và cấu trúc dữ liệu',
    availableQuantity: 4,
  };

  const sampleBookEconomics = {
    id: 2,
    title: 'Kinh tế học vi mô ứng dụng',
    author: 'Trần Thị B',
    code: 'KT-VM-002',
    category: 'Kinh tế vận tải & Khai thác vận tải',
    description: 'Phân tích hành vi người tiêu dùng và thị trường cạnh tranh',
    availableQuantity: 3,
  };

  describe('1. Chuẩn hóa tiếng Việt không dấu (removeVietnameseAccents)', () => {
    it('loại bỏ chuẩn xác các ký tự có dấu', () => {
      expect(removeVietnameseAccents('Lập trình Python')).toBe('lap trinh python');
      expect(removeVietnameseAccents('Kinh tế vi mô')).toBe('kinh te vi mo');
      expect(removeVietnameseAccents('Đại học Giao thông Vận tải')).toBe('dai hoc giao thong van tai');
    });
  });

  describe('2. Khoảng cách Damerau-Levenshtein (levenshteinDistance)', () => {
    it('tính đúng khoảng cách chỉnh sửa giữa 2 từ', () => {
      expect(levenshteinDistance('python', 'python')).toBe(0);
      expect(levenshteinDistance('python', 'phyton')).toBe(2);
      expect(levenshteinDistance('logistics', 'logictis')).toBe(2);
    });
  });

  describe('3. Khớp mờ từ khóa (isTokenMatch)', () => {
    it('khớp khi từ khóa viết sai 1-2 ký tự (typo tolerance)', () => {
      expect(isTokenMatch('phyton', 'lap trinh python tu co ban')).toBe(true);
      expect(isTokenMatch('logictis', 'quan tri logistics va chuoi cung ung')).toBe(true);
      expect(isTokenMatch('vi mo', 'kinh te hoc vi mo')).toBe(true);
    });
  });

  describe('4. So khớp thông minh một cuốn sách (matchBookSmart)', () => {
    it('khớp chính xác khi người dùng gõ tiếng Việt không dấu', () => {
      const result = matchBookSmart(sampleBook, 'lap trinh python');
      expect(result.matched).toBe(true);
      expect(result.score).toBeGreaterThan(60);
    });

    it('khớp mã tài liệu backend documentCode (UTH-CNTT-001)', () => {
      const result = matchBookSmart(sampleBook, 'UTH-CNTT-001');
      expect(result.matched).toBe(true);
      expect(result.score).toBeGreaterThanOrEqual(90);
    });

    it('khớp chính xác khi người dùng gõ sai chính tả (phyton)', () => {
      const result = matchBookSmart(sampleBook, 'phyton');
      expect(result.matched).toBe(true);
      expect(result.score).toBeGreaterThan(50);
    });

    it('khớp khi người dùng gõ cụm từ tự nhiên chứa từ khóa', () => {
      const result = matchBookSmart(sampleBook, 'sach hoc lap trinh python');
      expect(result.matched).toBe(true);
    });

    it('khớp đúng sách kinh tế khi gõ không dấu "kinh te vi mo"', () => {
      const result = matchBookSmart(sampleBookEconomics, 'kinh te vi mo');
      expect(result.matched).toBe(true);
    });

    it('trả về matched=false khi từ khóa hoàn toàn không liên quan', () => {
      const result = matchBookSmart(sampleBook, 'tau thuy hang hai');
      expect(result.matched).toBe(false);
    });
  });

  describe('5. Đồng bộ 12 chuyên ngành UTH & Rút trích từ khóa sạch', () => {
    it('chuẩn hóa đúng các tên chuyên ngành cũ và mới về 12 chuyên ngành UTH', () => {
      expect(UTH_CATEGORIES).toHaveLength(12);
      expect(normalizeUthCategory('CÔNG NGHỆ THÔNG TIN')).toBe('Công nghệ thông tin');
      expect(normalizeUthCategory('LOGISTICS & VẬN TẢI')).toBe('Logistics & Quản lý chuỗi cung ứng');
      expect(normalizeUthCategory('KINH TẾ')).toBe('Kinh tế vận tải & Khai thác vận tải');
      expect(normalizeUthCategory('NGOẠI NGỮ')).toBe('Ngoại ngữ & Kỹ năng xã hội');
      expect(normalizeUthCategory('Kỹ thuật điện, Điện tử & Tự động hóa')).toBe('Kỹ thuật điện, Điện tử & Tự động hóa');
    });

    it('rút trích từ khóa sạch bỏ từ dừng hội thoại tiếng Việt', () => {
      expect(extractCleanSearchTerms('Tìm giúp mình giáo trình lập trình Python nhé')).toBe('lap trinh python');
    });
  });

  describe('6. Mở rộng câu truy vấn bằng AI (expandQueryWithAI)', () => {
    it('gửi ý định tìm kiếm tới API backend và chuẩn hóa kết quả', async () => {
      axiosClient.post.mockResolvedValueOnce({
        data: {
          success: true,
          correctedQuery: 'Quy hoạch cảng biển',
          keywords: ['cảng biển'],
          category: 'Hàng hải & Khoa học hàng hải',
          explanation: 'Tìm sách hàng hải',
          aiGenerated: true,
        },
      });

      const result = await expandQueryWithAI('quy hoạch cảng biển nâng cao');

      expect(axiosClient.post).toHaveBeenCalledWith('/ai/search-intent', {
        query: 'quy hoạch cảng biển nâng cao',
      });
      expect(result.category).toBe('Hàng hải & Khoa học hàng hải');
      expect(result.isAiGenerated).toBe(true);
    });

    it('suy diễn ý định khi tìm "sách làm web" đúng chuyên ngành UTH mới', async () => {
      const aiResult = await expandQueryWithAI('sach hoc lam web cho nguoi moi');
      expect(aiResult.success).toBe(true);
      expect(aiResult.category).toBe('Công nghệ thông tin');
      expect(aiResult.keywords.some((k) => k.toLowerCase().includes('web') || k.toLowerCase().includes('html'))).toBe(true);
    });

    it('tự động nhận diện lỗi chính tả "phyton"', async () => {
      const aiResult = await expandQueryWithAI('phyton');
      expect(aiResult.success).toBe(true);
      expect(aiResult.correctedQuery.toLowerCase()).toContain('python');
    });

    it('nhận diện các chuyên ngành UTH mới (Điện, Cơ khí, Cầu đường, Hàng hải, Môi trường)', async () => {
      const dien = await expandQueryWithAI('tu dong hoa plc');
      expect(dien.category).toBe('Kỹ thuật điện, Điện tử & Tự động hóa');

      const cokhi = await expandQueryWithAI('thiet ke o to bang catia');
      expect(cokhi.category).toBe('Kỹ thuật cơ khí & Ô tô - Tàu thủy');

      const cauduong = await expandQueryWithAI('xay dung cau duong');
      expect(cauduong.category).toBe('Công trình giao thông & Xây dựng');

      const hanghai = await expandQueryWithAI('an toan hang hai');
      expect(hanghai.category).toBe('Hàng hải & Khoa học hàng hải');

      const moitruong = await expandQueryWithAI('xu ly nuoc thai moi truong');
      expect(moitruong.category).toBe('Kỹ thuật & Quản lý môi trường');
    });
  });
});
