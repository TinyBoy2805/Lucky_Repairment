import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import DashboardLayout from '../../layouts/DashboardLayout.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import { requestsApi, STATUS_LABEL } from '../../lib/requests.js'
import { paymentsApi } from '../../lib/orders.js'
import { api } from '../../lib/api.js'
import { getToken } from '../../lib/firebase.js'
import { fmtDate, fmtDateTime, fmtMoney } from '../../lib/format.js'
import {
  consumeDemoPaymentNotice,
  demoPaymentNoticeText,
  rememberDemoPayment,
} from '../../lib/paymentDemo.js'

const STEPS = ['pending', 'assigned', 'in_progress', 'quoted', 'done']

/** Trả về giá trị đầu tiên "có dữ liệu" trong danh sách (bỏ qua undefined/null/''). */
const firstValue = (...values) =>
  values.find((value) => value !== undefined && value !== null && value !== '')

const pickPaymentUrl = (result) =>
  result?.payUrl ||
  result?.deeplink ||
  result?.checkoutUrl ||
  result?.url ||
  result?.sessionUrl ||
  result?.momoUrl ||
  ''

export default function RequestDetail() {
  const { id } = useParams()
  const location = useLocation()
  const initialMoMo = location.state?.momoResult
  const requestId = decodeURIComponent(id || '')

  const [request, setRequest] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notFound, setNotFound] = useState(false)

  // Thanh toán báo giá điện tử
  const [onlineGateway, setOnlineGateway] = useState('momo')
  const [payBusy, setPayBusy] = useState('')
  const [payNotice, setPayNotice] = useState(() =>
    initialMoMo?.status === 'success'
      ? `Thanh toán MoMo thành công${initialMoMo.amount ? ` (${fmtMoney(initialMoMo.amount)})` : ''}.`
      : '',
  )
  const [payError, setPayError] = useState(() =>
    initialMoMo?.status === 'cancelled' || initialMoMo?.status === 'failed'
      ? initialMoMo.message || 'Giao dịch MoMo đã bị hủy hoặc chưa hoàn tất.'
      : '',
  )

  // Đánh giá dịch vụ
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const [ratingBusy, setRatingBusy] = useState(false)
  const [ratingError, setRatingError] = useState('')
  const [ratingDone, setRatingDone] = useState(false)

  const refreshRequest = async (silent = false) => {
    if (!requestId) return
    if (!silent) {
      setLoading(true)
      setError('')
      setNotFound(false)
    }
    try {
      const data = await requestsApi.get(requestId)
      if (data?.request) setRequest(data.request)
    } catch (loadError) {
      if (!silent) {
        if (loadError?.status === 404) setNotFound(true)
        else setError(loadError?.message || 'Không thể tải yêu cầu sửa chữa.')
      }
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    if (!requestId) {
      setLoading(false)
      setNotFound(true)
      return undefined
    }
    let cancelled = false
    setLoading(true)
    setError('')
    setNotFound(false)

    requestsApi
      .get(requestId)
      .then((data) => {
        if (cancelled) return
        if (data?.request) setRequest(data.request)
        else setNotFound(true)
      })
      .catch((loadError) => {
        if (cancelled) return
        if (loadError?.status === 404) setNotFound(true)
        else setError(loadError?.message || 'Không thể tải yêu cầu sửa chữa.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [requestId])

  // Thanh toán demo: hiện thông báo thành công khi khách quay lại trang.
  useEffect(() => {
    const demo = consumeDemoPaymentNotice()
    if (demo) setPayNotice(demoPaymentNoticeText(demo))
  }, [])

  // Quay lại từ cổng thanh toán (bfcache): lấy trạng thái mới nhất không cần tải lại trang.
  useEffect(() => {
    if (!requestId) return undefined
    const onPageShow = (event) => {
      if (!event.persisted) return
      requestsApi
        .get(requestId)
        .then((data) => {
          if (data?.request) setRequest(data.request)
        })
        .catch(() => {})
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [requestId])

  // Tự làm mới ngầm khi yêu cầu chưa hoàn thành để cập nhật thợ nhận việc / báo giá / hoàn thành.
  const isFinished = request?.status === 'done'
  useEffect(() => {
    if (!requestId || !request || isFinished) return undefined
    const timer = setInterval(() => {
      refreshRequest(true)
    }, 5000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId, Boolean(request), isFinished])

  // Kiểm tra xem đơn đã được đánh giá chưa (chỉ với đơn đã hoàn thành).
  useEffect(() => {
    if (!request || request.status !== 'done') return
    let cancelled = false

    getToken()
      .then((token) =>
        api.get(`/api/ratings?requestId=${encodeURIComponent(requestId)}`, token),
      )
      .then((data) => {
        if (cancelled) return
        const reviewed = (data?.ratings || []).some(
          (item) => String(item.requestId) === String(requestId),
        )
        if (reviewed) setRatingDone(true)
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [request, requestId])

  const handlePayOnline = async () => {
    if (!request || payBusy) return
    setPayBusy('online')
    setPayError('')
    setPayNotice('')
    try {
      const amount = Number(request.finalAmount ?? request.quote?.total ?? 0)
      const result =
        onlineGateway === 'stripe'
          ? await paymentsApi.createRequestStripe(request.id, amount)
          : await paymentsApi.createRequestMoMo(
              request.id,
              amount,
              `Thanh toan yeu cau #${request.id}`,
            )

      const url = pickPaymentUrl(result)
      if (url) {
        // Chuyển thẳng sang cổng MoMo/Stripe, không mở UI thanh toán giả.
        rememberDemoPayment(result)
        window.location.href = url
      } else {
        await refreshRequest(true)
        setPayError('Không nhận được liên kết thanh toán. Vui lòng thử lại.')
      }
    } catch (err) {
      setPayError(err?.message || 'Không tạo được phiên thanh toán online.')
    } finally {
      setPayBusy('')
    }
  }

  const handleConfirmCod = async () => {
    if (!request || payBusy) return
    setPayBusy('cod')
    setPayError('')
    setPayNotice('')
    try {
      const result = await requestsApi.codPay(request.id)
      if (result?.request) setRequest(result.request)
      setPayNotice(
        'Đã xác nhận thanh toán tiền mặt (COD). Nút hoàn thành bên thợ đã được kích hoạt.',
      )
    } catch (err) {
      setPayError(err?.message || 'Không xác nhận được thanh toán COD.')
    } finally {
      setPayBusy('')
    }
  }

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
      const token = await getToken()
      await api.post(
        '/api/ratings',
        { requestId, score, rating: score, comment: comment.trim() },
        token,
      )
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

  const currentStep = (() => {
    if (!request) return 0
    const index = STEPS.indexOf(request.status)
    return index === -1 ? 0 : index
  })()

  const serviceName = request
    ? firstValue(request.service, request.serviceName, request.device, 'Yêu cầu sửa chữa')
    : ''
  const scheduleDate = request
    ? firstValue(request.scheduledDate, request.appointmentDate)
    : ''
  const scheduleTime = request
    ? firstValue(request.scheduledTime, request.appointmentTime)
    : ''
  const note = request ? firstValue(request.note, request.notes) : ''
  const quote = request?.quote
  const isPaid = request?.paymentStatus === 'paid'

  return (
    <DashboardLayout roleLabel="Khách hàng">
      <div className="page">
        <Link to="/customer" className="detail-back">
          <i className="fa-solid fa-arrow-left" aria-hidden="true" />
          Quay lại
        </Link>

        {loading ? (
          <section className="card">
            <p className="card__empty">Đang tải yêu cầu sửa chữa…</p>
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
        ) : notFound || !request ? (
          <section className="card detail-missing">
            <span className="detail-missing__icon">
              <i className="fa-solid fa-wrench" aria-hidden="true" />
            </span>
            <h1>Không tìm thấy yêu cầu</h1>
            <p>Yêu cầu này không tồn tại hoặc không thuộc tài khoản của bạn.</p>
            <Link to="/customer" className="btn btn--primary">
              Về trang khách hàng
            </Link>
          </section>
        ) : (
          <div className="detail-page">
            <header className="detail-head">
              <div>
                <span className="detail-head__eyebrow">Yêu cầu sửa chữa</span>
                <h1 className="detail-head__title">{serviceName}</h1>
                <p className="detail-head__sub">
                  Mã #{request.id} · Gửi lúc {fmtDate(request.createdAt) || '—'}
                </p>
              </div>
              <div className="detail-head__badge">
                <StatusBadge status={request.status} />
              </div>
            </header>

            <ol className="tracker">
              {STEPS.map((step, index) => {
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
                      {STATUS_LABEL[step] ?? step}
                    </span>
                  </li>
                )
              })}
            </ol>

            {payNotice && (
              <div className="alert alert--success" role="status">
                <i className="fa-solid fa-circle-check" aria-hidden="true" />
                <span>{payNotice}</span>
              </div>
            )}
            {payError && (
              <div className="alert alert--error" role="alert">
                <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                <span>{payError}</span>
              </div>
            )}

            {quote && (
              <section className="info-card quote-card">
                <div className="quote-card__head">
                  <h2 className="info-card__title">Báo giá điện tử</h2>
                  <span className="quote-card__badge">
                    {quote.type === 'cod' ? 'Tiền mặt (COD)' : 'Thanh toán Online'}
                  </span>
                </div>
                <p className="quote-card__hint">
                  Thợ đã kiểm tra tình trạng thực tế và tạo báo giá sau khi thương lượng.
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
                      <span className="quote-item__amount">{fmtMoney(item.amount)}</span>
                    </li>
                  ))}
                </ul>

                <dl className="info-list">
                  <div className="info-row">
                    <dt>Hình thức thanh toán</dt>
                    <dd>
                      {quote.type === 'cod'
                        ? 'Tiền mặt trực tiếp (COD)'
                        : 'Chuyển khoản / Thanh toán Online'}
                    </dd>
                  </div>
                  <div className="info-row info-row--total">
                    <dt>Tổng tiền thanh toán</dt>
                    <dd>{fmtMoney(quote.total)}</dd>
                  </div>
                </dl>

                {quote.note && (
                  <p className="quote-card__note">
                    <strong>Ghi chú của thợ:</strong> {quote.note}
                  </p>
                )}

                {request.status === 'quoted' && !isPaid && (
                  <div className="quote-actions">
                    {quote.type === 'online' ? (
                      <div className="quote-actions__online">
                        <select
                          className="admin-select"
                          value={onlineGateway}
                          onChange={(event) => setOnlineGateway(event.target.value)}
                          disabled={Boolean(payBusy)}
                          aria-label="Cổng thanh toán online"
                        >
                          <option value="momo">Ví MoMo</option>
                          <option value="stripe">Thẻ quốc tế (Stripe)</option>
                        </select>
                        <button
                          type="button"
                          className="btn btn--primary"
                          onClick={handlePayOnline}
                          disabled={Boolean(payBusy)}
                        >
                          <i className="fa-solid fa-credit-card" aria-hidden="true" />
                          {payBusy === 'online'
                            ? 'Đang chuyển tới cổng thanh toán…'
                            : `Thanh toán Online (${fmtMoney(quote.total)})`}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--primary"
                        onClick={handleConfirmCod}
                        disabled={Boolean(payBusy)}
                      >
                        <i className="fa-solid fa-money-bill-wave" aria-hidden="true" />
                        {payBusy === 'cod'
                          ? 'Đang xác nhận…'
                          : `Xác nhận đã thanh toán tiền mặt (${fmtMoney(quote.total)})`}
                      </button>
                    )}
                  </div>
                )}

                {isPaid && (
                  <div className="alert alert--success" role="status">
                    <i className="fa-solid fa-circle-check" aria-hidden="true" />
                    <span>
                      {quote.type === 'cod'
                        ? `Đã hoàn tất thanh toán tiền mặt ${fmtMoney(quote.total)}.`
                        : `Đã thanh toán online ${fmtMoney(quote.total)}.`}
                      {request.status !== 'done'
                        ? ' Đang chờ thợ bấm Hoàn thành.'
                        : ' Yêu cầu đã hoàn thành.'}
                    </span>
                  </div>
                )}
              </section>
            )}

            <div className="detail-grid">
              <section className="info-card">
                <h2 className="info-card__title">Sự cố</h2>
                <dl className="info-list">
                  <div className="info-row">
                    <dt>Dịch vụ</dt>
                    <dd>{serviceName}</dd>
                  </div>
                  <div className="info-row">
                    <dt>Thiết bị</dt>
                    <dd>{request.device || '—'}</dd>
                  </div>
                  {request.estimatedPrice ? (
                    <div className="info-row">
                      <dt>Giá dự kiến</dt>
                      <dd>{fmtMoney(request.estimatedPrice)}</dd>
                    </div>
                  ) : null}
                  <div className="info-row info-row--block">
                    <dt>Mô tả</dt>
                    <dd>{request.issue || '—'}</dd>
                  </div>
                </dl>
              </section>

              <section className="info-card">
                <h2 className="info-card__title">Liên hệ</h2>
                <dl className="info-list">
                  <div className="info-row">
                    <dt>Số điện thoại</dt>
                    <dd>
                      {request.phone ? (
                        <a href={`tel:${request.phone}`}>{request.phone}</a>
                      ) : (
                        '—'
                      )}
                    </dd>
                  </div>
                  <div className="info-row info-row--block">
                    <dt>Địa chỉ</dt>
                    <dd>{request.address || '—'}</dd>
                  </div>
                </dl>
              </section>

              <section className="info-card">
                <h2 className="info-card__title">Lịch hẹn</h2>
                <dl className="info-list">
                  <div className="info-row">
                    <dt>Ngày hẹn</dt>
                    <dd>{scheduleDate || 'Sớm nhất có thể'}</dd>
                  </div>
                  <div className="info-row">
                    <dt>Giờ hẹn</dt>
                    <dd>{scheduleTime || '—'}</dd>
                  </div>
                  <div className="info-row info-row--block">
                    <dt>Ghi chú</dt>
                    <dd>{note || 'Không có'}</dd>
                  </div>
                </dl>
              </section>

              <section className="info-card">
                <h2 className="info-card__title">Thợ phụ trách</h2>
                {request.repairmanName ? (
                  <div className="info-assignee">
                    <span className="info-assignee__avatar" aria-hidden="true">
                      {request.repairmanName.charAt(0).toUpperCase()}
                    </span>
                    <div>
                      <strong>{request.repairmanName}</strong>
                      <span>
                        {request.status === 'done'
                          ? 'Đã hoàn thành sửa chữa'
                          : 'Kỹ thuật viên đang phụ trách'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="info-card__empty">
                    <i className="fa-solid fa-user" aria-hidden="true" />
                    {' '}Đang tìm thợ tiếp nhận…
                  </p>
                )}
              </section>
            </div>

            {request.status === 'done' && (
              <section className="rating-card">
                <h2 className="rating-card__title">Đánh giá dịch vụ</h2>

                {ratingDone ? (
                  <div className="alert alert--success" role="status">
                    <i className="fa-solid fa-circle-check" aria-hidden="true" />
                    <span>Cảm ơn bạn đã đánh giá dịch vụ.</span>
                  </div>
                ) : (
                  <form className="rating-form" onSubmit={submitRating} noValidate>
                    <p className="rating-form__hint">Chất lượng sửa chữa thế nào?</p>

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
                      <label htmlFor="rating-comment">Nhận xét</label>
                      <div className="field__control">
                        <textarea
                          id="rating-comment"
                          rows="3"
                          placeholder="Chia sẻ cảm nhận về chất lượng dịch vụ…"
                          value={comment}
                          onChange={(event) => setComment(event.target.value)}
                        />
                      </div>
                    </div>

                    <div className="form__actions">
                      <button
                        className="btn btn--primary"
                        type="submit"
                        disabled={ratingBusy}
                      >
                        <i className="fa-solid fa-paper-plane" aria-hidden="true" />
                        {ratingBusy ? 'Đang gửi…' : 'Gửi đánh giá'}
                      </button>
                    </div>
                  </form>
                )}
              </section>
            )}

            <p className="detail-meta">
              <span>Tạo lúc {fmtDateTime(request.createdAt) || '—'}</span>
              <span>Cập nhật {fmtDateTime(request.updatedAt) || '—'}</span>
            </p>
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
