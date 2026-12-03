import { db } from '../config/firebase.js'
import { badRequest, conflict, notFound } from '../utils/http-error.js'
import { matchesSearch, paginate, readListQuery, sortList } from '../utils/list-query.js'
import { getPricing } from './settings.service.js'

export const TRANSACTION_TYPES = [
  'deposit',
  'withdraw',
  'payment',
  'refund',
  'commission',
  'debt_payment',
]

const walletsRef = () => db.ref('wallets')
const walletRef = (uid) => walletsRef().child(uid)
const transactionsRef = () => db.ref('transactions')

const toAmount = (value) => {
  const amount = Number(value)
  return Number.isFinite(amount) ? Math.round(amount) : NaN
}

/** Chuẩn hóa cấu trúc ví: tách riêng Ví thu nhập (incomeBalance) và Ví nợ (debtBalance). */
export function normalizeWallet(data, uid = '') {
  const raw = data && typeof data === 'object' ? data : {}
  const resolvedUid = String(raw.uid || uid || '')
  const hasSplit = raw.incomeBalance !== undefined || raw.debtBalance !== undefined

  let incomeBalance
  let debtBalance

  if (hasSplit) {
    incomeBalance = Math.max(0, Math.round(Number(raw.incomeBalance) || 0))
    debtBalance = Math.max(0, Math.round(Number(raw.debtBalance) || 0))
  } else {
    const legacy = Math.round(Number(raw.balance) || 0)
    incomeBalance = legacy >= 0 ? legacy : 0
    debtBalance = legacy < 0 ? Math.abs(legacy) : 0
  }

  return {
    ...raw,
    uid: resolvedUid,
    incomeBalance,
    debtBalance,
    balance: incomeBalance - debtBalance,
    updatedAt: raw.updatedAt ?? Date.now(),
  }
}

const emptyWallet = (uid) => normalizeWallet(null, uid)

// Phương thức khách trả tiền mặt trực tiếp cho thợ (thợ cầm tiền).
export const CASH_PAYMENT_METHODS = ['cod', 'cash']

/** Hoa hồng app thu trên 1 đơn, làm tròn tới đồng. */
const calcCommission = (amount, ratePercent) => {
  const rate = Math.min(100, Math.max(0, Number(ratePercent) || 0)) / 100
  return Math.round(Math.max(0, Number(amount) || 0) * rate)
}

const toList = (value) =>
  Object.entries(value ?? {})
    .filter(([id]) => id !== '_schema')
    .map(([id, data]) => ({ id, ...data }))

/** Ví của 1 user (tự chuẩn hóa 2 ví nếu là dữ liệu cũ). */
export async function getWallet(uid) {
  const snapshot = await walletRef(uid).once('value')
  if (!snapshot.exists()) return emptyWallet(uid)
  return normalizeWallet(snapshot.val(), uid)
}

/**
 * Trạng thái nợ của ví thợ.
 * `locked = true` khi ví nợ đã chạm/vượt hạn mức → khóa nhận việc/đơn mới.
 */
export async function getWalletDebtState(uid) {
  const [wallet, pricing] = await Promise.all([getWallet(uid), getPricing()])
  const incomeBalance = Number(wallet.incomeBalance) || 0
  const debtBalance = Number(wallet.debtBalance) || 0
  const balance = incomeBalance - debtBalance
  const debtLimit = Math.max(0, Math.round(Number(pricing.debtLimit) || 0))
  const locked = debtLimit > 0 ? debtBalance >= debtLimit : debtBalance > 0
  return {
    balance,
    incomeBalance,
    debtBalance,
    debtLimit,
    locked,
    commissionRate: Number(pricing.commissionRate) || 0,
  }
}

/** Danh sách ví (admin). */
export async function listWallets(query = {}) {
  const options = readListQuery(query)
  const [walletsSnapshot, usersSnapshot] = await Promise.all([
    walletsRef().once('value'),
    db.ref('users').once('value'),
  ])

  const users = usersSnapshot.val() ?? {}
  const rows = walletsSnapshot.exists() ? toList(walletsSnapshot.val()) : []

  let items = rows.map((item) => {
    const normalized = normalizeWallet(item, item.uid || item.id)
    return {
      ...normalized,
      name: users[normalized.uid]?.displayName || '',
      email: users[normalized.uid]?.email || '',
    }
  })

  items = items.filter((item) => matchesSearch(item, ['uid', 'name', 'email'], options.search))
  items = sortList(items, options.sort, options.order, 'balance', 'desc')

  return paginate(items, options)
}

async function recordTransaction(entry) {
  const ref = await transactionsRef().push(entry)
  return { id: ref.key, ...entry }
}

// UID Firebase Auth chỉ gồm chữ, số, gạch dưới/gạch ngang.
const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

/**
 * Nạp tiền vào ví (chỉ admin gọi — xem wallet.routes.js).
 * Tiền nạp ưu tiên gạch nợ Ví nợ trước, phần dư cộng vào Ví thu nhập.
 */
export async function deposit(uid, input = {}) {
  const targetUid = String(uid ?? '')
  if (!UID_PATTERN.test(targetUid)) {
    throw badRequest('Mã người dùng không hợp lệ.')
  }

  const amount = toAmount(input.amount)
  if (!Number.isInteger(amount) || amount <= 0) {
    throw badRequest('Số tiền nạp không hợp lệ.')
  }
  if (amount > 1_000_000_000) {
    throw badRequest('Số tiền nạp vượt quá hạn mức cho phép (1.000.000.000 VNĐ).')
  }

  const userSnapshot = await db.ref(`users/${targetUid}`).once('value')
  if (!userSnapshot.exists()) {
    throw notFound('Không tìm thấy người dùng để nạp tiền.')
  }

  let wallet = null
  let debtPaid = 0
  let incomeAdded = 0

  const result = await walletRef(targetUid).transaction((data) => {
    const prev = normalizeWallet(data, targetUid)
    debtPaid = Math.min(prev.debtBalance, amount)
    incomeAdded = amount - debtPaid
    const nextDebt = prev.debtBalance - debtPaid
    const nextIncome = prev.incomeBalance + incomeAdded
    wallet = {
      ...prev,
      uid: targetUid,
      incomeBalance: nextIncome,
      debtBalance: nextDebt,
      balance: nextIncome - nextDebt,
      updatedAt: Date.now(),
    }
    return wallet
  })

  if (!result.committed || !wallet) {
    throw conflict('Không thể cập nhật ví, vui lòng thử lại.')
  }

  const autoNote =
    debtPaid > 0 && incomeAdded > 0
      ? `Nạp tiền: trừ nợ ${debtPaid.toLocaleString('vi-VN')} ₫, cộng ví thu nhập ${incomeAdded.toLocaleString('vi-VN')} ₫`
      : debtPaid > 0
        ? `Nạp tiền thanh toán ví nợ (${debtPaid.toLocaleString('vi-VN')} ₫)`
        : 'Nạp tiền vào ví thu nhập'

  const txType =
    input.type && TRANSACTION_TYPES.includes(input.type)
      ? input.type
      : debtPaid > 0 && incomeAdded === 0
        ? 'debt_payment'
        : 'deposit'

  const transaction = await recordTransaction({
    uid: targetUid,
    type: txType,
    walletType: debtPaid > 0 && incomeAdded === 0 ? 'debt' : 'income',
    amount,
    debtPaid,
    incomeAdded,
    balanceAfter: wallet.balance,
    incomeBalanceAfter: wallet.incomeBalance,
    debtBalanceAfter: wallet.debtBalance,
    refId: input.refId ?? null,
    paymentMethod: input.paymentMethod ?? null,
    status: 'success',
    createdBy: input.createdBy ?? null,
    note: String(input.note ?? '').trim() || autoNote,
    createdAt: wallet.updatedAt,
  })

  return { wallet, transaction, debtPaid, incomeAdded }
}

/** Rút tiền khỏi Ví thu nhập. */
export async function withdraw(uid, input = {}) {
  const targetUid = String(uid ?? '')
  if (!UID_PATTERN.test(targetUid)) {
    throw badRequest('Mã người dùng không hợp lệ.')
  }

  const amount = toAmount(input.amount)
  if (!Number.isInteger(amount) || amount <= 0) {
    throw badRequest('Số tiền rút không hợp lệ.')
  }

  let wallet = null
  let insufficient = false

  const result = await walletRef(targetUid).transaction((data) => {
    const prev = normalizeWallet(data, targetUid)
    if (prev.incomeBalance < amount) {
      insufficient = true
      return data ?? null
    }
    insufficient = false
    const nextIncome = prev.incomeBalance - amount
    wallet = {
      ...prev,
      uid: targetUid,
      incomeBalance: nextIncome,
      debtBalance: prev.debtBalance,
      balance: nextIncome - prev.debtBalance,
      updatedAt: Date.now(),
    }
    return wallet
  })

  if (!result.committed || insufficient || !wallet) {
    throw conflict(
      insufficient
        ? 'Số dư ví thu nhập không đủ để rút.'
        : 'Không thể cập nhật ví, vui lòng thử lại.',
    )
  }

  const transaction = await recordTransaction({
    uid: targetUid,
    type: 'withdraw',
    walletType: 'income',
    amount,
    balanceAfter: wallet.balance,
    incomeBalanceAfter: wallet.incomeBalance,
    debtBalanceAfter: wallet.debtBalance,
    refId: null,
    status: 'success',
    note: 'Rút tiền từ ví thu nhập',
    createdAt: wallet.updatedAt,
  })

  return { wallet, transaction }
}

/**
 * Thợ dùng số dư từ Ví thu nhập để tự cấn trừ sang Ví nợ.
 * Nếu không truyền `amount`, mặc định trả tối đa phần nợ có thể trả.
 */
export async function settleDebtFromIncome(uid, input = {}) {
  const targetUid = String(uid ?? '')
  if (!UID_PATTERN.test(targetUid)) {
    throw badRequest('Mã người dùng không hợp lệ.')
  }

  const requested =
    input.amount !== undefined && input.amount !== null && input.amount !== ''
      ? toAmount(input.amount)
      : null

  if (requested !== null && (!Number.isInteger(requested) || requested <= 0)) {
    throw badRequest('Số tiền thanh toán nợ không hợp lệ.')
  }

  let wallet = null
  let payAmount = 0
  let failReason = ''

  const result = await walletRef(targetUid).transaction((data) => {
    const prev = normalizeWallet(data, targetUid)
    if (prev.debtBalance <= 0) {
      failReason = 'NO_DEBT'
      return data ?? null
    }

    const candidate = requested !== null ? Math.min(requested, prev.debtBalance) : Math.min(prev.incomeBalance, prev.debtBalance)
    if (candidate <= 0 || prev.incomeBalance < candidate) {
      failReason = 'INSUFFICIENT_INCOME'
      return data ?? null
    }

    failReason = ''
    payAmount = candidate
    const nextIncome = prev.incomeBalance - payAmount
    const nextDebt = prev.debtBalance - payAmount
    wallet = {
      ...prev,
      uid: targetUid,
      incomeBalance: nextIncome,
      debtBalance: nextDebt,
      balance: nextIncome - nextDebt,
      updatedAt: Date.now(),
    }
    return wallet
  })

  if (!result.committed || failReason || !wallet) {
    if (failReason === 'NO_DEBT') {
      throw conflict('Ví nợ hiện đang bằng 0, không có khoản nợ cần thanh toán.')
    }
    if (failReason === 'INSUFFICIENT_INCOME') {
      throw conflict('Số dư ví thu nhập không đủ để thanh toán nợ.')
    }
    throw conflict('Không thể cập nhật ví, vui lòng thử lại.')
  }

  const transaction = await recordTransaction({
    uid: targetUid,
    type: 'debt_payment',
    walletType: 'debt',
    amount: payAmount,
    balanceAfter: wallet.balance,
    incomeBalanceAfter: wallet.incomeBalance,
    debtBalanceAfter: wallet.debtBalance,
    refId: null,
    status: 'success',
    note: `Thanh toán ${payAmount.toLocaleString('vi-VN')} ₫ ví nợ từ ví thu nhập`,
    createdAt: wallet.updatedAt,
  })

  return { wallet, transaction, paidAmount: payAmount }
}

/**
 * Cập nhật nguyên tử Ví thu nhập / Ví nợ khi quyết toán đơn hoặc yêu cầu sửa chữa.
 */
async function applySplitWalletDelta(uid, { incomeDelta = 0, debtDelta = 0 }, entry = {}) {
  let wallet = null

  const result = await walletRef(uid).transaction((data) => {
    const prev = normalizeWallet(data, uid)
    const nextIncome = Math.max(0, prev.incomeBalance + incomeDelta)
    const nextDebt = Math.max(0, prev.debtBalance + debtDelta)
    wallet = {
      ...prev,
      uid,
      incomeBalance: nextIncome,
      debtBalance: nextDebt,
      balance: nextIncome - nextDebt,
      updatedAt: Date.now(),
    }
    return wallet
  })

  if (!result.committed || !wallet) {
    throw conflict('Không thể cập nhật ví, vui lòng thử lại.')
  }

  const deltaAmount = incomeDelta !== 0 ? Math.abs(incomeDelta) : Math.abs(debtDelta)
  const transaction = await recordTransaction({
    uid,
    type: entry.type,
    walletType: entry.walletType ?? (debtDelta > 0 ? 'debt' : 'income'),
    amount: deltaAmount,
    gross: entry.gross ?? null,
    commission: entry.commission ?? null,
    net: entry.net ?? null,
    balanceAfter: wallet.balance,
    incomeBalanceAfter: wallet.incomeBalance,
    debtBalanceAfter: wallet.debtBalance,
    refId: entry.refId ?? null,
    jobType: entry.jobType ?? null,
    status: 'success',
    createdBy: entry.createdBy ?? null,
    note: String(entry.note ?? '').trim(),
    createdAt: wallet.updatedAt,
  })

  return { wallet, transaction }
}

/**
 * Quyết toán thanh toán công việc cho thợ (idempotent ở tầng gọi — request.service / order.service / payment.service).
 *
 * - Khách trả ONLINE: cộng tiền thực nhận (sau trừ phí web %) vào VÍ THU NHẬP (incomeBalance).
 * - Khách trả TIỀN MẶT (COD): thợ nhận tiền trực tiếp, tính phí web % và CỘNG vào VÍ NỢ (debtBalance).
 */
export async function settleJobPayment({
  jobId,
  jobType = 'order',
  repairmanUid,
  amount,
  paymentMethod,
}) {
  const targetUid = String(repairmanUid ?? '')
  if (!targetUid) return null

  const gross = toAmount(amount)
  if (!Number.isFinite(gross) || gross <= 0) return null

  const pricing = await getPricing()
  const rate = Number(pricing.commissionRate) || 0
  const commission = calcCommission(gross, rate)
  const isCash = CASH_PAYMENT_METHODS.includes(
    String(paymentMethod ?? '').trim().toLowerCase(),
  )
  const net = Math.max(0, gross - commission)
  const method = isCash ? 'cod' : 'online'
  const incomeDelta = isCash ? 0 : net
  const debtDelta = isCash ? commission : 0
  const label = jobType === 'request' ? 'yêu cầu' : 'đơn'

  if (incomeDelta === 0 && debtDelta === 0) {
    const wallet = await getWallet(targetUid)
    return {
      gross,
      commission,
      net,
      commissionRate: rate,
      method,
      incomeDelta: 0,
      debtDelta: 0,
      balanceAfter: wallet.balance,
      incomeBalanceAfter: wallet.incomeBalance,
      debtBalanceAfter: wallet.debtBalance,
      wallet,
      transaction: null,
    }
  }

  const { wallet, transaction } = await applySplitWalletDelta(
    targetUid,
    { incomeDelta, debtDelta },
    {
      type: isCash ? 'commission' : 'payment',
      walletType: isCash ? 'debt' : 'income',
      gross,
      commission,
      net,
      refId: jobId,
      jobType,
      note: isCash
        ? `Phí nền tảng ${label} #${jobId} (COD · ${rate}% của ${gross.toLocaleString('vi-VN')} ₫ → Ví nợ)`
        : `Thu nhập ${label} #${jobId} (Online: ${gross.toLocaleString('vi-VN')} ₫ - phí ${rate}% = +${net.toLocaleString('vi-VN')} ₫ → Ví thu nhập)`,
    },
  )

  return {
    gross,
    commission,
    net,
    commissionRate: rate,
    method,
    incomeDelta,
    debtDelta,
    balanceAfter: wallet.balance,
    incomeBalanceAfter: wallet.incomeBalance,
    debtBalanceAfter: wallet.debtBalance,
    wallet,
    transaction,
  }
}

/** Giữ tương thích với các lệnh gọi cũ ở order.service.js */
export async function settleOrderCompletion({
  orderId,
  repairmanUid,
  amount,
  paymentMethod,
}) {
  return settleJobPayment({
    jobId: orderId,
    jobType: 'order',
    repairmanUid,
    amount,
    paymentMethod,
  })
}
