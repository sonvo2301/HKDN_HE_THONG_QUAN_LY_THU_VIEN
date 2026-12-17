import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertCircle, BookOpen, Eye, EyeOff, KeyRound, Lock, LogIn, User } from 'lucide-react'
import axiosClient from '../api/axiosClient'

/*
  Trang dang nhap danh cho Thu thu va Quan tri vien thu vien UTH.
  Ket noi truc tiep API /api/auth/login de lay JWT Token hop le.
*/
export default function LoginPage() {
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    if (!username.trim() || !password.trim()) {
      setErrorMessage('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.')
      return
    }

    setLoading(true)
    setErrorMessage('')

    try {
      const res = await axiosClient.post('/auth/login', {
        username: username.trim(),
        password
      })
      const data = res?.data || res

      if (!data?.token) {
        setErrorMessage('Phản hồi đăng nhập không hợp lệ từ máy chủ.')
        return
      }

      const role = data?.user?.role
      if (role !== 'LIBRARIAN' && role !== 'ADMIN') {
        setErrorMessage('Tài khoản này không có quyền truy cập Cổng Quản trị Thư viện.')
        return
      }

      localStorage.setItem('admin_token', data.token)
      localStorage.setItem('user', JSON.stringify(data.user))
      if (role === 'LIBRARIAN' && data?.user?.campus) {
        localStorage.setItem('uth_admin_station_campus', data.user.campus)
      }
      navigate('/scan-station', { replace: true })
    } catch (err) {
      const msg = err?.response?.data?.message || 'Tên đăng nhập hoặc mật khẩu không chính xác.'
      setErrorMessage(msg)
    } finally {
      setLoading(false)
    }
  }

  function handleFillDemo(demoUsername = 'admin') {
    setUsername(demoUsername)
    setPassword('123456')
    setErrorMessage('')
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)',
        padding: '20px'
      }}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '420px',
          padding: '36px 32px',
          background: '#ffffff',
          borderRadius: '16px',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.3)'
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: '28px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              background: '#2563eb',
              color: '#ffffff',
              display: 'grid',
              placeItems: 'center',
              margin: '0 auto 14px',
              boxShadow: '0 8px 16px rgba(37, 99, 235, 0.25)'
            }}
          >
            <BookOpen size={28} />
          </div>
          <h1 style={{ fontSize: '20px', fontWeight: 700, color: '#0f172a', margin: '0 0 6px' }}>
            UTH Library Admin Portal
          </h1>
          <p style={{ fontSize: '13px', color: '#64748b', margin: 0 }}>
            Đăng nhập dành cho Thủ thư & Quản trị viên
          </p>
        </div>

        {errorMessage && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 12px',
              background: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: '8px',
              color: '#b91c1c',
              fontSize: '13px',
              marginBottom: '16px'
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label
              htmlFor="admin-username"
              style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}
            >
              Tên đăng nhập
            </label>
            <div style={{ position: 'relative' }}>
              <User
                size={16}
                color="#94a3b8"
                style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }}
              />
              <input
                id="admin-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Nhập tên đăng nhập (VD: admin)"
                style={{
                  width: '100%',
                  padding: '10px 12px 10px 38px',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-password"
              style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}
            >
              Mật khẩu
            </label>
            <div style={{ position: 'relative' }}>
              <Lock
                size={16}
                color="#94a3b8"
                style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }}
              />
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu"
                style={{
                  width: '100%',
                  padding: '10px 38px 10px 38px',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                onClick={() => setShowPassword((prev) => !prev)}
                style={{
                  position: 'absolute',
                  right: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#64748b',
                  padding: '4px'
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="button button--primary"
            style={{
              width: '100%',
              padding: '11px',
              fontSize: '14px',
              fontWeight: 600,
              justifyContent: 'center',
              marginTop: '4px'
            }}
          >
            <LogIn size={16} />
            {loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
          </button>
        </form>

        <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid #e2e8f0', textAlign: 'center' }}>
          <div style={{ fontSize: '11px', color: '#64748b', marginBottom: '8px', fontWeight: 600 }}>
            Điền nhanh tài khoản mẫu (mật khẩu: 123456):
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => handleFillDemo('admin')}
              style={{ justifyContent: 'center', fontSize: '11.5px', padding: '7px 8px' }}
            >
              <KeyRound size={13} /> Admin (Tất cả)
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => handleFillDemo('librarian1')}
              style={{ justifyContent: 'center', fontSize: '11.5px', padding: '7px 8px' }}
            >
              <KeyRound size={13} /> Thủ thư CS1
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => handleFillDemo('librarian2')}
              style={{ justifyContent: 'center', fontSize: '11.5px', padding: '7px 8px' }}
            >
              <KeyRound size={13} /> Thủ thư CS2
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => handleFillDemo('librarian3')}
              style={{ justifyContent: 'center', fontSize: '11.5px', padding: '7px 8px' }}
            >
              <KeyRound size={13} /> Thủ thư CS3
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
