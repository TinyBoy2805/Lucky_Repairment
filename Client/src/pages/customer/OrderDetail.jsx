import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import DashboardLayout from '../../layouts/DashboardLayout.jsx'
import { ordersApi, paymentsApi } from '../../lib/orders.js'
import { ratingsApi } from '../../lib/ratings.js'
import { fmtMoney, fmtDate, fmtDateTime } from '../../lib/format.js'

const ORDER_STATUS = {
  pending: { label: 'Chờ xác nhận', cls: 'status--pending', icon: 'fa-clock' },
  payment_verified: {
    label: 'Đã thanh toán',
    cls: 'status--assigned',
    icon: 'fa-credit-card',
  },
  confirmed: { label: 'Đã xác nhận', cls: 'status--assigned', icon: 'fa-check' },
  delivering: {
    label: 'Đang giao & lắp đặt',
    cls: 'status--in_progress',
    icon: 'fa-truck-fast',
  },
  completed: { label: 'Đã hoàn thành', cls: 'status--done', icon: 'fa-circle-check' },
  cancelled: { label: 'Đã hủy', cls: 'status--cancelled', icon: 'fa-circle-xmark' },
}

const ORDER_STEPS = [
  'pending',
  'payment_verified',
  'confirmed',
  'delivering',
  'completed',
]

const PAYMENT_METHOD_LABEL = {
  cod: 'Thanh toán khi nhận / nghiệm thu (COD)',
  momo: 'Ví điện tử MoMo (QR)',
  zalopay: 'Ví ZaloPay (QR)',
  stripe: 'Thẻ quốc tế (Stripe)',
}

const ELECTRONIC_METHODS = ['momo', 'zalopay', 'stripe']

function OrderStatusBadge({ status }) {
  const meta = ORDER_STATUS[status] || {
    label: status || '—',
    cls: 'status--pending',
    icon: 'fa-circle-info',
  }

  return (
    <span className={`status ${meta.cls}`}>
      <i className={`fa-solid ${meta.icon}`} aria-hidden="true" />
      {meta.label}
    </span>
  )
}

/** Lấy URL thanh toán từ phản hồi (hỗ trợ nhiều tên trường của các cổng khác nhau). */
const pickPaymentUrl = (result) =>
  result?.payUrl ||
  result?.deeplink ||
  result?.checkoutUrl ||
  result?.url ||
  result?.sessionUrl ||
  result?.momoUrl ||
  ''

export default function OrderDetail() {
  const { id } = useParams()
  const orderId = decodeURIComponent(id || '')

  const [order, setOrder] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notFound, setNotFound] = useState(false)

  const [actionBusy, setActionBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')

  // Đánh giá đơn dịch vụ đã hoàn thành
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const [ratingBusy, setRatingBusy] = useState(false)
  const [ratingError, setRatingError] = useState('')
  const [ratingDone, setRatingDone] = useState(false)

  const loadOrder = async () => {
    setLoading(true)
    setError('')
    setNotFound(false)
    try {
      const data = await ordersApi.get(orderId)
      setOrder(data?.order || null)
    } catch (loadError) {
      if (loadError?.status === 404) setNotFound(true)
      else setError(loadError?.message || 'Không thể tải đơn dịch vụ.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!orderId) {
      setLoading(false)
      setNotFound(true)
      return
    }
    let cancelled = false
    setLoading(true)
    setError('')
    setNotFound(false)

    ordersApi
      .get(orderId)
      .then((data) => {
        if (!cancelled) setOrder(data?.order || null)
      })
      .catch((loadError) => {
        if (cancelled) return
        if (loadError?.status === 404) setNotFound(true)
        else setError(loadError?.message || 'Không thể tải đơn dịch vụ.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [orderId])

  // Kiểm tra đơn đã được đánh giá chưa (chỉ với đơn đã hoàn thành).
  useEffect(() => {
    if (!order || order.status !== 'completed') return
    let cancelled = false

    ratingsApi
      .list({ orderId: order.id })
      .then((data) => {
        if (cancelled) return
        const reviewed = (data?.ratings || []).some(
          (item) => String(item.orderId) === String(order.id),
        )
        if (reviewed) setRatingDone(true)
      })
      .catch(() => {
        // Không chặn giao diện nếu không kiểm tra được.
      })

    return () => {
      cancelled = true
    }
  }, [order])

  const submitRating = async (event) => {
    event.preventDefault()
    if (ratingBusy || ratingDone) return

    const score = Number(rating)
    if (!Number.isInteger(score) || score < 1 || score > 5) {
      setRatingError('Vui lòng chọn số sao từ 1 đến 5.')
      return
    }

    setRatingBusy(true)
    setRatingError('')
    try {
      await ratingsApi.create({ orderId: order.id, score, comment: comment.trim() })
      setRatingDone(true)
    } catch (submitError) {
      if (submitError?.status === 409) {
        setRatingDone(true)
      } else {
        setRatingError(submitError?.message || 'Gửi đánh giá thất bại. Vui lòng thử lại.')
      }
    } finally {
      setRatingBusy(false)
    }
  }

  const handleCancel = async () => {
    if (!order) return
    if (!window.confirm(`Bạn có chắc muốn hủy đơn hàng #${order.id}?`)) return

    setActionBusy('cancel')
    setNotice('')
    setActionError('')
    try {
      const res = await ordersApi.cancel(order.id)
      setNotice(res?.message || `Đơn hàng #${order.id} đã được hủy.`)
      await loadOrder()
    } catch (cancelError) {
      setActionError(cancelError?.message || 'Không thể hủy đơn hàng. Vui lòng thử lại.')
    } finally {
      setActionBusy('')
    }
  }

  const handlePay = async () => {
    if (!order) return
    setActionBusy('pay')
    setActionError('')
    setNotice('')
    try {
      const amount = order.finalAmount ?? order.totalAmount ?? 0
      const result =
        order.paymentMethod === 'stripe'
          ? await paymentsApi.createStripe(order.id, amount)
          : await paymentsApi.createMoMo(order.id, amount, `Đơn hàng #${order.id}`)

      const url = pickPaymentUrl(result)
      if (url) {
        window.location.href = url
      } else {
        setActionError('Không nhận được liên kết thanh toán. Vui lòng thử lại.')
      }
    } catch (payError) {
      setActionError(payError?.message || 'Không tạo được phiên thanh toán.')
    } finally {
      setActionBusy('')
    }
  }

  const currentStep = (() => {
    if (!order) return 0
    const index = ORDER_STEPS.indexOf(order.status)
    return index === -1 ? 0 : index
  })()

  const items = order?.items || []
  const totalAmount = Number(order?.totalAmount) || 0
  const discountAmount = Number(order?.discountAmount) || 0
  const finalAmount =
    order?.finalAmount ?? Math.max(0, totalAmount - discountAmount)
  const promoCode = order?.promoCode || order?.promo || ''
  const isCancelled = order?.status === 'cancelled'
  const canCancel = order?.status === 'pending'
  const canPay =
    order?.status === 'pending' && ELECTRONIC_METHODS.includes(order?.paymentMethod)

  return (
    <DashboardLayout roleLabel="Khách hàng">
      <div className="page">
        <Link to="/customer" className="detail-back">
          <i className="fa-solid fa-arrow-left" aria-hidden="true" />
          Quay lại
        </Link>

        {loading ? (
          <section className="card">
            <p className="card__empty">Đang tải đơn dịch vụ…</p>
          </section>
        ) : error ? (
          <section className="card">
            <div className="alert alert--error" role="alert">
              <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <div className="detail-back__actions">
              <Link to="/customer" className="btn btn--outline">
                Về trang khách hàng
              </Link>
            </div>
          </section>
        ) : notFound || !order ? (
          <section className="card detail-missing">
            <span className="detail-missing__icon">
              <i className="fa-solid fa-receipt" aria-hidden="true" />
            </span>
            <h1>Không tìm thấy đơn dịch vụ</h1>
            <p>Đơn hàng này không tồn tại hoặc không thuộc tài khoản của bạn.</p>
            <Link to="/customer" className="btn btn--primary">
              Về trang khách hàng
            </Link>
          </section>
        ) : (
          <div className="detail-page">
            <header className="detail-head">
              <div>
                <span className="detail-head__eyebrow">Đơn dịch vụ</span>
                <h1 className="detail-head__title">Đơn hàng #{order.id}</h1>
                <p className="detail-head__sub">
                  Đặt lúc {fmtDate(order.createdAt) || '—'}
                </p>
              </div>
              <div className="detail-head__badge">
                <OrderStatusBadge status={order.status} />
              </div>
            </header>

            {isCancelled ? (
              <div className="detail-notice">
                <strong>Đơn hàng đã bị hủy.</strong>
                {order.refundMessage && <span>{order.refundMessage}</span>}
              </div>
            ) : (
              <ol className="tracker">
                {ORDER_STEPS.map((step, index) => {
                  const state =
                    index < currentStep
                      ? 'is-done'
                      : index === currentStep
                        ? 'is-active'
                        : ''
                  return (
                    <li key={step} className={`tracker__step ${state}`}>
                      <span className="tracker__dot" aria-hidden="true">
                        {index < currentStep ? (
                          <i className="fa-solid fa-check" />
                        ) : (
                          index + 1
                        )}
                      </span>
                      <span className="tracker__label">
                        {ORDER_STATUS[step]?.label ?? step}
                      </span>
                    </li>
                  )
                })}
              </ol>
            )}

            {notice && (
              <div className="alert alert--success" role="status">
                <i className="fa-solid fa-circle-check" aria-hidden="true" />
                <span>{notice}</span>
              </div>
            )}
            {actionError && (
              <div className="alert alert--error" role="alert">
                <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                <span>{actionError}</span>
              </div>
            )}

            <section className="info-card">
              <h2 className="info-card__title">Dịch vụ trong đơn ({items.length})</h2>
              {items.length === 0 ? (
                <p className="info-card__empty">Đơn hàng không có dịch vụ nào.</p>
              ) : (
                <ul className="order-items">
                  {items.map((item, index) => (
                    <li key={item.productId || index} className="order-item">
                      <div className="order-item__thumb">
                        {item.productImage ? (
                          <img
                            src={item.productImage}
                            alt={item.productName || 'Dịch vụ'}
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <span>
                            {(item.productName || '?').charAt(0).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="order-item__info">
                        <div className="order-item__name">
                          {item.productName || 'Dịch vụ'}
                        </div>
                        <div className="order-item__meta">
                          {fmtMoney(item.price)} × {item.quantity ?? 1}
                          {item.includeInstallation && ' · kèm thợ lắp đặt'}
                        </div>
                      </div>
                      <div className="order-item__total">
                        {fmtMoney(
                          item.subtotal ??
                            (Number(item.price) || 0) * (Number(item.quantity) || 0),
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="detail-grid">
              <section className="info-card">
                <h2 className="info-card__title">Thanh toán</h2>
                <dl className="info-list">
                  <div className="info-row">
                    <dt>Phương thức</dt>
                    <dd>
                      {PAYMENT_METHOD_LABEL[order.paymentMethod] ||
                        'Thanh toán khi nhận (COD)'}
                    </dd>
                  </div>
                  <div className="info-row">
                    <dt>Tạm tính</dt>
                    <dd>{fmtMoney(totalAmount)}</dd>
                  </div>
                  {discountAmount > 0 && (
                    <div className="info-row">
                      <dt>Giảm giá{promoCode ? ` (${promoCode})` : ''}</dt>
                      <dd>-{fmtMoney(discountAmount)}</dd>
                    </div>
                  )}
                  <div className="info-row info-row--total">
                    <dt>Tổng thanh toán</dt>
                    <dd>{fmtMoney(finalAmount)}</dd>
                  </div>
                </dl>
              </section>

              <section className="info-card">
                <h2 className="info-card__title">Người nhận</h2>
                <dl className="info-list">
                  <div className="info-row">
                    <dt>Họ tên</dt>
                    <dd>{order.receiverName || '—'}</dd>
                  </div>
                  <div className="info-row">
                    <dt>Số điện thoại</dt>
                    <dd>
                      {order.phone ? <a href={`tel:${order.phone}`}>{order.phone}</a> : '—'}
                    </dd>
                  </div>
                  <div className="info-row info-row--block">
                    <dt>Địa chỉ</dt>
                    <dd>{order.address || '—'}</dd>
                  </div>
                  <div className="info-row info-row--block">
                    <dt>Ghi chú</dt>
                    <dd>{order.note || 'Không có'}</dd>
                  </div>
                </dl>
              </section>
            </div>

            {(canCancel || canPay) && (
              <section className="detail-actions">
                {canPay && (
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={handlePay}
                    disabled={actionBusy === 'pay'}
                  >
                    <i className="fa-solid fa-credit-card" aria-hidden="true" />
                    {actionBusy === 'pay' ? 'Đang tạo phiên…' : 'Thanh toán'}
                  </button>
                )}
                {canCancel && (
                  <button
                    type="button"
                    className="btn btn--danger-ghost"
                    onClick={handleCancel}
                    disabled={actionBusy === 'cancel'}
                  >
                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                    {actionBusy === 'cancel' ? 'Đang hủy…' : 'Hủy đơn'}
                  </button>
                )}
              </section>
            )}

            {order.status === 'completed' && (
              <section className="rating-card">
                <h2 className="rating-card__title">Đánh giá dịch vụ</h2>

                {ratingDone ? (
                  <div className="alert alert--success" role="status">
                    <i className="fa-solid fa-circle-check" aria-hidden="true" />
                    <span>Cảm ơn bạn đã đánh giá dịch vụ.</span>
                  </div>
                ) : (
                  <form className="rating-form" onSubmit={submitRating} noValidate>
                    <p className="rating-form__hint">
                      Chất lượng lắp đặt và sửa chữa thế nào?
                    </p>

                    <div
                      className="rating-stars"
                      role="radiogroup"
                      aria-label="Số sao đánh giá"
                    >
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          role="radio"
                          aria-checked={star === rating}
                          aria-label={`${star} sao`}
                          className={star <= rating ? 'rating-star is-active' : 'rating-star'}
                          onClick={() => {
                            setRating(star)
                            setRatingError('')
                          }}
                        >
                          <i className="fa-solid fa-star" aria-hidden="true" />
                        </button>
                      ))}
                    </div>

                    {ratingError && (
                      <span className="field__error" role="alert">
                        {ratingError}
                      </span>
                    )}

                    <div className="field">
                      <label htmlFor="order-rating-comment">Nhận xét</label>
                      <div className="field__control">
                        <textarea
                          id="order-rating-comment"
                          rows="3"
                          placeholder="Chia sẻ cảm nhận về chất lượng dịch vụ…"
                          value={comment}
                          onChange={(event) => setComment(event.target.value)}
                        />
                      </div>
                    </div>

                    <div className="form__actions">
                      <button className="btn btn--primary" type="submit" disabled={ratingBusy}>
                        <i className="fa-solid fa-paper-plane" aria-hidden="true" />
                        {ratingBusy ? 'Đang gửi…' : 'Gửi đánh giá'}
                      </button>
                    </div>
                  </form>
                )}
              </section>
            )}

            <p className="detail-meta">
              <span>Tạo lúc {fmtDateTime(order.createdAt) || '—'}</span>
              <span>Cập nhật {fmtDateTime(order.updatedAt) || '—'}</span>
              {order.repairmanName && (
                <span>Thợ phụ trách: {order.repairmanName}</span>
              )}
            </p>
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
