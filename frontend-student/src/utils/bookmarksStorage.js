import { APP_EVENTS, STORAGE_KEYS } from '../constants/libraryConfig';
import { emitAppEvent } from './appEvents';
import { getAuthenticatedStudent, hasValidAuthToken } from './authSession';
import { readStorageJson, writeStorageJson } from './storage';

export const BOOKMARKS_KEY_PREFIX = STORAGE_KEYS.BOOKMARKS_PREFIX;

/**
 * Khóa lưu sách quan tâm theo từng tài khoản đăng nhập (null nếu chưa đăng nhập)
 */
export function getBookmarksStorageKey() {
  const user = getAuthenticatedStudent();
  if (!user) return null;
  const userKey = user.id ?? user.studentId ?? user.username;
  if (!userKey) return null;
  return `${BOOKMARKS_KEY_PREFIX}${userKey}`;
}

/**
 * Đọc danh sách ID sách quan tâm của sinh viên hiện tại (trả về [] khi chưa đăng nhập)
 */
export function loadBookmarkedIds() {
  try {
    const key = getBookmarksStorageKey();
    if (!key) return [];
    const parsed = readStorageJson(key, []);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Lưu danh sách ID sách quan tâm theo tài khoản đăng nhập và phát sự kiện đồng bộ
 */
export function saveBookmarkedIds(ids) {
  const key = getBookmarksStorageKey();
  if (!key) return false;
  try {
    const unique = Array.from(
      new Set(
        (Array.isArray(ids) ? ids : []).filter(
          (id) => id !== null && id !== undefined && id !== ''
        )
      )
    );
    const saved = writeStorageJson(key, unique);
    if (saved) {
      emitAppEvent(APP_EVENTS.BOOKMARKS_CHANGED);
    }
    return saved;
  } catch {
    return false;
  }
}

/**
 * Thêm/bỏ 1 sách khỏi danh sách quan tâm (bắt buộc đã đăng nhập)
 */
export function toggleBookmarkedId(bookId) {
  if (!hasValidAuthToken()) {
    return { ok: false, requiresAuth: true, isBookmarked: false, ids: [] };
  }
  const current = loadBookmarkedIds();
  const keyStr = String(bookId);
  const exists = current.some((id) => String(id) === keyStr);
  const next = exists
    ? current.filter((id) => String(id) !== keyStr)
    : [...current, bookId];
  saveBookmarkedIds(next);
  return { ok: true, requiresAuth: false, isBookmarked: !exists, ids: next };
}
