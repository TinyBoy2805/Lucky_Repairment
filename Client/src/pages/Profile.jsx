import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/useAuth.js'
import Field from '../components/Field.jsx'
import OtpInput from '../components/OtpInput.jsx'
import { api } from '../lib/api.js'
import { getToken } from '../lib/firebase.js'
import { otpApi } from '../lib/otp.js'
import { loyaltyApi } from '../lib/loyalty.js'
import { fmtDate } from '../lib/format.js'
import { homeFor, ROLE_LABEL } from '../lib/roles.js'

export default function Profile() {
  const { user, updateUser, resendVerificationEmail, refreshEmailVerification } =
    useAuth()

  const [form, setForm] = useState({
    name: user?.displayName || user?.fullName || '',
    phone: user?.phone || '',
  })
  const [loyaltyPoints, setLoyaltyPoints] = useState(0)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')
  const [verifyBusy, setVerifyBusy] = useState(false)
  const [verifyNotice, setVerifyNotice] = useState('')

  // OTP khi đổi số điện thoại
  const [phoneOtp, setPhoneOtp] = useState(null)
  const [phoneCode, setPhoneCode] = useState('')
  const [phoneOtpBusy, setPhoneOtpBusy] = useState(false)
  const [phoneOtpNotice, setPhoneOtpNotice] = useState('')

  // OTP bật/tắt 2FA
  const [twoFactorStep, setTwoFactorStep] = useState(null) // enable | disable
  const [twoFactorChallenge, setTwoFactorChallenge] = useState(null)
  const [twoFactorCode, setTwoFactorCode] = useState('')
  const [twoFactorBusy, setTwoFactorBusy] = useState(false)
  const [twoFactorNotice, setTwoFactorNotice] = useState('')
  const [twoFactorError, setTwoFactorError] = useState('')

  useEffect(() => {
    if (!user) return
    loyaltyApi
      .getPoints()
      .then((res) => {
        const pts = Number(res?.points ?? res?.loyalty?.points ?? res?.data?.points ?? 0)
        setLoyaltyPoints(pts)
      })
      .catch(() => {})
  }, [user])

  const update = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }))
    setErrors((prev) => (prev[name] ? { ...prev, [name]: undefined } : prev))

    if (name === 'phone') {
      setPhoneOtp(null)
      setPhoneCode('')
      setPhoneOtpNotice('')
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setSuccess('')
    setError('')

    const nextErrors = {}
    if (!form.name.trim()) nextErrors.name = 'Vui lòng nhập họ và tên.'
    if (!form.phone.trim()) nextErrors.phone = 'Vui lòng nhập số điện thoại.'

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    const nextPhone = form.phone.trim()
    const currentPhone = String(user?.phone ?? '').trim()
    const phoneChanged = Boolean(
      currentPhone && nextPhone && nextPhone !== currentPhone,
    )

    // Bước 1: đổi SĐT → gửi OTP trước, chưa lưu.
    if (phoneChanged && !phoneOtp) {
      setPhoneOtpBusy(true)
      try {
        const challenge = await otpApi.request('change_phone', {
          phone: nextPhone,
        })
        setPhoneOtp(challenge)
        setPhoneCode('')
        setPhoneOtpNotice(
          `Mã xác thực đã được gửi tới ${
            challenge.maskedEmail || user?.email || 'email của bạn'
          }. Nhập mã để hoàn tất đổi số điện thoại.`,
        )
      } catch (requestError) {
        setError(requestError.message || 'Không gửi được mã xác thực.')
      } finally {
        setPhoneOtpBusy(false)
      }
      return
    }

    // Bước 2: đã có OTP → bắt buộc nhập đủ mã.
    if (phoneChanged && phoneCode.replace(/\D/g, '').length !== 6) {
      setError('Vui lòng nhập đủ 6 chữ số xác thực để đổi số điện thoại.')
      return
    }

    setBusy(true)
    try {
      const token = await getToken()
      const payload = { name: form.name.trim(), phone: nextPhone }

      if (phoneChanged) {
        payload.challengeId = phoneOtp.challengeId
        payload.code = phoneCode
      }

      const { user: updated } = await api.post(
        '/api/auth/profile',
        payload,
        token,
      )
      updateUser(updated)
      setPhoneOtp(null)
      setPhoneCode('')
      setPhoneOtpNotice('')
      setSuccess('Đã lưu thay đổi thông tin cá nhân.')
    } catch (submitError) {
      if (submitError.code === 'OTP_REQUIRED') {
        setPhoneOtp(null)
        setPhoneCode('')
        setError('Phiên xác thực đã hết. Vui lòng bấm Lưu để nhận mã mới.')
      } else {
        setError(submitError.message || 'Cập nhật thất bại. Vui lòng thử lại.')
      }
    } finally {
      setBusy(false)
    }
  }

  const handleResendPhoneOtp = async () => {
    if (phoneOtpBusy) return
    setPhoneOtpBusy(true)
    setPhoneOtpNotice('')
    setError('')
    try {
      const challenge = await otpApi.request('change_phone', {
        phone: form.phone.trim(),
      })
      setPhoneOtp(challenge)
      setPhoneCode('')
      setPhoneOtpNotice(
        `Đã gửi lại mã tới ${challenge.maskedEmail || user?.email || 'email của bạn'}.`,
      )
    } catch (requestError) {
      setError(requestError.message || 'Không gửi lại được mã xác thực.')
    } finally {
      setPhoneOtpBusy(false)
    }
  }

  const resetTwoFactor = () => {
    setTwoFactorStep(null)
    setTwoFactorChallenge(null)
    setTwoFactorCode('')
  }

  const handleTwoFactorStart = async () => {
    const enabling = !user?.twoFactorEnabled
    setTwoFactorBusy(true)
    setTwoFactorError('')
    setTwoFactorNotice('')
    try {
      const challenge = await otpApi.request(
        enabling ? 'enable_2fa' : 'disable_2fa',
      )
      setTwoFactorStep(enabling ? 'enable' : 'disable')
      setTwoFactorChallenge(challenge)
      setTwoFactorCode('')
    } catch (requestError) {
      setTwoFactorError(
        requestError.message || 'Không gửi được mã xác thực.',
      )
    } finally {
      setTwoFactorBusy(false)
    }
  }

  const handleTwoFactorConfirm = async (event) => {
    event.preventDefault()

    if (twoFactorCode.replace(/\D/g, '').length !== 6) {
      setTwoFactorError('Vui lòng nhập đủ 6 chữ số.')
      return
    }
    if (!twoFactorChallenge?.challengeId) {
      setTwoFactorError('Chưa có mã xác thực. Vui lòng thử lại.')
      return
    }

    setTwoFactorBusy(true)
    setTwoFactorError('')
    try {
      const action =
        twoFactorStep === 'enable' ? otpApi.enable : otpApi.disable
      const { user: updated } = await action(
        twoFactorChallenge.challengeId,
        twoFactorCode,
      )
      updateUser(updated)
      setSuccess(
        twoFactorStep === 'enable'
          ? 'Đã bật xác thực 2 lớp.'
          : 'Đã tắt xác thực 2 lớp.',
      )
      resetTwoFactor()
    } catch (confirmError) {
      setTwoFactorError(
        confirmError.message || 'Không xác thực được mã. Vui lòng thử lại.',
      )
    } finally {
      setTwoFactorBusy(false)
    }
  }

  if (!user) return null

  const handleResend = async () => {
    setVerifyBusy(true)
    setVerifyNotice('')
    try {
      await resendVerificationEmail()
      setVerifyNotice(
        'Đã gửi lại email xác nhận. Vui lòng kiểm tra hộp thư (kể cả mục Spam).',
      )
    } catch (resentError) {
      setVerifyNotice(resentError?.message || 'Không gửi được email xác nhận.')
    } finally {
      setVerifyBusy(false)
    }
  }

  const handleRefreshVerification = async () => {
    setVerifyNotice('')
    try {
      const verified = await refreshEmailVerification()
      setVerifyNotice(
        verified
          ? 'Email đã được xác nhận. Cảm ơn bạn!'
          : 'Email chưa được xác nhận. Hãy bấm liên kết trong email rồi thử lại.',
      )
    } catch (refreshError) {
      setVerifyNotice(
        refreshError?.message || 'Không kiểm tra được trạng thái xác nhận.',
      )
    }
  }

  const displayName =
    user.displayName ||
    user.fullName ||
    (user.email ? user.email.split('@')[0] : 'Người dùng')
  const initial = displayName.charAt(0).toUpperCase()
  const roleLabel = ROLE_LABEL[user.role] || 'Khách hàng'

  return (
    <div className="page">
      <Link to={homeFor(user.role)} className="detail-back">
        <i className="fa-solid fa-arrow-left" aria-hidden="true" />
        Về trang chủ
      </Link>

      <header className="profile-hero">
        <span className="profile-hero__avatar" aria-hidden="true">
          {initial}
        </span>

        <div className="profile-hero__identity">
          <h1>{displayName}</h1>
          <p>{user.email || 'Chưa cập nhật email'}</p>
        </div>

        <div className="profile-hero__chips">
          <span className="profile-hero__role">{roleLabel}</span>
          <span
            className={`profile-hero__verify ${
              user.emailVerified ? 'is-ok' : 'is-pending'
            }`}
          >
            <i
              className={`fa-solid ${
                user.emailVerified ? 'fa-circle-check' : 'fa-triangle-exclamation'
              }`}
              aria-hidden="true"
            />
            {user.emailVerified ? 'Email đã xác nhận' : 'Email chưa xác nhận'}
          </span>
        </div>
      </header>

      {error && (
        <div className="alert alert--error" role="alert">
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="alert alert--success" role="status">
          <i className="fa-solid fa-circle-check" aria-hidden="true" />
          <span>{success}</span>
        </div>
      )}

      <div className="profile-grid">
        <section className="card">
          <h2 className="card__title">Thông tin cá nhân</h2>

          <form onSubmit={handleSubmit} className="form" noValidate>
            <Field
              id="profile-name"
              label="Họ tên *"
              name="name"
              placeholder="VD: Nguyễn Văn A"
              value={form.name}
              onChange={(event) => update('name', event.target.value)}
              error={errors.name}
            />

            <Field
              id="profile-phone"
              label="Số điện thoại *"
              name="phone"
              type="tel"
              placeholder="VD: 0912 345 678"
              value={form.phone}
              onChange={(event) => update('phone', event.target.value)}
              error={errors.phone}
            />

            {phoneOtp && (
              <div className="otp-block">
                {phoneOtpNotice && (
                  <div className="alert alert--info" role="status">
                    <i className="fa-solid fa-circle-info" aria-hidden="true" />
                    <span>{phoneOtpNotice}</span>
                  </div>
                )}
                {phoneOtp.devCode && (
                  <p className="form__hint">
                    Mã thử nghiệm (dev): <strong>{phoneOtp.devCode}</strong>
                  </p>
                )}
                <OtpInput
                  id="profile-phone-otp"
                  value={phoneCode}
                  onChange={setPhoneCode}
                  disabled={busy || phoneOtpBusy}
                  autoFocus
                />
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={handleResendPhoneOtp}
                  disabled={busy || phoneOtpBusy}
                >
                  <i className="fa-solid fa-rotate" aria-hidden="true" />
                  {phoneOtpBusy ? 'Đang gửi…' : 'Gửi lại mã'}
                </button>
              </div>
            )}

            <div className="form__actions">
              <button type="submit" className="btn btn--primary" disabled={busy}>
                <i className="fa-solid fa-check" aria-hidden="true" />
                {busy
                  ? 'Đang cập nhật…'
                  : phoneOtp
                    ? 'Xác nhận & lưu'
                    : 'Lưu'}
              </button>
            </div>
          </form>
        </section>

        <div className="profile-side">
          <section className="card">
            <h2 className="card__title">Tài khoản</h2>

            <dl className="info-list">
              <div className="info-row">
                <dt>Mã tài khoản</dt>
                <dd className="info-mono">{user.uid || '—'}</dd>
              </div>
              <div className="info-row">
                <dt>Vai trò</dt>
                <dd>{roleLabel}</dd>
              </div>
              <div className="info-row">
                <dt>Ngày tạo</dt>
                <dd>{fmtDate(user.createdAt) || '—'}</dd>
              </div>
            </dl>
          </section>

          <section className="card">
            <h2 className="card__title">Xác thực 2 lớp</h2>

            <p className="form__hint">
              Khi bật, mỗi lần đăng nhập bạn cần nhập thêm mã 6 số gửi tới email.
            </p>

            <p className="profile-email">
              <i
                className={`fa-solid ${
                  user.twoFactorEnabled ? 'fa-shield-halved' : 'fa-shield'
                }`}
                aria-hidden="true"
              />
              {user.twoFactorEnabled ? 'Đang bật' : 'Đang tắt'}
            </p>

            {twoFactorError && (
              <div className="alert alert--error" role="alert">
                <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                <span>{twoFactorError}</span>
              </div>
            )}
            {twoFactorNotice && (
              <div className="alert alert--info" role="status">
                <i className="fa-solid fa-circle-info" aria-hidden="true" />
                <span>{twoFactorNotice}</span>
              </div>
            )}

            {!twoFactorStep ? (
              <div className="profile-actions">
                <button
                  type="button"
                  className={
                    user.twoFactorEnabled
                      ? 'btn btn--outline btn--sm'
                      : 'btn btn--primary btn--sm'
                  }
                  onClick={handleTwoFactorStart}
                  disabled={twoFactorBusy}
                >
                  <i
                    className={`fa-solid ${
                      user.twoFactorEnabled ? 'fa-toggle-off' : 'fa-toggle-on'
                    }`}
                    aria-hidden="true"
                  />
                  {twoFactorBusy
                    ? 'Đang gửi…'
                    : user.twoFactorEnabled
                      ? 'Tắt xác thực 2 lớp'
                      : 'Bật xác thực 2 lớp'}
                </button>
              </div>
            ) : (
              <form
                className="otp-block"
                onSubmit={handleTwoFactorConfirm}
                noValidate
              >
                <p className="form__hint">
                  Nhập mã đã gửi tới{' '}
                  {twoFactorChallenge?.maskedEmail || user.email || 'email của bạn'}.
                </p>
                {twoFactorChallenge?.devCode && (
                  <p className="form__hint">
                    Mã thử nghiệm (dev):{' '}
                    <strong>{twoFactorChallenge.devCode}</strong>
                  </p>
                )}
                <OtpInput
                  id="twofactor-otp"
                  value={twoFactorCode}
                  onChange={setTwoFactorCode}
                  disabled={twoFactorBusy}
                  autoFocus
                />
                <div className="form__actions">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={resetTwoFactor}
                    disabled={twoFactorBusy}
                  >
                    Huỷ
                  </button>
                  <button
                    type="submit"
                    className="btn btn--primary btn--sm"
                    disabled={
                      twoFactorBusy ||
                      twoFactorCode.replace(/\D/g, '').length !== 6
                    }
                  >
                    {twoFactorBusy ? 'Đang xác thực…' : 'Xác nhận'}
                  </button>
                </div>
              </form>
            )}
          </section>

          <section className="card">
            <h2 className="card__title">Xác nhận email</h2>

            <p className="profile-email">
              <i className="fa-solid fa-envelope" aria-hidden="true" />
              {user.email || '—'}
            </p>

            {verifyNotice && (
              <div className="alert alert--info" role="status">
                <i className="fa-solid fa-circle-info" aria-hidden="true" />
                <span>{verifyNotice}</span>
              </div>
            )}

            {!user.emailVerified ? (
              <div className="profile-actions">
                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  onClick={handleResend}
                  disabled={verifyBusy}
                >
                  <i className="fa-solid fa-paper-plane" aria-hidden="true" />
                  {verifyBusy ? 'Đang gửi…' : 'Gửi lại email'}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={handleRefreshVerification}
                >
                  <i className="fa-solid fa-rotate" aria-hidden="true" />
                  Kiểm tra lại
                </button>
              </div>
            ) : (
              <p className="form__hint">Email đã xác nhận.</p>
            )}
          </section>

          <section className="card">
            <h2 className="card__title">Điểm thưởng</h2>

            <p className="profile-points">
              <strong>{loyaltyPoints}</strong>
              điểm
            </p>
            <p className="profile-points__hint">1 điểm / 10.000₫</p>

            <Link to="/customer" className="btn btn--outline btn--sm">
              <i className="fa-solid fa-star" aria-hidden="true" />
              Xem điểm thưởng
            </Link>
          </section>
        </div>
      </div>
    </div>
  )
}
