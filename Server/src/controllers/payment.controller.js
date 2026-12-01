import { asyncHandler } from '../middlewares/error.middleware.js'
import {
  createPayment,
  getPayment,
  listPayments,
  updatePayment,
  createMoMoPayment,
  createStripeCheckoutSession,
  momoCallback,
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

/** POST /api/payments/momo/create — Tạo giao dịch MoMo cho đơn dịch vụ */
export const moMoCreate = asyncHandler(async (req, res) => {
  const { orderId, description } = req.body ?? {}
  if (!orderId) {
    return res.status(400).json({ error: 'Thiếu orderId.' })
  }
  // Số tiền luôn lấy từ đơn hàng đã lưu, không dùng amount client gửi.
  const result = await createMoMoPayment({
    actor: req.profile,
    orderId,
    description,
  })
  res.json(result)
})

/** POST /api/payments/stripe/create — Tạo Stripe checkout cho đơn dịch vụ */
export const stripeCreate = asyncHandler(async (req, res) => {
  const { orderId } = req.body ?? {}
  if (!orderId) {
    return res.status(400).json({ error: 'Thiếu orderId.' })
  }
  const result = await createStripeCheckoutSession({
    actor: req.profile,
    orderId,
  })
  res.json(result)
})

/** POST /api/payments/momo/callback — IPN callback từ MoMo */
export const moMoCallback = asyncHandler(async (req, res) => {
  await momoCallback(req, res)
})