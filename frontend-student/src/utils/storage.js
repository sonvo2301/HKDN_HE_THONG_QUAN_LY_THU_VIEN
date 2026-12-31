/**
 * Wrapper an toàn cho localStorage (tránh lỗi ở SSR, private mode hoặc test env).
 */
export function readStorageItem(key) {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorageItem(key, value) {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function removeStorageItem(key) {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function readStorageJson(key, fallback = null) {
  try {
    const raw = readStorageItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeStorageJson(key, value) {
  try {
    return writeStorageItem(key, JSON.stringify(value));
  } catch {
    return false;
  }
}
