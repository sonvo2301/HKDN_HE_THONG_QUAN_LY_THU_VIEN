import { useEffect, useState, useMemo, useRef } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  Filter,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  X
} from 'lucide-react'
import adminApi from '../services/adminApi'
import { TopbarActions } from '../components/TopbarContext'
import { useAutoRefresh } from '../hooks/useAutoRefresh'

const ROLE_LABELS = {
  STUDENT: 'Sinh viên',
  LIBRARIAN: 'Thủ thư',
  ADMIN: 'Quản trị viên'
}

const STATUS_LABELS = {
  ACTIVE: 'Đang hoạt động',
  LOCKED: 'Đã khóa'
}

/*
  Trang quan ly nguoi dung danh cho Quan tri vien & Thu thu.
  Ket noi truc tiep API /api/admin/users de tra cuu, loc, xem chi tiet
  va khoa/mo khoa tai khoan trong Database.
*/
export default function UserManagementPage() {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [selectedRole, setSelectedRole] = useState('ALL')
  const [selectedStatus, setSelectedStatus] = useState('ALL')
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const [toastMessage, setToastMessage] = useState(null)
  const [selectedUser, setSelectedUser] = useState(null)
  const [updatingUserId, setUpdatingUserId] = useState(null)
  const [deletingUserId, setDeletingUserId] = useState(null)

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [creatingLibrarian, setCreatingLibrarian] = useState(false)
  const [createError, setCreateError] = useState('')
  const [createForm, setCreateForm] = useState({
    username: '',
    password: '',
    fullName: '',
    campus: 'CS1',
    email: ''
  })

  function showToast(text, type = 'success') {
    setToastMessage({ text, type })
    setTimeout(() => setToastMessage(null), 3500)
  }

  const searchKeywordRef = useRef(searchKeyword)
  searchKeywordRef.current = searchKeyword
  const selectedRoleRef = useRef(selectedRole)
  selectedRoleRef.current = selectedRole
  const selectedStatusRef = useRef(selectedStatus)
  selectedStatusRef.current = selectedStatus

  /* Tai danh sach nguoi dung that tu Database */
  async function fetchUsers({ silent = false } = {}) {
    if (!silent) setLoading(true)
    try {
      const result = await adminApi.getUsers({
        keyword: searchKeywordRef.current,
        role: selectedRoleRef.current,
        status: selectedStatusRef.current,
        page: 0,
        size: 100
      })
      setUsers(Array.isArray(result?.users) ? result.users : [])
      if (!silent) setCurrentPage(1)
    } catch (err) {
      console.error('Lỗi tải danh sách người dùng:', err)
      if (!silent) {
        showToast('Không thể tải danh sách người dùng từ máy chủ', 'error')
        setUsers([])
      }
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    fetchUsers()
  }, [])

  useAutoRefresh(() => fetchUsers({ silent: true }), {
    topics: ['/topic/orders'],
    intervalMs: 15000
  })

  /* Thong ke nhanh tu du lieu that dang tai */
  const totalUsers = users.length
  const studentCount = users.filter((u) => u.role === 'STUDENT').length
  const staffCount = users.filter((u) => u.role === 'LIBRARIAN' || u.role === 'ADMIN').length
  const lockedCount = users.filter((u) => u.status === 'LOCKED').length

  const totalPages = Math.ceil(users.length / pageSize) || 1
  const paginatedUsers = useMemo(() => {
    const start = (currentPage - 1) * pageSize
    return users.slice(start, start + pageSize)
  }, [users, currentPage, pageSize])

  /* Lay thong tin nguoi dang dang nhap de tranh tu khoa chinh minh */
  let currentLoggedInUsername = ''
  try {
    const rawUser = typeof window !== 'undefined' ? localStorage.getItem('user') : null
    if (rawUser) {
      currentLoggedInUsername = JSON.parse(rawUser)?.username || ''
    }
  } catch {
    currentLoggedInUsername = ''
  }

  /* Khoa hoac mo khoa tai khoan nguoi dung */
  async function handleToggleStatus(user) {
    if (!user) return
    if (user.username && user.username === currentLoggedInUsername && user.status === 'ACTIVE') {
      showToast('Không thể tự khóa tài khoản đang đăng nhập!', 'error')
      return
    }

    const nextStatus = user.status === 'LOCKED' ? 'ACTIVE' : 'LOCKED'
    setUpdatingUserId(user.id)
    try {
      await adminApi.updateUserStatus(user.id, nextStatus)
      showToast(
        nextStatus === 'LOCKED'
          ? `Đã khóa tài khoản "${user.fullName}" (${user.username})`
          : `Đã mở khóa tài khoản "${user.fullName}" (${user.username})`
      )
      fetchUsers()
      if (selectedUser && selectedUser.id === user.id) {
        setSelectedUser({ ...selectedUser, status: nextStatus })
      }
    } catch (err) {
      const msg = err?.response?.data?.message || err.message || 'Lỗi cập nhật trạng thái'
      showToast(`Không thể cập nhật trạng thái: ${msg}`, 'error')
    } finally {
      setUpdatingUserId(null)
    }
  }

  /* Cap nhat co so truc cho tai khoan Thu thu */
  async function handleUpdateLibrarianCampus(user, nextCampus) {
    if (!user || user.role !== 'LIBRARIAN') return
    setUpdatingUserId(user.id)
    try {
      await adminApi.updateLibrarian(user.id, { campus: nextCampus })
      showToast(`Đã phân công "${user.fullName}" sang ${nextCampus}`)
      setSelectedUser((prev) => (prev && prev.id === user.id ? { ...prev, campus: nextCampus } : prev))
      fetchUsers()
    } catch (err) {
      const msg = err?.response?.data?.message || err.message || 'Lỗi cập nhật cơ sở thủ thư'
      showToast(`Không thể cập nhật cơ sở: ${msg}`, 'error')
    } finally {
      setUpdatingUserId(null)
    }
  }

  /* Mo modal tao tai khoan thu thu */
  function handleOpenCreateModal() {
    setCreateForm({
      username: '',
      password: '',
      fullName: '',
      campus: 'CS1',
      email: ''
    })
    setCreateError('')
    setIsCreateModalOpen(true)
  }

  /* Gui yeu cau tao tai khoan thu thu moi */
  async function handleCreateLibrarian(e) {
    e.preventDefault()
    const username = createForm.username.trim()
    const password = createForm.password
    const fullName = createForm.fullName.trim()
    const campus = createForm.campus || 'CS1'
    const email = createForm.email.trim()

    if (username.length < 3) {
      setCreateError('Tên đăng nhập phải có ít nhất 3 ký tự.')
      return
    }
    if (password.length < 6) {
      setCreateError('Mật khẩu phải có ít nhất 6 ký tự.')
      return
    }
    if (!fullName) {
      setCreateError('Vui lòng nhập họ và tên thủ thư.')
      return
    }
    if (!email || !email.includes(String.fromCharCode(64))) {
      setCreateError('Vui lòng nhập địa chỉ email hợp lệ.')
      return
    }

    setCreatingLibrarian(true)
    setCreateError('')
    try {
      await adminApi.createLibrarian({
        username,
        password,
        fullName,
        campus,
        email,
        role: 'LIBRARIAN'
      })
      showToast(`Đã tạo tài khoản thủ thư "${fullName}" (${username})`)
      setIsCreateModalOpen(false)
      fetchUsers()
    } catch (err) {
      const msg = err?.response?.data?.message || err.message || 'Không thể tạo tài khoản thủ thư'
      setCreateError(msg)
      showToast(`Tạo tài khoản thất bại: ${msg}`, 'error')
    } finally {
      setCreatingLibrarian(false)
    }
  }

  /* Xoa tai khoan nguoi dung */
  async function handleDeleteUser(user) {
    if (!user) return
    if (user.username && user.username === currentLoggedInUsername) {
      showToast('Không thể xóa tài khoản đang đăng nhập!', 'error')
      return
    }

    const confirmed = window.confirm(
      `Bạn có chắc chắn muốn xóa tài khoản "${user.fullName}" (${user.username}) không? Thao tác này không thể hoàn tác.`
    )
    if (!confirmed) return

    setDeletingUserId(user.id)
    try {
      await adminApi.deleteUser(user.id)
      showToast(`Đã xóa tài khoản "${user.fullName}" (${user.username})`)
      if (selectedUser && selectedUser.id === user.id) {
        setSelectedUser(null)
      }
      fetchUsers()
    } catch (err) {
      const msg = err?.response?.data?.message || err.message || 'Không thể xóa tài khoản'
      showToast(`Xóa tài khoản thất bại: ${msg}`, 'error')
    } finally {
      setDeletingUserId(null)
    }
  }

  function formatDate(dateStr) {
    if (!dateStr) return '—'
    return String(dateStr).slice(0, 10)
  }

  return (
    <div className="user-management-page">
      {/* Thong bao toast */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '24px',
            zIndex: 100,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 18px',
            borderRadius: '10px',
            background: toastMessage.type === 'error' ? '#dc2626' : '#15803d',
            color: '#ffffff',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.18)',
            fontSize: '13px',
            fontWeight: 600
          }}
        >
          {toastMessage.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Nut thao tac dua len Topbar */}
      <TopbarActions>
        <button
          type="button"
          className="button button--primary"
          onClick={handleOpenCreateModal}
          title="Tạo tài khoản thủ thư mới"
        >
          <UserPlus size={15} /> Tạo tài khoản thủ thư
        </button>
        <button
          type="button"
          className="button button--secondary"
          onClick={fetchUsers}
          title="Làm mới danh sách từ Database"
        >
          <RefreshCw size={15} /> Làm mới
        </button>
      </TopbarActions>

      {/* 4 the thong ke nhanh */}
      <div className="metric-grid" style={{ marginBottom: '16px' }}>
        <div className="metric-card">
          <span className="metric-card__icon metric-card__icon--blue">
            <Users size={20} />
          </span>
          <div className="metric-card__body">
            <p>Tổng tài khoản</p>
            <strong>{totalUsers}</strong>
          </div>
        </div>

        <div className="metric-card">
          <span className="metric-card__icon metric-card__icon--green">
            <UserCheck size={20} />
          </span>
          <div className="metric-card__body">
            <p>Sinh viên (Độc giả)</p>
            <strong>{studentCount}</strong>
          </div>
        </div>

        <div className="metric-card">
          <span className="metric-card__icon metric-card__icon--violet">
            <Shield size={20} />
          </span>
          <div className="metric-card__body">
            <p>Thủ thư & Quản trị</p>
            <strong>{staffCount}</strong>
          </div>
        </div>

        <div className="metric-card">
          <span className="metric-card__icon metric-card__icon--orange">
            <Lock size={20} />
          </span>
          <div className="metric-card__body">
            <p>Tài khoản đang khóa</p>
            <strong style={{ color: lockedCount > 0 ? '#dc2626' : '#0f172a' }}>{lockedCount}</strong>
          </div>
        </div>
      </div>

      {/* Bang danh sach nguoi dung */}
      <div className="panel">
        <div className="panel__header" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2>Danh sách tài khoản hệ thống</h2>
            <p>Dữ liệu trực tiếp từ bảng người dùng trong SQL Server</p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              fetchUsers()
            }}
            style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}
          >
            <label className="filter-search" style={{ width: '260px' }}>
              <Search size={16} />
              <input
                type="search"
                placeholder="Tìm MSSV, họ tên, email..."
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
              />
            </label>

            <select
              className="date-input"
              aria-label="Lọc theo vai trò"
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value)}
            >
              <option value="ALL">Tất cả vai trò</option>
              <option value="STUDENT">Sinh viên</option>
              <option value="LIBRARIAN">Thủ thư</option>
            </select>

            <select
              className="date-input"
              aria-label="Lọc theo trạng thái"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="ACTIVE">Đang hoạt động</option>
              <option value="LOCKED">Đã khóa</option>
            </select>

            <button type="submit" className="button button--secondary">
              <Filter size={14} /> Lọc
            </button>
          </form>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div style={{ padding: '36px', textAlign: 'center', color: '#64748b' }}>
              Đang tải danh sách tài khoản...
            </div>
          ) : users.length === 0 ? (
            <div style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>
              Không tìm thấy tài khoản người dùng nào phù hợp.
            </div>
          ) : (
            <table className="fit-table">
              <thead>
                <tr>
                  <th style={{ width: '13%' }}>TÊN ĐĂNG NHẬP / MSSV</th>
                  <th style={{ width: '14%' }}>HỌ VÀ TÊN</th>
                  <th style={{ width: '20%' }}>LIÊN HỆ</th>
                  <th style={{ width: '12%' }}>VAI TRÒ</th>
                  <th style={{ width: '12%' }}>TRẠNG THÁI</th>
                  <th style={{ width: '10%' }}>NGÀY TẠO</th>
                  <th style={{ width: '19%', textAlign: 'center', whiteSpace: 'nowrap' }}>THAO TÁC</th>
                </tr>
              </thead>
              <tbody>
                {paginatedUsers.map((user) => {
                  const isLocked = user.status === 'LOCKED'
                  const roleLabel = ROLE_LABELS[user.role] || user.role
                  const statusLabel = STATUS_LABELS[user.status] || user.status
                  return (
                    <tr key={user.id}>
                      <td>
                        <strong style={{ fontFamily: 'monospace', color: '#1e40af' }}>
                          {user.username}
                        </strong>
                      </td>
                      <td>
                        <strong>{user.fullName}</strong>
                      </td>
                      <td>
                        <div style={{ fontSize: '12px', color: '#334155', display: 'flex', alignItems: 'flex-start', gap: '4px', minWidth: 0 }}>
                          <Mail size={12} color="#94a3b8" style={{ flexShrink: 0, marginTop: '3px' }} />
                          <span style={{ minWidth: 0 }}>{user.email || '—'}</span>
                        </div>
                        {user.phone && (
                          <div style={{ fontSize: '11px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                            <Phone size={11} color="#94a3b8" style={{ flexShrink: 0 }} /> {user.phone}
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 9px',
                            borderRadius: '12px',
                            fontSize: '11px',
                            fontWeight: 600,
                            background:
                              user.role === 'ADMIN'
                                ? '#f3e8ff'
                                : user.role === 'LIBRARIAN'
                                ? '#dbeafe'
                                : '#f1f5f9',
                            color:
                              user.role === 'ADMIN'
                                ? '#6b21a8'
                                : user.role === 'LIBRARIAN'
                                ? '#1d4ed8'
                                : '#334155'
                          }}
                        >
                          {roleLabel}
                          {user.role === 'LIBRARIAN' ? ` · ${user.campus || 'CS1'}` : ''}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`status ${isLocked ? 'status--gom' : 'status--giao'}`}
                          style={
                            isLocked
                              ? { background: '#fef2f2', color: '#b91c1c' }
                              : { background: '#ecfdf3', color: '#15803d' }
                          }
                        >
                          {statusLabel}
                        </span>
                      </td>
                      <td style={{ fontSize: '12px', color: '#64748b' }}>
                        {formatDate(user.createdAt)}
                      </td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: '4px', alignItems: 'center', justifyContent: 'center', flexWrap: 'nowrap' }}>
                          <button
                            type="button"
                            className="icon-button"
                            title="Xem chi tiết tài khoản"
                            onClick={() => setSelectedUser(user)}
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            type="button"
                            className="button button--secondary"
                            disabled={updatingUserId === user.id}
                            onClick={() => handleToggleStatus(user)}
                            style={{
                              padding: '4px 8px',
                              fontSize: '11px',
                              whiteSpace: 'nowrap',
                              color: isLocked ? '#15803d' : '#dc2626',
                              borderColor: isLocked ? '#bbf7d0' : '#fecaca',
                              background: isLocked ? '#f0fdf4' : '#fef2f2'
                            }}
                          >
                            {isLocked ? (
                              <>
                                <Unlock size={12} /> Mở khóa
                              </>
                            ) : (
                              <>
                                <Lock size={12} /> Khóa
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            className="button button--secondary"
                            title={
                              user.username === currentLoggedInUsername
                                ? 'Không thể xóa tài khoản đang đăng nhập'
                                : 'Xóa tài khoản'
                            }
                            disabled={deletingUserId === user.id || user.username === currentLoggedInUsername}
                            onClick={() => handleDeleteUser(user)}
                            style={{
                              padding: '4px 8px',
                              fontSize: '11px',
                              whiteSpace: 'nowrap',
                              color: '#b91c1c',
                              borderColor: '#fecaca',
                              background: '#fff5f5'
                            }}
                          >
                            <Trash2 size={12} /> Xóa
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Phan trang */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '12px 16px',
            borderTop: '1px solid #f1f5f9',
            flexWrap: 'wrap',
            gap: '8px'
          }}
        >
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            Hiển thị <strong>{paginatedUsers.length}</strong> / <strong>{users.length}</strong> tài khoản | Trang{' '}
            <strong>{currentPage}</strong> / <strong>{totalPages}</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <label style={{ fontSize: '12px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px' }}>
              Số dòng:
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

      {/* MODAL 1: Xem chi tiet tai khoan */}
      {selectedUser && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.5)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 60,
            padding: '16px'
          }}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '14px',
              maxWidth: '480px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0, 0, 0, 0.2)',
              border: '1px solid #e2e8f0'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
                Chi tiết tài khoản người dùng
              </h3>
              <button type="button" className="icon-button" onClick={() => setSelectedUser(null)}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px', color: '#334155' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                <span style={{ color: '#64748b' }}>Tên đăng nhập (MSSV):</span>
                <strong style={{ fontFamily: 'monospace' }}>{selectedUser.username}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                <span style={{ color: '#64748b' }}>Họ và tên:</span>
                <strong>{selectedUser.fullName}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                <span style={{ color: '#64748b' }}>Email:</span>
                <strong>{selectedUser.email || '—'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                <span style={{ color: '#64748b' }}>Số điện thoại:</span>
                <strong>{selectedUser.phone || '—'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                <span style={{ color: '#64748b' }}>Vai trò:</span>
                <strong>{ROLE_LABELS[selectedUser.role] || selectedUser.role}</strong>
              </div>
              {selectedUser.role === 'LIBRARIAN' && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                  <span style={{ color: '#64748b' }}>Cơ sở phụ trách:</span>
                  <select
                    className="date-input"
                    style={{ padding: '4px 8px', fontSize: '12px', fontWeight: 600 }}
                    disabled={updatingUserId === selectedUser.id}
                    value={selectedUser.campus || 'CS1'}
                    onChange={(e) => handleUpdateLibrarianCampus(selectedUser, e.target.value)}
                  >
                    <option value="CS1">Cơ sở 1 · Bình Thạnh (CS1)</option>
                    <option value="CS2">Cơ sở 2 · Thủ Đức (CS2)</option>
                    <option value="CS3">Cơ sở 3 · Quận 12 (CS3)</option>
                  </select>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0' }}>
                <span style={{ color: '#64748b' }}>Trạng thái:</span>
                <strong style={{ color: selectedUser.status === 'LOCKED' ? '#dc2626' : '#15803d' }}>
                  {STATUS_LABELS[selectedUser.status] || selectedUser.status}
                </strong>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '20px' }}>
              <button type="button" className="button button--secondary" onClick={() => setSelectedUser(null)}>
                Đóng
              </button>
              <button
                type="button"
                className="button button--primary"
                onClick={() => handleToggleStatus(selectedUser)}
                style={{
                  background: selectedUser.status === 'LOCKED' ? '#16a34a' : '#dc2626',
                  borderColor: selectedUser.status === 'LOCKED' ? '#16a34a' : '#dc2626'
                }}
              >
                {selectedUser.status === 'LOCKED' ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Tao tai khoan thu thu */}
      {isCreateModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.5)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 60,
            padding: '16px'
          }}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '14px',
              maxWidth: '480px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0, 0, 0, 0.2)',
              border: '1px solid #e2e8f0'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
                  Tạo tài khoản thủ thư
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748b' }}>
                  Cấp tài khoản đăng nhập mới cho thủ thư theo cơ sở trực.
                </p>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setIsCreateModalOpen(false)}
                aria-label="Đóng modal tạo thủ thư"
              >
                <X size={18} />
              </button>
            </div>

            {createError && (
              <div
                style={{
                  marginBottom: '14px',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  fontSize: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <AlertCircle size={15} style={{ flexShrink: 0 }} />
                <span>{createError}</span>
              </div>
            )}

            <form onSubmit={handleCreateLibrarian} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label
                  htmlFor="create-librarian-username"
                  style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}
                >
                  Tên đăng nhập (Username) <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <input
                  id="create-librarian-username"
                  type="text"
                  className="date-input"
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  placeholder="Ví dụ: thuthu_cs1"
                  value={createForm.username}
                  onChange={(e) => setCreateForm((prev) => ({ ...prev, username: e.target.value }))}
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="create-librarian-password"
                  style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}
                >
                  Mật khẩu (Password) <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <input
                  id="create-librarian-password"
                  type="password"
                  className="date-input"
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  placeholder="Tối thiểu 6 ký tự"
                  value={createForm.password}
                  onChange={(e) => setCreateForm((prev) => ({ ...prev, password: e.target.value }))}
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="create-librarian-fullname"
                  style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}
                >
                  Họ và tên <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <input
                  id="create-librarian-fullname"
                  type="text"
                  className="date-input"
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  placeholder="Ví dụ: Nguyễn Văn Thủ Thư"
                  value={createForm.fullName}
                  onChange={(e) => setCreateForm((prev) => ({ ...prev, fullName: e.target.value }))}
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="create-librarian-campus"
                  style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}
                >
                  Cơ sở phụ trách <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <select
                  id="create-librarian-campus"
                  className="date-input"
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  value={createForm.campus}
                  onChange={(e) => setCreateForm((prev) => ({ ...prev, campus: e.target.value }))}
                >
                  <option value="CS1">Cơ sở 1 · Bình Thạnh (CS1)</option>
                  <option value="CS2">Cơ sở 2 · Thủ Đức (CS2)</option>
                  <option value="CS3">Cơ sở 3 · Quận 12 (CS3)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="create-librarian-email"
                  style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}
                >
                  Email liên hệ <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <input
                  id="create-librarian-email"
                  type="email"
                  className="date-input"
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  placeholder="Nhập địa chỉ email của thủ thư"
                  value={createForm.email}
                  onChange={(e) => setCreateForm((prev) => ({ ...prev, email: e.target.value }))}
                  required
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                <button
                  type="button"
                  className="button button--secondary"
                  disabled={creatingLibrarian}
                  onClick={() => setIsCreateModalOpen(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="button button--primary"
                  disabled={creatingLibrarian}
                >
                  <UserPlus size={15} /> {creatingLibrarian ? 'Đang tạo...' : 'Tạo tài khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
