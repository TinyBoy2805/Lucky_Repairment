import { Router } from 'express'
import { requireAuth } from '../middlewares/auth.middleware.js'
import { request } from '../controllers/otp.controller.js'

const router = Router()

router.post('/request', requireAuth, request)

export default router
