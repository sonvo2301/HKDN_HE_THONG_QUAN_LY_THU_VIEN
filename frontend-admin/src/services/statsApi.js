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

function pad2(n) {
  return String(n).padStart(2, '0')
}

function parseLocalDate(value) {
  if (!value) return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }
  const str = String(value).trim()
  const dateOnlyMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (dateOnlyMatch) {
    return new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
  }
  const parsed = new Date(str)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function toLocalDayKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function toLocalMonthKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`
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

      const totalPhysical = res.totalPhysicalBooks ?? res.totalCopies ?? res.totalBookTitles ?? 0
      const totalTitles = res.totalBookTitles ?? 0
      const pendingCount = (res.newOrdersCount ?? 0) + (res.processingOrdersCount ?? 0)
      const activeBorrowedBooks = res.borrowingItemsCount ?? 0
      const overdueBooks = res.overdueItemsCount ?? 0
      const scopeLabel = res.scopeCampus ? `Cơ sở ${res.scopeCampus}` : 'Toàn hệ thống'

      return {
        totalBooks: {
          value: Number(totalPhysical).toLocaleString('vi-VN'),
          change: `${Number(totalTitles).toLocaleString('vi-VN')} đầu sách`,
          changeLabel: '· Nhấn để mở kho sách'
        },
        pendingOrders: {
          value: `${pendingCount} đơn`,
          change: scopeLabel,
          changeLabel: '· Nhấn để soạn sách'
        },
        activeBorrows: {
          value: `${Number(activeBorrowedBooks).toLocaleString('vi-VN')} cuốn`,
          change: scopeLabel,
          changeLabel: '· tổng sách đang mượn'
        },
        overdueOrders: {
          value: `${Number(overdueBooks).toLocaleString('vi-VN')} cuốn`,
          change: scopeLabel,
          changeLabel: '· sách đang quá hạn'
        }
      }
    } catch (error) {
      console.error('Lỗi tải chỉ số tổng quan Dashboard:', error.message)
      return {
        totalBooks: { value: '0', change: '0 đầu sách', changeLabel: 'không có dữ liệu' },
        pendingOrders: { value: '0 đơn', change: 'Chưa có dữ liệu', changeLabel: '' },
        activeBorrows: { value: '0 cuốn', change: 'Chưa có dữ liệu', changeLabel: '' },
        overdueOrders: { value: '0 cuốn', change: 'Chưa có dữ liệu', changeLabel: '' }
      }
    }
  },

  /*
    Lay danh sach don muon tu DB phuc vu ve bieu do luu luong muon tra.
  */
  async getActivityOrders() {
    try {
      let res = await axiosClient.get('/borrows', { params: { size: 500 } })
      if (res && res.data) res = res.data
      return Array.isArray(res) ? res : res?.content || []
    } catch (error) {
      console.error('Lỗi tải dữ liệu lưu lượng mượn/trả:', error.message)
      return []
    }
  },

  /*
    Tong hop du lieu bieu do theo moc thoi gian thuc ('week' | 'month' | 'year').
  */
  buildActivityChartData(orders = [], period = 'week', referenceDate = new Date()) {
    const today = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate()
    )

    const keys = []
    const labels = []
    let rangeLabel = ''

    if (period === 'year') {
      const year = today.getFullYear()
      for (let m = 1; m <= 12; m += 1) {
        keys.push(`${year}-${pad2(m)}`)
        labels.push(`${pad2(m)}/${year}`)
      }
      rangeLabel = `Thống kê theo 12 tháng năm ${year}`
    } else if (period === 'month') {
      const year = today.getFullYear()
      const month = today.getMonth() + 1
      const daysInMonth = new Date(year, month, 0).getDate()
      for (let day = 1; day <= daysInMonth; day += 1) {
        keys.push(`${year}-${pad2(month)}-${pad2(day)}`)
        labels.push(`${pad2(day)}/${pad2(month)}`)
      }
      rangeLabel = `Thống kê từng ngày trong tháng ${pad2(month)}/${year}`
    } else {
      for (let offset = 6; offset >= 0; offset -= 1) {
        const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset)
        keys.push(toLocalDayKey(d))
        labels.push(`${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`)
      }
      const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6)
      const fmtFull = (d) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`
      rangeLabel = `7 ngày gần nhất (${fmtFull(start)} – ${fmtFull(today)})`
    }

    const keyIndex = new Map(keys.map((k, idx) => [k, idx]))
    const borrowed = new Array(keys.length).fill(0)
    const returned = new Array(keys.length).fill(0)
    const toKey = period === 'year' ? toLocalMonthKey : toLocalDayKey

    orders.forEach((order) => {
      if (order.status !== 'CANCELLED') {
        const borrowTimestamp = order.actualPickupDate || order.createdAt
        const borrowDate = parseLocalDate(borrowTimestamp)
        if (borrowDate) {
          const idx = keyIndex.get(toKey(borrowDate))
          if (idx !== undefined) {
            const count =
              Array.isArray(order.borrowDetails) && order.borrowDetails.length > 0
                ? order.borrowDetails.length
                : 1
            borrowed[idx] += count
          }
        }
      }

      if (Array.isArray(order.borrowDetails)) {
        order.borrowDetails.forEach((detail) => {
          const returnDate = parseLocalDate(detail.actualReturnDate)
          if (returnDate) {
            const idx = keyIndex.get(toKey(returnDate))
            if (idx !== undefined) {
              returned[idx] += 1
            }
          }
        })
      }
    })

    return { labels, borrowed, returned, rangeLabel }
  },

  /*
    Tinh toan luu luong muon va tra sach theo ky ('week' | 'month' | 'year').
  */
  async getWeeklyActivity(period = 'week') {
    const orders = await this.getActivityOrders()
    return this.buildActivityChartData(orders, period)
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
    Lay danh sach don muon moi dang cho thu thu soan sach tu Database (/api/borrows).
  */
  async getRecentOrders() {
    try {
      let res = await axiosClient.get('/borrows', { params: { page: 0, size: 50 } })
      if (res && res.data) res = res.data
      const list = Array.isArray(res) ? res : res.content || []

      const pendingList = list.filter((order) =>
        ['NEW', 'PENDING', 'PROCESSING'].includes(order.status)
      )

      return pendingList.slice(0, 5).map((order) => {
        const details = Array.isArray(order.borrowDetails) ? order.borrowDetails : []
        const firstBook =
          details[0]?.book?.title ||
          order.items?.[0]?.title ||
          order.books?.[0]?.title ||
          'Tài liệu mượn'
        const extraCount = details.length > 1 ? details.length - 1 : 0
        const bookSummary = extraCount > 0 ? `${firstBook} (+${extraCount} sách khác)` : firstBook

        const studentName = order.user?.fullName || order.studentName || 'Sinh viên'
        const studentId = order.user?.username || order.studentId || ''
        const slotSource = String(order.pickupSlot || order.note || '').toLowerCase()
        let pickupShift = ''
        if (slotSource.includes('08:00') || slotSource.includes('morning') || slotSource.includes('sáng')) {
          pickupShift = 'Ca sáng (08:00 – 11:30)'
        } else if (slotSource.includes('13:30') || slotSource.includes('afternoon') || slotSource.includes('chiều')) {
          pickupShift = 'Ca chiều (13:30 – 17:00)'
        } else if (slotSource.includes('17:30') || slotSource.includes('evening') || slotSource.includes('tối')) {
          pickupShift = 'Ca tối (17:30 – 20:00)'
        } else if (order.pickupSlot) {
          pickupShift = order.pickupSlot
        }
        const pickupDate = order.pickupDate || ''

        return {
          id: order.orderCode || `ORD-${order.id}`,
          student: studentId ? `${studentName} (${studentId})` : studentName,
          bookTitle: bookSummary,
          pickupDate,
          pickupShift,
          pickupTime: [pickupDate, pickupShift].filter(Boolean).join(' · ') || 'Trong ngày',
          status: orderStatusLabelMap[order.status] || order.statusLabel || order.status,
          statusClass: 'status--gom'
        }
      })
    } catch (error) {
      console.error('Lỗi tải danh sách đơn cần soạn từ DB:', error.message)
      return []
    }
  }
}

export default statsApi
