import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import DashboardLayout from '../layouts/DashboardLayout.jsx'
import Field from '../components/Field.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { useAuth } from '../context/useAuth.js'
import { requestsApi } from '../lib/requests.js'
import { ordersApi } from '../lib/orders.js'
import { loyaltyApi } from '../lib/loyalty.js'
import { fmtDate, fmtDateTime, fmtMoney } from '../lib/format.js'

const ORDER_STATUS_LABELS = {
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
    label: 'Đã có báo giá · chờ xác nhận',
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

const emptyForm = (phone = '') => ({ device: '', issue: '', address: '', phone })

const firstValue = (...values) =>
  values.find((value) => value !== undefined && value !== null && value !== '')

export default function Customer() {
  const { user } = useAuth()
  const [activeTab, setActiveTab] = useState('requests') // 'requests' | 'orders' | 'loyalty'
  const [form, setForm] = useState(() => emptyForm(user?.phone ?? ''))
  const [fieldErrors, setFieldErrors] = useState({})
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [requests, setRequests] = useState([])
  const [orders, setOrders] = useState([])
  const [loyaltyPoints, setLoyaltyPoints] = useState(0)
  const [loyaltyLogs, setLoyaltyLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [loyaltyLoading, setLoyaltyLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  const loadRequests = async () => {
    try {
      const data = await requestsApi.list()
      setRequests(data.requests)
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }

  const loadOrders = async () => {
    setOrdersLoading(true)
    try {
      const data = await ordersApi.list()
      setOrders(data.orders || [])
    } catch (loadError) {
      console.warn('Không thể tải đơn dịch vụ:', loadError)
    } finally {
      setOrdersLoading(false)
    }
  }

  const loadLoyalty = async () => {
    setLoyaltyLoading(true)
    try {
      const [pointsRes, logsRes] = await Promise.all([
        loyaltyApi.getPoints(),
        loyaltyApi.getLogs(),
      ])
      const pts = Number(pointsRes?.points ?? pointsRes?.loyalty?.points ?? pointsRes?.data?.points ?? 0)
      const logs = logsRes?.logs ?? logsRes?.data ?? []
      setLoyaltyPoints(pts)
      setLoyaltyLogs(logs)
    } catch (loadError) {
      console.warn('Không thể tải điểm thưởng:', loadError)
    } finally {
      setLoyaltyLoading(false)
    }
  }

  useEffect(() => {
    loadRequests()
    loadOrders()
    loadLoyalty()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const update = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }))
    setFieldErrors((prev) =>
      prev[name] ? { ...prev, [name]: undefined } : prev,
    )
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    const next = {}
    if (!form.device.trim()) next.device = 'Vui lòng nhập loại thiết bị.'
    if (!form.issue.trim()) next.issue = 'Vui lòng mô tả lỗi cần sửa.'
    if (!form.address.trim()) next.address = 'Vui lòng nhập địa chỉ.'
    setFieldErrors(next)
    if (Object.keys(next).length > 0) return

    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const { request } = await requestsApi.create({
        device: form.device.trim(),
        issue: form.issue.trim(),
        address: form.address.trim(),
        phone: form.phone.trim(),
      })
      setRequests((prev) => [request, ...prev])
      setForm(emptyForm(form.phone))
      setSuccess('Yêu cầu của bạn đã được gửi. Kỹ thuật viên sẽ liên hệ sớm!')
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <DashboardLayout roleLabel="Khách hàng">
      <div className="page">
        <header className="dash-head">
          <div className="dash-head__text">
            <h1>
              Xin chào
              {user?.displayName
                ? `, ${user.displayName.trim().split(' ').slice(-1)[0]}`
                : ''}
            </h1>
            <p>Quản lý yêu cầu sửa chữa và đơn dịch vụ của bạn.</p>
          </div>

          <div className="dash-head__actions">
            <Link to="/profile" className="btn btn--outline btn--sm">
              <i className="fa-solid fa-user" aria-hidden="true" />
              Hồ sơ
            </Link>
            <Link to="/report" className="btn btn--ghost btn--sm">
              <i className="fa-solid fa-flag" aria-hidden="true" />
              Báo cáo
            </Link>
            <Link to="/services" className="btn btn--primary btn--sm">
              <i className="fa-solid fa-plus" aria-hidden="true" />
              Đặt lịch
            </Link>
          </div>
        </header>

        <div className="dash-tabs">
          <button
            type="button"
            className={
              activeTab === 'requests'
                ? 'dash-tabs__item is-active'
                : 'dash-tabs__item'
            }
            onClick={() => setActiveTab('requests')}
          >
            Yêu cầu
            <span className="dash-tabs__count">{requests.length}</span>
          </button>
          <button
            type="button"
            className={
              activeTab === 'orders' ? 'dash-tabs__item is-active' : 'dash-tabs__item'
            }
            onClick={() => setActiveTab('orders')}
          >
            Đơn dịch vụ
            <span className="dash-tabs__count">{orders.length}</span>
          </button>
          <button
            type="button"
            className={
              activeTab === 'loyalty' ? 'dash-tabs__item is-active' : 'dash-tabs__item'
            }
            onClick={() => setActiveTab('loyalty')}
          >
            Điểm thưởng
            <span className="dash-tabs__count">{loyaltyPoints}</span>
          </button>
        </div>

        {error && (
          <div className="alert alert--error" role="alert">
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {activeTab === 'requests' ? (
          <div className="req-grid">
            <section className="card">
              <h2 className="card__title">Gửi yêu cầu</h2>

              {success && (
                <div className="alert alert--success" role="status">
                  <i className="fa-solid fa-circle-check" aria-hidden="true" />
                  <span>{success}</span>
                </div>
              )}

              <form className="form" onSubmit={handleSubmit} noValidate>
                <div className="form__grid">
                  <Field
                    id="req-device"
                    label="Thiết bị"
                    name="device"
                    placeholder="VD: Máy giặt"
                    value={form.device}
                    onChange={(event) => update('device', event.target.value)}
                    error={fieldErrors.device}
                  />

                  <Field
                    id="req-phone"
                    label="Số điện thoại"
                    name="phone"
                    type="tel"
                    placeholder="VD: 0912 345 678"
                    value={form.phone}
                    onChange={(event) => update('phone', event.target.value)}
                    error={fieldErrors.phone}
                  />
                </div>

                <Field
                  id="req-address"
                  label="Địa chỉ"
                  name="address"
                  placeholder="Số nhà, đường, phường/xã"
                  value={form.address}
                  onChange={(event) => update('address', event.target.value)}
                  error={fieldErrors.address}
                />

                <div className={fieldErrors.issue ? 'field field--error' : 'field'}>
                  <label htmlFor="req-issue">Mô tả lỗi</label>
                  <div className="field__control">
                    <textarea
                      id="req-issue"
                      name="issue"
                      rows="3"
                      placeholder="VD: Rò rỉ nước dưới chậu rửa…"
                      value={form.issue}
                      onChange={(event) => update('issue', event.target.value)}
                      aria-invalid={fieldErrors.issue ? 'true' : undefined}
                    />
                  </div>
                  {fieldErrors.issue && (
                    <span className="field__error" role="alert">
                      {fieldErrors.issue}
                    </span>
                  )}
                </div>

                <div className="form__actions">
                  <button
                    className="btn btn--primary btn--block"
                    type="submit"
                    disabled={busy}
                  >
                    <i className="fa-solid fa-paper-plane" aria-hidden="true" />
                    {busy ? 'Đang gửi…' : 'Gửi yêu cầu'}
                  </button>
                </div>
              </form>
            </section>

            <section className="card">
              <h2 className="card__title">Yêu cầu của bạn ({requests.length})</h2>

              {loading ? (
                <p className="card__empty">Đang tải danh sách…</p>
              ) : requests.length === 0 ? (
                <div className="empty-block">
                  <span className="empty-block__icon">
                    <i className="fa-solid fa-wrench" aria-hidden="true" />
                  </span>
                  <p>Chưa có yêu cầu nào. Gửi yêu cầu đầu tiên ở khung bên cạnh.</p>
                </div>
              ) : (
                <ul className="req-list">
                  {requests.map((request) => {
                    const scheduleDate = firstValue(
                      request.scheduledDate,
                      request.appointmentDate,
                    )
                    const scheduleTime = firstValue(
                      request.scheduledTime,
                      request.appointmentTime,
                    )

                    return (
                      <li key={request.id}>
                        <Link
                          to={`/customer/requests/${encodeURIComponent(request.id)}`}
                          className="req-item req-item--link"
                        >
                          <div className="req-item__top">
                            <div>
                              <strong>
                                {firstValue(
                                  request.service,
                                  request.serviceName,
                                  request.device,
                                  'Yêu cầu sửa chữa',
                                )}
                              </strong>
                              {scheduleDate && (
                                <div className="req-item__schedule">
                                  <i className="fa-solid fa-calendar-days" aria-hidden="true" />
                                  Hẹn: {scheduleDate}
                                  {scheduleTime ? ` (${scheduleTime})` : ''}
                                </div>
                              )}
                            </div>
                            <StatusBadge status={request.status} />
                          </div>

                          <p className="req-item__issue">{request.issue}</p>
                          <p className="req-item__meta">
                            <i className="fa-solid fa-location-dot" aria-hidden="true" />{' '}
                            {request.address}
                          </p>
                          {request.repairmanName && (
                            <p className="req-item__meta">
                              <i className="fa-solid fa-user-gear" aria-hidden="true" />{' '}
                              Thợ phụ trách: <strong>{request.repairmanName}</strong>
                            </p>
                          )}
                          {request.quote && (
                            <p className="req-item__meta">
                              <i className="fa-solid fa-file-invoice-dollar" aria-hidden="true" />{' '}
                              Báo giá ({request.quote.type === 'cod' ? 'COD' : 'Online'}):{' '}
                              <strong>{fmtMoney(request.quote.total)}</strong> ·{' '}
                              {request.paymentStatus === 'paid' ? 'Đã thanh toán' : 'Chờ thanh toán'}
                            </p>
                          )}

                          <div className="req-item__foot">
                            <span className="req-item__date">
                              {fmtDate(request.createdAt)}
                            </span>
                            <span className="req-item__cta">
                              Chi tiết
                              <i className="fa-solid fa-chevron-right" aria-hidden="true" />
                            </span>
                          </div>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>
        ) : activeTab === 'orders' ? (
          <section className="card">
            <div className="toolbar">
              <h2 className="card__title">Đơn dịch vụ của bạn ({orders.length})</h2>
              <span className="toolbar__spacer" />
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={loadOrders}
                disabled={ordersLoading}
              >
                <i
                  className={`fa-solid ${
                    ordersLoading ? 'fa-spinner fa-spin' : 'fa-rotate'
                  }`}
                  aria-hidden="true"
                />
                Làm mới
              </button>
            </div>

            {success && (
              <div className="alert alert--success" role="status">
                <i className="fa-solid fa-circle-check" aria-hidden="true" />
                <span>{success}</span>
              </div>
            )}

            {ordersLoading ? (
              <p className="card__empty">Đang tải danh sách đơn dịch vụ…</p>
            ) : orders.length === 0 ? (
              <div className="empty-block">
                <span className="empty-block__icon">
                  <i className="fa-solid fa-receipt" aria-hidden="true" />
                </span>
                <p>Chưa có đơn dịch vụ nào.</p>
                <Link to="/services" className="btn btn--primary btn--sm">
                  Đặt lịch dịch vụ
                </Link>
              </div>
            ) : (
              <ul className="order-list">
                {orders.map((ord) => {
                  const statusInfo = ORDER_STATUS_LABELS[ord.status] || {
                    label: ord.status,
                    cls: 'status--pending',
                    icon: 'fa-circle-info',
                  }
                  const total = ord.finalAmount ?? ord.totalAmount ?? 0

                  return (
                    <li key={ord.id}>
                      <Link
                        to={`/customer/orders/${encodeURIComponent(ord.id)}`}
                        className="order-item order-item--row"
                      >
                        <div className="order-item__main">
                          <strong className="order-item__code">Đơn #{ord.id}</strong>
                          <span className="order-item__meta">
                            {fmtDate(ord.createdAt)} · {ord.items?.length ?? 0} dịch vụ
                          </span>
                        </div>

                        <span className={`status ${statusInfo.cls}`}>
                          <i className={`fa-solid ${statusInfo.icon}`} aria-hidden="true" />
                          {statusInfo.label}
                        </span>

                        <strong className="order-item__total">{fmtMoney(total)}</strong>

                        <span className="order-item__cta">
                          Chi tiết
                          <i className="fa-solid fa-chevron-right" aria-hidden="true" />
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        ) : (
          <div className="loyalty">
            <section className="loyalty__card">
              <span className="loyalty__eyebrow">Điểm thưởng khả dụng</span>

              <p className="loyalty__balance">
                <strong>{loyaltyPoints}</strong>
                <span>điểm</span>
              </p>

              <p className="loyalty__equiv">
                ≈ {fmtMoney(loyaltyPoints * 1000)} khi thanh toán · 1 điểm / 10.000₫
              </p>

              <ul className="loyalty__rules">
                <li className="loyalty__rule">
                  <i className="fa-solid fa-circle-check" aria-hidden="true" />
                  <span>Tích 1 điểm cho mỗi 10.000₫</span>
                </li>
                <li className="loyalty__rule">
                  <i className="fa-solid fa-coins" aria-hidden="true" />
                  <span>1 điểm = 1.000₫ giảm giá</span>
                </li>
                <li className="loyalty__rule">
                  <i className="fa-solid fa-tags" aria-hidden="true" />
                  <span>Dùng tối đa 30% giá trị đơn</span>
                </li>
              </ul>
            </section>

            <section className="card">
              <div className="toolbar">
                <h2 className="card__title">Lịch sử điểm</h2>
                <span className="toolbar__spacer" />
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={loadLoyalty}
                  disabled={loyaltyLoading}
                >
                  <i
                    className={`fa-solid ${
                      loyaltyLoading ? 'fa-spinner fa-spin' : 'fa-rotate'
                    }`}
                    aria-hidden="true"
                  />
                  Làm mới
                </button>
              </div>

              {loyaltyLoading ? (
                <p className="card__empty">Đang tải lịch sử điểm…</p>
              ) : loyaltyLogs.length === 0 ? (
                <div className="empty-block">
                  <span className="empty-block__icon">
                    <i className="fa-solid fa-star" aria-hidden="true" />
                  </span>
                  <p>Chưa có giao dịch điểm nào.</p>
                  <Link to="/services" className="btn btn--primary btn--sm">
                    Đặt dịch vụ để tích điểm
                  </Link>
                </div>
              ) : (
                <div className="loyalty-table-wrap">
                  <table className="loyalty-table">
                    <thead>
                      <tr>
                        <th>Thời gian</th>
                        <th>Nội dung</th>
                        <th className="loyalty-table__points">Điểm</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loyaltyLogs.map((log) => {
                        const isEarn = log.type === 'earn'
                        const isRedeem = log.type === 'redeem'
                        const pts = log.points ?? 0

                        return (
                          <tr key={log.id}>
                            <td className="loyalty-table__time">
                              {fmtDateTime(log.createdAt)}
                            </td>
                            <td>
                              {isEarn
                                ? 'Tích điểm đơn dịch vụ'
                                : isRedeem
                                  ? 'Quy đổi giảm giá'
                                  : 'Hoàn điểm thưởng'}
                              {log.orderId && (
                                <>
                                  <br />
                                  <Link
                                    to={`/customer/orders/${encodeURIComponent(log.orderId)}`}
                                  >
                                    Đơn hàng #{log.orderId}
                                  </Link>
                                </>
                              )}
                            </td>
                            <td
                              className={`loyalty-table__points ${
                                pts > 0 ? 'text-success' : 'text-danger'
                              }`}
                            >
                              {pts > 0 ? `+${pts}` : pts}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
