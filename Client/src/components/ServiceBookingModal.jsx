import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/useAuth.js'
import { mlApi } from '../lib/ml.js'
import { servicesApi } from '../lib/services.js'

const CATEGORY_LABEL = {
  electric: 'Điện',
  water: 'Nước',
}

const TIME_SLOTS = [
  '08:00 - 10:00 (Sáng)',
  '10:00 - 12:00 (Trưa)',
  '14:00 - 16:00 (Chiều)',
  '16:00 - 18:00 (Chiều muộn)',
  '18:00 - 20:00 (Tối)',
]

export default function ServiceBookingModal({ service, isOpen, onClose, onSuccess }) {
  const { user } = useAuth()

  const dialogRef = useRef(null)

  const [urgent, setUrgent] = useState(true)
  const [appointmentDate, setAppointmentDate] = useState('Hôm nay')
  const [appointmentTime, setAppointmentTime] = useState(TIME_SLOTS[0])

  const [form, setForm] = useState({
    customerName: user?.displayName || user?.fullName || '',
    phone: user?.phone || '',
    address: '',
    issue: '',
    notes: '',
  })

  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [createdRequest, setCreatedRequest] = useState(null)
  const [submitError, setSubmitError] = useState('')
  const [selectedService, setSelectedService] = useState(service)
  const [hint, setHint] = useState(null)
  const [hintDismissedFor, setHintDismissedFor] = useState('')

  useEffect(() => {
    setSelectedService(service)
    setHint(null)
    setHintDismissedFor('')
  }, [isOpen, service])

  useEffect(() => {
    if (!isOpen || !user || !selectedService) return undefined

    const text = form.issue.trim()
    if (text.length < 8 || text === hintDismissedFor || busy) {
      setHint(null)
      return undefined
    }

    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const result = await mlApi.classify({
          text,
          selectedCategory: selectedService.category,
          excludeServiceId: selectedService.id,
        })
        if (cancelled) return
        if (result?.mismatch && result.recommendations?.length) {
          setHint(result)
        } else {
          setHint(null)
        }
      } catch {
        if (!cancelled) setHint(null)
      }
    }, 700)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [isOpen, user, selectedService, form.issue, hintDismissedFor, busy])

  const handleClose = () => {
    setCreatedRequest(null)
    setSubmitError('')
    onClose()
  }

  // Khoá scroll body, đóng bằng Escape, đưa focus vào dialog khi mở
  useEffect(() => {
    if (!isOpen) return undefined

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') handleClose()
    }
    document.addEventListener('keydown', handleKeyDown)

    const focusTimer = setTimeout(() => dialogRef.current?.focus(), 0)

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      clearTimeout(focusTimer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  if (!isOpen || !service) return null

  const update = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }))
    setErrors((prev) => (prev[name] ? { ...prev, [name]: undefined } : prev))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()

    if (!user) {
      setSubmitError('Vui lòng đăng nhập để gửi yêu cầu đặt lịch sửa chữa.')
      return
    }

    const nextErrors = {}
    if (!form.customerName.trim()) nextErrors.customerName = 'Vui lòng nhập họ và tên của bạn.'
    if (!form.phone.trim()) nextErrors.phone = 'Vui lòng nhập số điện thoại để thợ liên hệ.'
    if (!form.address.trim()) nextErrors.address = 'Vui lòng nhập địa chỉ cần sửa chữa.'
    if (!form.issue.trim()) nextErrors.issue = 'Vui lòng mô tả sơ lược tình trạng hư hỏng.'

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setBusy(true)
    setSubmitError('')

    try {
      const payload = {
        serviceId: selectedService.id,
        serviceName: selectedService.title,
        device: selectedService.categoryName,
        customerName: form.customerName.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        issue: form.issue.trim(),
        notes: form.notes.trim(),
        estimatedPrice: selectedService.startingPrice,
        appointmentDate: urgent ? 'Hôm nay (Cấp tốc)' : appointmentDate,
        appointmentTime: urgent ? 'Có mặt sau 15–30 phút' : appointmentTime,
      }

      const res = await servicesApi.book(payload)
      setCreatedRequest(res.request)
      if (onSuccess) onSuccess(res.request)
    } catch (err) {
      setSubmitError(err.message || 'Không thể gửi yêu cầu đặt lịch. Vui lòng thử lại.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="booking-modal-backdrop" onClick={handleClose}>
      <div
        className={`booking-modal${selectedService?.category === 'water' ? ' booking-modal--water' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-modal-title"
        ref={dialogRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="booking-modal__close"
          onClick={handleClose}
          aria-label="Đóng"
        >
          <i className="fa-solid fa-xmark" aria-hidden="true" />
        </button>

        {!user ? (
          <div className="booking-login">
            <span className="booking-login__icon">
              <i className="fa-solid fa-lock" aria-hidden="true" />
            </span>
            <h3 className="booking-login__title" id="booking-modal-title">
              Cần đăng nhập
            </h3>
            <p className="booking-login__text">
              Đăng nhập để đặt lịch và theo dõi yêu cầu sửa chữa.
            </p>
            <div className="booking-login__actions">
              <Link
                to="/login"
                state={{ returnTo: window.location.pathname }}
                className="btn btn--primary btn--block"
                onClick={handleClose}
              >
                Đăng nhập
              </Link>
              <Link
                to="/register"
                state={{ returnTo: window.location.pathname }}
                className="btn btn--outline btn--block"
                onClick={handleClose}
              >
                Tạo tài khoản
              </Link>
            </div>
          </div>
        ) : createdRequest ? (
          <div className="booking-success">
            <span className="booking-success__icon">
              <i className="fa-solid fa-circle-check" aria-hidden="true" />
            </span>
            <h3 className="booking-success__title" id="booking-modal-title">
              Đã gửi yêu cầu
            </h3>
            <p className="booking-success__text">
              Yêu cầu #{createdRequest.id} đã được ghi nhận, thợ sẽ gọi bạn trong 5 phút.
            </p>
            <div className="booking-success__actions">
              <button type="button" className="btn btn--primary" onClick={handleClose}>
                Hoàn tất
              </button>
              <Link to="/customer" className="btn btn--outline" onClick={handleClose}>
                Theo dõi yêu cầu
              </Link>
            </div>
          </div>
        ) : (
          <>
            <header className="booking-modal__head">
              <span className="booking-modal__eyebrow">Đặt lịch sửa chữa</span>
              <h3 className="booking-modal__title" id="booking-modal-title">
                {selectedService.title}
              </h3>
              <div className="booking-modal__meta">
                <span>
                  Giá tham khảo <strong>{selectedService.priceDisplay}</strong>
                </span>
                <span>Bảo hành {selectedService.warranty}</span>
              </div>
            </header>

            <div className="booking-modal__body">
              {submitError && (
                <div className="alert alert--error" role="alert">
                  <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
                  <span>{submitError}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="booking-form">
                <div className="booking-form__grid">
                  <div className="field">
                    <label htmlFor="customerName">Họ và tên *</label>
                    <div className="field__control">
                      <input
                        id="customerName"
                        type="text"
                        placeholder="Nguyễn Văn A"
                        value={form.customerName}
                        onChange={(e) => update('customerName', e.target.value)}
                      />
                    </div>
                    {errors.customerName && (
                      <span className="field__error">{errors.customerName}</span>
                    )}
                  </div>

                  <div className="field">
                    <label htmlFor="servicePhone">Số điện thoại *</label>
                    <div className="field__control">
                      <input
                        id="servicePhone"
                        type="tel"
                        placeholder="0912 345 678"
                        value={form.phone}
                        onChange={(e) => update('phone', e.target.value)}
                      />
                    </div>
                    {errors.phone && <span className="field__error">{errors.phone}</span>}
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="serviceAddress">Địa chỉ sửa chữa *</label>
                  <div className="field__control">
                    <input
                      id="serviceAddress"
                      type="text"
                      placeholder="Số nhà, đường, phường/xã, quận/huyện"
                      value={form.address}
                      onChange={(e) => update('address', e.target.value)}
                    />
                  </div>
                  {errors.address && <span className="field__error">{errors.address}</span>}
                </div>

                <div className="booking-time-picker">
                  <span className="booking-time-picker__label">Thời gian thợ đến</span>
                  <div className="booking-toggle">
                    <button
                      type="button"
                      className={`booking-toggle__btn ${urgent ? 'is-active' : ''}`}
                      aria-pressed={urgent}
                      onClick={() => setUrgent(true)}
                    >
                      Cần thợ gấp
                    </button>
                    <button
                      type="button"
                      className={`booking-toggle__btn ${!urgent ? 'is-active' : ''}`}
                      aria-pressed={!urgent}
                      onClick={() => setUrgent(false)}
                    >
                      Hẹn ngày khác
                    </button>
                  </div>

                  {!urgent && (
                    <div className="booking-time">
                      <div className="field">
                        <label htmlFor="bookingDate">Ngày</label>
                        <div className="field__control">
                          <select
                            id="bookingDate"
                            value={appointmentDate}
                            onChange={(e) => setAppointmentDate(e.target.value)}
                          >
                            <option value="Hôm nay">Hôm nay</option>
                            <option value="Ngày mai">Ngày mai</option>
                            <option value="Ngày kia">Ngày kia</option>
                            <option value="Cuối tuần này">Cuối tuần này</option>
                          </select>
                        </div>
                      </div>

                      <div className="field">
                        <label htmlFor="bookingTime">Khung giờ</label>
                        <div className="field__control">
                          <select
                            id="bookingTime"
                            value={appointmentTime}
                            onChange={(e) => setAppointmentTime(e.target.value)}
                          >
                            {TIME_SLOTS.map((slot) => (
                              <option key={slot} value={slot}>
                                {slot}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="serviceIssue">Ghi chú / mô tả sự cố *</label>
                  <div className="field__control">
                    <textarea
                      id="serviceIssue"
                      rows="3"
                      placeholder="VD: Bị nhảy át liên tục khi bật bình nóng lạnh…"
                      value={form.issue}
                      onChange={(e) => update('issue', e.target.value)}
                    />
                  </div>
                  {errors.issue && <span className="field__error">{errors.issue}</span>}
                </div>

                {hint?.mismatch && hint.recommendations.length > 0 && (
                  <div className="booking-hint" role="status">
                    <p className="booking-hint__text">
                      <i className="fa-solid fa-circle-info" aria-hidden="true" />
                      <span>
                        Sự cố có vẻ thuộc nhóm{' '}
                        <strong>
                          {CATEGORY_LABEL[hint.issueCategory] || hint.issueCategory}
                        </strong>
                        . Chọn đúng dịch vụ?
                      </span>
                    </p>

                    <ul className="booking-hint__list">
                      {hint.recommendations.map((item) => (
                        <li key={item.id} className="booking-hint__item">
                          <span className="booking-hint__name">{item.title}</span>
                          <button
                            type="button"
                            className="btn btn--outline btn--sm"
                            onClick={() => {
                              setSelectedService(item)
                              setHint(null)
                              setHintDismissedFor('')
                            }}
                          >
                            Chọn
                          </button>
                        </li>
                      ))}
                    </ul>

                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => {
                        setHintDismissedFor(form.issue.trim())
                        setHint(null)
                      }}
                    >
                      Giữ dịch vụ này
                    </button>
                  </div>
                )}

                <div className="booking-form__actions">
                  <button
                    type="button"
                    className="btn btn--outline"
                    onClick={handleClose}
                    disabled={busy}
                  >
                    Đóng
                  </button>
                  <button type="submit" className="btn btn--primary" disabled={busy}>
                    {busy ? 'Đang gửi…' : 'Xác nhận đặt lịch'}
                  </button>
                </div>
              </form>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
