/**
 * Nguồn sự thật duy nhất (Single Source of Truth) cho cấu hình nghiệp vụ,
 * breakpoint responsive, storage keys và sự kiện đồng bộ trong frontend-student.
 *
 * Lưu ý: Không thay đổi giá trị runtime khi refactor — chỉ tập trung hóa cấu hình.
 */

export const BREAKPOINTS = {
  DESKTOP_QUERY: '(min-width: 768px)',
  TABLET_QUERY: '(min-width: 1024px)',
};

export const LIBRARY_POLICY = {
  MAX_BOOKS_PER_STUDENT: 20,
  STANDARD_LOAN_DAYS: 45,
  RENEWAL_EXTEND_DAYS: 45,
  MAX_RENEWALS_ALLOWED: 1,
  ONLINE_RENEWAL_FEE_PER_BOOK: 10000,
  OVERDUE_FINE_PER_DAY: 5000,
};

export const APP_EVENTS = {
  AUTH_CHANGED: 'uth-auth-changed',
  ORDERS_CHANGED: 'uth-orders-changed',
  BOOKMARKS_CHANGED: 'uth-bookmarks-changed',
};

export const STORAGE_KEYS = {
  USER: 'user',
  TOKEN: 'token',
  ACCESS_TOKEN: 'accessToken',
  CART: 'uth_library_cart',
  LEGACY_CART: 'uth_library_cart_tv3',
  BOOKMARKS_PREFIX: 'uth_bookmarks_',
  PREFERRED_CAMPUS: 'uth_mobile_preferred_campus',
  RECENT_SEARCHES: 'uth_mobile_recent_searches',
  RECENTLY_VIEWED: 'uth_mobile_recently_viewed',
  EMAIL_REMINDER: 'uth_mobile_email_reminder',
  REMEMBERED_LOGIN_ID: 'uth_remembered_login_id',
};
