import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import AuthPageMobile from '../pages/AuthPageMobile';
import authApi from '../services/authApi';

vi.mock('../services/authApi', () => ({
  default: {
    login: vi.fn(),
    register: vi.fn(),
  },
}));

describe('AuthPageMobile Component (TV2 Mobile & Tablet)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('renders blank login fields and submits only the credentials entered by the student', async () => {
    authApi.login.mockResolvedValueOnce({
      success: true,
      user: { fullName: 'Võ Hoàng Phúc', studentId: 'sv2026', email: 'sv2026@ut.edu.vn' },
      isOfflineDemo: false,
    });
    const onAuthSuccess = vi.fn();

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthPageMobile initialMode="login" onAuthSuccess={onAuthSuccess} />
      </MemoryRouter>
    );

    expect(screen.getByText('Chào mừng bạn trở lại!')).toBeInTheDocument();
    expect(screen.queryByText(/Cổng sinh viên/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Cổng Thư viện Sinh viên/i)).not.toBeInTheDocument();
    expect(screen.getByText('2.000+')).toBeInTheDocument();
    expect(screen.getByLabelText(/Mã số sinh viên hoặc email/i)).toHaveAttribute(
      'autoCapitalize',
      'none'
    );

    const idInput = screen.getByLabelText(/Mã số sinh viên hoặc email/i);
    const passwordInput = screen.getByPlaceholderText('Nhập mật khẩu tài khoản');
    expect(idInput).toHaveValue('');
    expect(passwordInput).toHaveValue('');
    expect(screen.queryByText(/Điền nhanh tài khoản mẫu UTH/i)).not.toBeInTheDocument();

    fireEvent.change(idInput, { target: { value: 'sv2026' } });
    fireEvent.change(passwordInput, { target: { value: 'Matkhau@123' } });

    const submitBtn = screen.getByRole('button', { name: /Đăng nhập thư viện/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(authApi.login).toHaveBeenCalledWith({
        username: 'sv2026',
        password: 'Matkhau@123',
      });
      expect(onAuthSuccess).toHaveBeenCalled();
    });
  });

  it('validates registration fields, suggests @ut.edu.vn email, and registers student', async () => {
    authApi.register.mockResolvedValueOnce({ success: true });

    render(
      <MemoryRouter initialEntries={['/register']}>
        <AuthPageMobile initialMode="register" />
      </MemoryRouter>
    );

    expect(screen.getByText('Tạo tài khoản thư viện')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Họ và tên sinh viên/i), {
      target: { value: 'Nguyễn Minh Khôi' },
    });
    fireEvent.change(screen.getByLabelText(/Mã số sinh viên/i), {
      target: { value: '225112000045' },
    });

    const emailChip = screen.getByRole('button', { name: /225112000045@ut.edu.vn/i });
    fireEvent.click(emailChip);

    fireEvent.change(screen.getByLabelText(/Chuyên ngành đào tạo/i), {
      target: { value: 'Công nghệ thông tin' },
    });

    fireEvent.change(screen.getByLabelText(/^Mật khẩu/i), {
      target: { value: 'Matkhau@2026' },
    });
    fireEvent.change(screen.getByLabelText(/Xác nhận mật khẩu/i), {
      target: { value: 'Matkhau@2026' },
    });

    expect(screen.getByText('Mật khẩu đã khớp')).toBeInTheDocument();

    const termsCheckbox = screen.getByRole('checkbox');
    fireEvent.click(termsCheckbox);

    fireEvent.click(screen.getByRole('button', { name: /Hoàn tất đăng ký tài khoản/i }));

    await waitFor(() => {
      expect(authApi.register).toHaveBeenCalledWith({
        username: '225112000045',
        password: 'Matkhau@2026',
        fullName: 'Nguyễn Minh Khôi',
        email: '225112000045@ut.edu.vn',
        major: 'Công nghệ thông tin',
      });
    });
  });

  it('validates major before password during registration and clears forgotError on modal reopen', async () => {
    render(
      <MemoryRouter initialEntries={['/register']}>
        <AuthPageMobile initialMode="register" />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/Họ và tên sinh viên/i), {
      target: { value: 'Nguyễn Minh Khôi' },
    });
    fireEvent.change(screen.getByLabelText(/Mã số sinh viên/i), {
      target: { value: '225112000045' },
    });
    fireEvent.change(screen.getByLabelText(/Email sinh viên/i), {
      target: { value: '225112000045@ut.edu.vn' },
    });
    fireEvent.change(screen.getByLabelText(/^Mật khẩu/i), {
      target: { value: '123' },
    });
    const submitRegisterBtn = screen.getByRole('button', {
      name: /Hoàn tất đăng ký tài khoản/i,
    });
    fireEvent.submit(submitRegisterBtn.closest('form'));

    expect(
      await screen.findByText(/Vui lòng chọn chuyên ngành đào tạo/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Đăng nhập/i }));
    fireEvent.click(screen.getByRole('button', { name: /Quên mật khẩu/i }));

    const forgotInput = screen.getByLabelText(/Mã số sinh viên hoặc Email UTH/i);
    fireEvent.change(forgotInput, { target: { value: '   ' } });
    fireEvent.submit(forgotInput.closest('form'));

    expect(
      await screen.findByText(/Vui lòng nhập mã số sinh viên hoặc email @ut\.edu\.vn/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Đóng cửa sổ khôi phục/i }));
    fireEvent.click(screen.getByRole('button', { name: /Quên mật khẩu/i }));

    expect(
      screen.queryByText(/Vui lòng nhập mã số sinh viên hoặc email @ut\.edu\.vn/i)
    ).not.toBeInTheDocument();
  });
});
