import { NavLink } from 'react-router-dom'
import {
  BookOpen,
  Boxes,
  ClipboardList,
  FileClock,
  LayoutDashboard,
  QrCode,
  ReceiptText,
  Users,
  X,
} from 'lucide-react'

const navItems = [
  { to: '/dashboard', label: 'Tổng quan', icon: LayoutDashboard },
  { to: '/inventory', label: 'Kho sách', icon: Boxes },
  { to: '/orders', label: 'Luồng đơn', icon: ClipboardList },
  { to: '/scan-station', label: 'Trạm quét QR', icon: QrCode },
  { to: '/fines', label: 'Tiền phạt', icon: ReceiptText },
  { to: '/users', label: 'Người dùng', icon: Users },
  { to: '/audit-logs', label: 'Nhật ký', icon: FileClock },
]

/*
  Thanh dieu huong ben trai danh cho thu thu va quan tri vien.
  Hien thi logo, menu chuc nang va thong tin nguoi dung.
*/
export default function Sidebar({ isOpen, onClose }) {
  let userInfo = { fullName: 'Thủ thư UTH', role: 'Thủ thư' }
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem('user') : null
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed?.fullName) {
        userInfo = {
          fullName: parsed.fullName,
          role: parsed.role === 'ADMIN' ? 'Quản trị viên' : 'Thủ thư'
        }
      }
    }
  } catch {
    /* Su dung gia tri mac dinh */
  }

  const initials = userInfo.fullName
    .split(' ')
    .filter(Boolean)
    .slice(-2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || 'UT'

  return (
    <aside className={`sidebar ${isOpen ? 'sidebar--open' : ''}`}>
      <div className="brand">
        <span className="brand__icon"><BookOpen size={23} /></span>
        <div><strong>UTH Library</strong><span>Admin Portal</span></div>
        <button className="icon-button sidebar__close" aria-label="Đóng menu" onClick={onClose}><X size={20} /></button>
      </div>

      <nav className="sidebar__nav" aria-label="Điều hướng quản trị">
        <span className="sidebar__label">QUẢN LÝ</span>
        {navItems.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} onClick={onClose} className={({ isActive }) => `nav-item ${isActive ? 'nav-item--active' : ''}`}>
            <Icon size={19} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="sidebar__profile">
        <span className="avatar">{initials}</span>
        <div><strong>{userInfo.fullName}</strong><span>{userInfo.role}</span></div>
      </div>
    </aside>
  )
}
