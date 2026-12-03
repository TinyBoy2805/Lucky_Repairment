import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import Field from '../components/Field.jsx'
import PasswordField from '../components/PasswordField.jsx'
import OtpInput from '../components/OtpInput.jsx'
import { useAuth } from '../context/useAuth.js'
import { authErrorMessage } from '../lib/authErrors.js'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function Login() {
  const {
    user,
    login,
    loginWithGoogle,
    loginWithFacebook,
    pendingTwoFactor,
    requestLoginOtp,
    verifyLoginOtp,
    cancelTwoFactor,
  } = useAuth()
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

  // Bước xác thực 2FA
  const [otp, setOtp] = useState('')
  const [otpBusy, setOtpBusy] = useState(false)
  const [otpError, setOtpError] = useState('')
  const [otpNotice, setOtpNotice] = useState('')
  const [cooldown, setCooldown] = useState(0)
  const otpSentRef = useRef(false)

  const update = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }))
    setErrors((prev) => ({ ...prev, [name]: undefined, general: undefined }))
  }

  const resetOtpState = () => {
    setOtp('')
    setOtpError('')
    setOtpNotice('')
    setCooldown(0)
  }

  const sendLoginOtp = useCallback(async () => {
    setOtpBusy(true)
    setOtpError('')
    setOtpNotice('')
    try {
      const data = await requestLoginOtp()
      setOtpNotice(
        `Mã xác thực đã được gửi tới ${
          data.maskedEmail || 'email của bạn'
        }.`,
      )
      setCooldown(Number(data.resendAfter) || 60)
    } catch (error) {
      setOtpError(error?.message || 'Không gửi được mã xác thực.')
    } finally {
      setOtpBusy(false)
    }
  }, [requestLoginOtp])

  // Tự gửi mã một lần khi bước 2FA xuất hiện (chưa có challenge).
  useEffect(() => {
    if (!pendingTwoFactor) {
      otpSentRef.current = false
      return
    }

    if (pendingTwoFactor.challengeId) {
      otpSentRef.current = true
      return
    }

    if (otpSentRef.current) return
    otpSentRef.current = true
    sendLoginOtp()
  }, [pendingTwoFactor, sendLoginOtp])

  // Đếm ngược nút gửi lại mã
  useEffect(() => {
    if (cooldown <= 0) return undefined
    const timer = setInterval(
      () => setCooldown((prev) => (prev <= 1 ? 0 : prev - 1)),
      1000,
    )
    return () => clearInterval(timer)
  }, [cooldown])

  if (user) {
    return <Navigate to={returnTo} replace />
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

    resetOtpState()
    setBusy(true)
    try {
      const result = await login(email, form.password, form.remember)
      if (result?.requiresOtp) return
      navigate(returnTo, { replace: true })
    } catch (error) {
      console.error('[login]', error)
      setErrors({ general: authErrorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const handleGoogle = async () => {
    resetOtpState()
    setBusy(true)
    try {
      const result = await loginWithGoogle()
      if (result?.requiresOtp) return
      navigate(returnTo, { replace: true })
    } catch (error) {
      console.error('[login-google]', error)
      setErrors({ general: authErrorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const handleFacebook = async () => {
    resetOtpState()
    setBusy(true)
    try {
      const result = await loginWithFacebook()
      if (result?.requiresOtp) return
      navigate(returnTo, { replace: true })
    } catch (error) {
      console.error('[login-facebook]', error)
      setErrors({ general: authErrorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const handleVerifyOtp = async (event) => {
    event.preventDefault()

    if (!pendingTwoFactor?.challengeId) {
      setOtpError('Chưa có mã xác thực. Vui lòng bấm "Gửi lại mã".')
      return
    }
    if (otp.length !== 6) {
      setOtpError('Vui lòng nhập đủ 6 chữ số.')
      return
    }

    setOtpBusy(true)
    setOtpError('')
    try {
      await verifyLoginOtp(pendingTwoFactor.challengeId, otp)
      navigate(returnTo, { replace: true })
    } catch (error) {
      setOtpError(error?.message || 'Mã xác thực không đúng.')
    } finally {
      setOtpBusy(false)
    }
  }

  const handleResend = async () => {
    if (cooldown > 0 || otpBusy) return
    setOtp('')
    await sendLoginOtp()
  }

  const handleCancelOtp = async () => {
    await cancelTwoFactor()
    resetOtpState()
  }

  if (pendingTwoFactor) {
    return (
      <>
        <header className="auth__header">
          <h1>Xác thực 2 lớp</h1>
          <p>
            Nhập mã 6 chữ số đã gửi tới{' '}
            {pendingTwoFactor.maskedEmail || 'email của bạn'} để hoàn tất đăng
            nhập.
          </p>
        </header>

        <form className="form" onSubmit={handleVerifyOtp} noValidate>
          {otpError && (
            <div className="alert alert--error" role="alert">
              <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
              <span>{otpError}</span>
            </div>
          )}
          {otpNotice && !otpError && (
            <div className="alert alert--info" role="status">
              <i className="fa-solid fa-circle-info" aria-hidden="true" />
              <span>{otpNotice}</span>
            </div>
          )}
          {pendingTwoFactor.devCode && (
            <p className="form__hint">
              Mã thử nghiệm (dev): <strong>{pendingTwoFactor.devCode}</strong>
            </p>
          )}

          <OtpInput
            id="login-otp"
            value={otp}
            onChange={(value) => {
              setOtp(value)
              setOtpError('')
            }}
            disabled={otpBusy}
            autoFocus
          />

          <button
            className="btn btn--primary btn--block"
            type="submit"
            disabled={otpBusy || otp.length !== 6}
          >
            {otpBusy ? 'Đang xác thực…' : 'Xác thực'}
          </button>

          <div className="form__meta">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={handleResend}
              disabled={otpBusy || cooldown > 0}
            >
              <i className="fa-solid fa-rotate" aria-hidden="true" />
              {cooldown > 0 ? `Gửi lại sau ${cooldown}s` : 'Gửi lại mã'}
            </button>
            <button
              type="button"
              className="form__link form__link--button"
              onClick={handleCancelOtp}
              disabled={otpBusy}
            >
              Huỷ và đăng xuất
            </button>
          </div>
        </form>
      </>
    )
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
