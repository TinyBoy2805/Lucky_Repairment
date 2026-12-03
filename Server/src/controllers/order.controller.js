import { asyncHandler } from '../middlewares/error.middleware.js'
import {
  createOrder,
  getOrderForViewer,
  listOrders,
  updateOrderStatus,
  cancelOrder,
  createOrderQuote,
  respondOrderQuote,
  confirmOrderCodPayment,
} from '../services/order.service.js'

/** POST /api/orders — Đặt hàng mới */
export const store = asyncHandler(async (req, res) => {
  const order = await createOrder(req.profile, req.body ?? {})
  res.status(201).json({ order })
})

/** GET /api/orders — Danh sách đơn hàng (cần đăng nhập) */
export const index = asyncHandler(async (req, res) => {
  const orders = await listOrders(req.profile)
  res.json({ orders, total: orders.length })
})

/** GET /api/orders/:id — Xem chi tiết đơn hàng */
export const show = asyncHandler(async (req, res) => {
  const order = await getOrderForViewer(req.params.id, req.profile)
  res.json({ order })
})

/** PATCH /api/orders/:id — Cập nhật trạng thái đơn hàng (admin / thợ) */
export const update = asyncHandler(async (req, res) => {
  const { status } = req.body ?? {}
  const order = await updateOrderStatus(req.params.id, status, req.profile)
  res.json({ order })
})

/** PATCH /api/orders/:id/cancel — Hủy đơn hàng */
export const cancel = asyncHandler(async (req, res) => {
  const result = await cancelOrder(req.params.id, req.profile)
  res.json(result)
})

/** POST /api/orders/:id/quote — Thợ gửi báo giá điện tử sau khi kiểm tra */
export const createQuote = asyncHandler(async (req, res) => {
  const order = await createOrderQuote(req.params.id, req.profile, req.body ?? {})
  res.status(201).json({ order })
})

/** POST /api/orders/:id/quote/respond — Khách đồng ý/từ chối báo giá */
export const respondQuote = asyncHandler(async (req, res) => {
  const result = await respondOrderQuote(req.params.id, req.profile, req.body ?? {})
  res.json(result)
})

/** POST /api/orders/:id/cod-pay — Xác nhận đã thanh toán tiền mặt (COD) */
export const codPay = asyncHandler(async (req, res) => {
  const result = await confirmOrderCodPayment(req.params.id, req.profile)
  res.json(result)
})

/** POST /api/orders/:id/pay — Xác nhận thanh toán COD (chỉ admin) */
export const pay = asyncHandler(async (req, res) => {
  const order = await getOrderForViewer(req.params.id, req.profile)

  if (order.paymentMethod !== 'cod') {
    return res.status(400).json({
      error:
        'Đơn thanh toán điện tử phải hoàn tất qua cổng thanh toán (MoMo/Stripe). Endpoint này chỉ dành cho COD.',
    })
  }

  const updated = await updateOrderStatus(req.params.id, 'payment_verified', req.profile)
  res.json({
    order: updated,
    message: 'Đơn hàng đã được xác nhận thanh toán COD. Trạng thái: payment_verified.',
  })
})