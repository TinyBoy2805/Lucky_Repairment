import { Router } from 'express'
import { requireAuth } from '../middlewares/auth.middleware.js'
import {
  disableTwoFactor,
  enableTwoFactor,
  login,
  logout,
  me,
  profile,
  register,
  resendTwoFactor,
  verifyTwoFactor,
} from '../controllers/auth.controller.js'
import { facebookLogin } from '../controllers/auth.facebook.controller.js'

const router = Router()

router.post('/register', requireAuth, register)
router.post('/login', requireAuth, login)
router.get('/me', requireAuth, me)
router.post('/logout', requireAuth, logout)
router.post('/profile', requireAuth, profile)
router.post('/facebook', facebookLogin)

// Xác thực 2 lớp (OTP email)
router.post('/2fa/resend', requireAuth, resendTwoFactor)
router.post('/2fa/verify', requireAuth, verifyTwoFactor)
router.post('/2fa/enable', requireAuth, enableTwoFactor)
router.post('/2fa/disable', requireAuth, disableTwoFactor)

export default router
