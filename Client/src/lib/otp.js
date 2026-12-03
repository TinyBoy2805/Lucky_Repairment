import { api } from './api.js'
import { getToken } from './firebase.js'

/**
 * OTP dùng cho 2FA đăng nhập và các thao tác nhạy cảm.
 * Link xác thực email / reset mật khẩu vẫn do Firebase xử lý, không nằm ở đây.
 */
export const otpApi = {
  /** Gửi mã cho thao tác: withdraw | change_phone | enable_2fa | disable_2fa */
  request: async (purpose, extra = {}) =>
    api.post('/api/otp/request', { purpose, ...extra }, await getToken()),

  /** Gửi (lại) mã đăng nhập 2FA. */
  resendLogin: async () =>
    api.post('/api/auth/2fa/resend', {}, await getToken()),

  /** Xác thực mã đăng nhập 2FA. */
  verifyLogin: async (challengeId, code) =>
    api.post('/api/auth/2fa/verify', { challengeId, code }, await getToken()),

  /** Bật 2FA sau khi xác thực mã. */
  enable: async (challengeId, code) =>
    api.post('/api/auth/2fa/enable', { challengeId, code }, await getToken()),

  /** Tắt 2FA sau khi xác thực mã. */
  disable: async (challengeId, code) =>
    api.post('/api/auth/2fa/disable', { challengeId, code }, await getToken()),
}
