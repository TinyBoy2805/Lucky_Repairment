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
  const paid = success && !simulated

  return (
    <div className="page">
      <header className="page__header">
        <h1>
          {simulated && success
            ? 'Thanh toán mô phỏng'
            : success
              ? 'Thanh toán thành công'
              : 'Thanh toán đã hủy'}
        </h1>
        <p>
          {simulated && success
            ? 'Cổng thanh toán chưa được cấu hình trên server nên giao dịch này chỉ mô phỏng, chưa trừ tiền. Vui lòng chọn COD hoặc liên hệ quản trị viên.'
            : success
              ? 'Cảm ơn bạn! Giao dịch đã được ghi nhận. Kỹ thuật viên sẽ liên hệ xác nhận thời gian đến sửa chữa.'
              : 'Giao dịch chưa hoàn tất. Bạn có thể thanh toán lại hoặc chọn hình thức thanh toán khác.'}
        </p>
      </header>

      <div
        className={`alert ${paid ? 'alert--success' : 'alert--error'}`}
        role="status"
        style={{ marginBottom: 16 }}
      >
        <span>
          {simulated && success
            ? 'Chưa có khoản thanh toán thật nào được thực hiện.'
            : success
              ? 'Thanh toán đã hoàn tất.'
              : 'Bạn đã hủy phiên thanh toán.'}
          {orderId ? ` Mã đơn dịch vụ: #${orderId}` : ''}
        </span>
      </div>

      <div className="form__actions">
        <Link to="/customer" className="btn btn--primary">
          Xem đơn dịch vụ của tôi
        </Link>
        <Link to="/services" className="btn btn--outline">
          Tiếp tục chọn dịch vụ
        </Link>
      </div>
    </div>
  )
}
