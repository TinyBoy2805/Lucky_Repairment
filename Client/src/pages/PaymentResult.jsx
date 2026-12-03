import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { paymentsApi } from '../lib/orders.js'
import { fmtMoney } from '../lib/format.js'

/**
 * Trang kết quả thanh toán điện tử (MoMo Sandbox API v2 / Stripe).
 * `status` = 'success' | 'cancelled'
 */
export default function PaymentResult({ status = 'success' }) {
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const query = useMemo(() => new URLSearchParams(location.search), [location.search])

  const hasMoMoParams =
    params.has('resultCode') ||
    (params.has('partnerCode') && params.has('orderId') && params.has('requestId'))
  const shouldVerify = status === 'success' && hasMoMoParams

  const [verifying, setVerifying] = useState(shouldVerify)
  const [verifyError, setVerifyError] = useState('')
  const [verified, setVerified] = useState(null)

  useEffect(() => {
    if (!shouldVerify) return undefined
    let cancelled = false

    const payload = Object.fromEntries(params.entries())
    paymentsApi
      .verifyMoMo(payload)
      .then((res) => {
        if (!cancelled) {
          setVerified(res)
          setVerifyError('')
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setVerifyError(err?.message || 'Không xác thực được giao dịch MoMo.')
        }
      })
      .finally(() => {
        if (!cancelled) setVerifying(false)
      })

    return () => {
      cancelled = true
    }
  }, [shouldVerify, params])

  const targetType =
    verified?.targetType || params.get('targetType') || query.get('targetType') || ''
  // Lưu ý: MoMo redirect ghi đè query `orderId`/`requestId` bằng mã giao dịch MoMo;
  // chỉ dùng trực tiếp khi không có MoMo params (Stripe) hoặc sau khi server xác thực trả về ID thật.
  const orderId = verified
    ? verified.orderId || ''
    : hasMoMoParams
      ? ''
      : params.get('orderId') || query.get('orderId') || ''
  const requestId = verified
    ? verified.requestId || ''
    : hasMoMoParams
      ? ''
      : params.get('requestId') || query.get('requestId') || ''

  const isWalletDebt = targetType === 'wallet_debt'

  let state = status === 'success' ? 'success' : 'cancelled'
  if (verifying) {
    state = 'verifying'
  } else if (verifyError) {
    state = 'failed'
  } else if (verified) {
    if (verified.status === 'success') {
      state = 'success'
    } else if (verified.status === 'refund_required') {
      state = 'refund_required'
    } else if (verified.status === 'pending') {
      state = 'pending'
    } else {
      state = 'failed'
    }
  }

  const heading = (() => {
    if (state === 'verifying') return 'Đang xác thực giao dịch…'
    if (state === 'success') {
      return isWalletDebt ? 'Nạp tiền ví nợ thành công' : 'Thanh toán thành công'
    }
    if (state === 'refund_required') return 'Đơn hàng đã hủy · cần hoàn tiền'
    if (state === 'pending') return 'Giao dịch đang chờ xử lý'
    if (state === 'failed') {
      return isWalletDebt ? 'Nạp tiền ví nợ chưa hoàn tất' : 'Thanh toán chưa hoàn tất'
    }
    return 'Thanh toán đã hủy'
  })()

  const description = (() => {
    if (state === 'verifying') {
      return 'Vui lòng chờ hệ thống đối chiếu kết quả từ cổng thanh toán MoMo.'
    }
    if (state === 'success') {
      return isWalletDebt
        ? 'Số tiền đã được trừ vào Ví nợ của bạn. Nếu dưới hạn mức nợ, bạn có thể nhận việc ngay.'
        : 'Tiền đã được ghi nhận vào ví thu nhập của thợ phụ trách.'
    }
    if (state === 'refund_required') {
      return 'Đơn hàng đã bị hủy trước khi giao dịch hoàn tất; quản trị viên sẽ hỗ trợ hoàn tiền.'
    }
    if (state === 'pending') {
      return 'Giao dịch vẫn đang chờ bạn hoàn tất trên MoMo.'
    }
    if (state === 'failed') {
      return verifyError || verified?.message || 'Giao dịch đã bị hủy hoặc thanh toán thất bại.'
    }
    return 'Bạn có thể thanh toán lại hoặc chọn hình thức khác.'
  })()

  const alertTone =
    state === 'verifying' || state === 'pending'
      ? 'alert--info'
      : state === 'success'
        ? 'alert--success'
        : 'alert--error'

  const alertIcon =
    state === 'verifying'
      ? 'fa-spinner fa-spin'
      : state === 'pending'
        ? 'fa-circle-info'
        : state === 'success'
          ? 'fa-circle-check'
          : 'fa-circle-xmark'

  const alertText = (() => {
    if (state === 'verifying') return 'Đang kiểm tra chữ ký và trạng thái giao dịch…'
    if (state === 'success') {
      return verified?.amount
        ? `Giao dịch ${fmtMoney(verified.amount)} đã hoàn tất.`
        : 'Giao dịch đã hoàn tất.'
    }
    if (state === 'refund_required') {
      return verified?.message || 'Giao dịch cần hoàn tiền.'
    }
    if (state === 'pending') {
      return verified?.message || 'Đang chờ xác nhận từ MoMo.'
    }
    if (state === 'failed') {
      return verifyError || verified?.message || 'Giao dịch không thành công.'
    }
    return 'Bạn đã hủy phiên thanh toán.'
  })()

  const backHref = isWalletDebt
    ? '/repairman?tab=revenue'
    : requestId
      ? `/customer/requests/${encodeURIComponent(requestId)}`
      : orderId
        ? `/customer/orders/${encodeURIComponent(orderId)}`
        : '/customer'

  const backLabel = isWalletDebt
    ? 'Quay lại Ví thợ'
    : requestId
      ? 'Xem yêu cầu sửa chữa'
      : orderId
        ? 'Xem đơn dịch vụ'
        : 'Về trang khách hàng'

  useEffect(() => {
    if (verifying || !verified || state === 'pending') return undefined
    const timer = window.setTimeout(() => {
      navigate(backHref, {
        replace: true,
        state: {
          momoResult: {
            status: state,
            amount: verified?.amount ?? 0,
            targetType: verified?.targetType,
            message: alertText,
          },
        },
      })
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [verifying, verified, state, backHref, alertText, navigate])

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
          {!isWalletDebt && requestId
            ? ` Mã yêu cầu: #${requestId}`
            : !isWalletDebt && orderId
              ? ` Mã đơn: #${orderId}`
              : ''}
        </span>
      </div>

      {!verifying && (
        <div className="payment-result__actions">
          <Link to={backHref} className="btn btn--primary">
            {backLabel}
          </Link>
          {isWalletDebt ? (
            <Link to="/repairman" className="btn btn--outline">
              Bảng điều khiển thợ
            </Link>
          ) : (
            <Link to="/services" className="btn btn--outline">
              Tiếp tục chọn dịch vụ
            </Link>
          )}
        </div>
      )}
    </div>
  )
}
