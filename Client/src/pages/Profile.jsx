import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/useAuth.js'
import Field from '../components/Field.jsx'
import { api } from '../lib/api.js'
import { getToken } from '../lib/firebase.js'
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

    setBusy(true)
    try {
      const token = await getToken()
      const { user: updated } = await api.post(
        '/api/auth/profile',
        { name: form.name.trim(), phone: form.phone.trim() },
        token,
      )
      updateUser(updated)
      setSuccess('Đã lưu thay đổi thông tin cá nhân.')
    } catch (submitError) {
      setError(submitError.message || 'Cập nhật thất bại. Vui lòng thử lại.')
    } finally {
      setBusy(false)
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

            <div className="form__actions">
              <button type="submit" className="btn btn--primary" disabled={busy}>
                <i className="fa-solid fa-check" aria-hidden="true" />
                {busy ? 'Đang cập nhật…' : 'Lưu'}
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
