import axiosClient from './axiosClient'

const orderStatusLabelMap = {
  NEW: 'Chờ soạn sách',
  PENDING: 'Chờ soạn sách',
  PROCESSING: 'Đang gom sách',
  READY_FOR_PICKUP: 'Sẵn sàng lấy sách',
  BORROWED: 'Đang mượn',
  RETURNED: 'Đã trả sách',
  OVERDUE: 'Quá hạn',
  CANCELLED: 'Đã hủy'
}

/*
  Dich vu ket noi API thong ke Dashboard.
  Lay truc tiep du lieu that tu Database may chu Backend (khong dung du lieu gia).
*/
const statsApi = {
  /*
    Lay cac chi so thong ke KPI tong quan cho Dashboard tu Database.
  */
  async getMetrics() {
    try {
      let res = await axiosClient.get('/admin/overview')
      if (res && res.data) {
        res = res.data
      }

      const totalPhysical = Number(res.totalPhysicalBooks ?? res.totalCopies ?? res.totalBookTitles ?? 0)
      const pendingCount = Number((res.newOrdersCount ?? 0) + (res.processingOrdersCount ?? 0) + (res.readyForPickupCount ?? 0))
      const activeBorrows = Number(res.activeBorrowedOrdersCount ?? res.borrowingItemsCount ?? 0)
      const overdueCount = Number(res.overdueItemsCount ?? 0)
      const totalTitles = Number(res.totalBookTitles ?? 0)
      const availableBooks = Number(res.availableBooks ?? res.availableCopies ?? 0)

      return {
        totalBooks: {
          value: totalPhysical.toLocaleString('vi-VN'),
          change: `${totalTitles} đầu sách`,
          changeLabel: `${availableBooks.toLocaleString('vi-VN')} cuốn sẵn sàng`
        },
        pendingOrders: {
          value: `${pendingCount} đơn`,
          change: `${res.newOrdersCount ?? 0} mới`,
          changeLabel: 'trong hệ thống'
        },
        activeBorrows: {
          value: activeBorrows.toLocaleString('vi-VN'),
          change: `${res.borrowingItemsCount ?? 0} cuốn`,
          changeLabel: 'đang lưu thông'
        },
        overdueOrders: {
          value: `${overdueCount} đơn`,
          change: `${res.unpaidFinesCount ?? 0} biên lai`,
          changeLabel: 'chưa thanh toán'
        }
      }
    } catch (error) {
      console.error('Lỗi tải chỉ số tổng quan Dashboard:', error.message)
      return {
        totalBooks: { value: '0', change: '0 đầu sách', changeLabel: 'không có dữ liệu' },
        pendingOrders: { value: '0 đơn', change: '0 mới', changeLabel: 'trong hệ thống' },
        activeBorrows: { value: '0', change: '0 cuốn', changeLabel: 'đang lưu thông' },
        overdueOrders: { value: '0 đơn', change: '0 biên lai', changeLabel: 'chưa thanh toán' }
      }
    }
  },

  /*
    Tinh toan luu luong muon va tra sach theo 7 ngay trong tuan tu don muon that trong DB.
  */
  async getWeeklyActivity() {
    const labels = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN']
    const borrowed = [0, 0, 0, 0, 0, 0, 0]
    const returned = [0, 0, 0, 0, 0, 0, 0]

    try {
      let res = await axiosClient.get('/borrows', { params: { size: 200 } })
      if (res && res.data) res = res.data
      const list = Array.isArray(res) ? res : res?.content || []

      list.forEach((order) => {
        const borrowTimestamp = order.actualPickupDate || order.createdAt
        if (borrowTimestamp) {
          const d = new Date(borrowTimestamp)
          if (!Number.isNaN(d.getTime())) {
            const idx = (d.getDay() + 6) % 7
            const count = Array.isArray(order.borrowDetails) && order.borrowDetails.length > 0
              ? order.borrowDetails.length
              : 1
            borrowed[idx] += count
          }
        }

        if (Array.isArray(order.borrowDetails)) {
          order.borrowDetails.forEach((detail) => {
            if (detail.actualReturnDate) {
              const rd = new Date(detail.actualReturnDate)
              if (!Number.isNaN(rd.getTime())) {
                const idx = (rd.getDay() + 6) % 7
                returned[idx] += 1
              }
            }
          })
        }
      })

      return { labels, borrowed, returned }
    } catch (error) {
      console.error('Lỗi tải biểu đồ lưu lượng tuần:', error.message)
      return { labels, borrowed, returned }
    }
  },

  /*
    Lay ty le phan bo the loai sach that tu Database cho bieu do tron.
  */
  async getCategoryShare() {
    try {
      let res = await axiosClient.get('/admin/overview')
      if (res && res.data) res = res.data

      if (res.categoryDistribution && Array.isArray(res.categoryDistribution)) {
        const labels = res.categoryDistribution.map((item) => item.category || 'Khác')
        const datasets = res.categoryDistribution.map((item) => item.totalCopies || item.titleCount || 0)
        return { labels, datasets }
      }
      return { labels: [], datasets: [] }
    } catch (error) {
      console.error('Lỗi tải phân bổ thể loại từ DB:', error.message)
      return { labels: [], datasets: [] }
    }
  },

  /*
    Lay danh sach cac don muon moi nhat tu Database (/api/borrows).
  */
  async getRecentOrders() {
    try {
      let res = await axiosClient.get('/borrows', { params: { size: 5 } })
      if (res && res.data) res = res.data
      const list = Array.isArray(res) ? res : res?.content || []

      return list.slice(0, 5).map((order) => {
        const firstBook = order.borrowDetails?.[0]?.book?.title || 'Tài liệu mượn'
        const studentName = order.user?.fullName || 'Sinh viên'
        const studentCode = order.user?.username || ''

        let statusClass = 'status--mới'
        if (order.status === 'READY_FOR_PICKUP') statusClass = 'status--sàng'
        else if (order.status === 'NEW' || order.status === 'PENDING' || order.status === 'PROCESSING') statusClass = 'status--gom'
        else if (order.status === 'BORROWED' || order.status === 'RETURNED') statusClass = 'status--giao'

        return {
          id: order.orderCode || `ORD-${order.id}`,
          student: studentCode ? `${studentName} (${studentCode})` : studentName,
          bookTitle: firstBook,
          pickupTime: order.pickupDate || 'Trong ngày',
          status: orderStatusLabelMap[order.status] || order.status,
          statusClass
        }
      })
    } catch (error) {
      console.error('Lỗi tải danh sách đơn gần đây từ DB:', error.message)
      return []
    }
  }
}

export default statsApi
