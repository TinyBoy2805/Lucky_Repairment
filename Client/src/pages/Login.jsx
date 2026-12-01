import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import Field from '../components/Field.jsx'
import PasswordField from '../components/PasswordField.jsx'
import { useAuth } from '../context/useAuth.js'
import { authErrorMessage } from '../lib/authErrors.js'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function Login() {
  const { user, login, loginWithGoogle, loginWithFacebook } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const returnTo = location.state?.returnTo || location.state?.from || '/'

  const [form, setForm] = useState({
    email: '',
    password: '',
    remember: true,
  })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)

  if (user) {
    return <Navigate to={returnTo} replace />
  }

  const update = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }))
    setErrors((prev) => ({ ...prev, [name]: undefined, general: undefined }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    const next = {}
    const email = form.email.trim()

    if (!email) {
      next.email = 'Vui lòng nhập email.'
    } else if (!EMAIL_PATTERN.test(email)) {
      next.email = 'Email không hợp lệ.'
    }

    if (!form.password) {
      next.password = 'Vui lòng nhập mật khẩu.'
    }

    setErrors(next)
    if (Object.keys(next).length > 0) return

    setBusy(true)
    try {
      await login(email, form.password, form.remember)
      navigate(returnTo, { replace: true })
    } catch (error) {
      console.error('[login]', error)
      setErrors({ general: authErrorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const handleGoogle = async () => {
    setBusy(true)
    try {
      await loginWithGoogle()
      navigate(returnTo, { replace: true })
    } catch (error) {
      console.error('[login-google]', error)
      setErrors({ general: authErrorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const handleFacebook = async () => {
    setBusy(true)
    try {
      await loginWithFacebook()
      navigate(returnTo, { replace: true })
    } catch (error) {
      console.error('[login-facebook]', error)
      setErrors({ general: authErrorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <header className="auth__header">
        <h1>Đăng nhập</h1>
        <p>Chào mừng trở lại. Nhập tài khoản để tiếp tục.</p>
      </header>

      <form className="form" onSubmit={handleSubmit} noValidate>
        {errors.general && (
          <div className="alert alert--error" role="alert">
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
            <span>{errors.general}</span>
          </div>
        )}

        <Field
          id="login-email"
          label="Email"
          type="email"
          name="email"
          placeholder="you@example.com"
          autoComplete="email"
          value={form.email}
          onChange={(e) => update('email', e.target.value)}
          error={errors.email}
        />

        <PasswordField
          id="login-password"
          label="Mật khẩu"
          name="password"
          placeholder="••••••••"
          autoComplete="current-password"
          value={form.password}
          onChange={(e) => update('password', e.target.value)}
          error={errors.password}
        />

        <div className="form__meta">
          <label className="form__check">
            <input
              type="checkbox"
              checked={form.remember}
              onChange={(e) => update('remember', e.target.checked)}
            />
            Duy trì đăng nhập
          </label>
          <Link className="form__link" to="/forgot-password">
            Quên mật khẩu?
          </Link>
        </div>

        <button
          className="btn btn--primary btn--block"
          type="submit"
          disabled={busy}
        >
          {busy ? 'Đang đăng nhập...' : 'Đăng nhập'}
        </button>

        <div className="auth__divider">
          <span>hoặc</span>
        </div>

        <div className="auth__socials">
          <button
            className="btn btn--social"
            type="button"
            onClick={handleGoogle}
            disabled={busy}
          >
            <i className="fa-brands fa-google" aria-hidden="true" />
            Google
          </button>

          <button
            className="btn btn--social"
            type="button"
            onClick={handleFacebook}
            disabled={busy}
          >
            <i className="fa-brands fa-facebook-f" aria-hidden="true" />
            Facebook
          </button>
        </div>
      </form>

      <p className="auth__alt">
        Chưa có tài khoản? <Link to="/register">Đăng ký ngay</Link>
      </p>
    </>
  )
}
