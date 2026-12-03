import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { db } from '../config/firebase.js'
import { env } from '../config/env.js'
import { badRequest, httpError } from '../utils/http-error.js'
import { sendOtpEmail } from './email.service.js'
import { getProfile } from './user.service.js'

/** Nhãn hiển thị cho từng mục đích OTP. */
export const OTP_PURPOSES = {
  login_2fa: { label: 'đăng nhập' },
  withdraw: { label: 'rút tiền' },
  change_phone: { label: 'đổi số điện thoại' },
  enable_2fa: { label: 'bật xác thực 2 lớp' },
  disable_2fa: { label: 'tắt xác thực 2 lớp' },
}

/** Các mục đích người dùng được phép chủ động yêu cầu mã. */
export const REQUESTABLE_PURPOSES = [
  'withdraw',
  'change_phone',
  'enable_2fa',
  'disable_2fa',
]

const challengesRef = () => db.ref('otpChallenges')
const challengeRef = (id) => challengesRef().child(id)
const rateRef = (uid, purpose) => db.ref(`otpRate/${uid}_${purpose}`)
const userRef = (uid) => db.ref(`users/${uid}`)

if (env.isProduction && !process.env.OTP_SECRET) {
  console.warn(
    '[otp] OTP_SECRET chưa được đặt — đang dùng khóa mặc định. Hãy đặt OTP_SECRET khi production.',
  )
}

const hashCode = (challengeId, code) =>
  createHmac('sha256', env.otpSecret).update(`${challengeId}:${code}`).digest('hex')

const safeEqual = (a, b) => {
  const bufferA = Buffer.from(String(a))
  const bufferB = Buffer.from(String(b))
  return bufferA.length === bufferB.length && timingSafeEqual(bufferA, bufferB)
}

/** Ẩn bớt email: nguyenvanan@example.com → ng********@example.com */
export function maskEmail(email) {
  const value = String(email ?? '').trim()
  const at = value.indexOf('@')
  if (at <= 0) return value || 'email của bạn'

  const name = value.slice(0, at)
  const domain = value.slice(at)
  const visible = name.slice(0, Math.min(2, name.length))
  return `${visible}${'*'.repeat(Math.max(1, name.length - visible.length))}${domain}`
}

async function checkRateLimit(uid, purpose) {
  const snapshot = await rateRef(uid, purpose).once('value')
  const now = Date.now()
  const data = snapshot.val() ?? {}

  const lastSentAt = Number(data.lastSentAt || 0)
  if (lastSentAt && now - lastSentAt < env.otpResendSeconds * 1000) {
    const retryAfter = Math.ceil(
      (env.otpResendSeconds * 1000 - (now - lastSentAt)) / 1000,
    )
    throw httpError(429, `Vui lòng chờ ${retryAfter} giây trước khi gửi lại mã.`)
  }

  const windowMs = env.otpRateWindowMinutes * 60 * 1000
  const windowStart = Number(data.windowStart || 0)
  const inWindow = windowStart > 0 && now - windowStart < windowMs
  const count = inWindow ? Number(data.count || 0) : 0

  if (count >= env.otpRateMaxPerWindow) {
    const retryAfter = Math.ceil((windowStart + windowMs - now) / 1000)
    throw httpError(
      429,
      `Bạn đã yêu cầu mã quá nhiều lần. Vui lòng thử lại sau ${retryAfter} giây.`,
    )
  }

  return { windowStart: inWindow ? windowStart : now, count }
}

async function recordSend(uid, purpose, rate) {
  await rateRef(uid, purpose).set({
    lastSentAt: Date.now(),
    windowStart: rate.windowStart,
    count: rate.count + 1,
  })
}

/**
 * Tạo mã OTP mới, lưu bản băm vào Realtime DB và gửi qua email.
 * Trả về challengeId + thông tin để client hiển thị.
 */
export async function createChallenge({ uid, email, purpose, meta = {} }) {
  const config = OTP_PURPOSES[purpose]
  if (!config) throw badRequest('Mục đích xác thực không hợp lệ.')

  const rate = await checkRateLimit(uid, purpose)

  const challengeId = randomUUID()
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const now = Date.now()
  const expiresAt = now + env.otpTtlMinutes * 60 * 1000

  await challengeRef(challengeId).set({
    uid,
    purpose,
    email: String(email ?? ''),
    codeHash: hashCode(challengeId, code),
    attempts: 0,
    maxAttempts: env.otpMaxAttempts,
    createdAt: now,
    expiresAt,
    consumedAt: null,
    meta,
  })

  let delivery
  try {
    delivery = await sendOtpEmail({
      to: email,
      code,
      purposeLabel: config.label,
      ttlMinutes: env.otpTtlMinutes,
    })
  } catch (error) {
    // Không gửi được thì bỏ challenge để người dùng không bị kẹt vì mã không tới.
    await challengeRef(challengeId).remove().catch(() => {})
    throw error
  }

  await recordSend(uid, purpose, rate)

  return {
    purpose,
    challengeId,
    expiresAt,
    maskedEmail: maskEmail(email),
    resendAfter: env.otpResendSeconds,
    // Chỉ trả mã khi chưa cấu hình email (dev fallback), không phụ thuộc NODE_ENV.
    devCode: delivery?.dev ? code : undefined,
  }
}

const FAILURE_MESSAGES = {
  missing: 'Mã xác thực không hợp lệ hoặc đã hết hạn.',
  used: 'Mã xác thực đã được sử dụng. Vui lòng yêu cầu mã mới.',
  purpose: 'Mã xác thực không đúng mục đích.',
  expired: 'Mã xác thực đã hết hạn. Vui lòng yêu cầu mã mới.',
  locked: 'Bạn đã nhập sai quá nhiều lần. Vui lòng yêu cầu mã mới.',
}

/**
 * Xác thực mã OTP và đánh dấu đã dùng (transaction để chặn dùng lại song song).
 */
export async function verifyChallenge({ uid, challengeId, code, purpose, meta }) {
  const id = String(challengeId ?? '').trim()
  const submitted = String(code ?? '').replace(/\D/g, '')

  if (!id || submitted.length !== 6) {
    throw badRequest('Mã xác thực không hợp lệ.')
  }

  let failure = null
  let consumed = false

  const result = await challengeRef(id).transaction((data) => {
    // Firebase có thể gọi callback nhiều lần (cache → server); phải reset mỗi lần.
    failure = null
    consumed = false

    if (!data) {
      failure = 'missing'
      return data
    }
    if (data.consumedAt) {
      failure = 'used'
      return data
    }
    if (data.uid !== uid) {
      failure = 'missing'
      return data
    }
    if (purpose && data.purpose !== purpose) {
      failure = 'purpose'
      return data
    }
    if (
      meta &&
      Object.entries(meta).some(
        ([key, value]) => String(data.meta?.[key] ?? '') !== String(value),
      )
    ) {
      failure = 'purpose'
      return data
    }
    if (Date.now() > Number(data.expiresAt || 0)) {
      failure = 'expired'
      return data
    }

    const attempts = Number(data.attempts || 0)
    const maxAttempts = Number(data.maxAttempts || env.otpMaxAttempts)

    if (attempts >= maxAttempts) {
      failure = 'locked'
      return data
    }

    if (!safeEqual(String(data.codeHash || ''), hashCode(id, submitted))) {
      failure = 'wrong'
      return { ...data, attempts: attempts + 1, lastAttemptAt: Date.now() }
    }

    consumed = true
    return { ...data, consumedAt: Date.now(), consumedBy: uid }
  })

  const data = result.snapshot.val()

  if (failure === 'wrong') {
    const maxAttempts = Number(data?.maxAttempts || env.otpMaxAttempts)
    const attempts = Number(data?.attempts || 0)
    const remaining = Math.max(0, maxAttempts - attempts)
    throw badRequest(
      remaining > 0
        ? `Mã xác thực không đúng. Còn ${remaining} lần thử.`
        : 'Mã xác thực không đúng. Vui lòng yêu cầu mã mới.',
    )
  }

  if (failure) {
    throw badRequest(FAILURE_MESSAGES[failure] || FAILURE_MESSAGES.missing)
  }

  if (!result.committed || !consumed) {
    throw badRequest('Không thể xác thực mã. Vui lòng thử lại.')
  }

  return { id, ...data }
}

/** Đánh dấu phiên hiện tại đã vượt qua 2FA (gắn với auth_time của token). */
export async function markTwoFactorVerified(uid, authTime) {
  const value = Number(authTime) || 0
  const profile = await getProfile(uid)
  const previous = Number(profile?.twoFactorVerifiedAuthTime || 0)

  // Chỉ nâng mốc, không hạ: phiên cũ hơn vẫn được coi là đã xác thực.
  if (value > previous) {
    await userRef(uid).update({
      twoFactorVerifiedAuthTime: value,
      twoFactorVerifiedAt: Date.now(),
    })
  }
}

/** Bật/tắt 2FA. Khi bật, phiên hiện tại được coi là đã xác thực. */
export async function setTwoFactorEnabled(uid, enabled, authTime) {
  const now = Date.now()
  await userRef(uid).update({
    twoFactorEnabled: Boolean(enabled),
    twoFactorEnabledAt: enabled ? now : null,
    twoFactorVerifiedAt: enabled ? now : null,
    twoFactorVerifiedAuthTime: enabled ? Number(authTime) || 0 : null,
    updatedAt: now,
  })
  return getProfile(uid)
}

/**
 * So sánh auth_time của token hiện tại với mốc đã vượt 2FA gần nhất.
 * Phiên đăng nhập mới hơn mốc → cần nhập OTP.
 */
export function isTwoFactorPending(profile, decoded) {
  if (!profile?.twoFactorEnabled) return false

  const verifiedAuthTime = Number(profile.twoFactorVerifiedAuthTime || 0)
  const authTime = Number(decoded?.auth_time || 0)
  return authTime > verifiedAuthTime
}
