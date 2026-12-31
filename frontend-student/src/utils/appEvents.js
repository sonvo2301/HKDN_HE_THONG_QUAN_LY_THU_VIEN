import { APP_EVENTS } from '../constants/libraryConfig';

/**
 * Phát sự kiện đồng bộ toàn cục (giữ nguyên tên event window hiện hành
 * để tương thích 100% với các listener và bộ test hiện có).
 */
export function emitAppEvent(eventName) {
  if (typeof window === 'undefined' || !eventName) return;
  window.dispatchEvent(new Event(eventName));
}

/**
 * Đăng ký lắng nghe sự kiện đồng bộ toàn cục, trả về hàm cleanup.
 */
export function subscribeAppEvent(eventName, handler) {
  if (typeof window === 'undefined' || !eventName || typeof handler !== 'function') {
    return () => {};
  }
  window.addEventListener(eventName, handler);
  return () => window.removeEventListener(eventName, handler);
}

export { APP_EVENTS };
