import { fmtMoney } from './format.js'

const STORAGE_KEY = 'lucky:payment-demo-notice'

/** Ghi nhớ giao dịch demo trước khi chuyển sang cổng MoMo để hiện thông báo khi quay về. */
export function rememberDemoPayment(result) {
  if (!result?.demoMode) return
  try {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        amount: Number(result.amount) || 0,
        targetType: result.targetType || '',
      }),
    )
  } catch {
    // Bỏ qua nếu trình duyệt chặn sessionStorage.
  }
}

/** Đọc + xoá thông báo demo (chỉ hiện 1 lần sau khi quay về). */
export function consumeDemoPaymentNotice() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    sessionStorage.removeItem(STORAGE_KEY)
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function demoPaymentNoticeText(info) {
  if (!info) return ''
  const amount = info.amount ? ` ${fmtMoney(info.amount)}` : ''
  return `Thanh toán thành công${amount} · Chế độ demo: tiền đã được cộng vào ví thợ.`
}
