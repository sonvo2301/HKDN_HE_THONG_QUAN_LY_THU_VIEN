import axios from 'axios';
import { logError, logWarn } from '../utils/logger';
import { readStorageItem, removeStorageItem } from '../utils/storage';

/**
 * Axios Client dùng chung cho Cổng Sinh Viên (Mobile & PC)
 * Phụ trách: TV2 (Mobile) & TV3 (PC)
 * Đáp ứng đặc tả:
 * - Tự động gắn JWT Bearer Token vào header Authorization cho mọi request
 * - Tự động bóc tách dữ liệu theo chuẩn ApiResponse của Backend Spring Boot
 * - Xử lý tập trung các lỗi HTTP phổ biến (401 Hết hạn phiên, 403, 500)
 */
const axiosClient = axios.create({
  baseURL:
    import.meta.env.VITE_API_BASE_URL ||
    import.meta.env.VITE_API_URL ||
    'http://localhost:8080/api',
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
    'ngrok-skip-browser-warning': 'true',
  },
});

// ==================== REQUEST INTERCEPTOR ====================
// Tự động đính kèm JWT Bearer Token nếu người dùng đã đăng nhập
axiosClient.interceptors.request.use(
  (config) => {
    const token = readStorageItem('token') || readStorageItem('accessToken');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    if (String(config.url || '').includes('/ai/')) {
      config.timeout = Math.max(Number(config.timeout) || 0, 30000);
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// ==================== RESPONSE INTERCEPTOR ====================
// Chuẩn hóa định dạng trả về và xử lý lỗi tập trung
axiosClient.interceptors.response.use(
  (response) => {
    // Trả về trực tiếp response.data để các service không cần gọi .data nhiều lần
    if (response && response.data !== undefined) {
      return response.data;
    }
    return response;
  },
  (error) => {
    // Xử lý các lỗi HTTP phổ biến
    if (error.response) {
      const { status, data } = error.response;

      switch (status) {
        case 401:
          // Token hết hạn hoặc không hợp lệ -> Xóa token và điều hướng về đăng nhập
          logWarn('[AxiosClient] 401 Unauthorized - Hết hạn phiên đăng nhập');
          removeStorageItem('token');
          removeStorageItem('accessToken');
          removeStorageItem('user');
          // Nếu không đang ở trang đăng nhập/đăng ký (tránh điều hướng trong môi trường test)
          if (
            typeof window !== 'undefined' &&
            !import.meta.env.VITEST &&
            !window.location.pathname.includes('/login') &&
            !window.location.pathname.includes('/register')
          ) {
            window.location.assign('/login');
          }
          break;

        case 403:
          logError('[AxiosClient] 403 Forbidden - Không có quyền truy cập');
          break;

        case 404:
          logWarn('[AxiosClient] 404 Not Found - Không tìm thấy tài nguyên:', error.config?.url);
          break;

        case 500:
          logError('[AxiosClient] 500 Internal Server Error - Lỗi máy chủ Backend');
          break;

        default:
          logError(`[AxiosClient] HTTP Error ${status}:`, data?.message || error.message);
      }

      // Trả về lỗi đã chuẩn hóa từ Backend nếu có
      return Promise.reject(data || error);
    }

    // Lỗi mạng hoặc server không phản hồi
    logError('[AxiosClient] Lỗi kết nối mạng (Network Error):', error.message);
    return Promise.reject({
      success: false,
      message: 'Không thể kết nối đến máy chủ thư viện. Vui lòng kiểm tra lại đường truyền!',
    });
  }
);

export default axiosClient;
