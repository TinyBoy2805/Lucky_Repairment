import { asyncHandler } from '../middlewares/error.middleware.js'
import {
  createPayment,
  getPayment,
  listPayments,
  updatePayment,
  createMoMoPayment,
  createMoMoWalletDebtPayment,
  createStripeCheckoutSession,
  momoCallback,
  verifyMoMoReturn,
  checkMoMoPaymentStatus,
} from '../services/payment.service.js'

/** GET /api/payments */
export const index = asyncHandler(async (req, res) => {
  const { items, ...meta } = await listPayments(req.profile, req.query)
  res.json({ payments: items, ...meta })
})

/** GET /api/payments/:id */
export const show = asyncHandler(async (req, res) => {
  const payment = await getPayment(req.params.id, req.profile)
  res.json({ payment })
})

/** POST /api/payments — customer */
export const store = asyncHandler(async (req, res) => {
  const payment = await createPayment(req.profile, req.body ?? {})
  res.status(201).json({ payment })
})

/** PATCH /api/payments/:id — { action: 'confirm' | 'fail' | 'complete' } */
export const update = asyncHandler(async (req, res) => {
  const { action } = req.body ?? {}
  const payment = await updatePayment({ id: req.params.id, actor: req.profile, action })
  res.json({ payment })
})

/** POST /api/payments/momo/create — Tạo giao dịch MoMo cho đơn dịch vụ hoặc yêu cầu sửa chữa */
export const moMoCreate = asyncHandler(async (req, res) => {
  const { orderId, requestId, description } = req.body ?? {}
  if (!orderId && !requestId) {
    return res.status(400).json({ error: 'Thiếu orderId hoặc requestId.' })
  }
  // Số tiền luôn lấy từ dữ liệu đã lưu trên server, không dùng amount client gửi.
  const result = await createMoMoPayment({
    actor: req.profile,
    orderId,
    requestId,
    description,
  })
  res.json(result)
})

/** POST /api/payments/stripe/create — Tạo Stripe checkout cho đơn dịch vụ hoặc yêu cầu sửa chữa */
export const stripeCreate = asyncHandler(async (req, res) => {
  const { orderId, requestId } = req.body ?? {}
  if (!orderId && !requestId) {
    return res.status(400).json({ error: 'Thiếu orderId hoặc requestId.' })
  }
  const result = await createStripeCheckoutSession({
    actor: req.profile,
    orderId,
    requestId,
  })
  res.json(result)
})

/** POST /api/payments/momo/wallet-debt — Thợ tạo giao dịch MoMo để nạp tiền vào Ví nợ */
export const moMoWalletDebtCreate = asyncHandler(async (req, res) => {
  const { amount, description } = req.body ?? {}
  const result = await createMoMoWalletDebtPayment({
    actor: req.profile,
    amount,
    description,
  })
  res.json(result)
})

/** POST /api/payments/momo/verify — Xác thực kết quả redirect từ cổng MoMo */
export const moMoVerify = asyncHandler(async (req, res) => {
  const result = await verifyMoMoReturn(req.body ?? {})
  res.json(result)
})

/** GET /api/payments/:id/momo-status — Kiểm tra trạng thái giao dịch MoMo (polling) */
export const moMoStatus = asyncHandler(async (req, res) => {
  const result = await checkMoMoPaymentStatus(req.params.id, req.profile)
  res.json(result)
})

/** POST /api/payments/momo/callback | /api/momo/ipn — IPN callback từ MoMo */
export const moMoCallback = asyncHandler(async (req, res) => {
  await momoCallback(req, res)
})