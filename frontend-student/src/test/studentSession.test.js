import { describe, it, expect, beforeEach } from 'vitest';
import {
  getInitials,
  getStoredStudentProfile,
  saveAuthSession,
  clearAuthSession,
  loadCartItems,
  saveCartItems,
  mapLoanFromApi,
  mapOrderHistoryFromApi,
  mapReturnedHistoryItemsFromOrders,
} from '../utils/studentSession';

describe('studentSession helpers (TV2 & TV3 Sync)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('không gán tài khoản mẫu khi chưa đăng nhập', () => {
    const profile = getStoredStudentProfile();
    expect(profile.fullName).toBe('Sinh viên');
    expect(profile.studentId).toBe('');
    expect(profile.initials).toBe('SV');
    expect(profile.username).toBe('');
  });

  it('lưu và đọc đúng phiên đăng nhập từ localStorage', () => {
    saveAuthSession('jwt-abc', {
      username: '2251050099',
      fullName: 'Trần Minh Quân',
      email: 'quantm@ut.edu.vn',
    });

    expect(localStorage.getItem('token')).toBe('jwt-abc');
    const profile = getStoredStudentProfile();
    expect(profile.fullName).toBe('Trần Minh Quân');
    expect(profile.studentId).toBe('2251050099');
    expect(getInitials('Trần Minh Quân')).toBe('MQ');

    clearAuthSession();
    expect(localStorage.getItem('token')).toBeNull();
    expect(getStoredStudentProfile().studentId).toBe('');
  });

  it('đồng bộ giỏ mượn giữa key chung và key legacy tv3', () => {
    const sampleCart = [{ id: 1, title: 'Lập trình Python' }];
    saveCartItems(sampleCart);

    expect(loadCartItems([])).toEqual(sampleCart);
    expect(JSON.parse(localStorage.getItem('uth_library_cart_tv3'))).toEqual(sampleCart);
  });

  it('xóa đúng cặp sách mẫu đã được lưu từ phiên bản giỏ hàng cũ', () => {
    localStorage.setItem(
      'uth_library_cart',
      JSON.stringify([{ id: 1, title: 'Sách mẫu 1' }, { id: 2, title: 'Sách mẫu 2' }])
    );

    expect(loadCartItems([], [1, 2])).toEqual([]);
    expect(JSON.parse(localStorage.getItem('uth_library_cart'))).toEqual([]);
    expect(JSON.parse(localStorage.getItem('uth_library_cart_tv3'))).toEqual([]);
  });

  it('chuẩn hóa dữ liệu sách đang mượn từ Backend BorrowService', () => {
    const futureDue = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
    const mapped = mapLoanFromApi({
      borrowDetailId: 201,
      orderCode: 'OD-20261127-1001',
      bookId: 1,
      title: 'Lập trình Python',
      author: 'Nguyễn Văn Hiệp',
      borrowDate: '2026-11-20',
      dueDate: futureDue,
      renewalCount: 1,
      canRenew: true,
      status: 'BORROWING',
    });

    expect(mapped.id).toBe(201);
    expect(mapped.orderCode).toBe('OD-20261127-1001');
    expect(mapped.renewCount).toBe(1);
    expect(mapped.status).toBe('NORMAL');
    expect(mapped.canRenew).toBe(true);
  });

  it('chuẩn hóa đơn hàng lịch sử từ Backend getMyOrders', () => {
    const mapped = mapOrderHistoryFromApi({
      id: 88,
      orderCode: 'OD-20261101-0088',
      status: 'RETURNED',
      pickupDate: '2026-11-01',
      updatedAt: '2026-11-10T10:00:00',
      borrowDetails: [
        {
          dueDate: '2026-11-15',
          actualReturnDate: '2026-11-10T10:00:00',
          status: 'RETURNED',
          book: {
            title: 'Kinh tế học vi mô',
            documentCode: 'KT-VM-002',
            author: 'N. Gregory Mankiw',
            category: 'KINH TẾ',
          },
        },
      ],
    });

    expect(mapped.orderCode).toBe('OD-20261101-0088');
    expect(mapped.status).toBe('ON_TIME');
    expect(mapped.title).toBe('Kinh tế học vi mô');
    expect(mapped.code).toBe('KT-VM-002');
  });

  it('tách từng cuốn sách đã trả (kể cả trả lẻ trong đơn BORROWED) và sắp xếp trả gần nhất lên đầu', () => {
    const result = mapReturnedHistoryItemsFromOrders([
      {
        id: 101,
        orderCode: 'OD-20261201-0101',
        status: 'BORROWED',
        actualPickupDate: '2026-12-01T08:00:00',
        borrowDetails: [
          {
            id: 501,
            status: 'RETURNED',
            dueDate: '2026-12-20',
            actualReturnDate: '2026-12-05T10:45:00',
            book: { id: 1, title: 'Sách trả mới nhất (Đơn 1)', documentCode: 'BK-1' },
          },
          {
            id: 502,
            status: 'BORROWING',
            dueDate: '2026-12-20',
            book: { id: 2, title: 'Sách vẫn đang mượn', documentCode: 'BK-2' },
          },
        ],
      },
      {
        id: 102,
        orderCode: 'OD-20261110-0102',
        status: 'RETURNED',
        actualPickupDate: '2026-11-10T08:00:00',
        borrowDetails: [
          {
            id: 503,
            status: 'RETURNED',
            dueDate: '2026-12-01',
            actualReturnDate: '2026-12-03T15:30:00',
            book: { id: 3, title: 'Sách trả trễ trước đó (Đơn 2)', documentCode: 'BK-3' },
          },
        ],
      },
    ]);

    expect(result).toHaveLength(2);
    expect(result[0].title).toBe('Sách trả mới nhất (Đơn 1)');
    expect(result[0].status).toBe('ON_TIME');
    expect(result[0].actualReturnTime).toBe('10:45');
    expect(result[1].title).toBe('Sách trả trễ trước đó (Đơn 2)');
    expect(result[1].status).toBe('LATE');
    expect(result[1].overdueDays).toBe(2);
    expect(result[1].fineAmount).toBe(10000);
  });
});
