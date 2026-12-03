import { Router } from 'express'
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js'
import {
  all,
  current,
  depositFunds,
  settleDebt,
  withdrawFunds,
} from '../controllers/wallet.controller.js'

const router = Router()

router.use(requireAuth)

router.get('/', current)
router.get('/all', requireRole('admin'), all)
// Nạp tiền chỉ admin thực hiện (ghi có chủ đích); người dùng tự rút số dư của mình.
router.post('/deposit', requireRole('admin'), depositFunds)
router.post('/withdraw', withdrawFunds)
router.post('/settle-debt', settleDebt)

export default router
