import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import DashboardLayout from '../../layouts/DashboardLayout.jsx'
import { ordersApi, paymentsApi } from '../../lib/orders.js'
import { ratingsApi } from '../../lib/ratings.js'
import { fmtMoney, fmtDate, fmtDateTime } from '../../lib/format.js'
import {
  consumeDemoPaymentNotice,
  demoPaymentNoticeText,
  rememberDemoPayment,
} from '../../lib/paymentDemo.js'

const ORDER_STATUS = {
  pending: { label: 'Chờ thợ nhận việc', cls: 'status--pending', icon: 'fa-clock' },
  payment_verified: {
    label: 'Đã thanh toán',
    cls: 'status--assigned',
    icon: 'fa-credit-card',
  },
  confirmed: { label: 'Đã xác nhận', cls: 'status--assigned', icon: 'fa-check' },
  on_the_way: {
    label: 'Đã có thợ nhận · đang trên đường tới',
    cls: 'status--in_progress',
    icon: 'fa-truck-fast',
  },
  arrived: {
    label: 'Thợ đã tới nơi · đang kiểm tra',
    cls: 'status--in_progress',
    icon: 'fa-location-dot',
  },
  quoted: {
    label: 'Đã có báo giá · chờ bạn xác nhận',
    cls: 'status--pending',
    icon: 'fa-file-invoice-dollar',
  },
  accepted: {
    label: 'Đã đồng ý báo giá',
    cls: 'status--assigned',
    icon: 'fa-check',
  },
  delivering: {
    label: 'Thợ đang trên đường tới',
    cls: 'status--in_progress',
    icon: 'fa-truck-fast',
  },
  completed: { label: 'Đã hoàn thành', cls: 'status--done', icon: 'fa-circle-check' },
  cancelled: { label: 'Đã hủy', cls: 'status--cancelled', icon: 'fa-circle-xmark' },
}

const ORDER_STEPS = [
  'pending',
  'on_the_way',
  'arrived',
  'quoted',
  'accepted',
  'completed',
]

// Đơn cũ (payment_verified/confirmed/delivering) được quy về bước "đang trên đường".
const STEP_INDEX = {
  pending: 0,
  payment_verified: 0,
  confirmed: 0,
  on_the_way: 1,
  delivering: 1,
  arrived: 2,
  quoted: 3,
  accepted: 4,
  completed: 5,
}

const PAYMENT_METHOD_LABEL = {
  cod: 'Thanh toán tiền mặt (COD)',
  online: 'Thanh toán trực tuyến (Online)',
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
  const location = useLocation()
  const initialMoMo = location.state?.momoResult
  const orderId = decodeURIComponent(id || '')

  const [order, setOrder] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notFound, setNotFound] = useState(false)

  const [actionBusy, setActionBusy] = useState('')
  const [notice, setNotice] = useState(() =>
    initialMoMo?.status === 'success'
      ? `Thanh toán MoMo thành công${initialMoMo.amount ? ` (${fmtMoney(initialMoMo.amount)})` : ''}.`
      : '',
  )
  const [actionError, setActionError] = useState(() =>
    initialMoMo?.status === 'cancelled' || initialMoMo?.status === 'failed'
      ? initialMoMo.message || 'Giao dịch MoMo đã bị hủy hoặc chưa hoàn tất.'
      : '',
  )
  // Hình thức thanh toán online khách chọn khi đồng ý báo giá.
  const [quoteMethod, setQuoteMethod] = useState('momo')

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

  // Thanh toán demo: hiện thông báo thành công khi khách quay lại trang.
  useEffect(() => {
    const demo = consumeDemoPaymentNotice()
    if (demo) setNotice(demoPaymentNoticeText(demo))
  }, [])

  // Quay lại từ cổng thanh toán (bfcache): lấy trạng thái mới nhất không cần tải lại trang.
  useEffect(() => {
    if (!orderId) return undefined
    const onPageShow = (event) => {
      if (!event.persisted) return
      ordersApi
        .get(orderId)
        .then((data) => {
          if (data?.order) setOrder(data.order)
        })
        .catch(() => {})
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [orderId])

  // Tự làm mới ngầm khi đơn đang xử lý.
  const isTerminalOrder = ['completed', 'cancelled'].includes(order?.status)
  useEffect(() => {
    if (!orderId || !order || isTerminalOrder) return undefined
    const timer = setInterval(() => {
      ordersApi
        .get(orderId)
        .then((data) => {
          if (data?.order) setOrder(data.order)
        })
        .catch(() => {})
    }, 5000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, Boolean(order), isTerminalOrder])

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

  // Chuyển thẳng trình duyệt sang cổng thanh toán (MoMo/Stripe) bằng payUrl do backend trả về.
  const openGatewayCheckout = (result) => {
    const url = pickPaymentUrl(result)
    if (!url) return false
    rememberDemoPayment(result)
    window.location.href = url
    return true
  }

  const handlePay = async () => {
    if (!order) return
    setActionBusy('pay')
    setActionError('')
    setNotice('')
    try {
      const amount = order.finalAmount ?? order.totalAmount ?? 0
      const method = order.paymentMethod || 'momo'
      const result =
        method === 'stripe'
          ? await paymentsApi.createStripe(order.id, amount)
          : await paymentsApi.createMoMo(order.id, amount, `Đơn hàng #${order.id}`)

      if (!openGatewayCheckout(result)) {
        setActionError('Không nhận được liên kết thanh toán. Vui lòng thử lại.')
      }
    } catch (payError) {
      setActionError(payError?.message || 'Không tạo được phiên thanh toán.')
    } finally {
      setActionBusy('')
    }
  }

  const handleConfirmCod = async () => {
    if (!order) return
    setActionBusy('cod-pay')
    setNotice('')
    setActionError('')
    try {
      await ordersApi.codPay(order.id)
      setNotice(
        'Đã xác nhận thanh toán tiền mặt (COD). Nút hoàn thành bên thợ đã được kích hoạt.',
      )
      await loadOrder()
    } catch (codError) {
      setActionError(codError?.message || 'Không xác nhận được thanh toán COD.')
    } finally {
      setActionBusy('')
    }
  }

  const handlePayDirectQuoteOnline = async () => {
    if (!order) return
    setActionBusy(`quote-${quoteMethod}`)
    setNotice('')
    setActionError('')
    try {
      const amount = Number(
        order.quote?.total ?? order.finalAmount ?? order.totalAmount ?? 0,
      )
      const result =
        quoteMethod === 'stripe'
          ? await paymentsApi.createStripe(order.id, amount)
          : await paymentsApi.createMoMo(
              order.id,
              amount,
              `Thanh toan bao gia don #${order.id}`,
            )

      if (!openGatewayCheckout(result)) {
        await loadOrder()
        setActionError('Không nhận được liên kết thanh toán. Vui lòng thử lại.')
      }
    } catch (payError) {
      setActionError(payError?.message || 'Không tạo được phiên thanh toán.')
    } finally {
      setActionBusy('')
    }
  }

  const acceptQuote = async (paymentMethod) => {
    if (!order) return

    setActionBusy(`quote-${paymentMethod}`)
    setNotice('')
    setActionError('')
    try {
      await ordersApi.respondQuote(order.id, 'accept', paymentMethod)

      if (paymentMethod === 'cod') {
        setNotice(
          'Bạn đã đồng ý báo giá và chọn thanh toán tiền mặt khi thợ hoàn tất.',
        )
        await loadOrder()
        return
      }

      const amount = Number(
        order.quote?.total ?? order.finalAmount ?? order.totalAmount ?? 0,
      )
      const result =
        paymentMethod === 'stripe'
          ? await paymentsApi.createStripe(order.id, amount)
          : await paymentsApi.createMoMo(
              order.id,
              amount,
              `Thanh toan bao gia don #${order.id}`,
            )

      if (!openGatewayCheckout(result)) {
        await loadOrder()
        setActionError('Không nhận được liên kết thanh toán. Vui lòng thử lại.')
      }
    } catch (quoteError) {
      setActionError(quoteError?.message || 'Không phản hồi được báo giá.')
    } finally {
      setActionBusy('')
    }
  }

  const rejectQuote = async () => {
    if (!order) return
    if (!window.confirm('Bạn có chắc muốn từ chối báo giá này? Đơn hàng sẽ bị hủy.')) {
      return
    }

    setActionBusy('quote-reject')
    setNotice('')
    setActionError('')
    try {
      const result = await ordersApi.respondQuote(order.id, 'reject')
      setNotice(result?.message || 'Bạn đã từ chối báo giá. Đơn hàng đã được hủy.')
      await loadOrder()
    } catch (quoteError) {
      setActionError(quoteError?.message || 'Không từ chối được báo giá.')
    } finally {
      setActionBusy('')
    }
  }

  const currentStep = STEP_INDEX[order?.status] ?? 0

  const items = order?.items || []
  const totalAmount = Number(order?.totalAmount) || 0
  const discountAmount = Number(order?.discountAmount) || 0
  const finalAmount =
    order?.finalAmount ?? Math.max(0, totalAmount - discountAmount)
  const promoCode = order?.promoCode || order?.promo || ''
  const quote = order?.quote
  const isCancelled = order?.status === 'cancelled'
  const isElectronic = ELECTRONIC_METHODS.includes(order?.paymentMethod)
  const isPaid = order?.paymentStatus === 'paid'
  const canCancel = [
    'pending',
    'payment_verified',
    'confirmed',
    'on_the_way',
    'arrived',
    'quoted',
    'accepted',
  ].includes(order?.status)
  // Thanh toán online: đơn cũ chưa có báo giá được trả ngay; đơn mới phải
  // đồng ý báo giá trước rồi mới thanh toán.
  const canPay =
    isElectronic &&
    !isPaid &&
    (order?.status === 'accepted' ||
      (order?.status === 'pending' && !quote))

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

            {quote && (
              <section className="info-card quote-card">
                <div className="quote-card__head">
                  <h2 className="info-card__title">Báo giá điện tử</h2>
                  <span className="quote-card__badge">
                    {order.status === 'quoted'
                      ? 'Chờ bạn xác nhận'
                      : order.status === 'accepted'
                        ? 'Đã đồng ý'
                        : 'Báo giá thực tế'}
                  </span>
                </div>
                <p className="quote-card__hint">
                  Thợ đã kiểm tra tình trạng thực tế và gửi báo giá chi tiết.
                </p>

                <ul className="quote-items">
                  {(quote.items || []).map((item, index) => (
                    <li key={`${item.name}-${index}`} className="quote-item">
                      <div className="quote-item__info">
                        <strong>{item.name}</strong>
                        <span>
                          {fmtMoney(item.unitPrice)} × {item.quantity}
                        </span>
                      </div>
                      <span className="quote-item__amount">
                        {fmtMoney(item.amount)}
                      </span>
                    </li>
                  ))}
                </ul>

                <dl className="info-list">
                  <div className="info-row">
                    <dt>Tạm tính báo giá</dt>
                    <dd>{fmtMoney(quote.subtotal)}</dd>
                  </div>
                  {Number(quote.discountAmount) > 0 && (
                    <div className="info-row">
                      <dt>Giảm giá</dt>
                      <dd>-{fmtMoney(quote.discountAmount)}</dd>
                    </div>
                  )}
                  {Number(quote.pointsDiscount) > 0 && (
                    <div className="info-row">
                      <dt>Điểm thưởng đã dùng</dt>
                      <dd>-{fmtMoney(quote.pointsDiscount)}</dd>
                    </div>
                  )}
                  <div className="info-row info-row--total">
                    <dt>Tổng báo giá</dt>
                    <dd>{fmtMoney(quote.total)}</dd>
                  </div>
                </dl>

                {quote.note && (
                  <p className="quote-card__note">
                    <strong>Ghi chú của thợ:</strong> {quote.note}
                  </p>
                )}

                {order.status === 'quoted' && !isPaid && (
                  <div className="quote-actions">
                    {quote.type === 'online' ? (
                      <div className="quote-actions__online">
                        <select
                          className="admin-select"
                          value={quoteMethod}
                          onChange={(event) => setQuoteMethod(event.target.value)}
                          disabled={Boolean(actionBusy)}
                          aria-label="Cổng thanh toán online"
                        >
                          <option value="momo">Ví MoMo</option>
                          <option value="stripe">Thẻ quốc tế (Stripe)</option>
                        </select>
                        <button
                          type="button"
                          className="btn btn--primary"
                          onClick={handlePayDirectQuoteOnline}
                          disabled={Boolean(actionBusy)}
                        >
                          <i className="fa-solid fa-credit-card" aria-hidden="true" />
                          {actionBusy === `quote-${quoteMethod}`
                            ? 'Đang chuyển…'
                            : `Thanh toán Online (${fmtMoney(quote.total)})`}
                        </button>
                      </div>
                    ) : quote.type === 'cod' ? (
                      <button
                        type="button"
                        className="btn btn--primary"
                        onClick={handleConfirmCod}
                        disabled={Boolean(actionBusy)}
                      >
                        <i className="fa-solid fa-money-bill-wave" aria-hidden="true" />
                        {actionBusy === 'cod-pay'
                          ? 'Đang xác nhận…'
                          : `Xác nhận đã thanh toán tiền mặt (${fmtMoney(quote.total)})`}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn--primary"
                          onClick={() => acceptQuote('cod')}
                          disabled={Boolean(actionBusy)}
                        >
                          <i className="fa-solid fa-money-bill-wave" aria-hidden="true" />
                          {actionBusy === 'quote-cod'
                            ? 'Đang xác nhận…'
                            : 'Đồng ý & trả tiền mặt'}
                        </button>

                        <div className="quote-actions__online">
                          <select
                            className="admin-select"
                            value={quoteMethod}
                            onChange={(event) => setQuoteMethod(event.target.value)}
                            disabled={Boolean(actionBusy)}
                            aria-label="Cổng thanh toán online"
                          >
                            <option value="momo">Ví MoMo</option>
                            <option value="stripe">Thẻ quốc tế (Stripe)</option>
                          </select>
                          <button
                            type="button"
                            className="btn btn--outline"
                            onClick={() => acceptQuote(quoteMethod)}
                            disabled={Boolean(actionBusy)}
                          >
                            <i className="fa-solid fa-credit-card" aria-hidden="true" />
                            {actionBusy === `quote-${quoteMethod}`
                              ? 'Đang chuyển…'
                              : 'Đồng ý & thanh toán online'}
                          </button>
                        </div>
                      </>
                    )}

                    <button
                      type="button"
                      className="btn btn--danger-ghost"
                      onClick={rejectQuote}
                      disabled={Boolean(actionBusy)}
                    >
                      <i className="fa-solid fa-xmark" aria-hidden="true" />
                      {actionBusy === 'quote-reject' ? 'Đang hủy…' : 'Từ chối báo giá'}
                    </button>
                  </div>
                )}

                {(order.status === 'accepted' || (order.status === 'quoted' && isPaid)) &&
                  (isPaid ? (
                    <div className="alert alert--success" role="status">
                      <i className="fa-solid fa-circle-check" aria-hidden="true" />
                      <span>
                        {quote.type === 'cod' || order.paymentMethod === 'cod'
                          ? 'Báo giá đã hoàn tất thanh toán tiền mặt (COD). Đang chờ thợ bấm Hoàn thành.'
                          : 'Báo giá đã được thanh toán online. Đang chờ thợ bấm Hoàn thành.'}
                      </span>
                    </div>
                  ) : order.paymentMethod === 'cod' ? (
                    <div className="alert alert--info" role="status">
                      <i className="fa-solid fa-money-bill-wave" aria-hidden="true" />
                      <span>
                        Bạn chọn trả tiền mặt {fmtMoney(quote.total)} khi thợ hoàn tất.
                      </span>
                    </div>
                  ) : (
                    <div className="alert alert--info" role="status">
                      <i className="fa-solid fa-credit-card" aria-hidden="true" />
                      <span>Vui lòng hoàn tất thanh toán online để thợ tiến hành.</span>
                    </div>
                  ))}
              </section>
            )}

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
