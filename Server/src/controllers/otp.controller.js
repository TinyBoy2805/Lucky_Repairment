import { asyncHandler } from '../middlewares/error.middleware.js'
import { badRequest } from '../utils/http-error.js'
import { createChallenge, REQUESTABLE_PURPOSES } from '../services/otp.service.js'

/**
 * POST /api/otp/request
 * Body: { purpose: 'withdraw' | 'change_phone' | 'enable_2fa' | 'disable_2fa', phone? }
 * Gửi mã OTP cho thao tác nhạy cảm.
 */
export const request = asyncHandler(async (req, res) => {
  const purpose = String(req.body?.purpose ?? '').trim()

  if (!REQUESTABLE_PURPOSES.includes(purpose)) {
    throw badRequest('Mục đích xác thực không hợp lệ.')
  }

  const email = req.profile?.email || req.decoded?.email
  if (!email) {
    throw badRequest('Tài khoản chưa có email để nhận mã xác thực.')
  }

  const meta = {}
  if (purpose === 'change_phone') {
    const phone = String(req.body?.phone ?? '').trim()
    if (!phone) {
      throw badRequest('Vui lòng nhập số điện thoại mới trước khi xác thực.')
    }
    meta.phone = phone
  }

  const challenge = await createChallenge({
    uid: req.uid,
    email,
    purpose,
    meta,
  })

  res.status(201).json(challenge)
})
