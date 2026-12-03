import { Router } from 'express'
import { moMoCallback } from '../controllers/payment.controller.js'

/**
 * Endpoint công khai chuẩn MoMo API v2.
 * MoMo gọi POST /api/momo/ipn sau khi giao dịch hoàn tất.
 * Trả 200/204 để MoMo biết đã nhận (MoMo sẽ retry nếu không nhận được 2xx).
 */
const router = Router()

router.post('/ipn', moMoCallback)

export default router
