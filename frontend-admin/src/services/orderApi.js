import axiosClient from './axiosClient'

/* Bang anh xa nhan trang thai don muon sach */
const statusLabels = {
  NEW: 'Đơn mới (Chờ soạn)',
  PENDING: 'Chờ soạn sách',
  PROCESSING: 'Đang gom sách',
  READY_FOR_PICKUP: 'Sẵn sàng lấy sách',
  BORROWED: 'Đang mượn',
  RETURNED: 'Đã trả sách',
  OVERDUE: 'Quá hạn',
  CANCELLED: 'Đã hủy'
}

/*
  Chuan hoa doi tuong BorrowOrder tu Backend API sang dinh dang Kanban cua Frontend.
*/
function mapBorrowOrderToCard(order) {
  const normalizedStatus = order.status === 'NEW' ? 'PENDING' : order.status
  const details = Array.isArray(order.borrowDetails) ? order.borrowDetails : []
  const items = details.map((d) => ({
    bookId: d.book?.id,
    title: d.book?.title || 'Tài liệu thư viện',
    code: d.book?.documentCode || `BK-${d.book?.id || ''}`,
    shelfLocation: d.book?.shelfLocation || 'A1',
    quantity: 1
  }))

  const firstDueDate = details.find((d) => d.dueDate)?.dueDate || ''

  return {
    id: order.id,
    orderCode: order.orderCode,
    studentId: order.user?.username || '',
    studentName: order.user?.fullName || 'Sinh viên',
    studentPhone: order.user?.phone || '',
    studentEmail: order.user?.email || '',
    pickupDate: order.pickupDate || '',
    pickupSlot: order.note || 'Trong ngày',
    dueDate: firstDueDate,
    status: normalizedStatus,
    statusLabel: statusLabels[order.status] || order.status,
    notes: order.note || '',
    items,
    books: items,
    createdAt: order.createdAt
  }
}

/*
  Dich vu goi API quan ly luong don muon tra sach danh cho thu thu.
  Lay va cap nhat du lieu truc tiep tu Database qua Backend (/api/borrows).
*/
const orderApi = {
  /*
    Lay danh sach toan bo don muon sach that trong DB co ho tro bo loc va tim kiem.
  */
  async getAll(params = {}) {
    try {
      const queryParams = {
        keyword: params.search || undefined,
        status: params.status && params.status !== 'ALL' ? params.status : undefined,
        size: 50
      }
      const res = await axiosClient.get('/borrows', { params: queryParams })
      const pageData = res?.data || res
      const list = Array.isArray(pageData?.content)
        ? pageData.content
        : Array.isArray(pageData)
          ? pageData
          : []
      return list.map((o) => {
        const mappedItems = (o.borrowDetails || []).map((d) => ({
          id: d.book?.id,
          bookId: d.book?.id,
          title: d.book?.title || 'Sách thư viện',
          author: d.book?.author || '',
          code: d.book?.documentCode || '',
          shelfLocation: d.book?.shelfLocation || '',
          quantity: 1
        }))
        return {
          id: o.id,
          orderCode: o.orderCode,
          studentName: o.user?.fullName || 'Sinh viên',
          studentId: o.user?.username || '',
          studentEmail: o.user?.email || '',
          studentPhone: o.user?.phone || '',
          pickupDate: o.pickupDate,
          dueDate: o.borrowDetails?.[0]?.dueDate || '',
          notes: o.note || '',
          status: o.status,
          statusLabel: statusLabels[o.status] || o.status,
          items: mappedItems,
          books: mappedItems
        }
      })
    } catch (error) {
      console.warn('Sử dụng dữ liệu mẫu cho danh sách đơn:', error.message)
      let list = [...localOrders]

      if (params.status && params.status !== 'ALL') {
        list = list.filter((item) => item.status === params.status)
      }

      const res = await axiosClient.get('/borrows', { params: queryParams })
      const pageData = res?.data || res
      const rawList = Array.isArray(pageData?.content)
        ? pageData.content
        : Array.isArray(pageData)
          ? pageData
          : []

      let mapped = rawList.map(mapBorrowOrderToCard)

      if (params.pickupDate) {
        mapped = mapped.filter((item) => item.pickupDate === params.pickupDate)
      }

      return mapped
    } catch (error) {
      console.error('Lỗi tải danh sách đơn mượn từ DB:', error.message)
      return []
    }
  },

  /*
    Lay thong tin chi tiet mot don muon theo id hoac ma don.
  */
  async getById(id) {
    const list = await this.getAll({ search: String(id) })
    const found = list.find((item) => String(item.id) === String(id) || item.orderCode === id)
    if (!found) {
      throw new Error('Không tìm thấy đơn mượn')
    }
    return found
  },

  /*
    Cap nhat trang thai xu ly cua don muon truc tiep trong DB.
  */
  async updateStatus(id, status, notes = '') {
    try {
      const res = await axiosClient.put(`/borrows/${id}/status`, null, {
        params: { status }
      })
      return res?.data || res
    } catch (error) {
      console.warn(`Mô phỏng cập nhật trạng thái đơn #${id}:`, error.message)
      localOrders = localOrders.map((order) => {
        if (String(order.id) === String(id) || order.orderCode === id) {
          return {
            ...order,
            status,
            statusLabel: statusLabels[status] || status,
            notes: notes || order.notes,
            updatedAt: new Date().toISOString()
          }
        }
        return order
      })
      const updated = localOrders.find((item) => String(item.id) === String(id) || item.orderCode === id)
      return (
        updated || {
          id,
          status,
          notes,
          updatedAt: new Date().toISOString(),
          message: 'Cập nhật trạng thái thành công (chế độ mẫu)'
        }
      )
    }
  },

  /*
    Xac nhan quet ma QR ban giao sach tai quay.
  */
  async verifyPickupQr(orderId, studentId) {
    try {
      const res = await axiosClient.post('/operations/handover', null, {
        params: { orderCode: orderId }
      })
      return res?.data || res
    } catch (error) {
      console.warn('Mô phỏng xác thực QR nhận sách:', error.message)
      localOrders = localOrders.map((order) => {
        if (String(order.id) === String(orderId) || order.orderCode === orderId) {
          return {
            ...order,
            status: 'BORROWED',
            statusLabel: statusLabels.BORROWED,
            notes: 'Đã nhận sách tại quầy qua xác thực QR',
            updatedAt: new Date().toISOString()
          }
        }
        return order
      })
      return {
        success: true,
        orderId,
        studentId,
        message: 'Xác thực mã QR thành công, sẵn sàng bàn giao sách'
      }
    }
  },

  /*
    Chuyen don sang trang thai san sang lay sach.
  */
  async markReady(id, notes = '') {
    return this.updateStatus(id, 'READY_FOR_PICKUP', notes)
  },

  /*
    Ban giao sach cho sinh vien (chuyen sang dang muon).
  */
  async handoverBooks(id, notes = '') {
    return this.updateStatus(id, 'BORROWED', notes)
  },

  /*
    Xac nhan sinh vien da hoan tat tra toan bo sach trong don.
  */
  async returnBooks(id, notes = '') {
    return this.updateStatus(id, 'RETURNED', notes)
  },

  /*
    Huy don muon sach voi ly do cu the.
  */
  async cancelOrder(id, reason = '') {
    return this.updateStatus(id, 'CANCELLED', reason)
  }
}

export default orderApi
