import { Router } from 'express'
import { optionalAuth, requireAuth, requireRole } from '../middlewares/auth.middleware.js'
import {
  index,
  show,
  store,
  update,
  cancel,
  createQuote,
  respondQuote,
  codPay,
  pay,
} from '../controllers/order.controller.js'

const router = Router()

// Tạo đơn hàng: có thể là user đã đăng nhập hoặc khách vãng lai
router.post('/', optionalAuth, store)

// Xem danh sách đơn hàng: người dùng đăng nhập
router.get('/', requireAuth, index)

// Xem chi tiết đơn hàng: người dùng đăng nhập
router.get('/:id', requireAuth, show)

// Cập nhật trạng thái đơn: admin hoặc thợ phụ trách
router.patch('/:id', requireAuth, requireRole('admin', 'repairman'), update)

// Hủy đơn hàng
router.patch('/:id/cancel', requireAuth, cancel)

// Báo giá điện tử: thợ gửi báo giá sau khi kiểm tra
router.post('/:id/quote', requireAuth, requireRole('repairman', 'admin'), createQuote)

// Khách đồng ý / từ chối báo giá
router.post('/:id/quote/respond', requireAuth, respondQuote)

// Xác nhận thanh toán tiền mặt (COD)
router.post('/:id/cod-pay', requireAuth, codPay)

// Xác nhận thanh toán COD — chỉ admin
router.post('/:id/pay', requireAuth, requireRole('admin'), pay)

export default router