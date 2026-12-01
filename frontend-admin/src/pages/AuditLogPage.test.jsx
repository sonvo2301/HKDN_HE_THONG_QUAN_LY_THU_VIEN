import { render, screen, fireEvent, act } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import AuditLogPage from './AuditLogPage'
import axiosClient from '../services/axiosClient'

describe('AuditLogPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(axiosClient, 'get').mockImplementation((url) => {
      if (url === '/borrows') {
        return Promise.resolve({
          data: {
            content: [
              {
                id: 1,
                orderCode: 'ORD-2026-1001',
                status: 'BORROWED',
                actualPickupDate: '2026-03-05T10:15:32',
                createdAt: '2026-03-05T09:00:00',
                user: { fullName: 'Nguyễn Văn An', username: '2251120145' },
                borrowDetails: [{ id: 1 }]
              }
            ]
          }
        })
      }
      return Promise.resolve({ data: { content: [] } })
    })
  })

  it('hien thi dung danh sach nhat ky kiem toan thao tac nhan vien', async () => {
    await act(async () => {
      render(<AuditLogPage />)
    })

    expect(screen.getByText('Nhật ký hoạt động & Kiểm toán thao tác (Audit Log)')).toBeInTheDocument()
    expect(screen.getByText('Tổng số thao tác ghi nhận')).toBeInTheDocument()
    expect(await screen.findByText(/Đơn #ORD-2026-1001/i)).toBeInTheDocument()
    expect(screen.getByText('Bàn giao sách tại quầy')).toBeInTheDocument()
  })

  it('chuyen doi duoc che do xem sang Dong thoi gian (Timeline View)', async () => {
    await act(async () => {
      render(<AuditLogPage />)
    })

    await screen.findByText(/Đơn #ORD-2026-1001/i)
    const timelineBtn = screen.getByRole('button', { name: /Dòng thời gian/i })
    await act(async () => {
      fireEvent.click(timelineBtn)
    })

    expect(timelineBtn).toHaveClass('button--primary')
  })
})
