import { useState } from 'react'
import { Link } from 'react-router-dom'
import Field from '../components/Field.jsx'
import { useAuth } from '../context/useAuth.js'
import { authErrorMessage } from '../lib/authErrors.js'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function ForgotPassword() {
  const { resetPassword } = useAuth()

  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (event) => {
    event.preventDefault()

    const value = email.trim()

    if (!value) {
      setError('Vui lòng nhập email.')
      return
    }
    if (!EMAIL_PATTERN.test(value)) {
      setError('Email không hợp lệ.')
      return
    }

    setBusy(true)
    try {
      await resetPassword(value)
      setError('')
      setSent(true)
    } catch (err) {
      console.error('[forgot-password]', err)
      setError(authErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Link className="auth__back" to="/login">
        <i className="fa-solid fa-arrow-left" aria-hidden="true" />
        Quay lại đăng nhập
      </Link>

      <header className="auth__header">
        <h1>Quên mật khẩu?</h1>
        <p>Nhập email đã đăng ký để nhận liên kết đặt lại mật khẩu.</p>
      </header>

      {sent ? (
        <>
          <div className="alert alert--success" role="status">
            <i className="fa-solid fa-circle-check" aria-hidden="true" />
            <span>
              Đã gửi liên kết đặt lại mật khẩu tới <strong>{email}</strong>.
            </span>
          </div>

          <p className="auth__alt">
            Không nhận được email?{' '}
            <a
              className="form__link"
              href="#resend"
              onClick={(e) => {
                e.preventDefault()
                setSent(false)
              }}
            >
              Gửi lại
            </a>
          </p>
        </>
      ) : (
        <>
          <form className="form" onSubmit={handleSubmit} noValidate>
            <Field
              id="forgot-email"
              label="Email"
              type="email"
              name="email"
              placeholder="you@example.com"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                setError('')
              }}
              error={error}
            />

            <button
              className="btn btn--primary btn--block"
              type="submit"
              disabled={busy}
            >
              {busy ? 'Đang gửi...' : 'Gửi liên kết đặt lại'}
            </button>
          </form>

          <p className="auth__alt">
            Đã nhớ mật khẩu? <Link to="/login">Đăng nhập</Link>
          </p>
        </>
      )}
    </>
  )
}
