import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCart } from '../context/useCart.js'
import { ordersApi, paymentsApi } from '../lib/orders.js'
import { loyaltyApi } from '../lib/loyalty.js'
import { computeDiscount, isValidPromoCode, normalizePromoCode } from '../lib/promo.js'
import { fmtMoney } from '../lib/format.js'
import { rememberDemoPayment } from '../lib/paymentDemo.js'

const PAYMENT_METHOD_LABEL = {
  cod: 'Thanh toán khi nghiệm thu (COD)',
  momo: 'Ví MoMo',
  zalopay: 'Ví ZaloPay',
  stripe: 'Thẻ quốc tế',
}

const PAYMENT_OPTIONS = [
  { value: 'cod', icon: 'fa-money-bill-wave', label: 'Thanh toán khi nghiệm thu (COD)' },
  { value: 'momo', icon: 'fa-qrcode', label: 'Ví MoMo' },
  { value: 'zalopay', icon: 'fa-qrcode', label: 'Ví ZaloPay' },
  { value: 'stripe', icon: 'fa-credit-card', label: 'Thẻ quốc tế' },
]

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

export default function CartCheckoutModal({ isOpen, items, user, onClose, onOrderCreated }) {
  const { clearCart } = useCart()

  const [form, setForm] = useState(() => ({
    receiverName: user?.displayName || '',
    phone: user?.phone || '',
    address: '',
    note: '',
    paymentMethod: 'cod',
    promoCode: '',
  }))
  const [loyaltyPoints, setLoyaltyPoints] = useState(0)
  const [pointsToRedeem, setPointsToRedeem] = useState(0)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [createdOrder, setCreatedOrder] = useState(null)
  const [submitError, setSubmitError] = useState('')
  const [paySession, setPaySession] = useState(null)
  const [payStatus, setPayStatus] = useState('idle') // 'idle' | 'pending' | 'confirmed' | 'failed'
  const [payBusy, setPayBusy] = useState(false)
  const [payError, setPayError] = useState('')

  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const openerRef = useRef(null)

  const handleClose = () => {
    setCreatedOrder(null)
    setSubmitError('')
    setPaySession(null)
    setPayStatus('idle')
    setPayError('')
    onClose()
  }

  useEffect(() => {
    if (!user || !isOpen) return
    loyaltyApi
      .getPoints()
      .then((res) => {
        const pts = Number(res?.points ?? res?.loyalty?.points ?? res?.data?.points ?? 0)
        setLoyaltyPoints(pts)
      })
      .catch((err) => {
        console.warn('Lỗi lấy điểm:', err)
      })
  }, [user, isOpen])

  // Khoá scroll + trả focus về nút mở khi đóng.
  useEffect(() => {
    if (!isOpen) return undefined

    openerRef.current = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 0)

    return () => {
      window.clearTimeout(focusTimer)
      document.body.style.overflow = previousOverflow
      if (openerRef.current && typeof openerRef.current.focus === 'function') {
        openerRef.current.focus()
      }
    }
  }, [isOpen])

  // Đóng bằng Escape + focus trap cơ bản.
  useEffect(() => {
    if (!isOpen) return undefined

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        handleClose()
        return
      }

      if (event.key !== 'Tab' || !dialogRef.current) return

      const focusable = dialogRef.current.querySelectorAll(FOCUSABLE_SELECTOR)
      if (focusable.length === 0) return

      const first = focusable[0]
      const last = focusable[focusable.length - 1]

      if (!dialogRef.current.contains(document.activeElement)) {
        event.preventDefault()
        first.focus()
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen])

  // Tự động kiểm tra trạng thái thanh toán MoMo khi đang mở QR / cổng thanh toán
  useEffect(() => {
    if (
      !isOpen ||
      !paySession?.paymentId ||
      paySession.kind === 'stripe' ||
      paySession.simulated ||
      payStatus !== 'pending'
    ) {
      return undefined
    }

    const timer = window.setInterval(() => {
      paymentsApi
        .checkMoMoStatus(paySession.paymentId)
        .then((res) => {
          const nextStatus = res?.payment?.status
          if (nextStatus === 'confirmed' || nextStatus === 'completed') {
            setPayStatus('confirmed')
          } else if (nextStatus === 'failed') {
            setPayStatus('failed')
            setPayError(
              res?.payment?.gatewayMessage ||
                'Giao dịch MoMo thất bại hoặc đã hết hạn. Vui lòng tạo mã mới.',
            )
          }
        })
        .catch(() => {})
    }, 3000)

    return () => window.clearInterval(timer)
  }, [isOpen, paySession, payStatus])

  if (!isOpen) return null

  const totalAmount = items.reduce((sum, item) => sum + item.price * item.quantity, 0)

  const discountPreview = computeDiscount(form.promoCode, totalAmount)
  const promoCode = normalizePromoCode(form.promoCode)

  const update = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }))
    setErrors((prev) => (prev[name] ? { ...prev, [name]: undefined } : prev))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()

    const nextErrors = {}
    if (!form.receiverName.trim()) nextErrors.receiverName = 'Vui lòng nhập họ tên người nhận.'
    if (!form.phone.trim()) nextErrors.phone = 'Vui lòng nhập số điện thoại.'
    if (!form.address.trim()) nextErrors.address = 'Vui lòng nhập địa chỉ nhận hàng / lắp đặt.'
    if (promoCode && !isValidPromoCode(promoCode)) {
      nextErrors.promoCode = 'Mã khuyến mãi không hợp lệ.'
    }

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setBusy(true)
    setSubmitError('')

    try {
      const discountAmount = computeDiscount(promoCode, totalAmount)
      const orderPayload = {
        receiverName: form.receiverName.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        note: form.note.trim(),
        paymentMethod: form.paymentMethod,
        items: items.map((item) => ({
          productId: item.productId,
          productName: item.productName,
          productImage: item.productImage,
          category: item.category,
          price: item.price,
          quantity: item.quantity,
        })),
        promoCode,
        discountAmount,
        pointsToRedeem: pointsToRedeem > 0 ? pointsToRedeem : undefined,
      }

      const res = await ordersApi.create(orderPayload)
      setCreatedOrder(res.order)
      if (onOrderCreated) onOrderCreated()
      clearCart()
    } catch (err) {
      setSubmitError(err.message || 'Đặt hàng thất bại. Vui lòng thử lại.')
    } finally {
      setBusy(false)
    }
  }

  // Tạo phiên thanh toán điện tử (MoMo/ZaloPay QR hoặc Stripe checkout)
  const startElectronicPayment = async () => {
    if (!createdOrder) return
    setPayBusy(true)
    setPayError('')
    try {
      const amount = createdOrder.finalAmount ?? createdOrder.totalAmount
      if (createdOrder.paymentMethod === 'stripe') {
        const { sessionUrl, paymentId, simulated } = await paymentsApi.createStripe(
          createdOrder.id,
          amount,
        )
        setPaySession({ kind: 'stripe', url: sessionUrl, paymentId, simulated })
        setPayStatus(simulated ? 'confirmed' : 'pending')
        if (sessionUrl) window.open(sessionUrl, '_blank', 'noopener')
      } else {
        const res = await paymentsApi.createMoMo(
          createdOrder.id,
          amount,
          `Đơn hàng #${createdOrder.id}`,
        )
        const url = res?.payUrl || res?.momoUrl || ''
        if (!url) {
          throw new Error('Không nhận được liên kết thanh toán MoMo.')
        }
        setPaySession({
          kind: createdOrder.paymentMethod,
          url,
          qrCodeUrl: res?.qrCodeUrl || '',
          deeplink: res?.deeplink || '',
          paymentId: res?.paymentId || '',
          simulated: false,
        })
        setPayStatus('pending')
        // Chuyển thẳng trình duyệt sang trang thanh toán của MoMo.
        rememberDemoPayment(res)
        window.location.href = url
      }
    } catch (err) {
      setPayError(err.message || 'Không tạo được phiên thanh toán. Vui lòng thử lại.')
    } finally {
      setPayBusy(false)
    }
  }

  return (
    <div className="checkout-backdrop" onClick={handleClose}>
      <div
        ref={dialogRef}
        className="checkout"
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkout-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          ref={closeRef}
          type="button"
          className="checkout__close"
          onClick={handleClose}
          aria-label="Đóng hộp thoại đặt dịch vụ"
        >
          <i className="fa-solid fa-xmark" aria-hidden="true" />
        </button>

        {createdOrder ? (
          <div className="checkout__success">
            <div className="checkout__success-icon">
              <i className="fa-solid fa-circle-check" aria-hidden="true" />
            </div>
            <h3 id="checkout-title" className="checkout__title">
              Đặt dịch vụ thành công
            </h3>
            <p className="checkout__success-desc">
              Thợ sẽ gọi số <strong>{createdOrder.phone}</strong> để xác nhận thời gian.
            </p>

            <div className="checkout__meta">
              <div className="checkout__meta-row">
                <span>Mã đơn</span>
                <strong>#{createdOrder.id}</strong>
              </div>
              <div className="checkout__meta-row">
                <span>Tổng thanh toán</span>
                <strong>{fmtMoney(createdOrder.finalAmount ?? createdOrder.totalAmount)}</strong>
              </div>
              <div className="checkout__meta-row">
                <span>Hình thức</span>
                <span>
                  {PAYMENT_METHOD_LABEL[createdOrder.paymentMethod] || 'Thanh toán khi nghiệm thu (COD)'}
                </span>
              </div>
              {createdOrder.discountAmount > 0 && (
                <div className="checkout__meta-row">
                  <span>Giảm giá mã</span>
                  <strong>-{fmtMoney(createdOrder.discountAmount)}</strong>
                </div>
              )}
              {createdOrder.pointsDiscount > 0 && (
                <div className="checkout__meta-row">
                  <span>Giảm từ điểm thưởng</span>
                  <strong>-{fmtMoney(createdOrder.pointsDiscount)}</strong>
                </div>
              )}
              {createdOrder.pointsToEarn > 0 && (
                <div className="checkout__meta-row checkout__meta-row--earn">
                  <span>Điểm thưởng dự kiến</span>
                  <strong>+{createdOrder.pointsToEarn} điểm</strong>
                </div>
              )}
            </div>

            {createdOrder.paymentMethod && createdOrder.paymentMethod !== 'cod' && (
              <div className="checkout__pay">
                <p className="checkout__pay-title">
                  {createdOrder.paymentMethod === 'stripe'
                    ? 'Thanh toán bằng thẻ quốc tế'
                    : `Thanh toán qua ${createdOrder.paymentMethod === 'zalopay' ? 'ZaloPay' : 'MoMo'}`}
                </p>

                {payError && (
                  <div className="alert alert--error" role="alert">
                    <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                    <span>{payError}</span>
                  </div>
                )}

                {(!paySession || payStatus === 'failed') && (
                  <button
                    type="button"
                    className={
                      createdOrder.paymentMethod === 'stripe'
                        ? 'btn btn--primary'
                        : 'btn btn--momo'
                    }
                    onClick={startElectronicPayment}
                    disabled={payBusy}
                  >
                    {payBusy
                      ? 'Đang tạo mã...'
                      : payStatus === 'failed'
                        ? 'Tạo lại mã thanh toán'
                        : createdOrder.paymentMethod === 'stripe'
                          ? 'Tạo mã thanh toán'
                          : 'Thanh toán qua MoMo'}
                  </button>
                )}

                {paySession && paySession.kind !== 'stripe' && payStatus === 'confirmed' && (
                  <div className="alert alert--success" role="status">
                    <i className="fa-solid fa-circle-check" aria-hidden="true" />
                    <span>Đã xác nhận thanh toán MoMo thành công!</span>
                  </div>
                )}

                {paySession &&
                  paySession.kind !== 'stripe' &&
                  paySession.url &&
                  payStatus === 'pending' && (
                    <div className="checkout__qr">
                      <img
                        className="checkout__qr-img"
                        src={
                          paySession.qrCodeUrl ||
                          `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(paySession.url)}`
                        }
                        alt="Mã QR thanh toán"
                        loading="lazy"
                        decoding="async"
                      />
                      <p className="checkout__pay-note">
                        Quét mã bằng ứng dụng{' '}
                        {createdOrder.paymentMethod === 'zalopay' ? 'ZaloPay' : 'MoMo'} hoặc
                        mở cổng thanh toán bên dưới.
                      </p>
                      <a href={paySession.url} className="btn btn--momo">
                        Mở cổng thanh toán MoMo
                      </a>
                    </div>
                  )}

                {paySession && paySession.kind === 'stripe' && (
                  <div className="checkout__qr">
                    <p className="checkout__pay-note">Trang thanh toán đã mở ở tab mới.</p>
                    <a
                      href={paySession.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn--primary"
                    >
                      Mở trang thanh toán
                    </a>
                  </div>
                )}
              </div>
            )}

            <div className="checkout__success-actions">
              {user ? (
                <Link to="/customer" className="btn btn--primary" onClick={handleClose}>
                  Xem đơn dịch vụ
                </Link>
              ) : (
                <button type="button" className="btn btn--primary" onClick={handleClose}>
                  Tiếp tục chọn dịch vụ
                </button>
              )}
              <button type="button" className="btn btn--outline" onClick={handleClose}>
                Đóng
              </button>
            </div>
          </div>
        ) : (
          <div className="checkout__content">
            <header className="checkout__header">
              <h3 id="checkout-title" className="checkout__title">
                Xác nhận đặt dịch vụ
              </h3>
              <p className="checkout__sub">
                {items.length} dịch vụ · Điền thông tin để thợ liên hệ.
              </p>
            </header>

            {submitError && (
              <div className="alert alert--error" role="alert">
                <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            <ul className="checkout__items">
              {items.map((item) => (
                <li key={item.key} className="checkout__item">
                  <span className="checkout__item-thumb">
                    {item.productImage ? (
                      <img
                        src={item.productImage}
                        alt={item.productName}
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <i className="fa-solid fa-wrench" aria-hidden="true" />
                    )}
                  </span>
                  <span className="checkout__item-name">{item.productName}</span>
                  <span className="checkout__item-price">
                    {fmtMoney(item.price * item.quantity)}
                  </span>
                </li>
              ))}
            </ul>

            <form onSubmit={handleSubmit} className="checkout__form">
              <div className="checkout__grid">
                <div className="field">
                  <label htmlFor="cartReceiver">Họ và tên người nhận *</label>
                  <div className="field__control">
                    <input
                      id="cartReceiver"
                      type="text"
                      placeholder="VD: Nguyễn Văn A"
                      value={form.receiverName}
                      onChange={(e) => update('receiverName', e.target.value)}
                    />
                  </div>
                  {errors.receiverName && (
                    <span className="field__error">{errors.receiverName}</span>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="cartPhone">Số điện thoại *</label>
                  <div className="field__control">
                    <input
                      id="cartPhone"
                      type="tel"
                      placeholder="VD: 0912 345 678"
                      value={form.phone}
                      onChange={(e) => update('phone', e.target.value)}
                    />
                  </div>
                  {errors.phone && <span className="field__error">{errors.phone}</span>}
                </div>

                <div className="field checkout__field--full">
                  <label htmlFor="cartAddress">Địa chỉ cần sửa chữa *</label>
                  <div className="field__control">
                    <input
                      id="cartAddress"
                      type="text"
                      placeholder="Số nhà, đường, phường/xã..."
                      value={form.address}
                      onChange={(e) => update('address', e.target.value)}
                    />
                  </div>
                  {errors.address && <span className="field__error">{errors.address}</span>}
                </div>

                <div className="field checkout__field--full">
                  <label htmlFor="cartNote">Ghi chú thêm</label>
                  <div className="field__control">
                    <textarea
                      id="cartNote"
                      rows="2"
                      placeholder="VD: Lắp đặt sau 14h, gọi trước khi đến."
                      value={form.note}
                      onChange={(e) => update('note', e.target.value)}
                    />
                  </div>
                </div>

                <div className="field checkout__field--full">
                  <label>Phương thức thanh toán</label>
                  <div className="checkout__payments" role="radiogroup" aria-label="Phương thức thanh toán">
                    {PAYMENT_OPTIONS.map((option) => (
                      <label
                        key={option.value}
                        className={`checkout__payment${
                          form.paymentMethod === option.value ? ' is-active' : ''
                        }`}
                      >
                        <input
                          type="radio"
                          name="paymentMethod"
                          value={option.value}
                          checked={form.paymentMethod === option.value}
                          onChange={(e) => update('paymentMethod', e.target.value)}
                        />
                        <i className={`fa-solid ${option.icon}`} aria-hidden="true" />
                        <span>{option.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="cartPromo">Mã khuyến mãi</label>
                  <div className="field__control">
                    <input
                      id="cartPromo"
                      type="text"
                      placeholder="VD: PROMO10"
                      value={form.promoCode || ''}
                      onChange={(e) => update('promoCode', e.target.value)}
                    />
                  </div>
                  {errors.promoCode && (
                    <span className="field__error">{errors.promoCode}</span>
                  )}
                </div>

                {user ? (
                  <div className="field checkout__field--full checkout__loyalty">
                    <label>
                      Điểm thưởng hiện có:{' '}
                      <strong className="checkout__loyalty-value">{loyaltyPoints} điểm</strong>
                    </label>

                    {loyaltyPoints > 0 ? (
                      <>
                        <div className="checkout__loyalty-row">
                          <input
                            type="number"
                            aria-label="Số điểm cần dùng"
                            min="0"
                            max={Math.min(loyaltyPoints, Math.floor((totalAmount * 0.3) / 1000))}
                            value={pointsToRedeem || ''}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0)
                              const maxPts = Math.min(loyaltyPoints, Math.floor((totalAmount * 0.3) / 1000))
                              setPointsToRedeem(Math.min(val, maxPts))
                            }}
                            placeholder="Số điểm cần dùng"
                          />
                          <button
                            type="button"
                            className="btn btn--outline btn--sm"
                            onClick={() => {
                              const maxPts = Math.min(loyaltyPoints, Math.floor((totalAmount * 0.3) / 1000))
                              setPointsToRedeem(maxPts)
                            }}
                          >
                            Dùng tối đa
                          </button>
                        </div>
                        {pointsToRedeem > 0 ? (
                          <p className="checkout__loyalty-note">
                            Đổi {pointsToRedeem} điểm, giảm {fmtMoney(pointsToRedeem * 1000)}.
                          </p>
                        ) : (
                          <p className="checkout__loyalty-note">
                            1 điểm = 1.000 VNĐ, tối đa 30% giá trị đơn.
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="checkout__loyalty-note">
                        Chưa có điểm. Đơn này tích {Math.floor(totalAmount / 10000)} điểm.
                      </p>
                    )}
                  </div>
                ) : null}
              </div>

              <div className="checkout__pricing">
                <div className="checkout__pricing-row">
                  <span>Tạm tính</span>
                  <span>{fmtMoney(totalAmount)}</span>
                </div>
                {discountPreview > 0 && (
                  <div className="checkout__pricing-row">
                    <span>Giảm giá ({promoCode})</span>
                    <span>-{fmtMoney(discountPreview)}</span>
                  </div>
                )}
                {pointsToRedeem > 0 && (
                  <div className="checkout__pricing-row">
                    <span>Giảm từ điểm ({pointsToRedeem} điểm)</span>
                    <span>-{fmtMoney(pointsToRedeem * 1000)}</span>
                  </div>
                )}
                <div className="checkout__pricing-row checkout__pricing-row--total">
                  <span>Tổng tiền</span>
                  <strong>
                    {fmtMoney(Math.max(0, totalAmount - discountPreview - pointsToRedeem * 1000))}
                  </strong>
                </div>
              </div>

              <div className="checkout__actions">
                <button type="button" className="btn btn--outline" onClick={handleClose} disabled={busy}>
                  Hủy
                </button>
                <button type="submit" className="btn btn--primary" disabled={busy}>
                  {busy ? 'Đang xử lý...' : 'Xác nhận đặt hàng'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  )
}
