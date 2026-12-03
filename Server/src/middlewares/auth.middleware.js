import { auth } from '../config/firebase.js'
import { ensureProfile } from '../services/user.service.js'
import { isTwoFactorPending } from '../services/otp.service.js'

// Các route vẫn phải gọi được khi tài khoản đang chờ xác thực 2FA.
const TWO_FACTOR_EXEMPT_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/2fa/verify',
  '/api/auth/2fa/resend',
  '/api/auth/logout',
])

function isTwoFactorExempt(req) {
  const path = String(req.originalUrl || req.url || '')
    .split('?')[0]
    .replace(/\/+$/, '')
  return TWO_FACTOR_EXEMPT_PATHS.has(path)
}

function extractToken(req) {
  const header = req.headers.authorization
  if (!header) return null

  const [scheme, token] = header.split(' ')
  return scheme === 'Bearer' && token ? token.trim() : null
}

/**
 * Xác thực ID token do Firebase cấp.
 * Thành công → gắn req.uid / req.decoded / req.profile cho các handler sau.
 */
export async function requireAuth(req, res, next) {
  const token = extractToken(req)
  if (!token) {
    return res.status(401).json({ error: 'Thiếu access token. Vui lòng đăng nhập.' })
  }

  let decoded
  try {
    decoded = await auth.verifyIdToken(token)
  } catch (error) {
    const message =
      error?.code === 'auth/id-token-expired'
        ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
        : 'Access token không hợp lệ.'

    return res.status(401).json({ error: message })
  }

  req.uid = decoded.uid
  req.decoded = decoded

  try {
    req.profile = await ensureProfile(decoded)

    if (isTwoFactorPending(req.profile, decoded) && !isTwoFactorExempt(req)) {
      return res.status(403).json({
        error:
          'Tài khoản đang bật xác thực 2 lớp. Vui lòng nhập mã OTP đã gửi tới email.',
        code: 'TWO_FACTOR_REQUIRED',
        requiresOtp: true,
      })
    }

    next()
  } catch (error) {
    next(error)
  }
}

/**
 * Xác thực tùy chọn: Nếu có token hợp lệ thì gắn req.profile, nếu không thì vẫn cho qua.
 * Tài khoản đang chờ 2FA được coi như chưa đăng nhập.
 */
export async function optionalAuth(req, res, next) {
  const token = extractToken(req)
  if (!token) return next()

  try {
    const decoded = await auth.verifyIdToken(token)
    const profile = await ensureProfile(decoded)

    if (!isTwoFactorPending(profile, decoded)) {
      req.uid = decoded.uid
      req.decoded = decoded
      req.profile = profile
    }
  } catch {
    // Bỏ qua lỗi nếu là optional
  }
  next()
}

/**
 * Phân quyền theo role. Dùng sau requireAuth.
 * requireRole('admin')  |  requireRole('admin', 'repairman')
 */
export function requireRole(...allowed) {
  return (req, res, next) => {
    const role = req.profile?.role

    if (!role) {
      return res.status(401).json({ error: 'Không xác định được vai trò người dùng.' })
    }

    if (!allowed.includes(role)) {
      return res.status(403).json({
        error: `Bạn không có quyền truy cập tài nguyên này. Yêu cầu vai trò: ${allowed.join(' hoặc ')}.`,
        role,
        required: allowed,
      })
    }

    next()
  }
}
