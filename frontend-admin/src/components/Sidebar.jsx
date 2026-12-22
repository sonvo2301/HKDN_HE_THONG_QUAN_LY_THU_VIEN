import { NavLink, useNavigate } from 'react-router-dom'
import {
  BookOpen,
  Boxes,
  CalendarClock,
  ClipboardList,
  FileClock,
  LayoutDashboard,
  LogOut,
  QrCode,
  ReceiptText,
  RotateCcw,
  Users,
  X,
} from 'lucide-react'

const navItems = [
  { to: '/dashboard', label: 'Tổng quan', icon: LayoutDashboard },
  { to: '/inventory', label: 'Kho sách', icon: Boxes },
  { to: '/orders', label: 'Luồng đơn mượn', icon: ClipboardList },
  { to: '/returns', label: 'Luồng đơn trả', icon: RotateCcw },
  { to: '/desk-renewal', label: 'Gia hạn tại quầy', icon: CalendarClock },
  { to: '/scan-station', label: 'Trạm quét QR', icon: QrCode },
  { to: '/fines', label: 'Tiền phạt', icon: ReceiptText },
  { to: '/users', label: 'Người dùng', icon: Users, adminOnly: true },
  { to: '/audit-logs', label: 'Nhật ký', icon: FileClock },
]

/*
  Thanh dieu huong ben trai danh cho thu thu va quan tri vien.
  Hien thi logo, menu chuc nang va thong tin nguoi dung.
*/
export default function Sidebar({ isOpen, onClose }) {
  const navigate = useNavigate()

  let userInfo = { fullName: 'Linh Hoàng', role: 'Thủ thư', rawRole: 'LIBRARIAN', campus: null }
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem('user') : null
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed?.fullName) {
        const isAdmin = parsed.role === 'ADMIN'
        const campus = !isAdmin ? (parsed.campus || 'CS1') : null
        userInfo = {
          fullName: parsed.fullName,
          role: isAdmin ? 'Quản trị viên (Toàn hệ thống)' : `Thủ thư · ${campus}`,
          rawRole: parsed.role || 'LIBRARIAN',
          campus
        }
      }
    }
  } catch {
    /* Su dung thong tin mac dinh */
  }

  const visibleNavItems = navItems.filter((item) => !item.adminOnly || userInfo.rawRole === 'ADMIN')

  const initials = userInfo.fullName
    .split(' ')
    .filter(Boolean)
    .slice(-2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || 'LH'

  function handleLogout() {
    localStorage.removeItem('admin_token')
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    navigate('/login', { replace: true })
  }

  return (
    <aside className={`sidebar ${isOpen ? 'sidebar--open' : ''}`}>
      <div className="brand">
        <span className="brand__icon"><BookOpen size={23} /></span>
        <div><strong>UTH Library</strong><span>Admin Portal</span></div>
        <button className="icon-button sidebar__close" aria-label="Đóng menu" onClick={onClose}><X size={20} /></button>
      </div>

      <nav className="sidebar__nav" aria-label="Điều hướng quản trị">
        <span className="sidebar__label">QUẢN LÝ</span>
        {visibleNavItems.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} onClick={onClose} className={({ isActive }) => `nav-item ${isActive ? 'nav-item--active' : ''}`}>
            <Icon size={19} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="sidebar__profile" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span className="avatar">{initials}</span>
          <div><strong>{userInfo.fullName}</strong><span>{userInfo.role}</span></div>
        </div>
        <button
          type="button"
          className="icon-button"
          title="Đăng xuất"
          aria-label="Đăng xuất"
          onClick={handleLogout}
          style={{ color: '#94a3b8' }}
        >
          <LogOut size={17} />
        </button>
      </div>
    </aside>
  )
}
