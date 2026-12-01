import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { useAuth } from '../context/useAuth.js'
import { homeFor, ROLE_LABEL } from '../lib/roles.js'

export default function DashboardLayout({ roleLabel, children, sidebar }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)

  const role = user?.role
  const label = roleLabel ?? ROLE_LABEL[role] ?? 'Người dùng'
  const displayName = user?.displayName || user?.email || 'Người dùng'
  const initial = displayName.trim().charAt(0).toUpperCase()

  const handleLogout = async () => {
    setBusy(true)
    try {
      await logout()
      navigate('/login', { replace: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dashboard">
      <header className="dashboard__topbar">
        <div className="dashboard__brand">
          <Link
            to={homeFor(role)}
            className="dashboard__logo"
            aria-label="Về trang chính của bạn"
          >
            <Logo />
          </Link>
          <span className="dashboard__role">{label}</span>
        </div>

        <div className="dashboard__spacer" />

        <div className="dashboard__actions">
          <Link to="/" className="dashboard__link" aria-label="Trang chủ">
            <i className="fa-solid fa-house" aria-hidden="true" />
            <span>Trang chủ</span>
          </Link>

          <button
            className="dashboard__link"
            type="button"
            onClick={handleLogout}
            disabled={busy}
            aria-label="Đăng xuất"
          >
            <i className="fa-solid fa-arrow-right-from-bracket" aria-hidden="true" />
            <span>{busy ? 'Đang đăng xuất…' : 'Đăng xuất'}</span>
          </button>

          <span className="dashboard__account">
            <span className="dashboard__name" title={displayName}>
              {displayName}
            </span>
            <span className="dashboard__avatar" aria-hidden="true">
              {initial}
            </span>
          </span>
        </div>
      </header>

      {sidebar ? (
        <div className="dashboard__body">
          <aside className="dashboard__sidebar">{sidebar}</aside>
          <main className="dashboard__content">{children}</main>
        </div>
      ) : (
        <main className="dashboard__content">{children}</main>
      )}
    </div>
  )
}
