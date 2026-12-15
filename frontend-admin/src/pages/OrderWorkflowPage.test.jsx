import { render, screen, fireEvent, act } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import OrderWorkflowPage from './OrderWorkflowPage'
import orderApi from '../services/orderApi'

/* Gia lap orderApi cho moi truong test */
vi.mock('../services/orderApi', () => {
  return {
    default: {
      getAll: vi.fn(() =>
        Promise.resolve([
          {
            id: 1001,
            orderCode: 'ORD-2026-1001',
            studentId: '2251120145',
            studentName: 'Nguyễn Văn An',
            pickupDate: '2026-03-02',
            pickupSlot: '09:00 - 10:30',
            status: 'PENDING',
            statusLabel: 'Chờ soạn sách',
            items: [
              {
                borrowDetailId: 9001,
                bookId: 'B-0101',
                title: 'Kỹ thuật lập trình Java nâng cao',
                code: 'UTH-CNTT-0101',
                shelfLocation: 'Kệ A-02-03',
                quantity: 1
              }
            ]
          },
          {
            id: 1002,
            orderCode: 'ORD-2026-1002',
            studentId: '2251120032',
            studentName: 'Trần Thị Mai',
            pickupDate: '2026-03-02',
            pickupSlot: '13:30 - 15:00',
            status: 'READY_FOR_PICKUP',
            statusLabel: 'Sẵn sàng lấy sách',
            items: []
          }
        ])
      ),
      updateStatus: vi.fn(() => Promise.resolve({ success: true })),
      verifyPickupQr: vi.fn(() => Promise.resolve({ success: true, message: 'Xác thực thành công' }))
    }
  }
})

describe('OrderWorkflowPage', () => {
  it('hien thi dung cac cot Kanban va the don muon', async () => {
    await act(async () => {
      render(
        <MemoryRouter>
          <OrderWorkflowPage />
        </MemoryRouter>
      )
    })

    /* Kiem tra tieu de cac cot Kanban */
    expect(screen.getByRole('heading', { name: 'Chờ soạn sách' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Sẵn sàng lấy sách' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Đang mượn' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Quá hạn / Đã hủy' })).toBeInTheDocument()

    /* Kiem tra thong tin the don */
    expect(screen.getByText('ORD-2026-1001')).toBeInTheDocument()
    expect(screen.getByText('Nguyễn Văn An')).toBeInTheDocument()
    expect(screen.getByText('Kệ A-02-03')).toBeInTheDocument()
  })

  it('mo modal chi tiet don khi click nut Chi tiet', async () => {
    await act(async () => {
      render(
        <MemoryRouter>
          <OrderWorkflowPage />
        </MemoryRouter>
      )
    })

    const detailButtons = screen.getAllByRole('button', { name: /Chi tiết/i })
    await act(async () => {
      fireEvent.click(detailButtons[0])
    })

    expect(screen.getByText('CHI TIẾT ĐƠN MƯỢN SÁCH')).toBeInTheDocument()
    const studentIdMatches = screen.getAllByText(/2251120145/)
    expect(studentIdMatches.length).toBeGreaterThan(0)
  })

  it('kiem thu quy trinh doi trang thai don: Don moi -> San sang -> Ban giao', async () => {
    await act(async () => {
      render(
        <MemoryRouter>
          <OrderWorkflowPage />
        </MemoryRouter>
      )
    })

    /* Buoc 1: Chuyen don sang San sang lay sach */
    const readyBtn = screen.getByRole('button', { name: /Soạn xong/i })
    expect(readyBtn).toBeInTheDocument()

    await act(async () => {
      fireEvent.click(readyBtn)
    })

    /* Xac nhan da goi API updateStatus voi trang thai READY_FOR_PICKUP (San sang) */
    expect(orderApi.updateStatus).toHaveBeenCalledWith(1001, 'READY_FOR_PICKUP', '', null)
  })

  it('tu dong mo modal chi tiet don khi dieu huong tu Tram quet QR va cho phep xac nhan ban giao sach', async () => {
    await act(async () => {
      render(
        <MemoryRouter
          initialEntries={[
            {
              pathname: '/orders',
              state: { openOrderCode: 'ORD-2026-1001', openOrderId: 1001, fromScanStation: true }
            }
          ]}
        >
          <OrderWorkflowPage />
        </MemoryRouter>
      )
    })

    expect(await screen.findByText('CHI TIẾT ĐƠN MƯỢN SÁCH')).toBeInTheDocument()
    const handoverBtn = screen.getByRole('button', { name: /Xác nhận bàn giao sách/i })
    expect(handoverBtn).toBeInTheDocument()

    await act(async () => {
      fireEvent.click(handoverBtn)
    })

    expect(orderApi.updateStatus).toHaveBeenCalledWith(
      1001,
      'BORROWED',
      '',
      expect.arrayContaining([
        expect.objectContaining({
          borrowCondition: 'NORMAL'
        })
      ])
    )
  })

  it('mac dinh hien thi danh sach ngang va chuyen doi duoc sang bang Kanban', async () => {
    await act(async () => {
      render(
        <MemoryRouter>
          <OrderWorkflowPage />
        </MemoryRouter>
      )
    })

    /* Mac dinh dang o che do Danh sach ngang: co bang ngang (.order-list-table) */
    expect(document.querySelectorAll('.order-list-table').length).toBeGreaterThan(0)
    expect(document.querySelector('.kanban')).toBeNull()

    /* Chuyen sang che do Bang Kanban */
    const kanbanBtn = screen.getByRole('button', { name: /Bảng Kanban/i })
    await act(async () => {
      fireEvent.click(kanbanBtn)
    })

    expect(document.querySelector('.kanban')).not.toBeNull()
    expect(screen.getByText('ORD-2026-1001')).toBeInTheDocument()

    /* Chuyen lai ve Danh sach ngang */
    const listBtn = screen.getByRole('button', { name: /Danh sách ngang/i })
    await act(async () => {
      fireEvent.click(listBtn)
    })

    expect(document.querySelectorAll('.order-list-table').length).toBeGreaterThan(0)
    expect(document.querySelector('.kanban')).toBeNull()
  })
})
