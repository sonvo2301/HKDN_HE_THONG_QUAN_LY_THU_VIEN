import { useEffect, useState, useMemo } from 'react'
import {
  Activity,
  AlertCircle,
  Archive,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  FileText,
  Filter,
  Layers,
  List,
  MapPin,
  Package,
  Receipt,
  Search,
  Shield,
  User,
  X
} from 'lucide-react'
import axiosClient from '../services/axiosClient'

/*
  Chuyen doi ban ghi nghiep vu that tu Database (don muon, tra sach, thu phat)
  thanh danh sach dong su kien kiem toan (Audit Log).
*/
function buildRealAuditLogs(orders = [], fines = []) {
  const entries = []

  orders.forEach((order) => {
    const studentName = order.user?.fullName || 'Sinh viên'
    const studentId = order.user?.username || 'N/A'
    const bookCount = Array.isArray(order.borrowDetails) ? order.borrowDetails.length : 0
    const createdStr = String(order.createdAt || order.pickupDate || '')
    const datePart = createdStr.slice(0, 10)
    const timePart = createdStr.length >= 16 ? createdStr.slice(11, 16) : '00:00'

    if (order.status === 'BORROWED' || order.status === 'RETURNED' || order.actualPickupDate) {
      const pickupStr = String(order.actualPickupDate || order.createdAt || '')
      entries.push({
        id: `HANDOVER-${order.id}`,
        timestamp: pickupStr.replace('T', ' ').slice(0, 19),
        date: pickupStr.slice(0, 10) || datePart,
        time: pickupStr.length >= 16 ? pickupStr.slice(11, 16) : timePart,
        librarianName: 'Thủ thư quầy UTH',
        librarianRole: 'Thủ thư vận hành',
        action: 'HANDOVER_BOOK',
        actionLabel: 'Bàn giao sách tại quầy',
        badgeColor: '#16a34a',
        target: `Đơn #${order.orderCode}`,
        studentId,
        channel: 'Cổng quản trị / Quét QR',
        ipAddress: 'Hệ thống nội bộ',
        description: `Bàn giao ${bookCount} cuốn sách cho sinh viên ${studentName}.`
      })
    } else {
      entries.push({
        id: `ORDER-${order.id}`,
        timestamp: createdStr.replace('T', ' ').slice(0, 19),
        date: datePart,
        time: timePart,
        librarianName: 'Hệ thống & Thủ thư',
        librarianRole: 'Điều phối đơn',
        action: 'PREPARE_ORDER',
        actionLabel: 'Tiếp nhận / Chuẩn bị đơn mượn',
        badgeColor: '#f59e0b',
        target: `Đơn #${order.orderCode}`,
        studentId,
        channel: 'Web Portal',
        ipAddress: 'Hệ thống nội bộ',
        description: `Đơn mượn ${bookCount} tài liệu của sinh viên ${studentName} (trạng thái: ${order.status}).`
      })
    }

    if (order.status === 'RETURNED') {
      const returnStr = String(order.updatedAt || order.borrowDetails?.[0]?.actualReturnDate || order.createdAt || '')
      entries.push({
        id: `RETURN-${order.id}`,
        timestamp: returnStr.replace('T', ' ').slice(0, 19),
        date: returnStr.slice(0, 10) || datePart,
        time: returnStr.length >= 16 ? returnStr.slice(11, 16) : timePart,
        librarianName: 'Thủ thư quầy UTH',
        librarianRole: 'Thủ thư đối soát',
        action: 'RETURN_BOOK',
        actionLabel: 'Xác nhận trả sách',
        badgeColor: '#16a34a',
        target: `Đơn #${order.orderCode}`,
        studentId,
        channel: 'Trạm quét QR tại quầy',
        ipAddress: 'Hệ thống nội bộ',
        description: `Hoàn tất đối soát và nhập kho ${bookCount} cuốn sách từ sinh viên ${studentName}.`
      })
    }
  })

  fines.forEach((fine) => {
    const fineDateStr = String(fine.paymentDate || fine.createdAt || '')
    const studentName = fine.user?.fullName || fine.studentName || 'Sinh viên'
    const studentId = fine.user?.username || fine.studentId || 'N/A'
    entries.push({
      id: `FINE-${fine.id}`,
      timestamp: fineDateStr.replace('T', ' ').slice(0, 19),
      date: fineDateStr.slice(0, 10),
      time: fineDateStr.length >= 16 ? fineDateStr.slice(11, 16) : '00:00',
      librarianName: 'Thủ thư thu ngân',
      librarianRole: 'Thủ thư quầy UTH',
      action: 'COLLECT_FINE',
      actionLabel: fine.status === 'PAID' ? 'Thu tiền phạt trễ hạn' : 'Lập biên lai phạt',
      badgeColor: '#dc2626',
      target: `Biên lai #${fine.fineCode}`,
      studentId,
      channel: 'Web Admin',
      ipAddress: 'Hệ thống nội bộ',
      description: `${fine.status === 'PAID' ? 'Đã thu' : 'Phát sinh'} ${Number(fine.totalAmount || 0).toLocaleString('vi-VN')} VNĐ cho sinh viên ${studentName}. ${fine.note || ''}`.trim()
    })
  })

  return entries.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
}

/*
  Component AuditLogPage
  Bang theo doi lich su thao tac, nhat ky kiem toan hoat dong that tu Database.
*/
export default function AuditLogPage() {
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [selectedAction, setSelectedAction] = useState('ALL')
  const [viewMode, setViewMode] = useState('TABLE') // 'TABLE' hoac 'TIMELINE'
  const [selectedLog, setSelectedLog] = useState(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  /* Tai danh sach nhat ky hoat dong that tu Database (/api/borrows & /api/operations/fines) */
  async function fetchAuditLogs() {
    setLoading(true)
    try {
      const [borrowsRes, finesRes] = await Promise.all([
        axiosClient.get('/borrows', { params: { size: 100 } }).catch(() => null),
        axiosClient.get('/operations/fines', { params: { size: 100 } }).catch(() => null)
      ])

      const borrowsPayload = borrowsRes?.data ?? borrowsRes
      const ordersList = Array.isArray(borrowsPayload?.content)
        ? borrowsPayload.content
        : Array.isArray(borrowsPayload)
          ? borrowsPayload
          : []

      const finesPayload = finesRes?.data ?? finesRes
      const finesList = Array.isArray(finesPayload?.content)
        ? finesPayload.content
        : Array.isArray(finesPayload)
          ? finesPayload
          : []

      let list = buildRealAuditLogs(ordersList, finesList)

      if (selectedAction !== 'ALL') {
        list = list.filter((item) => item.action === selectedAction)
      }

      if (searchKeyword.trim()) {
        const kw = searchKeyword.toLowerCase()
        list = list.filter(
          (item) =>
            item.librarianName?.toLowerCase().includes(kw) ||
            item.target?.toLowerCase().includes(kw) ||
            item.studentId?.toLowerCase().includes(kw) ||
            item.description?.toLowerCase().includes(kw)
        )
      }

      setLogs(list)
    } catch (err) {
      console.error('Lỗi tải nhật ký hoạt động từ DB:', err.message)
      setLogs([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchAuditLogs()
  }, [])

  /* Thong ke nhanh */
  const totalLogs = logs.length
  const handoverLogsCount = logs.filter((l) => l.action === 'HANDOVER_BOOK' || l.action === 'RETURN_BOOK').length
  const stockLogsCount = logs.filter((l) => l.action === 'STOCK_IN' || l.action === 'UPDATE_BOOK').length
  const fineLogsCount = logs.filter((l) => l.action === 'COLLECT_FINE').length

  /* Toi uu hieu nang bang du lieu lon voi useMemo va phan trang */
  const totalPages = Math.ceil(logs.length / pageSize) || 1
  const paginatedLogs = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize
    return logs.slice(startIndex, startIndex + pageSize)
  }, [logs, currentPage, pageSize])

  return (
    <div className="audit-log-page">
      {/* Thanh hanh dong va tieu de */}
      <div className="page-actions" style={{ marginBottom: '16px' }}>
        <div>
          <h2 style={{ margin: '0 0 4px', fontSize: '18px', fontWeight: 700, color: '#172033' }}>
            Nhật ký hoạt động & Kiểm toán thao tác (Audit Log)
          </h2>
          <p className="page-description">
            Giám sát toàn bộ thao tác duyệt đơn, xuất/nhập kho, bàn giao sách và thu phí phạt của nhân viên.
          </p>
        </div>

        {/* Chuyen doi giua Dang Bang va Dong thoi gian */}
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className={viewMode === 'TABLE' ? 'button button--primary' : 'button button--secondary'}
            onClick={() => setViewMode('TABLE')}
            style={{ fontSize: '12px' }}
          >
            <List size={14} /> Dạng bảng
          </button>
          <button
            type="button"
            className={viewMode === 'TIMELINE' ? 'button button--primary' : 'button button--secondary'}
            onClick={() => setViewMode('TIMELINE')}
            style={{ fontSize: '12px' }}
          >
            <Clock size={14} /> Dòng thời gian
          </button>
        </div>
      </div>

      {/* 4 the thong ke chi so nhanh */}
      <div className="metric-grid" style={{ marginBottom: '16px' }}>
        <div className="metric-card">
          <span className="metric-card__icon metric-card__icon--blue">
            <Activity size={20} />
          </span>
          <div className="metric-card__body">
            <p>Tổng số thao tác ghi nhận</p>
            <strong>{totalLogs} thao tác</strong>
          </div>
        </div>

        <div className="metric-card">
          <span className="metric-card__icon metric-card__icon--green">
            <CheckCircle2 size={20} />
          </span>
          <div className="metric-card__body">
            <p>Bàn giao & Nhận trả sách</p>
            <strong>{handoverLogsCount} lượt</strong>
          </div>
        </div>

        <div className="metric-card">
          <span className="metric-card__icon metric-card__icon--orange">
            <Archive size={20} />
          </span>
          <div className="metric-card__body">
            <p>Nhập kho & Cập nhật sách</p>
            <strong>{stockLogsCount} lượt</strong>
          </div>
        </div>

        <div className="metric-card">
          <span className="metric-card__icon metric-card__icon--violet">
            <Receipt size={20} />
          </span>
          <div className="metric-card__body">
            <p>Ghi nhận thu tiền phạt</p>
            <strong>{fineLogsCount} phiếu</strong>
          </div>
        </div>
      </div>

      {/* Bo loc va tim kiem */}
      <div className="panel">
        <div className="panel__header" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2>Lịch sử thao tác nhân viên</h2>
            <p>Dữ liệu được ghi nhận tự động theo thời gian thực</p>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <label className="filter-search" style={{ width: '280px' }}>
              <Search size={16} />
              <input
                type="search"
                placeholder="Tìm nhân viên, mã đơn, MSSV, nội dung..."
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') fetchAuditLogs()
                }}
              />
            </label>

            <select
              className="date-input"
              value={selectedAction}
              onChange={(e) => {
                setSelectedAction(e.target.value)
              }}
            >
              <option value="ALL">Tất cả hành động</option>
              <option value="HANDOVER_BOOK">Bàn giao sách</option>
              <option value="RETURN_BOOK">Xác nhận trả sách</option>
              <option value="PREPARE_ORDER">Soạn đơn mượn</option>
              <option value="STOCK_IN">Nhập kho bổ sung</option>
              <option value="UPDATE_BOOK">Cập nhật sách</option>
              <option value="COLLECT_FINE">Thu tiền phạt</option>
            </select>

            <button type="submit" className="button button--secondary" onClick={fetchAuditLogs}>
              <Filter size={14} /> Lọc
            </button>
          </div>
        </div>

        {/* Hien thi Che do DANG BANG (Table View) */}
        {viewMode === 'TABLE' ? (
          <div className="table-wrap">
            {loading ? (
              <div style={{ padding: '36px', textAlign: 'center', color: '#64748b' }}>
                Đang tải nhật ký thao tác...
              </div>
            ) : logs.length === 0 ? (
              <div style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>
                Không tìm thấy bản ghi nhật ký nào phù hợp.
              </div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>THỜI GIAN</th>
                    <th>NHÂN VIÊN THỰC HIỆN</th>
                    <th>LOẠI HÀNH ĐỘNG</th>
                    <th>ĐỐI TƯỢNG TÁC ĐỘNG</th>
                    <th>KÊNH / THIẾT BỊ</th>
                    <th>CHI TIẾT THAO TÁC</th>
                    <th style={{ textAlign: 'right' }}>XEM</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedLogs.map((log) => (
                    <tr key={log.id}>
                      <td>
                        <strong>{log.time}</strong>
                        <div style={{ fontSize: '10px', color: '#98a2b3' }}>{log.date}</div>
                      </td>
                      <td>
                        <strong>{log.librarianName}</strong>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>{log.librarianRole}</div>
                      </td>
                      <td>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 8px',
                            borderRadius: '12px',
                            fontSize: '11px',
                            fontWeight: 600,
                            background: log.badgeColor + '18',
                            color: log.badgeColor
                          }}
                        >
                          {log.actionLabel}
                        </span>
                      </td>
                      <td>
                        <strong style={{ color: '#1e40af', fontFamily: 'monospace' }}>
                          {log.target}
                        </strong>
                        {log.studentId !== 'N/A' && (
                          <div style={{ fontSize: '10px', color: '#64748b' }}>MSSV: {log.studentId}</div>
                        )}
                      </td>
                      <td>
                        <span style={{ fontSize: '11px', color: '#475569' }}>{log.channel}</span>
                      </td>
                      <td>
                        <div
                          style={{
                            maxWidth: '280px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            fontSize: '12px',
                            color: '#334155'
                          }}
                          title={log.description}
                        >
                          {log.description}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="icon-button"
                          title="Xem chi tiết thao tác"
                          onClick={() => setSelectedLog(log)}
                        >
                          <Eye size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          /* Hien thi Che do DONG THOI GIAN (Timeline View) su dung lop .timeline co san */
          <ul className="timeline">
            {paginatedLogs.map((log) => (
              <li key={log.id}>
                <span className="timeline__icon" style={{ color: log.badgeColor }}>
                  <Shield size={16} />
                </span>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <strong>
                      {log.librarianName} ({log.librarianRole}) -{' '}
                      <span style={{ color: log.badgeColor }}>{log.actionLabel}</span>
                    </strong>
                    <time>{log.timestamp}</time>
                  </div>
                  <p>{log.description}</p>
                  <div style={{ marginTop: '4px', fontSize: '11px', color: '#64748b' }}>
                    Đối tượng: <strong>{log.target}</strong> | Kênh: {log.channel} | IP: {log.ipAddress}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* Thanh dieu huong phan trang giup toi uu du lieu lon */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderTop: '1px solid #f1f5f9', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            Hiển thị <strong>{paginatedLogs.length}</strong> / <strong>{logs.length}</strong> bản ghi | Trang <strong>{currentPage}</strong> / <strong>{totalPages}</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <label style={{ fontSize: '12px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px' }}>
              Số lượng:
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value))
                  setCurrentPage(1)
                }}
                style={{ padding: '2px 6px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '12px' }}
              >
                <option value={5}>5 / trang</option>
                <option value={10}>10 / trang</option>
                <option value={20}>20 / trang</option>
                <option value={50}>50 / trang</option>
              </select>
            </label>
            <button
              type="button"
              className="button button--secondary"
              style={{ padding: '4px 8px', fontSize: '11px' }}
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            >
              Trang trước
            </button>
            <button
              type="button"
              className="button button--secondary"
              style={{ padding: '4px 8px', fontSize: '11px' }}
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            >
              Trang sau
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* MODAL XEM CHI TIET BAN GHI NHAT KY                                        */}
      {/* ========================================================================= */}
      {selectedLog && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 65,
            padding: '16px'
          }}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '14px',
              maxWidth: '520px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0, 0, 0, 0.2)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', paddingBottom: '12px', borderBottom: '1px solid #edf2f7' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Shield size={20} color="#2563eb" />
                <h3 style={{ margin: 0, fontSize: '16px', color: '#172033' }}>
                  Chi tiết bản ghi nhật ký #{selectedLog.id}
                </h3>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setSelectedLog(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '10px', background: '#f8fafc', padding: '16px', borderRadius: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748b' }}>Thời gian ghi nhận:</span>
                <strong>{selectedLog.timestamp}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748b' }}>Nhân viên thực hiện:</span>
                <strong>{selectedLog.librarianName} ({selectedLog.librarianRole})</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748b' }}>Loại hành động:</span>
                <span style={{ fontWeight: 700, color: selectedLog.badgeColor }}>{selectedLog.actionLabel}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748b' }}>Đối tượng tác động:</span>
                <strong>{selectedLog.target}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748b' }}>Kênh thực hiện:</span>
                <span>{selectedLog.channel}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748b' }}>Địa chỉ IP máy trạm:</span>
                <span style={{ fontFamily: 'monospace' }}>{selectedLog.ipAddress}</span>
              </div>
              <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px dashed #cbd5e1' }}>
                <span style={{ color: '#64748b', display: 'block', marginBottom: '4px' }}>Chi tiết nội dung:</span>
                <div style={{ color: '#1e293b', lineHeight: 1.5 }}>{selectedLog.description}</div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '16px' }}>
              <button
                type="button"
                className="button button--secondary"
                onClick={() => setSelectedLog(null)}
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
