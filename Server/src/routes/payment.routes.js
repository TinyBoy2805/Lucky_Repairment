import { Router } from 'express'
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js'
import {
  index,
  show,
  store,
  update,
  moMoCreate,
  moMoWalletDebtCreate,
  moMoVerify,
  moMoStatus,
  stripeCreate,
  moMoCallback,
} from '../controllers/payment.controller.js'

const router = Router()

// IPN callback công khai (MoMo gọi server → server). Chỉ nhận POST và phải có chữ ký hợp lệ.
// Giữ đường dẫn cũ để tương thích; đường dẫn chuẩn mới là POST /api/momo/ipn.
router.post('/momo/callback', moMoCallback)
// Xác thực redirect từ cổng MoMo (hỗ trợ môi trường local khi IPN không gọi được localhost).
router.post('/momo/verify', moMoVerify)

router.use(requireAuth)

router.get('/', index)
router.get('/:id/momo-status', moMoStatus)
router.get('/:id', show)
router.post('/', requireRole('customer'), store)
router.patch('/:id', update)

// Khởi tạo thanh toán điện tử (MoMo / ZaloPay / Stripe)
router.post('/momo/create', requireRole('customer'), moMoCreate)
router.post('/momo/wallet-debt', requireRole('repairman'), moMoWalletDebtCreate)
router.post('/stripe/create', requireRole('customer'), stripeCreate)

export default router
