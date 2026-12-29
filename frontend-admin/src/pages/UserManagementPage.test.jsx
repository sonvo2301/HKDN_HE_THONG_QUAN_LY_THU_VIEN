import { render, screen, fireEvent, act } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import UserManagementPage from './UserManagementPage'
import adminApi from '../services/adminApi'

vi.mock('../services/adminApi', () => {
  return {
    default: {
      getUsers: vi.fn(() =>
        Promise.resolve({
          users: [
            {
              id: 1,
              username: 'librarian',
              fullName: 'Thủ Thư Trưởng',
              email: 'thuthu.uth.edu.vn',
              phone: '0902345678',
              role: 'LIBRARIAN',
              status: 'ACTIVE',
              createdAt: '2026-11-30T10:00:00'
            },
            {
              id: 2,
              username: 'sv2026',
              fullName: 'Võ Hoàng Phúc',
              email: 'sv2026.uth.edu.vn',
              phone: '0912345678',
              role: 'STUDENT',
              status: 'ACTIVE',
              createdAt: '2026-11-30T10:05:00'
            }
          ],
          totalElements: 2,
          totalPages: 1
        })
      ),
      updateUserStatus: vi.fn(() => Promise.resolve({ success: true })),
      createLibrarian: vi.fn(() => Promise.resolve({ id: 99, username: 'thuthu_cs2' })),
      deleteUser: vi.fn(() => Promise.resolve({ success: true }))
    }
  }
})

describe('UserManagementPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('hien thi dung danh sach tai khoan nguoi dung va thong ke tu DB', async () => {
    await act(async () => {
      render(<UserManagementPage />)
    })

    expect(screen.getByText('Danh sách tài khoản hệ thống')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Tạo tài khoản thủ thư/i })).toBeInTheDocument()
    expect(screen.getByText('Võ Hoàng Phúc')).toBeInTheDocument()
    expect(screen.getByText('sv2026')).toBeInTheDocument()
    expect(screen.getByText('Thủ Thư Trưởng')).toBeInTheDocument()
  })

  it('khoa tai khoan sinh vien khi nhan nut Khoa', async () => {
    await act(async () => {
      render(<UserManagementPage />)
    })

    const lockButtons = screen.getAllByRole('button', { name: /Khóa/i })
    await act(async () => {
      fireEvent.click(lockButtons[1])
    })

    expect(adminApi.updateUserStatus).toHaveBeenCalledWith(2, 'LOCKED')
  })

  it('mo modal xem chi tiet tai khoan nguoi dung', async () => {
    await act(async () => {
      render(<UserManagementPage />)
    })

    const viewButtons = screen.getAllByTitle('Xem chi tiết tài khoản')
    await act(async () => {
      fireEvent.click(viewButtons[1])
    })

    expect(screen.getByText('Chi tiết tài khoản người dùng')).toBeInTheDocument()
    expect(screen.getByText('Tên đăng nhập (MSSV):')).toBeInTheDocument()
    expect(screen.getAllByText('sv2026.uth.edu.vn').length).toBeGreaterThan(1)
  })

  it('mo modal va tao tai khoan thu thu moi thanh cong', async () => {
    await act(async () => {
      render(<UserManagementPage />)
    })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Tạo tài khoản thủ thư/i }))
    })

    fireEvent.change(screen.getByLabelText(/Tên đăng nhập/i), { target: { value: 'thuthu_cs2' } })
    fireEvent.change(screen.getByLabelText(/Mật khẩu/i), { target: { value: '123456' } })
    fireEvent.change(screen.getByLabelText(/Họ và tên/i), { target: { value: 'Nguyễn Thị Thủ Thư' } })
    fireEvent.change(screen.getByLabelText(/Cơ sở phụ trách/i), { target: { value: 'CS2' } })
    fireEvent.change(screen.getByLabelText(/Email liên hệ/i), {
      target: { value: `thuthu.cs2${String.fromCharCode(64)}uth.edu.vn` }
    })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Tạo tài khoản$/i }))
    })

    expect(adminApi.createLibrarian).toHaveBeenCalledWith({
      username: 'thuthu_cs2',
      password: '123456',
      fullName: 'Nguyễn Thị Thủ Thư',
      campus: 'CS2',
      email: `thuthu.cs2${String.fromCharCode(64)}uth.edu.vn`,
      role: 'LIBRARIAN'
    })
  })

  it('xoa tai khoan khi xac nhan hop thoai', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)

    await act(async () => {
      render(<UserManagementPage />)
    })

    const deleteButtons = screen.getAllByRole('button', { name: /Xóa/i })
    await act(async () => {
      fireEvent.click(deleteButtons[1])
    })

    expect(confirmSpy).toHaveBeenCalled()
    expect(adminApi.deleteUser).toHaveBeenCalledWith(2)
    confirmSpy.mockRestore()
  })
})
