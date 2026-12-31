/**
 * Barrel re-export giữ tương thích 100% với toàn bộ import và bộ test hiện có.
 * Logic đã được tách thành các module đơn trách nhiệm:
 * - authSession.js      (phiên đăng nhập & hồ sơ sinh viên)
 * - cartStorage.js      (giỏ mượn đồng bộ Mobile/Desktop)
 * - bookmarksStorage.js (sách quan tâm theo tài khoản)
 * - loanMappers.js      (mapper DTO từ Backend Spring Boot sang UI)
 */

export {
  DEFAULT_STUDENT_PROFILE,
  getInitials,
  getStoredStudentProfile,
  hasValidAuthToken,
  getAuthenticatedStudent,
  saveAuthSession,
  clearAuthSession,
} from './authSession';

export { CART_STORAGE_KEY, loadCartItems, saveCartItems } from './cartStorage';

export {
  BOOKMARKS_KEY_PREFIX,
  getBookmarksStorageKey,
  loadBookmarkedIds,
  saveBookmarkedIds,
  toggleBookmarkedId,
} from './bookmarksStorage';

export {
  resolveLoanCategory,
  mapLoanFromApi,
  mapOrderHistoryFromApi,
  formatPaymentMethodVi,
  mapReturnedHistoryItemsFromOrders,
} from './loanMappers';
