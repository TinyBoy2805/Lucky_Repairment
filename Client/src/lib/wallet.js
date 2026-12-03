import { api } from './api.js'
import { getToken } from './firebase.js'

export const walletApi = {
  /** Ví của người dùng đang đăng nhập. */
  current: async () => api.get('/api/wallet', await getToken()),

  /** Rút tiền khỏi ví thu nhập (cần challengeId + mã OTP gửi tới email). */
  withdraw: async (amount, challengeId, code) =>
    api.post(
      '/api/wallet/withdraw',
      { amount, challengeId, code },
      await getToken(),
    ),

  /** Dùng số dư ví thu nhập để thanh toán ví nợ. */
  settleDebt: async (amount) =>
    api.post('/api/wallet/settle-debt', amount ? { amount } : {}, await getToken()),

  /** Nạp tiền vào ví. */
  deposit: async (amount) =>
    api.post('/api/wallet/deposit', { amount }, await getToken()),

  /** Tạo phiên thanh toán MoMo để thợ nạp tiền thanh toán Ví nợ. */
  topupDebtMoMo: async (amount, description) =>
    api.post('/api/payments/momo/wallet-debt', { amount, description }, await getToken()),
}
