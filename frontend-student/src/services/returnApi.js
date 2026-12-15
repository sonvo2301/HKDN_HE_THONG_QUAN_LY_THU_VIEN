import axiosClient from './axiosClient';
import { normalizeCampusCode, getCampusInfo, getLocalIsoDate } from '../utils/campusStock';

/**
 * Service API Quy trình Trả Sách, Lên Lịch Hẹn & Gia Hạn Trực Tuyến (TV3 - Desktop & Mobile)
 * Kết nối REST API sang Spring Boot:
 * - Gia hạn sách trực tuyến: POST /api/borrows/{id}/renew (hoặc /api/borrows/renew/{id})
 *   + Tối đa gia hạn 2 lần, mỗi lần +7 ngày theo quy định BR03
 *   + Chặn gia hạn nếu sách đã quá hạn trả (buộc mang lên quầy)
 * - Tạo phiếu hẹn trả sách sớm: POST /api/returns/create-ticket
 *   + Xuất mã QR phiếu hẹn trả (RT-...) để thủ thư quét đối soát nhanh < 30s
 * - Lấy danh sách phiếu hẹn trả: GET /api/returns/my-tickets
 * - Tính toán số ngày trễ hạn và ước tính tiền phạt: 5.000 VNĐ / ngày / cuốn (BR04)
 */

export const LATE_FINE_PER_DAY = 5000; // Quy định BR04: 5.000 VNĐ/ngày/cuốn
export const MAX_RENEWALS_ALLOWED = 2; // Quy định BR03: Tối đa 2 lần gia hạn
export const RENEWAL_DAYS = 7;         // Quy định BR03: Mỗi lần +7 ngày

function toPureDateIso(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    return s.slice(0, 10);
  }
  const viMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (viMatch) {
    return `${viMatch[3]}-${viMatch[2]}-${viMatch[1]}`;
  }
  return null;
}

function parseUtcDayMs(isoDate) {
  const clean = toPureDateIso(isoDate);
  if (!clean) return null;
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

function diffCalendarDays(fromIso, toIso) {
  const fromMs = parseUtcDayMs(fromIso);
  const toMs = parseUtcDayMs(toIso);
  if (fromMs === null || toMs === null) return 0;
  return Math.floor((toMs - fromMs) / 86400000);
}

/**
 * Tính số ngày quá hạn và tiền phạt dự kiến của một cuốn sách tại ngày trả dự kiến (scheduledReturnDate).
 * Đồng bộ hoàn toàn với BorrowDetail.calculateUnpaidOverdueDaysForDate ở Backend:
 * - Nếu hôm nay trễ 3 ngày, hẹn trả hôm nay -> 3 ngày (15.000đ)
 * - Nếu hẹn trả ngày mai -> cộng thêm 1 ngày -> 4 ngày (20.000đ)
 */
export function computeLoanOverdueForDate(loan, targetDateIso = null) {
  if (!loan || loan.status === 'RETURNED' || loan.status === 'LOST') {
    return { overdueDays: 0, fineAmount: 0, todayOverdueDays: 0, extraDays: 0 };
  }

  const todayIso = getLocalIsoDate(0);
  const targetClean = toPureDateIso(targetDateIso);
  const evalIso = targetClean && targetClean > todayIso ? targetClean : todayIso;

  const dueIso = toPureDateIso(loan.dueDateIso || loan.dueDate);
  if (!dueIso) {
    const fallbackDays = Math.max(0, Number(loan.overdueDays || 0));
    const extraIfAny = fallbackDays > 0 && evalIso > todayIso ? Math.max(0, diffCalendarDays(todayIso, evalIso)) : 0;
    const totalDays = fallbackDays + extraIfAny;
    return {
      overdueDays: totalDays,
      fineAmount: totalDays * LATE_FINE_PER_DAY,
      todayOverdueDays: fallbackDays,
      extraDays: extraIfAny,
    };
  }

  const computeForSingleDate = (dateIso) => {
    if (dueIso >= dateIso) return 0;
    const nowTs = Date.now();
    const isGraceActive =
      loan.status === 'GRACE_24H' ||
      (loan.overdueGraceActive && (!loan.overdueGraceUntilTs || loan.overdueGraceUntilTs > nowTs));
    if (isGraceActive) {
      const graceDateIso = toPureDateIso(loan.overdueGraceUntil);
      if (!graceDateIso || dateIso <= graceDateIso) {
        return 0;
      }
    }
    const paidUntilIso = toPureDateIso(loan.finePaidUntilDate);
    if (paidUntilIso) {
      const diff = diffCalendarDays(paidUntilIso, dateIso);
      return dateIso > todayIso ? Math.max(0, diff) : Math.max(1, diff);
    }
    return Math.max(0, diffCalendarDays(dueIso, dateIso));
  };

  const todayDays = computeForSingleDate(todayIso);
  const evalDays = computeForSingleDate(evalIso);

  return {
    overdueDays: evalDays,
    fineAmount: evalDays * LATE_FINE_PER_DAY,
    todayOverdueDays: todayDays,
    extraDays: Math.max(0, evalDays - todayDays),
  };
}

/**
 * Dự tính tổng phí phạt cần thu gộp 1 lần khi tạo phiếu trả
 * (gồm phí trễ hạn của các sách trong phiếu + biên lai UNPAID & sách quá hạn khác của tài khoản,
 *  tự động cộng thêm theo số ngày hẹn trả dự kiến nếu chọn hẹn sang ngày sau).
 */
export function computeConsolidatedReturnFinePreview({
  selectedLoans = [],
  allActiveLoans = [],
  unpaidFines = [],
  scheduledReturnDate = null,
}) {
  const todayIso = getLocalIsoDate(0);
  const targetClean = toPureDateIso(scheduledReturnDate);
  const evalDateIso = targetClean && targetClean > todayIso ? targetClean : todayIso;
  const extraDaysFromToday = Math.max(0, diffCalendarDays(todayIso, evalDateIso));

  const loanByDetailKey = new Map();
  [...(allActiveLoans || []), ...(selectedLoans || [])].forEach((item) => {
    if (!item) return;
    const bdKey = Number(item.borrowDetailId ?? item.id);
    if (Number.isFinite(bdKey)) {
      loanByDetailKey.set(bdKey, item);
    }
  });

  const selectedIdSet = new Set((selectedLoans || []).map((item) => item.id));
  const selectedDetailKeySet = new Set(
    (selectedLoans || []).map((item) => Number(item.borrowDetailId ?? item.id))
  );

  const coveredBorrowDetailIds = new Set();
  const accountFineItems = [];
  let accountFineAmount = 0;

  (Array.isArray(unpaidFines) ? unpaidFines : []).forEach((f) => {
    if (f?.status && f.status !== 'UNPAID') return;
    const rawAmt = Number(f?.totalAmount || 0);
    if (rawAmt <= 0) return;

    const bdId = f?.borrowDetail?.id ?? f?.borrowDetailId ?? null;
    const bdNum = bdId != null ? Number(bdId) : null;
    const matchedLoan = bdNum != null ? loanByDetailKey.get(bdNum) : null;
    const dmgFee = Number(f?.damageFee || 0);

    // Nếu biên lai thuộc sách nằm trong chính phiếu trả hiện tại và chưa có phụ thu hư hại,
    // gộp trực tiếp vào dòng sách trong phiếu để tính đúng số ngày theo ngày hẹn trả (không lặp 2 lần).
    if (matchedLoan && selectedDetailKeySet.has(bdNum) && dmgFee === 0) {
      return;
    }

    let finalDays = Number(f?.overdueDays || 0);
    let finalAmt = rawAmt;
    let extraDays = 0;

    if (matchedLoan) {
      const proj = computeLoanOverdueForDate(matchedLoan, evalDateIso);
      if (proj.overdueDays > 0) {
        finalDays = proj.overdueDays;
        finalAmt = proj.fineAmount + dmgFee;
        extraDays = proj.extraDays;
      }
    }

    accountFineAmount += finalAmt;
    if (bdNum != null) {
      coveredBorrowDetailIds.add(bdNum);
    }
    const bookTitle =
      f?.borrowDetail?.book?.title ||
      f?.bookTitle ||
      matchedLoan?.title ||
      'Biên lai phạt chưa thanh toán';
    accountFineItems.push({
      label:
        finalDays > 0
          ? `Quá hạn ${finalDays} ngày - ${bookTitle}`
          : `${f?.fineCode ? `${f.fineCode} - ` : ''}${bookTitle}`,
      overdueDays: finalDays,
      extraDays,
      amount: finalAmt,
    });
  });

  let ticketLateFee = 0;
  const selectedFineItems = [];
  (selectedLoans || []).forEach((item) => {
    const bdKey = Number(item.borrowDetailId ?? item.id);
    if (coveredBorrowDetailIds.has(bdKey)) return;
    const proj = computeLoanOverdueForDate(item, evalDateIso);
    if (proj.overdueDays > 0) {
      ticketLateFee += proj.fineAmount;
      selectedFineItems.push({
        id: item.id,
        title: item.title,
        overdueDays: proj.overdueDays,
        todayOverdueDays: proj.todayOverdueDays,
        extraDays: proj.extraDays,
        amount: proj.fineAmount,
      });
    }
  });

  (allActiveLoans || []).forEach((item) => {
    const bdKey = Number(item.borrowDetailId ?? item.id);
    if (selectedIdSet.has(item.id) || selectedDetailKeySet.has(bdKey)) return;
    if (coveredBorrowDetailIds.has(bdKey)) return;
    const proj = computeLoanOverdueForDate(item, evalDateIso);
    if (proj.overdueDays > 0) {
      accountFineAmount += proj.fineAmount;
      accountFineItems.push({
        label: `Quá hạn ${proj.overdueDays} ngày - ${item.title}`,
        overdueDays: proj.overdueDays,
        extraDays: proj.extraDays,
        amount: proj.fineAmount,
      });
    }
  });

  return {
    evalDateIso,
    extraDaysFromToday,
    ticketLateFee,
    selectedFineItems,
    accountFineAmount,
    accountFineItems,
    totalPayableAmount: ticketLateFee + accountFineAmount,
  };
}

export const returnApi = {
  /**
   * Gia hạn sách trực tuyến thêm 7 ngày (BR03)
   * @param {number|string} borrowDetailId - ID bản ghi chi tiết mượn sách
   * @returns {Promise<Object>} Thông tin hạn trả mới và số lần đã gia hạn
   */
  async renewBook(borrowDetailId) {
    if (!borrowDetailId) {
      throw new Error('Mã định danh chi tiết mượn sách không hợp lệ');
    }

    try {
      // 1. Thử gọi endpoint chuẩn REST của Spring Boot
      let response;
      try {
        response = await axiosClient.post(`/borrows/${borrowDetailId}/renew`);
      } catch (err) {
        // Fallback thử cấu hình alias /api/borrows/renew/{id}
        if (err?.response?.status === 404) {
          response = await axiosClient.post(`/borrows/renew/${borrowDetailId}`);
        } else {
          throw err;
        }
      }

      const result = response?.data || response;
      return {
        success: true,
        borrowDetailId: result.borrowDetailId || borrowDetailId,
        oldDueDate: result.oldDueDate,
        newDueDate: result.newDueDate,
        renewalCount: result.renewalCount,
        message: result.message || 'Gia hạn sách trực tuyến thành công thêm 7 ngày!',
      };
    } catch (error) {
      console.warn(`[returnApi.renewBook] Lỗi khi gia hạn sách #${borrowDetailId}:`, error.message || error);

      // Nếu là lỗi nghiệp vụ từ backend (đã quá hạn, quá số lần), quăng lỗi ra UI
      if (error?.message && !error.message.includes('kết nối đến máy chủ')) {
        throw error;
      }

      // Chế độ mô phỏng khi Backend Spring Boot chưa chạy
      const now = new Date();
      now.setDate(now.getDate() + 14); // 7 ngày gia hạn tiếp
      const newDueDateStr = now.toISOString().split('T')[0];

      return {
        success: true,
        borrowDetailId,
        oldDueDate: new Date().toISOString().split('T')[0],
        newDueDate: newDueDateStr,
        renewalCount: 1,
        isOfflineSimulation: true,
        message: 'Đã gia hạn trực tuyến thêm +7 ngày (Chế độ mô phỏng dữ liệu)',
      };
    }
  },

  /**
   * Tạo phiếu hẹn trả sách kèm mã QR đối soát tại quầy (ReturnTicket Flow)
   * @param {Object} data - Dữ liệu yêu cầu tạo phiếu trả
   * @param {Array<number>} data.borrowDetailIds - Danh sách ID các chi tiết mượn sách cần trả
   * @param {string} data.scheduledReturnDate - Ngày hẹn mang sách lên quầy (YYYY-MM-DD)
   * @returns {Promise<Object>} Phiếu hẹn trả kèm mã QR
   */
  async createReturnTicket(data) {
    const { borrowDetailIds = [], scheduledReturnDate, returnCampus = null } = data;
    const normalizedCampus = normalizeCampusCode(returnCampus);

    if (!Array.isArray(borrowDetailIds) || borrowDetailIds.length === 0) {
      throw new Error('Vui lòng chọn ít nhất 1 cuốn sách để tạo phiếu hẹn trả');
    }

    if (!scheduledReturnDate) {
      throw new Error('Vui lòng chọn ngày hẹn đem sách lên quầy thư viện');
    }

    const payload = {
      borrowDetailIds: borrowDetailIds.map((id) => Number(id)),
      scheduledReturnDate,
      ...(normalizedCampus ? { returnCampus: normalizedCampus } : {}),
    };

    try {
      const response = await axiosClient.post('/returns/create-ticket', payload);
      const result = response?.data || response;
      const resCampus = normalizeCampusCode(result.returnCampus) || normalizedCampus || 'CS1';
      return {
        success: true,
        ticketId: result.ticketId,
        ticketCode: result.ticketCode,
        scheduledReturnDate: result.scheduledReturnDate || scheduledReturnDate,
        returnCampus: resCampus,
        returnCampusLabel: result.returnCampusLabel || getCampusInfo(resCampus).fullName,
        status: result.status || 'PENDING_RETURN',
        qrCodeBase64: result.qrCodeBase64,
        books: result.books || [],
        ticketLateFee: Number(result.ticketLateFee || 0),
        accountFineAmount: Number(result.accountFineAmount || 0),
        accountFineItems: Array.isArray(result.accountFineItems) ? result.accountFineItems : [],
        totalPayableAmount: Number(result.totalPayableAmount || 0),
        message: result.message || 'Tạo phiếu hẹn trả sách thành công! Vui lòng xuất trình mã QR khi đến quầy.',
      };
    } catch (error) {
      console.warn('[returnApi.createReturnTicket] Lỗi từ Backend, xử lý chế độ dự phòng:', error.message || error);

      if (error?.message && !error.message.includes('kết nối đến máy chủ')) {
        throw error;
      }

      // Mô phỏng tạo phiếu hẹn trả khi máy chủ chưa khởi động
      const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const randomPart = Math.floor(1000 + Math.random() * 9000);
      const mockTicketCode = `RT-${datePart}-${randomPart}`;
      const fallbackCampus = normalizedCampus || 'CS1';

      return {
        success: true,
        ticketId: Date.now(),
        ticketCode: mockTicketCode,
        scheduledReturnDate,
        returnCampus: fallbackCampus,
        returnCampusLabel: getCampusInfo(fallbackCampus).fullName,
        status: 'PENDING_RETURN',
        qrCodeBase64: null,
        books: borrowDetailIds.map((id) => ({ borrowDetailId: id })),
        ticketLateFee: 0,
        accountFineAmount: 0,
        accountFineItems: [],
        totalPayableAmount: 0,
        isOfflineSimulation: true,
        message: 'Đã tạo phiếu hẹn trả sách (Chế độ mô phỏng dữ liệu)',
      };
    }
  },

  /**
   * Lấy danh sách toàn bộ các phiếu hẹn trả sách của sinh viên
   */
  async getMyReturnTickets() {
    try {
      const response = await axiosClient.get('/returns/my-tickets');
      const list = response?.data || response;
      if (Array.isArray(list)) {
        return list;
      }
      return [];
    } catch (error) {
      console.warn('[returnApi.getMyReturnTickets] Fallback danh sách rỗng:', error.message);
      return [];
    }
  },

  /**
   * Hủy phiếu hẹn trả sách đang chờ quét (PENDING_RETURN)
   * @param {number|string} ticketId - ID phiếu hẹn trả
   */
  async cancelReturnTicket(ticketId) {
    if (!ticketId) {
      throw new Error('Không tìm thấy mã định danh phiếu hẹn trả để hủy');
    }
    try {
      const response = await axiosClient.post(`/returns/${ticketId}/cancel`);
      return response?.data || response;
    } catch (error) {
      console.warn(`[returnApi.cancelReturnTicket] Lỗi khi hủy phiếu #${ticketId}:`, error?.message || error);
      throw error;
    }
  },

  /**
   * Tiện ích tính toán số ngày quá hạn và ước tính tiền phạt phát sinh (BR04)
   * @param {string|Date} dueDate - Hạn trả của cuốn sách
   * @param {string|Date} [returnDate=new Date()] - Ngày trả thực tế hoặc dự kiến
   * @returns {{ isOverdue: boolean, overdueDays: number, fineAmount: number, formattedFine: string }}
   */
  calculateEstimatedFine(dueDate, returnDate = new Date()) {
    if (!dueDate) {
      return { isOverdue: false, overdueDays: 0, fineAmount: 0, formattedFine: '0 đ' };
    }

    const due = new Date(dueDate);
    const ret = new Date(returnDate);

    // Chuẩn hóa về 00:00:00 để so sánh số ngày nguyên vẹn
    due.setHours(0, 0, 0, 0);
    ret.setHours(0, 0, 0, 0);

    const diffTime = ret.getTime() - due.getTime();
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays > 0) {
      const fineAmount = diffDays * LATE_FINE_PER_DAY;
      return {
        isOverdue: true,
        overdueDays: diffDays,
        fineAmount,
        formattedFine: `${fineAmount.toLocaleString('vi-VN')} đ`,
      };
    }

    return {
      isOverdue: false,
      overdueDays: 0,
      fineAmount: 0,
      formattedFine: '0 đ',
    };
  },
};

export default returnApi;
