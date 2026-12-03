import {
  ensureProfile,
  getProfile,
  revokeRefreshTokens,
  SELF_ASSIGNABLE_ROLES,
} from '../services/user.service.js'
import {
  createChallenge,
  isTwoFactorPending,
  markTwoFactorVerified,
  maskEmail,
  setTwoFactorEnabled,
  verifyChallenge,
} from '../services/otp.service.js'
import { asyncHandler } from '../middlewares/error.middleware.js'

/**
 * POST /api/auth/profile — Cập nhật thông tin profile người dùng
 * Body: { name, phone, challengeId?, code? }
 * Đổi số điện thoại (khi đã có SĐT cũ) bắt buộc xác thực OTP gửi tới email.
 */
export const profile = asyncHandler(async (req, res) => {
  const { name, phone, challengeId, code } = req.body ?? {}
  const nextPhone = String(phone ?? '').trim()
  const currentPhone = String(req.profile?.phone ?? '').trim()
  const phoneChanged = Boolean(
    currentPhone && nextPhone && nextPhone !== currentPhone,
  )

  if (phoneChanged) {
    if (!challengeId || !code) {
      return res.status(428).json({
        error: 'Đổi số điện thoại cần xác thực mã OTP gửi tới email.',
        code: 'OTP_REQUIRED',
        purpose: 'change_phone',
      })
    }

    await verifyChallenge({
      uid: req.uid,
      challengeId,
      code,
      purpose: 'change_phone',
      meta: { phone: nextPhone },
    })
  }

  const updated = await ensureProfile(req.profile, { displayName: name, phone })
  res.json({ user: updated })
})

/**
 * POST /api/auth/register
 * Client đã tạo tài khoản bằng Firebase Auth, server chỉ tạo profile + gán role.
 * Body: { displayName?, phone?, role? }   role ∈ customer | repairman
 */
export const register = asyncHandler(async (req, res) => {
  const { displayName, phone, role } = req.body ?? {}

  if (role !== undefined && !SELF_ASSIGNABLE_ROLES.includes(role)) {
    return res.status(400).json({
      error: `Role không hợp lệ. Chỉ có thể chọn: ${SELF_ASSIGNABLE_ROLES.join(', ')}.`,
    })
  }

  const profile = await ensureProfile(req.decoded, { displayName, phone, role })

  res.status(201).json({ user: profile })
})

/**
 * POST /api/auth/login
 * Verify token + trả về profile (tự tạo nếu chưa có).
 * Nếu tài khoản bật 2FA và phiên hiện tại chưa xác thực → yêu cầu OTP.
 */
export const login = asyncHandler(async (req, res) => {
  if (isTwoFactorPending(req.profile, req.decoded)) {
    return res.json({
      requiresOtp: true,
      purpose: 'login_2fa',
      maskedEmail: maskEmail(req.profile.email || req.decoded.email),
    })
  }

  res.json({ user: req.profile })
})

/** POST /api/auth/2fa/resend — gửi (lại) mã OTP đăng nhập. */
export const resendTwoFactor = asyncHandler(async (req, res) => {
  const challenge = await createChallenge({
    uid: req.uid,
    email: req.profile?.email || req.decoded?.email,
    purpose: 'login_2fa',
  })
  res.status(201).json(challenge)
})

/** POST /api/auth/2fa/verify — xác thực mã OTP đăng nhập. */
export const verifyTwoFactor = asyncHandler(async (req, res) => {
  const { challengeId, code } = req.body ?? {}

  await verifyChallenge({
    uid: req.uid,
    challengeId,
    code,
    purpose: 'login_2fa',
  })
  await markTwoFactorVerified(req.uid, req.decoded?.auth_time)

  const updated = await getProfile(req.uid)
  res.json({ user: updated })
})

/** POST /api/auth/2fa/enable — bật 2FA sau khi xác thực OTP. */
export const enableTwoFactor = asyncHandler(async (req, res) => {
  const { challengeId, code } = req.body ?? {}

  await verifyChallenge({
    uid: req.uid,
    challengeId,
    code,
    purpose: 'enable_2fa',
  })
  const updated = await setTwoFactorEnabled(
    req.uid,
    true,
    req.decoded?.auth_time,
  )
  res.json({ user: updated })
})

/** POST /api/auth/2fa/disable — tắt 2FA sau khi xác thực OTP. */
export const disableTwoFactor = asyncHandler(async (req, res) => {
  const { challengeId, code } = req.body ?? {}

  await verifyChallenge({
    uid: req.uid,
    challengeId,
    code,
    purpose: 'disable_2fa',
  })
  const updated = await setTwoFactorEnabled(
    req.uid,
    false,
    req.decoded?.auth_time,
  )
  res.json({ user: updated })
})

/** GET /api/auth/me */
export const me = asyncHandler(async (req, res) => {
  res.json({ user: req.profile })
})

/** POST /api/auth/logout — thu hồi refresh token ở mọi thiết bị. */
export const logout = asyncHandler(async (req, res) => {
  await revokeRefreshTokens(req.uid)
  res.json({ success: true })
})
