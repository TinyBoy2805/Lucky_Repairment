import { asyncHandler } from '../middlewares/error.middleware.js'
import {
  deposit,
  getWallet,
  listWallets,
  settleDebtFromIncome,
  withdraw,
} from '../services/wallet.service.js'
import { verifyChallenge } from '../services/otp.service.js'

/** GET /api/wallet — ví của user hiện tại */
export const current = asyncHandler(async (req, res) => {
  const wallet = await getWallet(req.uid)
  res.json({ wallet })
})

/** GET /api/wallet/all — admin */
export const all = asyncHandler(async (req, res) => {
  const { items, ...meta } = await listWallets(req.query)
  res.json({ wallets: items, ...meta })
})

/** POST /api/wallet/deposit — admin nạp tiền cho 1 tài khoản (mặc định chính mình) */
export const depositFunds = asyncHandler(async (req, res) => {
  const targetUid = String(req.body?.uid || '').trim() || req.uid
  const result = await deposit(targetUid, {
    amount: req.body?.amount,
    createdBy: req.uid,
    note: req.body?.note,
  })
  res.status(201).json(result)
})

/** POST /api/wallet/withdraw — bắt buộc xác thực OTP gửi tới email. */
export const withdrawFunds = asyncHandler(async (req, res) => {
  const { amount, challengeId, code } = req.body ?? {}

  if (!challengeId || !code) {
    return res.status(428).json({
      error: 'Rút tiền cần xác thực mã OTP gửi tới email.',
      code: 'OTP_REQUIRED',
      purpose: 'withdraw',
    })
  }

  await verifyChallenge({
    uid: req.uid,
    challengeId,
    code,
    purpose: 'withdraw',
  })

  const result = await withdraw(req.uid, { amount })
  res.status(201).json(result)
})

/** POST /api/wallet/settle-debt — thợ cấn trừ ví nợ bằng số dư từ ví thu nhập */
export const settleDebt = asyncHandler(async (req, res) => {
  const result = await settleDebtFromIncome(req.uid, {
    amount: req.body?.amount,
  })
  res.status(201).json(result)
})
