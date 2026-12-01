import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import Logo from './Logo.jsx'
import { useAuth } from '../context/useAuth.js'
import { useCart } from '../context/useCart.js'

export default function Navbar() {
  const { user, logout } = useAuth()
  const { totalItems } = useCart()
  const location = useLocation()
  const navigate = useNavigate()

  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef(null)
  const closeTimerRef = useRef(null)

  const handleMouseEnter = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    setDropdownOpen(true)
  }

  const handleMouseLeave = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
    }
    closeTimerRef.current = setTimeout(() => {
      setDropdownOpen(false)
    }, 280) // 280ms grace period
  }

  const handleTriggerClick = (e) => {
    e.stopPropagation()
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    setDropdownOpen((prev) => !prev)
  }

  // Dọn dẹp timer khi component unmount
  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  // Đóng dropdown khi click ra ngoài
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const [prevPath, setPrevPath] = useState(location.pathname)
  if (prevPath !== location.pathname) {
    setPrevPath(location.pathname)
    setDropdownOpen(false)
  }

  const handleHomeClick = (e) => {
    if (location.pathname === '/') {
      if (window.location.hash || location.hash) {
        e.preventDefault()
        navigate('/', { replace: true })
      }
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    }
  }

  const handleAnchorClick = (e, hash) => {
    e.preventDefault()
    if (location.pathname === '/') {
      const el = document.getElementById(hash)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' })
        window.history.replaceState(null, '', `/#${hash}`)
      }
    } else {
      navigate(`/#${hash}`)
    }
  }

  const isHome = location.pathname === '/'
  const isServices = location.pathname.startsWith('/services')
  const isAssistant = location.pathname === '/assistant'

  const displayName =
    user?.displayName ||
    user?.fullName ||
    (user?.email ? user.email.split('@')[0] : 'Tài khoản')
  const initial = displayName.charAt(0).toUpperCase()

  return (
    <>
      <header className="home-header">
        <div className="home-container home-header__inner">
          <Link
            to="/"
            className="home-header__logo"
            onClick={handleHomeClick}
            aria-label="Trang chủ Lucky Repairment"
          >
            <Logo />
          </Link>

          <nav className="home-nav" aria-label="Điều hướng chính">
            <Link
              to="/"
              className={`home-nav__link ${isHome ? 'home-nav__link--active' : ''}`}
              onClick={handleHomeClick}
            >
              Trang chủ
            </Link>

            <Link
              to="/services"
              className={`home-nav__link ${isServices ? 'home-nav__link--active' : ''}`}
            >
              Dịch vụ
            </Link>

            <Link
              to="/assistant"
              className={`home-nav__link ${isAssistant ? 'home-nav__link--active' : ''}`}
            >
              Trợ lý AI
            </Link>

            <a
              href="/#process"
              className="home-nav__link"
              onClick={(e) => handleAnchorClick(e, 'process')}
            >
              Quy trình
            </a>

            <a
              href="/#pricing"
              className="home-nav__link"
              onClick={(e) => handleAnchorClick(e, 'pricing')}
            >
              Bảng giá
            </a>

            <a
              href="/#contact"
              className="home-nav__link"
              onClick={(e) => handleAnchorClick(e, 'contact')}
            >
              Liên hệ
            </a>
          </nav>

          <div className="home-header__actions">
            <Link
              to="/cart"
              className={`home-cart-link ${location.pathname === '/cart' ? 'home-cart-link--active' : ''}`}
              aria-label={`Giỏ dịch vụ (${totalItems})`}
            >
              <i className="fa-solid fa-cart-shopping" aria-hidden="true" />
              {totalItems > 0 && <span className="home-cart-badge">{totalItems}</span>}
            </Link>

            {user ? (
              <div
                className="home-user-dropdown-wrapper"
                ref={dropdownRef}
                onMouseEnter={handleMouseEnter}
                onMouseLeave={handleMouseLeave}
              >
                <button
                  type="button"
                  className="home-user-trigger"
                  onClick={handleTriggerClick}
                  aria-expanded={dropdownOpen}
                  aria-haspopup="true"
                  aria-label="Mở menu tài khoản"
                >
                  <span className="home-user-avatar" aria-hidden="true">
                    {initial}
                  </span>
                  <span className="home-user-name">{displayName}</span>
                  <i
                    className={`fa-solid fa-chevron-down home-user-chevron ${dropdownOpen ? 'home-user-chevron--open' : ''}`}
                    aria-hidden="true"
                  />
                </button>

                {dropdownOpen && (
                  <div
                    className="home-user-dropdown"
                    role="menu"
                    onMouseEnter={handleMouseEnter}
                    onMouseLeave={handleMouseLeave}
                  >
                    <div className="home-user-dropdown__inner">
                      <div className="home-user-dropdown__header">
                        <span className="home-user-dropdown__avatar">{initial}</span>
                        <div className="home-user-dropdown__meta">
                          <strong className="home-user-dropdown__name">{displayName}</strong>
                          <span className="home-user-dropdown__email">
                            {user.email || 'Khách hàng'}
                          </span>
                        </div>
                      </div>

                      <div className="home-user-dropdown__menu">
                        {user.role !== 'repairman' && (
                          <Link
                            to="/customer"
                            className="home-user-dropdown__item"
                            onClick={() => setDropdownOpen(false)}
                            role="menuitem"
                          >
                            <i className="fa-solid fa-star" aria-hidden="true" />
                            <span>Đơn hàng &amp; điểm thưởng</span>
                          </Link>
                        )}

                        <Link
                          to="/profile"
                          className="home-user-dropdown__item"
                          onClick={() => setDropdownOpen(false)}
                          role="menuitem"
                        >
                          <i className="fa-solid fa-user" aria-hidden="true" />
                          <span>Tài khoản</span>
                        </Link>

                        {user.role === 'admin' && (
                          <Link
                            to="/admin"
                            className="home-user-dropdown__item"
                            onClick={() => setDropdownOpen(false)}
                            role="menuitem"
                          >
                            <i className="fa-solid fa-gauge-high" aria-hidden="true" />
                            <span>Quản trị</span>
                          </Link>
                        )}

                        {user.role === 'repairman' && (
                          <Link
                            to="/repairman"
                            className="home-user-dropdown__item"
                            onClick={() => setDropdownOpen(false)}
                            role="menuitem"
                          >
                            <i className="fa-solid fa-wrench" aria-hidden="true" />
                            <span>Bàn làm việc thợ</span>
                          </Link>
                        )}

                        <div className="home-user-dropdown__divider" />

                        <button
                          type="button"
                          className="home-user-dropdown__item home-user-dropdown__item--danger"
                          onClick={() => {
                            setDropdownOpen(false)
                            logout()
                          }}
                          role="menuitem"
                        >
                          <i className="fa-solid fa-arrow-right-from-bracket" aria-hidden="true" />
                          <span>Đăng xuất</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="home-auth-btns">
                <Link to="/login" className="btn btn--ghost btn--sm">
                  Đăng nhập
                </Link>
                <Link to="/register" className="btn btn--primary btn--sm">
                  Đăng ký
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>
    </>
  )
}
