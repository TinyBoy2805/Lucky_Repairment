import { useEffect, useRef } from 'react'
import { fmtDate, fmtMoney } from '../lib/format.js'

const REQUEST_STEPS = [
  { key: 'pending', label: 'Chờ nhận' },
  { key: 'assigned', label: 'Đã nhận việc' },
  { key: 'in_progress', label: 'Đang kiểm tra / sửa' },
  { key: 'quoted', label: 'Báo giá' },
  { key: 'done', label: 'Hoàn thành' },
]

const REQUEST_STEP_INDEX = {
  pending: 0,
  assigned: 1,
  in_progress: 2,
  quoted: 3,
  done: 4,
}

const ORDER_STEPS = [
  { label: 'Nhận đơn' },
  { label: 'Đi tới' },
  { label: 'Đã tới' },
  { label: 'Báo giá' },
  { label: 'Hoàn thành' },
]

const ORDER_STEP_INDEX = {
  pending: 0,
  payment_verified: 0,
  confirmed: 0,
  on_the_way: 1,
  delivering: 1,
  arrived: 2,
  quoted: 3,
  accepted: 3,
  completed: 4,
}

const firstValue = (...values) =>
  values.find((value) => value !== undefined && value !== null && value !== '')

const categoryText = (value) => {
  if (value === 'electric') return 'Sửa chữa điện'
  if (value === 'water') return 'Sửa chữa nước'
  return 'Chưa xác định'
}

const quoteItemName = (item) => firstValue(item?.name, item?.productName, 'Hạng mục')
const quoteItemAmount = (item) => {
  const amount = Number(item?.amount)
  if (Number.isFinite(amount) && amount) return amount
  return (Math.trunc(Number(item?.quantity)) || 0) * (Math.round(Number(item?.unitPrice ?? item?.price)) || 0)
}

function InfoRow({ icon, label, value, wide }) {
  return (
    <div className={`job-modal__info${wide ? ' job-modal__info--wide' : ''}`}>
      <span className="job-modal__info-icon">
        <i className={`fa-solid ${icon}`} aria-hidden="true" />
      </span>
      <div className="job-modal__info-body">
        <span className="job-modal__info-label">{label}</span>
        <span className="job-modal__info-value">{value}</span>
      </div>
    </div>
  )
}

/**
 * Hộp thoại xem chi tiết 1 việc của thợ (yêu cầu sửa chữa hoặc đơn dịch vụ).
 * Hiển thị tiến trình, thông tin khách/địa chỉ, báo giá/quyết toán và các nút thao tác.
 */
export default function JobDetailModal({
  kind = 'request',
  record,
  onClose,
  actions = [],
  paymentNote = '',
  quoteEditor = null,
  error = '',
  notice = '',
}) {
  const closeRef = useRef(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onCloseRef.current?.()
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handleKeyDown)
    closeRef.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  if (!record) return null

  const isRequest = kind === 'request'
  const cancelled = record.status === 'cancelled'
  const finished = isRequest ? record.status === 'done' : record.status === 'completed'
  const steps = isRequest ? REQUEST_STEPS : ORDER_STEPS
  const stepLookup = isRequest ? REQUEST_STEP_INDEX : ORDER_STEP_INDEX
  const currentStep = stepLookup[record.status] ?? 0

  const total = Number(
    isRequest
      ? record.finalAmount ?? record.estimatedPrice ?? record.quote?.total
      : record.finalAmount ?? record.totalAmount ?? record.quote?.total,
  ) || 0
  const quote = record.quote
  const settlement = record.settlement
  const items = isRequest ? [] : record.items || []

  const infoRows = isRequest
    ? [
        {
          icon: 'fa-screwdriver-wrench',
          label: 'Dịch vụ / thiết bị',
          value: firstValue(record.serviceName, record.device, 'Yêu cầu sửa chữa'),
        },
        { icon: 'fa-layer-group', label: 'Danh mục', value: categoryText(record.category) },
        {
          icon: 'fa-location-dot',
          label: 'Địa chỉ',
          value: record.address || '—',
          wide: true,
        },
        {
          icon: 'fa-calendar-day',
          label: 'Lịch hẹn',
          value: record.appointmentDate
            ? `${record.appointmentDate}${
                record.appointmentTime ? ` · ${record.appointmentTime}` : ''
              }`
            : `Gửi ${fmtDate(record.createdAt)}`,
        },
        { icon: 'fa-user', label: 'Khách hàng', value: record.customerName || '—' },
        {
          icon: 'fa-phone',
          label: 'Số điện thoại',
          value: record.phone || record.customerPhone || 'Chưa có SĐT',
        },
        { icon: 'fa-tag', label: 'Giá dự kiến', value: fmtMoney(total) },
        {
          icon: 'fa-circle-info',
          label: 'Mô tả sự cố',
          value: record.issue || '—',
          wide: true,
        },
        ...(record.notes
          ? [{ icon: 'fa-note-sticky', label: 'Ghi chú của khách', value: record.notes, wide: true }]
          : []),
        ...(record.repairmanName
          ? [{ icon: 'fa-user-check', label: 'Thợ phụ trách', value: record.repairmanName }]
          : []),
      ]
    : [
        { icon: 'fa-user', label: 'Người nhận', value: record.receiverName || '—' },
        { icon: 'fa-phone', label: 'Số điện thoại', value: record.phone || '—' },
        {
          icon: 'fa-location-dot',
          label: 'Địa chỉ',
          value: record.address || '—',
          wide: true,
        },
        { icon: 'fa-calendar-day', label: 'Ngày đặt', value: fmtDate(record.createdAt) },
        { icon: 'fa-receipt', label: 'Tổng tiền', value: fmtMoney(total) },
        {
          icon: 'fa-list-check',
          label: 'Số dịch vụ',
          value: `${items.length} dịch vụ`,
        },
        ...(record.note
          ? [{ icon: 'fa-note-sticky', label: 'Ghi chú', value: record.note, wide: true }]
          : []),
        ...(record.repairmanName
          ? [{ icon: 'fa-user-check', label: 'Thợ phụ trách', value: record.repairmanName }]
          : []),
      ]

  return (
    <div
      className="job-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <div
        className="job-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="job-modal-title"
        tabIndex={-1}
      >
        <header className="job-modal__head">
          <div className="job-modal__heading">
            <span className="job-modal__eyebrow">
              {isRequest ? 'Yêu cầu sửa chữa' : 'Đơn dịch vụ'} · #{record.id}
            </span>
            <h2 id="job-modal-title">
              {isRequest
                ? firstValue(record.serviceName, record.device, 'Yêu cầu sửa chữa')
                : firstValue(record.receiverName, 'Đơn dịch vụ')}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="job-modal__close"
            onClick={() => onClose?.()}
            aria-label="Đóng chi tiết"
          >
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </header>

        <div className="job-modal__body">
          {error && (
            <div className="alert alert--error" role="alert">
              <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="alert alert--success" role="status">
              <i className="fa-solid fa-circle-check" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          <div className={`job-steps${cancelled ? ' job-steps--cancelled' : ''}`}>
            <ol className="job-steps__list">
              {steps.map((step, index) => {
                const isDone = !cancelled && (index < currentStep || (finished && index === currentStep))
                const isCurrent = !cancelled && !finished && index === currentStep
                return (
                  <li
                    key={step.key || step.label}
                    className={`job-steps__item${isDone ? ' is-done' : ''}${
                      isCurrent ? ' is-current' : ''
                    }`}
                  >
                    <span className="job-steps__dot">
                      {isDone ? (
                        <i className="fa-solid fa-check" aria-hidden="true" />
                      ) : (
                        index + 1
                      )}
                    </span>
                    <span className="job-steps__label">{step.label}</span>
                  </li>
                )
              })}
            </ol>
            {cancelled && (
              <p className="job-steps__cancelled">
                <i className="fa-solid fa-circle-xmark" aria-hidden="true" /> Việc này đã bị hủy.
              </p>
            )}
          </div>

          {paymentNote && (
            <div className="job-modal__payment">
              <i className="fa-solid fa-wallet" aria-hidden="true" />
              <span>{paymentNote}</span>
            </div>
          )}

          <section className="job-modal__section">
            <h3>Thông tin chi tiết</h3>
            <div className="job-modal__grid">
              {infoRows.map((row) => (
                <InfoRow key={row.label} {...row} />
              ))}
            </div>
          </section>

          {!isRequest && items.length > 0 && (
            <section className="job-modal__section">
              <h3>Dịch vụ trong đơn</h3>
              <ul className="job-modal__items">
                {items.map((item, index) => (
                  <li key={item.productId || `${item.productName}-${index}`}>
                    <span className="job-modal__item-name">
                      {firstValue(item.productName, item.name, 'Dịch vụ')}
                      <span className="job-modal__item-qty"> × {item.quantity ?? 1}</span>
                    </span>
                    <strong>{fmtMoney(item.subtotal ?? item.price)}</strong>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {quote && (
            <section className="job-modal__section">
              <div className="job-modal__section-head">
                <h3>
                  Báo giá điện tử ·{' '}
                  {quote.type === 'cod' ? 'Tiền mặt (COD)' : 'Thanh toán Online'}
                </h3>
                <span className="job-modal__badge">{fmtMoney(quote.total)}</span>
              </div>
              <ul className="job-modal__items">
                {(quote.items || []).map((item, index) => (
                  <li key={`${quoteItemName(item)}-${index}`}>
                    <span className="job-modal__item-name">
                      {quoteItemName(item)}
                      <span className="job-modal__item-qty">
                        {' '}
                        × {item.quantity ?? 1} · {fmtMoney(item.unitPrice ?? item.price)}
                      </span>
                    </span>
                    <strong>{fmtMoney(quoteItemAmount(item))}</strong>
                  </li>
                ))}
              </ul>
              {quote.note && <p className="job-modal__note">{quote.note}</p>}
            </section>
          )}

          {settlement && (
            <section className="job-modal__section">
              <h3>Quyết toán</h3>
              <ul className="job-modal__items">
                <li>
                  <span className="job-modal__item-name">
                    {settlement.method === 'cod' ? 'Thu tiền mặt (COD)' : 'Khách chuyển khoản'}
                  </span>
                  <strong>{fmtMoney(settlement.gross)}</strong>
                </li>
                <li>
                  <span className="job-modal__item-name">
                    Phí nền tảng ({settlement.commissionRate}%)
                  </span>
                  <strong>-{fmtMoney(settlement.commission)}</strong>
                </li>
                <li className="is-total">
                  <span className="job-modal__item-name">
                    {settlement.method === 'cod'
                      ? 'Ghi vào Ví nợ'
                      : 'Cộng vào Ví thu nhập'}
                  </span>
                  <strong>
                    {settlement.method === 'cod'
                      ? fmtMoney(settlement.commission)
                      : fmtMoney(settlement.net)}
                  </strong>
                </li>
              </ul>
            </section>
          )}

          {quoteEditor && <section className="job-modal__quote">{quoteEditor}</section>}
        </div>

        {actions.length > 0 && (
          <footer className="job-modal__foot">
            <span className="job-modal__foot-hint">
              {record.repairmanName
                ? `Phụ trách: ${record.repairmanName}`
                : 'Chưa có thợ nhận việc'}
            </span>
            <div className="job-modal__actions">
              {actions.map((action) => (
                <button
                  key={action.key}
                  type="button"
                  className={action.className || 'btn btn--outline btn--sm'}
                  onClick={action.onClick}
                  disabled={action.disabled}
                  title={action.title}
                >
                  {action.icon && (
                    <i className={`fa-solid ${action.icon}`} aria-hidden="true" />
                  )}
                  {action.busy && action.busyLabel ? action.busyLabel : action.label}
                </button>
              ))}
            </div>
          </footer>
        )}
      </div>
    </div>
  )
}
