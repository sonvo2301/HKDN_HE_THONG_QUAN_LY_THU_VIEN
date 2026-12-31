import { STORAGE_KEYS } from '../constants/libraryConfig';
import { readStorageItem, writeStorageItem } from './storage';
import { logWarn } from './logger';

export const CART_STORAGE_KEY = STORAGE_KEYS.CART;
const LEGACY_CART_KEY = STORAGE_KEYS.LEGACY_CART;

/**
 * Đọc giỏ mượn từ localStorage (tương thích cả key cũ uth_library_cart_tv3)
 */
export function loadCartItems(fallbackItems = [], legacyDefaultBookIds = []) {
  try {
    const saved = readStorageItem(CART_STORAGE_KEY) || readStorageItem(LEGACY_CART_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const legacyIds = new Set(legacyDefaultBookIds.map(String));
        const storedIds = parsed.map((item) => String(item?.id ?? item?.bookId ?? ''));
        const containsOnlyLegacyDefaults =
          legacyIds.size > 0 &&
          storedIds.length === legacyIds.size &&
          new Set(storedIds).size === legacyIds.size &&
          storedIds.every((id) => legacyIds.has(id));

        if (containsOnlyLegacyDefaults) {
          saveCartItems([]);
          return [];
        }
        return parsed;
      }
    }
  } catch (err) {
    logWarn('[studentSession] Lỗi đọc giỏ mượn từ localStorage:', err);
  }
  return fallbackItems;
}

/**
 * Lưu giỏ mượn vào localStorage dùng chung giữa Mobile & Desktop
 */
export function saveCartItems(items) {
  try {
    const serialized = JSON.stringify(Array.isArray(items) ? items : []);
    writeStorageItem(CART_STORAGE_KEY, serialized);
    writeStorageItem(LEGACY_CART_KEY, serialized);
  } catch (err) {
    logWarn('[studentSession] Lỗi ghi giỏ mượn vào localStorage:', err);
  }
}
