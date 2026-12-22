import axiosClient from './axiosClient'

const LATE_FEE_PER_DAY = 5000
const RETURN_TICKET_EXPIRE_HOURS = 48

const statusLabels = {
  PENDING_RETURN: 'Chờ nhận trả',
  COMPLETED: 'Đã hoàn tất trả',
  CANCELLED: 'Đã hủy phiếu'
}

const campusLabels = {
  CS1: 'CS1 · Bình Thạnh',
  CS2: 'CS2 · Thủ Đức',
  CS3: 'CS3 · Quận 12'
}

function parseDateOnlyUtc(dateStr) {
  if (!dateStr) return null
  const clean = String(dateStr).slice(0, 10)
  const parts = clean.split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null
  return Date.UTC(parts[0], parts[1] - 1, parts[2])
}

function computeOverdueDays(dueDate, ticketStatus, actualReturnDate, scheduledReturnDate) {
  if (!dueDate || ticketStatus === 'CANCELLED') return 0
  const dueUtc = parseDateOnlyUtc(dueDate)
  if (dueUtc === null) return 0

  let compareUtc = null
  if (ticketStatus === 'COMPLETED') {
    if (!actualReturnDate) return 0
    compareUtc = parseDateOnlyUtc(actualReturnDate)
  } else {
    const now = new Date()
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
    const scheduledUtc = parseDateOnlyUtc(scheduledReturnDate)
    compareUtc = scheduledUtc !== null && scheduledUtc > todayUtc ? scheduledUtc : todayUtc
  }

  if (compareUtc === null || compareUtc <= dueUtc) return 0
  return Math.floor((compareUtc - dueUtc) / 86400000)
}

/*
  Chuan hoa doi tuong ReturnTicket tu Backend API sang dinh dang card/table cua Frontend.
*/
function mapReturnTicketToCard(ticket) {
  const rawCampus = String(ticket?.returnCampus || '').trim().toUpperCase()
  const returnCampus = ['CS1', 'CS2', 'CS3'].includes(rawCampus) ? rawCampus : 'CS1'
  const status = ticket?.status || 'PENDING_RETURN'
  const details = Array.isArray(ticket?.returnDetails) ? ticket.returnDetails : []

  const items = details.map((rd) => {
    const bd = rd.borrowDetail || {}
    const book = bd.book || {}
    const dueDate = bd.dueDate || ''
    const overdueDays =
      rd.overdueDays != null
        ? Number(rd.overdueDays)
        : computeOverdueDays(dueDate, status, ticket?.actualReturnDate, ticket?.scheduledReturnDate)
    const estimatedLateFee =
      rd.lateFee != null ? Number(rd.lateFee) : overdueDays * LATE_FEE_PER_DAY
    const isCancelled = status === 'CANCELLED'
    const damageFee = isCancelled ? 0 : Number(rd.damageFee || 0)
    const borrowConditions =
      Array.isArray(bd.borrowConditionList) && bd.borrowConditionList.length > 0
        ? bd.borrowConditionList
        : typeof bd.borrowConditions === 'string' && bd.borrowConditions.trim()
          ? bd.borrowConditions.split(',').map((s) => s.trim()).filter(Boolean)
          : [bd.borrowCondition || 'NORMAL']
    const rawCondList = Array.isArray(rd.bookConditionList) && rd.bookConditionList.length > 0
      ? rd.bookConditionList
      : typeof rd.bookConditions === 'string' && rd.bookConditions.trim()
        ? rd.bookConditions.split(',').map((s) => s.trim()).filter(Boolean)
        : (status === 'PENDING_RETURN' ? borrowConditions : [rd.bookCondition || 'NORMAL'])
    const bookConditions = isCancelled ? [] : rawCondList

    return {
      id: rd.id,
      borrowDetailId: bd.id,
      bookId: book.id,
      bookCopyId: bd.bookCopyId ?? null,
      copyCode: bd.copyCode || '',
      copyNumber: bd.copyNumber ?? null,
      copyCampus: bd.copyCampus || '',
      title: book.title || 'Tài liệu thư viện',
      author: book.author || '',
      code: book.documentCode || `BK-${book.id || ''}`,
      shelfLocation: book.shelfLocation || 'A1',
      dueDate,
      borrowCondition: bd.borrowCondition || 'NORMAL',
      borrowConditions,
      borrowConditionNote: bd.borrowConditionNote || '',
      bookCondition: isCancelled ? null : (rd.bookCondition || 'NORMAL'),
      bookConditions,
      damageFee,
      note: rd.note || '',
      overdueDays,
      estimatedLateFee
    }
  })

  const totalOverdueDays = items.reduce((sum, item) => sum + item.overdueDays, 0)
  const fallbackLateFee = items.reduce((sum, item) => sum + item.estimatedLateFee, 0)
  const estimatedLateFee =
    ticket?.ticketLateFee != null ? Number(ticket.ticketLateFee) : fallbackLateFee
  const totalDamageFee = items.reduce((sum, item) => sum + item.damageFee, 0)
  const accountFineAmount = Number(ticket?.accountFineAmount || 0)
  const accountFineItems = Array.isArray(ticket?.accountFineItems) ? ticket.accountFineItems : []
  const totalPayableAmount =
    ticket?.totalPayableAmount != null
      ? Number(ticket.totalPayableAmount)
      : estimatedLateFee + totalDamageFee + accountFineAmount

  const createdMs = ticket?.createdAt ? new Date(ticket.createdAt).getTime() : NaN
  const elapsedHours = !Number.isNaN(createdMs)
    ? Math.max(0, (Date.now() - createdMs) / 3600000)
    : 0
  const isTicketExpired48h =
    status === 'PENDING_RETURN' && elapsedHours > RETURN_TICKET_EXPIRE_HOURS
  const isAutoCancelledExpired =
    status === 'CANCELLED' &&
    String(ticket?.librarianNote || '')
      .toLowerCase()
      .includes('tự động hủy')
  const isExpiredReturn = isAutoCancelledExpired || isTicketExpired48h

  return {
    id: ticket.id,
    ticketCode: ticket.ticketCode,
    returnCampus,
    campusLabel: campusLabels[returnCampus] || 'CS1 · Bình Thạnh',
    studentId: ticket.user?.username || '',
    studentName: ticket.user?.fullName || 'Sinh viên',
    studentPhone: ticket.user?.phone || '',
    studentEmail: ticket.user?.email || '',
    scheduledReturnDate: ticket.scheduledReturnDate || '',
    actualReturnDate: ticket.actualReturnDate || '',
    status,
    statusLabel: statusLabels[status] || status,
    librarianNote: ticket.librarianNote || '',
    createdAt: ticket.createdAt || '',
    items,
    books: items,
    totalOverdueDays,
    estimatedLateFee,
    totalDamageFee,
    accountFineAmount,
    accountFineItems,
    totalPayableAmount,
    hasOverdue: totalOverdueDays > 0,
    isTicketExpired48h,
    isAutoCancelledExpired,
    isExpiredReturn,
    hoursSinceCreated: Math.floor(elapsedHours)
  }
}

/*
  Dich vu goi API quan ly luong phieu hen tra sach danh cho thu thu (/api/returns).
*/
const returnApi = {
  async getAll(params = {}) {
    try {
      const backendStatus =
        params.status && params.status !== 'ALL' && params.status !== 'OVERDUE'
          ? params.status
          : undefined

      const queryParams = {
        keyword: params.search?.trim() || undefined,
        status: backendStatus,
        size: 100
      }

      const res = await axiosClient.get('/returns', { params: queryParams })
      const pageData = res?.data || res
      const rawList = Array.isArray(pageData?.content)
        ? pageData.content
        : Array.isArray(pageData)
          ? pageData
          : []

      let mapped = rawList.map(mapReturnTicketToCard)

      if (params.status === 'OVERDUE') {
        mapped = mapped.filter((item) => item.hasOverdue)
      }

      if (params.scheduledReturnDate) {
        mapped = mapped.filter((item) => item.scheduledReturnDate === params.scheduledReturnDate)
      }

      if (params.campus && params.campus !== 'ALL') {
        mapped = mapped.filter((item) => item.returnCampus === params.campus)
      }

      return mapped
    } catch (error) {
      console.error('Lỗi tải danh sách đơn trả từ DB:', error.message)
      throw new Error(error?.response?.data?.message || error.message || 'Không thể tải danh sách đơn trả')
    }
  },

  async getByCode(ticketCode) {
    try {
      const cleanCode = String(ticketCode || '').trim()
      if (!cleanCode) {
        throw new Error('Vui lòng nhập mã phiếu trả')
      }
      const res = await axiosClient.get(`/returns/code/${encodeURIComponent(cleanCode)}`)
      const data = res?.data || res
      if (data?.campusMismatch) {
        return {
          campusMismatch: true,
          ticketCode: data.ticketCode || cleanCode.toUpperCase(),
          returnCampus: data.returnCampus,
          returnCampusLabel: data.returnCampusLabel,
          librarianCampus: data.librarianCampus,
          librarianCampusLabel: data.librarianCampusLabel,
          message: data.message
        }
      }
      return mapReturnTicketToCard(data)
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không tìm thấy phiếu hẹn trả')
    }
  },

  async complete(ticketId, payload = {}) {
    try {
      const res = await axiosClient.post(`/returns/${ticketId}/complete`, payload)
      return res?.data || res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể hoàn tất nhận trả sách')
    }
  },

  async renewAtDesk(ticketId, payload = {}) {
    try {
      const res = await axiosClient.post(`/returns/${ticketId}/renew-at-desk`, payload)
      return res?.data || res
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể gia hạn trực tiếp tại quầy')
    }
  },

  async cancel(ticketId) {
    try {
      const res = await axiosClient.post(`/returns/${ticketId}/cancel`)
      const data = res?.data || res
      return mapReturnTicketToCard(data)
    } catch (error) {
      throw new Error(error?.response?.data?.message || error.message || 'Không thể hủy phiếu hẹn trả')
    }
  }
}

export default returnApi
