import { Link, useLocation, useSearchParams } from 'react-router-dom'

/**
 * Trang kết quả thanh toán điện tử (Stripe / MoMo / ZaloPay).
 * `status` = 'success' | 'cancelled'
 * `simulated=1` → server chưa cấu hình cổng thanh toán, chỉ mô phỏng.
 */
export default function PaymentResult({ status = 'success' }) {
  const [params] = useSearchParams()
  const location = useLocation()
  const orderId =
    params.get('orderId') ||
    new URLSearchParams(location.search).get('orderId') ||
    ''
  const simulated = params.get('simulated') === '1'
  const success = status === 'success'
  const simulatedSuccess = simulated && success

  const state = simulatedSuccess ? 'simulated' : success ? 'success' : 'cancelled'

  const heading =
    state === 'simulated'
      ? 'Thanh toán mô phỏng'
      : state === 'success'
        ? 'Thanh toán thành công'
        : 'Thanh toán đã hủy'

  const description =
    state === 'simulated'
      ? 'Cổng thanh toán chưa cấu hình nên chưa trừ tiền.'
      : state === 'success'
        ? 'Kỹ thuật viên sẽ liên hệ xác nhận thời gian.'
        : 'Bạn có thể thanh toán lại hoặc chọn hình thức khác.'

  const alertTone =
    state === 'simulated' ? 'alert--info' : state === 'success' ? 'alert--success' : 'alert--error'

  const alertIcon =
    state === 'simulated'
      ? 'fa-circle-info'
      : state === 'success'
        ? 'fa-circle-check'
        : 'fa-circle-xmark'

  const alertText =
    state === 'simulated'
      ? 'Chưa có khoản thanh toán thật nào được thực hiện.'
      : state === 'success'
        ? 'Giao dịch đã hoàn tất.'
        : 'Bạn đã hủy phiên thanh toán.'

  return (
    <div className="page payment-result">
      <header className="page__header">
        <h1>{heading}</h1>
        <p>{description}</p>
      </header>

      <div className={`alert ${alertTone}`} role="status">
        <i className={`fa-solid ${alertIcon}`} aria-hidden="true" />
        <span>
          {alertText}
          {orderId ? ` Mã đơn: #${orderId}` : ''}
        </span>
      </div>

      <div className="payment-result__actions">
        <Link to="/customer" className="btn btn--primary">
          Xem đơn dịch vụ
        </Link>
        <Link to="/services" className="btn btn--outline">
          Tiếp tục chọn dịch vụ
        </Link>
      </div>
    </div>
  )
}
