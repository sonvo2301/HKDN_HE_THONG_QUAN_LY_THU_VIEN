import { APP_EVENTS, STORAGE_KEYS } from '../constants/libraryConfig';
import { emitAppEvent } from './appEvents';
import {
  readStorageItem,
  writeStorageItem,
  removeStorageItem,
  readStorageJson,
} from './storage';
import { logWarn } from './logger';

export const DEFAULT_STUDENT_PROFILE = {
  id: null,
  username: '',
  studentId: '',
  fullName: 'Sinh viên',
  name: 'Sinh viên',
  initials: 'SV',
  email: '',
  major: '',
  cardStatus: 'Chưa đăng nhập',
  role: 'STUDENT',
};

/**
 * Lấy chữ cái viết tắt từ họ tên sinh viên (vd: "Nguyễn Văn A" -> "VA")
 */
export function getInitials(fullName = '') {
  const parts = String(fullName).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return DEFAULT_STUDENT_PROFILE.initials;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[parts.length - 2][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Đọc hồ sơ sinh viên đã lưu, hoặc hồ sơ khách khi chưa đăng nhập.
 */
export function getStoredStudentProfile() {
  try {
    const parsed = readStorageJson(STORAGE_KEYS.USER);
    if (parsed && (parsed.fullName || parsed.name || parsed.username)) {
      const fullName = parsed.fullName || parsed.name || parsed.username;
      const studentId = parsed.studentId || parsed.username || DEFAULT_STUDENT_PROFILE.studentId;
      return {
        ...DEFAULT_STUDENT_PROFILE,
        ...parsed,
        studentId,
        fullName,
        name: fullName,
        initials: getInitials(fullName),
        email: parsed.email || `${studentId}@ut.edu.vn`,
      };
    }
  } catch (err) {
    logWarn('[studentSession] Không thể đọc thông tin user từ localStorage:', err);
  }
  return DEFAULT_STUDENT_PROFILE;
}

export function hasValidAuthToken() {
  try {
    if (typeof window === 'undefined') return false;
    return Boolean(
      readStorageItem(STORAGE_KEYS.TOKEN) || readStorageItem(STORAGE_KEYS.ACCESS_TOKEN)
    );
  } catch {
    return false;
  }
}

/**
 * Đọc thông tin sinh viên đang thực sự đăng nhập (trả về null nếu chưa đăng nhập; không gán major giả)
 */
export function getAuthenticatedStudent() {
  try {
    if (!hasValidAuthToken()) return null;
    const parsed = readStorageJson(STORAGE_KEYS.USER);
    if (!parsed || !(parsed.fullName || parsed.name || parsed.username || parsed.id)) {
      return null;
    }
    const fullName = parsed.fullName || parsed.name || parsed.username || '';
    const studentId = parsed.studentId || parsed.username || '';
    const cleanMajor =
      typeof parsed.major === 'string' && parsed.major.trim() ? parsed.major.trim() : null;
    return {
      ...parsed,
      studentId,
      fullName,
      name: fullName,
      initials: getInitials(fullName),
      major: cleanMajor,
    };
  } catch (err) {
    logWarn('[studentSession] Không thể đọc thông tin xác thực:', err);
    return null;
  }
}

/**
 * Lưu phiên đăng nhập (JWT token & thông tin user)
 */
export function saveAuthSession(token, user) {
  try {
    if (token) {
      writeStorageItem(STORAGE_KEYS.TOKEN, token);
      writeStorageItem(STORAGE_KEYS.ACCESS_TOKEN, token);
    }
    if (user) {
      const normalized = {
        ...user,
        studentId: user.studentId || user.username,
        name: user.fullName || user.name || user.username,
        major: typeof user.major === 'string' && user.major.trim() ? user.major.trim() : null,
      };
      writeStorageItem(STORAGE_KEYS.USER, JSON.stringify(normalized));
    }
    emitAppEvent(APP_EVENTS.AUTH_CHANGED);
  } catch (err) {
    logWarn('[studentSession] Không thể lưu phiên đăng nhập:', err);
  }
}

/**
 * Xóa phiên đăng nhập khi đăng xuất
 */
export function clearAuthSession() {
  try {
    removeStorageItem(STORAGE_KEYS.TOKEN);
    removeStorageItem(STORAGE_KEYS.ACCESS_TOKEN);
    removeStorageItem(STORAGE_KEYS.USER);
    emitAppEvent(APP_EVENTS.AUTH_CHANGED);
  } catch (err) {
    logWarn('[studentSession] Không thể xóa phiên đăng nhập:', err);
  }
}
