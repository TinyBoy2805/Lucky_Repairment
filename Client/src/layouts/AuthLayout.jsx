import { Link, Outlet } from 'react-router-dom'
import Logo from '../components/Logo.jsx'

const FEATURES = [
  { icon: 'fa-bolt', text: 'Đặt dịch vụ trong một phút' },
  { icon: 'fa-shield-halved', text: 'Thợ đã xác minh' },
  { icon: 'fa-clock', text: 'Hỗ trợ 24/7' },
]

export default function AuthLayout() {
  return (
    <div className="auth">
      <aside className="auth__aside">
        <Link to="/" className="auth__logo" aria-label="Về trang chủ Lucky Repairment">
          <Logo light />
        </Link>

        <div className="auth__intro">
          <h2 className="auth__headline">Sửa chữa nhà, xử lý ngay</h2>
          <p className="auth__sub">
            Kết nối thợ uy tín, báo giá rõ ràng, theo dõi tiến độ mọi lúc.
          </p>

          <ul className="auth__features">
            {FEATURES.map((item) => (
              <li key={item.text}>
                <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="auth__foot">© 2026 Lucky Repairment</p>
      </aside>

      <main className="auth__main">
        <div className="auth__card">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
