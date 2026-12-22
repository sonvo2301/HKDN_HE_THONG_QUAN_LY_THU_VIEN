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
    id: d.book?.id,
    borrowDetailId: d.id,
    bookId: d.book?.id,
    bookCopyId: d.bookCopyId ?? null,
    copyCode: d.copyCode || '',
    copyNumber: d.copyNumber ?? null,
    copyCampus: d.copyCampus || '',
    title: d.book?.title || 'Tài liệu thư viện',
    author: d.book?.author || '',
    code: d.book?.documentCode || `BK-${d.book?.id || ''}`,
    shelfLocation: d.book?.shelfLocation || 'A1',
    quantity: 1,
    borrowCondition: d.borrowCondition || 'NORMAL',
    borrowConditions:
      Array.isArray(d.borrowConditionList) && d.borrowConditionList.length > 0
        ? d.borrowConditionList
        : typeof d.borrowConditions === 'string' && d.borrowConditions.trim()
          ? d.borrowConditions.split(',').map((s) => s.trim()).filter(Boolean)
          : [d.borrowCondition || 'NORMAL'],
    borrowConditionNote: d.borrowConditionNote || ''
  }))

  const firstDueDate = details.find((d) => d.dueDate)?.dueDate || ''
  const now = new Date()
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const hasOverdueDetail = details.some((d) => {
    if (d.status === 'OVERDUE') return true
    if (d.status === 'BORROWING' && d.dueDate && String(d.dueDate).slice(0, 10) < todayStr) {
      return true
    }
    return false
  })
  const isOverdue = (order.status === 'BORROWED' && hasOverdueDetail) || order.status === 'OVERDUE'
  const rawCampus = String(order.pickupCampus || '').trim().toUpperCase()
  const pickupCampus = ['CS1', 'CS2', 'CS3'].includes(rawCampus)
    ? rawCampus
    : /cs2|cơ sở 2/i.test(order.note || '')
      ? 'CS2'
      : /cs3|cơ sở 3/i.test(order.note || '')
        ? 'CS3'
        : 'CS1'
  const campusLabels = {
    CS1: 'CS1 · Bình Thạnh',
    CS2: 'CS2 · Thủ Đức',
    CS3: 'CS3 · Quận 12'
  }

  return {
    id: order.id,
    orderCode: order.orderCode,
    pickupCampus,
    campusLabel: campusLabels[pickupCampus] || 'CS1 · Bình Thạnh',
    studentId: order.user?.username || '',
    studentName: order.user?.fullName || 'Sinh viên',
    studentPhone: order.user?.phone || '',
    studentEmail: order.user?.email || '',
    pickupDate: order.pickupDate || '',
    pickupSlot: order.note || 'Trong ngày',
    dueDate: firstDueDate,
    status: normalizedStatus,
    rawStatus: order.status,
    hasOverdueDetail,
    isOverdue,
    statusLabel: statusLabels[order.status] || order.status,
    notes: order.note || '',
    items,
    books: items,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt || '',
    cancelledAt:
      order.cancelledAt ||
      (order.status === 'CANCELLED' ? order.updatedAt || order.createdAt || '' : '')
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
      let backendStatus
      if (params.status && params.status !== 'ALL' && params.status !== 'OVERDUE') {
        backendStatus = params.status === 'PENDING' ? 'NEW' : params.status
      }

      const queryParams = {
        keyword: params.search || undefined,
        status: backendStatus,
        size: 100
      }

      const res = await axiosClient.get('/borrows', { params: queryParams })
      const pageData = res?.data || res
      const rawList = Array.isArray(pageData?.content)
        ? pageData.content
        : Array.isArray(pageData)
          ? pageData
          : []

      let mapped = rawList.map(mapBorrowOrderToCard)

      if (params.status === 'OVERDUE') {
        mapped = mapped.filter(
          (item) => item.rawStatus === 'OVERDUE' || item.status === 'OVERDUE' || item.hasOverdueDetail
        )
      }

      if (params.pickupDate) {
        mapped = mapped.filter((item) => item.pickupDate === params.pickupDate)
      }

      return mapped
    } catch (error) {
      console.error('Lỗi tải danh sách đơn mượn từ DB:', error.message)
      throw new Error(error?.response?.data?.message || error.message || 'Không thể tải danh sách đơn mượn')
    }
  },

  /*
    Lay thong tin chi tiet mot don muon theo id hoac ma don.
    Ho tro kiem tra sai co so tu Backend (/borrows/lookup/{codeOrId}).
  */
  async getById(id) {
    const rawKey = String(id || '').trim()
    const upperKey = rawKey.toUpperCase()
    try {
      const res = await axiosClient.get(`/borrows/lookup/${encodeURIComponent(rawKey)}`)
      const data = res?.data || res
      if (data?.campusMismatch) {
        return {
          campusMismatch: true,
          orderCode: data.orderCode || upperKey,
          orderCampus: data.orderCampus,
          orderCampusLabel: data.orderCampusLabel,
          librarianCampus: data.librarianCampus,
          librarianCampusLabel: data.librarianCampusLabel,
          message: data.message
        }
      }
      if (data?.order) {
        return mapBorrowOrderToCard(data.order)
      }
    } catch (lookupErr) {
      const status = lookupErr?.response?.status
      if (status && status !== 404) {
        throw new Error(lookupErr?.response?.data?.message || lookupErr.message || 'Không thể tra cứu đơn mượn')
      }
    }

    const list = await this.getAll({ search: rawKey })
    const found = list.find(
      (item) =>
        String(item.id) === rawKey ||
        item.orderCode?.toUpperCase() === upperKey
    )
    if (!found) {
      throw new Error('Không tìm thấy đơn mượn')
    }
    return found
  },

  /*
    Cap nhat trang thai xu ly cua don muon truc tiep trong DB (kem tinh trang sach neu co).
  */
  async updateStatus(id, status, notes = '', conditionItems = null) {
    try {
      const backendStatus = status === 'PENDING' ? 'NEW' : status
      const body = Array.isArray(conditionItems) && conditionItems.length > 0
        ? { items: conditionItems }
        : null
      const res = await axiosClient.put(`/borrows/${id}/status`, body, {
        params: { status: backendStatus }
      })
      return res?.data || res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể cập nhật trạng thái đơn')
    }
  },

  /*
    Luu tinh trang ban dau cua tung cuon sach trong don muon.
  */
  async saveBorrowConditions(id, items = []) {
    try {
      const res = await axiosClient.put(`/borrows/${id}/conditions`, { items })
      return res?.data || res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể lưu tình trạng sách lúc mượn')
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
      throw new Error(error?.response?.data?.message || error.message || 'Không thể xác thực mã QR bàn giao')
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
