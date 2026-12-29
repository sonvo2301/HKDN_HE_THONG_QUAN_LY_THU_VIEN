import axiosClient from './axiosClient';
import { saveAuthSession, clearAuthSession, DEFAULT_STUDENT_PROFILE } from '../utils/studentSession';

/**
 * Service Xác thực & Tài khoản Sinh viên (kết nối /api/auth/* của Spring Boot TV4)
 * Chỉ cho phép phiên demo cục bộ khi bật VITE_ENABLE_OFFLINE_DEMO=true.
 */
export const authApi = {
  /**
   * Đăng nhập bằng MSSV / Username hoặc Email
   * @param {{ username: string, password: string }} credentials
   */
  async login({ username, password }) {
    const cleanUsername = (username || '').trim();
    if (!cleanUsername || !password) {
      throw new Error('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
    }

    try {
      const response = await axiosClient.post('/auth/login', {
        username: cleanUsername,
        password,
      });
      const data = response?.data || response;
      if (data?.token) {
        saveAuthSession(data.token, data.user);
      }
      return {
        success: true,
        token: data?.token,
        user: data?.user,
        isOfflineDemo: false,
      };
    } catch (error) {
      // Lỗi nghiệp vụ từ Backend (sai mật khẩu, tài khoản bị khóa) -> ném lỗi ra UI
      if (error?.message && !error.message.includes('kết nối đến máy chủ')) {
        throw new Error(error.message);
      }

      if (import.meta.env.VITE_ENABLE_OFFLINE_DEMO !== 'true') {
        throw new Error(error?.message || 'Không thể kết nối đến máy chủ thư viện.');
      }

      // Fallback demo chỉ khi được bật rõ ràng qua cấu hình môi trường
      const demoUser = {
        ...DEFAULT_STUDENT_PROFILE,
        username: cleanUsername,
        studentId: cleanUsername,
        fullName: cleanUsername === 'sv2026' ? 'Võ Hoàng Phúc' : DEFAULT_STUDENT_PROFILE.fullName,
        email: cleanUsername.includes('@') ? cleanUsername : `${cleanUsername}@ut.edu.vn`,
      };
      const demoToken = 'demo-offline-jwt-token';
      saveAuthSession(demoToken, demoUser);

      return {
        success: true,
        token: demoToken,
        user: demoUser,
        isOfflineDemo: true,
      };
    }
  },

  /**
   * Đăng ký tài khoản Sinh viên mới (gửi email xác nhận về địa chỉ @ut.edu.vn)
   * @param {{ username: string, password: string, fullName: string, email: string, phone?: string, major?: string | null }} payload
   */
  async register({ username, password, fullName, email, phone = '', major = null }) {
    const cleanMajor = typeof major === 'string' && major.trim() ? major.trim() : null;
    const verifyBaseUrl = typeof window !== 'undefined' ? window.location.origin : '';
    const response = await axiosClient.post('/auth/register', {
      username: username.trim(),
      password,
      fullName: fullName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim() || null,
      major: cleanMajor,
      verifyBaseUrl,
    });
    const data = response?.data || response;
    if (data?.requiresEmailVerification) {
      return {
        success: true,
        requiresEmailVerification: true,
        verificationToken: data.verificationToken,
        username: data.username || username.trim(),
        fullName: data.fullName || fullName.trim(),
        email: data.email || email.trim().toLowerCase(),
        expiresInMinutes: data.expiresInMinutes || 30,
        message: data.message || response?.message || 'Vui lòng kiểm tra email để xác nhận đăng ký.',
      };
    }
    if (data?.token) {
      saveAuthSession(data.token, data.user);
    }
    return {
      success: true,
      requiresEmailVerification: false,
      token: data?.token,
      user: data?.user,
      isOfflineDemo: false,
    };
  },

  /**
   * Xác nhận đăng ký tài khoản khi người dùng bấm liên kết trong email
   */
  async verifyEmail(token) {
    const response = await axiosClient.get('/auth/verify-email', {
      params: { token },
    });
    const data = response?.data || response;
    return {
      verified: Boolean(data?.verified),
      username: data?.username || '',
      fullName: data?.fullName || '',
      email: data?.email || '',
      message: data?.message || response?.message || 'Đăng ký tài khoản thành công!',
    };
  },

  /**
   * Kiểm tra trạng thái xác nhận email của phiên đăng ký hiện tại
   */
  async getRegistrationStatus(token) {
    const response = await axiosClient.get('/auth/register/status', {
      params: { token },
    });
    return response?.data || response;
  },

  /**
   * Gửi lại email xác nhận đăng ký
   */
  async resendRegistrationEmail(token) {
    const response = await axiosClient.post('/auth/register/resend', { token });
    return response?.data || response;
  },

  /**
   * Lấy thông tin tài khoản hiện tại từ JWT Token
   */
  async getMe() {
    const response = await axiosClient.get('/auth/me');
    const user = response?.data || response;
    if (user) {
      saveAuthSession(null, user);
    }
    return user;
  },

  /**
   * Cập nhật thông tin cá nhân (họ tên, số điện thoại, chuyên ngành) của người dùng hiện tại
   * @param {{ fullName: string, phone?: string, major?: string | null }} payload
   */
  async updateProfile({ fullName, phone = '', major = null }) {
    const cleanMajor = typeof major === 'string' && major.trim() ? major.trim() : null;
    const response = await axiosClient.patch('/auth/me', {
      fullName: (fullName || '').trim(),
      phone: (phone || '').trim() || null,
      major: cleanMajor,
    });
    const user = response?.data || response;
    if (user) {
      saveAuthSession(null, user);
    }
    return user;
  },

  /**
   * Đổi mật khẩu của người dùng hiện tại
   * @param {{ currentPassword: string, newPassword: string }} payload
   */
  async changePassword({ currentPassword, newPassword }) {
    const response = await axiosClient.post('/auth/change-password', {
      currentPassword,
      newPassword,
    });
    return response?.data || response;
  },

  /**
   * Cập nhật chuyên ngành đào tạo của sinh viên hiện tại
   * @param {string | null} major
   */
  async updateMyMajor(major) {
    const cleanMajor = typeof major === 'string' && major.trim() ? major.trim() : null;
    const response = await axiosClient.patch('/auth/me/major', { major: cleanMajor });
    const user = response?.data || response;
    if (user) {
      saveAuthSession(null, user);
    }
    return user;
  },

  logout() {
    clearAuthSession();
  },
};

export default authApi;
