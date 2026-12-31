import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import authApi from '../services/authApi';
import bookApi, { DEFAULT_UTH_CATEGORIES } from '../services/bookApi';
import { getAuthenticatedStudent } from '../utils/studentSession';
import { APP_EVENTS } from '../utils/appEvents';
import { readStorageItem } from '../utils/storage';

/**
 * 4 tab đề xuất mặc định dành cho người dùng chưa đăng nhập (hoặc chưa chọn chuyên ngành)
 */
export const GUEST_RECOMMEND_TABS = [
  { key: 'ALL', label: 'Tất cả đề xuất' },
  { key: 'Công nghệ thông tin', label: 'Công nghệ thông tin' },
  { key: 'Kinh tế vận tải & Khai thác vận tải', label: 'Kinh tế vận tải' },
  { key: 'Logistics & Quản lý chuỗi cung ứng', label: 'Logistics' },
];

/**
 * Hook quản lý dữ liệu & trạng thái "Đề Xuất Cho Bạn" dùng chung cho Desktop (PC) và Mobile:
 * - Chưa đăng nhập: hiển thị 4 tab đề xuất
 * - Đã đăng nhập & đã có chuyên ngành: chỉ hiện tab ngành của sinh viên + mục chọn chủ đề khác
 * - Đã đăng nhập nhưng chưa có chuyên ngành: hiện 4 tab + nút chọn chuyên ngành để cá nhân hóa
 */
export function useRecommendations(availableCategories = []) {
  const [authUser, setAuthUser] = useState(() => getAuthenticatedStudent());
  const [guestCategory, setGuestCategory] = useState('ALL');
  const [selectedTopic, setSelectedTopic] = useState('');
  const [recommendedBooks, setRecommendedBooks] = useState([]);
  const [recommendReason, setRecommendReason] = useState(
    'Những đầu sách tiêu biểu, có sẵn trên toàn hệ thống thư viện UTH'
  );
  const [recommendLoading, setRecommendLoading] = useState(false);
  const [savingMajor, setSavingMajor] = useState(false);

  const syncedTokenRef = useRef(null);

  // Đồng bộ trạng thái đăng nhập khi storage/session thay đổi
  useEffect(() => {
    const syncFromStorage = () => {
      const next = getAuthenticatedStudent();
      setAuthUser((prev) => {
        if (
          prev?.id === next?.id &&
          prev?.username === next?.username &&
          prev?.major === next?.major
        ) {
          return prev;
        }
        return next;
      });
    };

    window.addEventListener(APP_EVENTS.AUTH_CHANGED, syncFromStorage);
    window.addEventListener('storage', syncFromStorage);
    return () => {
      window.removeEventListener(APP_EVENTS.AUTH_CHANGED, syncFromStorage);
      window.removeEventListener('storage', syncFromStorage);
    };
  }, []);

  // Làm mới thông tin user (đặc biệt trường major) từ /api/auth/me nếu đang có JWT thật
  useEffect(() => {
    const token =
      typeof window !== 'undefined' &&
      (readStorageItem('token') || readStorageItem('accessToken'));

    if (!token || token.startsWith('demo-') || typeof authApi?.getMe !== 'function') {
      syncedTokenRef.current = null;
      return;
    }
    if (syncedTokenRef.current === token) {
      return;
    }
    syncedTokenRef.current = token;

    let cancelled = false;
    authApi
      .getMe()
      .then((freshUser) => {
        if (!cancelled && freshUser) {
          setAuthUser(getAuthenticatedStudent());
        }
      })
      .catch(() => {
        // Bỏ qua nếu backend chưa phản hồi; giữ thông tin trong localStorage
      });

    return () => {
      cancelled = true;
    };
  }, [authUser?.username]);

  const isAuthenticated = Boolean(authUser);
  const userMajor = authUser?.major || null;

  // Nếu userMajor thay đổi hoặc đăng xuất, reset topic đang chọn tạm
  useEffect(() => {
    if (!isAuthenticated || !userMajor) {
      setSelectedTopic('');
    }
  }, [isAuthenticated, userMajor]);

  const allMajors = useMemo(() => {
    const cleaned = Array.isArray(availableCategories)
      ? availableCategories.filter((c) => typeof c === 'string' && c.trim().length > 0)
      : [];
    return cleaned.length > 0 ? cleaned : DEFAULT_UTH_CATEGORIES;
  }, [availableCategories]);

  const otherMajors = useMemo(
    () => allMajors.filter((m) => m !== userMajor),
    [allMajors, userMajor]
  );

  const activeCategory =
    isAuthenticated && userMajor ? selectedTopic || userMajor : guestCategory;

  // Tải danh sách sách đề xuất từ GET /api/books/recommended
  useEffect(() => {
    if (typeof bookApi?.getRecommendedBooks !== 'function') {
      return;
    }
    let cancelled = false;
    setRecommendLoading(true);

    bookApi
      .getRecommendedBooks({ category: activeCategory, size: 4 })
      .then((res) => {
        if (cancelled) return;
        setRecommendedBooks(Array.isArray(res?.content) ? res.content : []);
        if (res?.reason) {
          setRecommendReason(res.reason);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRecommendedBooks([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRecommendLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeCategory, isAuthenticated, userMajor]);

  const handleSaveMajor = useCallback(async (newMajor) => {
    const cleanMajor = typeof newMajor === 'string' && newMajor.trim() ? newMajor.trim() : null;
    if (!cleanMajor || typeof authApi?.updateMyMajor !== 'function') {
      return { ok: false, message: 'Không thể cập nhật chuyên ngành lúc này.' };
    }
    setSavingMajor(true);
    try {
      await authApi.updateMyMajor(cleanMajor);
      setAuthUser(getAuthenticatedStudent());
      setSelectedTopic('');
      return { ok: true, major: cleanMajor };
    } catch (error) {
      return {
        ok: false,
        message: error?.message || 'Không thể lưu chuyên ngành. Vui lòng thử lại.',
      };
    } finally {
      setSavingMajor(false);
    }
  }, []);

  return {
    isAuthenticated,
    userMajor,
    allMajors,
    otherMajors,
    guestCategory,
    setGuestCategory,
    selectedTopic,
    setSelectedTopic,
    activeCategory,
    recommendedBooks,
    recommendReason,
    recommendLoading,
    savingMajor,
    handleSaveMajor,
    guestTabs: GUEST_RECOMMEND_TABS,
  };
}

export default useRecommendations;
