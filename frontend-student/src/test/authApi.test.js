import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/axiosClient', () => ({
  default: {
    post: vi.fn(),
  },
}));

vi.mock('../utils/studentSession', () => ({
  saveAuthSession: vi.fn(),
  clearAuthSession: vi.fn(),
  DEFAULT_STUDENT_PROFILE: {
    username: 'student',
    fullName: 'Sinh viên UTH',
    email: 'student@ut.edu.vn',
  },
}));

import axiosClient from '../services/axiosClient';
import { saveAuthSession } from '../utils/studentSession';
import authApi from '../services/authApi';

describe('authApi offline demo mode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VITE_ENABLE_OFFLINE_DEMO', 'false');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('does not create a local demo session when backend login is unavailable by default', async () => {
    axiosClient.post.mockRejectedValueOnce({
      message: 'Không thể kết nối đến máy chủ thư viện. Vui lòng kiểm tra lại đường truyền!',
    });

    await expect(
      authApi.login({ username: 'sv2026', password: 'password' })
    ).rejects.toThrow('Không thể kết nối đến máy chủ thư viện');
    expect(saveAuthSession).not.toHaveBeenCalled();
  });

  it('does not create a local demo account when backend registration is unavailable by default', async () => {
    axiosClient.post.mockRejectedValueOnce({
      message: 'Không thể kết nối đến máy chủ thư viện. Vui lòng kiểm tra lại đường truyền!',
    });

    await expect(
      authApi.register({
        username: '2251120001',
        password: 'password',
        fullName: 'Sinh viên UTH',
        email: 'student@ut.edu.vn',
      })
    ).rejects.toThrow('Không thể kết nối đến máy chủ thư viện');
    expect(saveAuthSession).not.toHaveBeenCalled();
  });

  it('allows a local demo session only when explicitly enabled', async () => {
    vi.stubEnv('VITE_ENABLE_OFFLINE_DEMO', 'true');
    axiosClient.post.mockRejectedValueOnce({
      message: 'Không thể kết nối đến máy chủ thư viện. Vui lòng kiểm tra lại đường truyền!',
    });

    const result = await authApi.login({ username: 'sv2026', password: 'password' });

    expect(result.isOfflineDemo).toBe(true);
    expect(result.user.fullName).toBe('Võ Hoàng Phúc');
    expect(saveAuthSession).toHaveBeenCalledWith(
      'demo-offline-jwt-token',
      expect.objectContaining({ username: 'sv2026' })
    );
  });
});
