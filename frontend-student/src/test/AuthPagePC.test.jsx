import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import AuthPage from '../components/pages/AuthPage';
import authApi from '../services/authApi';

vi.mock('../services/authApi', () => ({
  default: {
    login: vi.fn(),
    register: vi.fn(),
  },
}));

describe('AuthPage Component (TV3 Desktop Web)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('hiển thị lỗi khi bỏ trống tài khoản đăng nhập và gọi authApi.login khi hợp lệ', async () => {
    authApi.login.mockResolvedValueOnce({
      success: true,
      user: { fullName: 'Nguyễn Văn A', username: '2151053001', email: '2151053001@ut.edu.vn' },
    });

    const onAuthSuccess = vi.fn();
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthPage initialMode="login" onAuthSuccess={onAuthSuccess} />
      </MemoryRouter>
    );

    const idInput = screen.getByLabelText(/Mã số sinh viên hoặc email/i);
    expect(idInput).toHaveValue('');
    fireEvent.change(idInput, { target: { value: '' } });

    const submitBtn = screen
      .getAllByRole('button', { name: /^Đăng nhập$/i })
      .find((btn) => btn.getAttribute('type') === 'submit');
    fireEvent.click(submitBtn);

    expect(screen.getByText(/Vui lòng nhập mã số sinh viên hoặc email UTH/i)).toBeInTheDocument();

    fireEvent.change(idInput, { target: { value: '2151053001' } });
    fireEvent.change(screen.getByLabelText(/Mật khẩu/i), { target: { value: 'Matkhau@123' } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(authApi.login).toHaveBeenCalledWith({
        username: '2151053001',
        password: 'Matkhau@123',
      });
      expect(onAuthSuccess).toHaveBeenCalled();
      expect(localStorage.getItem('uth_remembered_login_id')).toBe('2151053001');
    });
  });

  it('chuyển đổi sang form Đăng ký và kiểm tra khớp mật khẩu', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthPage initialMode="login" />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Đăng ký ngay/i }));
    expect(screen.getByText('Tạo tài khoản thư viện')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Họ và tên/i), { target: { value: 'Lê Văn B' } });
    fireEvent.change(screen.getByLabelText(/Mã số sinh viên/i), { target: { value: '2251050001' } });
    fireEvent.change(screen.getByLabelText(/Email sinh viên/i), { target: { value: 'b@ut.edu.vn' } });
    fireEvent.change(screen.getByLabelText(/^Mật khẩu \*/i), { target: { value: 'Matkhau@123' } });
    fireEvent.change(screen.getByLabelText(/Xác nhận mật khẩu/i), { target: { value: 'Khac@123' } });

    fireEvent.click(screen.getByRole('button', { name: /Tạo tài khoản/i }));
    expect(screen.getByText(/Mật khẩu xác nhận không khớp/i)).toBeInTheDocument();
  });
});
