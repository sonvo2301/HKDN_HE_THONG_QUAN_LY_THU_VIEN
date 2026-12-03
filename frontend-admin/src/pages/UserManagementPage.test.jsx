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
      updateUserStatus: vi.fn(() => Promise.resolve({ success: true }))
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

    expect(screen.getByText('Quản lý tài khoản người dùng')).toBeInTheDocument()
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
})
