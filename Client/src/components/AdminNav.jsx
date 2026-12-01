import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { adminApi } from '../lib/admin.js'

const LINKS = [
  { to: '/admin', label: 'Tổng quan', icon: 'fa-gauge-high', end: true },
  { to: '/admin/accounts', label: 'Tài khoản', icon: 'fa-users' },
  { to: '/admin/orders', label: 'Đơn hàng', icon: 'fa-receipt', badge: 'pendingOrders' },
  { to: '/admin/categories', label: 'Danh mục', icon: 'fa-layer-group' },
  { to: '/admin/services', label: 'Dịch vụ', icon: 'fa-screwdriver-wrench' },
  { to: '/admin/ratings', label: 'Đánh giá', icon: 'fa-star' },
  { to: '/admin/payments', label: 'Thanh toán', icon: 'fa-credit-card' },
  { to: '/admin/wallet', label: 'Ví & giao dịch', icon: 'fa-wallet' },
  { to: '/admin/reports', label: 'Báo cáo', icon: 'fa-flag', badge: 'openReports' },
  { to: '/admin/availability', label: 'Lịch làm việc', icon: 'fa-calendar-days' },
  { to: '/admin/pricing', label: 'Cấu hình giá', icon: 'fa-sliders' },
  { to: '/admin/assistant', label: 'Trợ lý AI', icon: 'fa-comments' },
]

export default function AdminNav() {
  const [summary, setSummary] = useState(null)

  useEffect(() => {
    adminApi
      .summary()
      .then((data) => setSummary(data.summary))
      .catch(() => setSummary(null))
  }, [])

  return (
    <nav className="admin-nav" aria-label="Quản trị">
      {LINKS.map((link) => (
        <NavLink
          key={link.to}
          to={link.to}
          end={link.end}
          className={({ isActive }) =>
            isActive ? 'admin-nav__link is-active' : 'admin-nav__link'
          }
        >
          <i className={`fa-solid ${link.icon} admin-nav__icon`} aria-hidden="true" />
          <span className="admin-nav__label">{link.label}</span>
          {link.badge && summary?.[link.badge] > 0 && (
            <span className="admin-nav__badge">{summary[link.badge]}</span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
