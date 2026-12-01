import { db } from '../config/firebase.js'
import { badRequest, conflict, notFound } from '../utils/http-error.js'
import { matchesSearch, paginate, readListQuery, sortList } from '../utils/list-query.js'

export const TRANSACTION_TYPES = [
  'deposit',
  'withdraw',
  'payment',
  'refund',
  'commission',
]

const walletsRef = () => db.ref('wallets')
const walletRef = (uid) => walletsRef().child(uid)
const transactionsRef = () => db.ref('transactions')

const toAmount = (value) => {
  const amount = Number(value)
  return Number.isFinite(amount) ? Math.round(amount) : NaN
}

const emptyWallet = (uid) => ({ uid, balance: 0, updatedAt: Date.now() })

const toList = (value) =>
  Object.entries(value ?? {})
    .filter(([id]) => id !== '_schema')
    .map(([id, data]) => ({ id, ...data }))

/** Ví của 1 user (tự tạo ví rỗng nếu chưa có). */
export async function getWallet(uid) {
  const snapshot = await walletRef(uid).once('value')
  if (!snapshot.exists()) return emptyWallet(uid)
  return { uid, ...snapshot.val() }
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

  let items = rows.map((item) => ({
    ...item,
    name: users[item.uid]?.displayName || '',
    email: users[item.uid]?.email || '',
  }))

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

/** Nạp tiền vào ví (chỉ admin gọi — xem wallet.routes.js). */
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

  // Cộng số dư atomically để không mất tiền khi có 2 lệnh nạp cùng lúc.
  let wallet = null
  await walletRef(targetUid).transaction((data) => {
    const prev = data ?? { uid: targetUid, balance: 0 }
    wallet = {
      ...prev,
      uid: targetUid,
      balance: (Number(prev.balance) || 0) + amount,
      updatedAt: Date.now(),
    }
    return wallet
  })

  if (!wallet) {
    throw conflict('Không thể cập nhật ví, vui lòng thử lại.')
  }

  const transaction = await recordTransaction({
    uid: targetUid,
    type: 'deposit',
    amount,
    balanceAfter: wallet.balance,
    refId: null,
    status: 'success',
    createdBy: input.createdBy ?? null,
    note: String(input.note ?? '').trim(),
    createdAt: wallet.updatedAt,
  })

  return { wallet, transaction }
}

/** Rút tiền khỏi ví. */
export async function withdraw(uid, input = {}) {
  const targetUid = String(uid ?? '')
  if (!UID_PATTERN.test(targetUid)) {
    throw badRequest('Mã người dùng không hợp lệ.')
  }

  const amount = toAmount(input.amount)
  if (!Number.isInteger(amount) || amount <= 0) {
    throw badRequest('Số tiền rút không hợp lệ.')
  }

  // Trừ số dư atomically: kiểm tra số dư BÊN TRONG transaction để chặn rút trùng.
  let wallet = null
  let insufficient = false

  const result = await walletRef(targetUid).transaction((data) => {
    const prev = data ?? { uid: targetUid, balance: 0 }
    const balance = Number(prev.balance) || 0
    if (balance < amount) {
      // Trả lại nguyên trạng thái để Firebase retry với dữ liệu server thật
      // (callback đầu tiên có thể chạy với cache rỗng/null).
      insufficient = true
      return prev
    }
    insufficient = false
    wallet = {
      ...prev,
      uid: targetUid,
      balance: balance - amount,
      updatedAt: Date.now(),
    }
    return wallet
  })

  if (!result.committed || insufficient || !wallet) {
    throw conflict(
      insufficient
        ? 'Số dư ví không đủ để rút.'
        : 'Không thể cập nhật ví, vui lòng thử lại.',
    )
  }

  const transaction = await recordTransaction({
    uid: targetUid,
    type: 'withdraw',
    amount,
    balanceAfter: wallet.balance,
    refId: null,
    status: 'success',
    createdAt: wallet.updatedAt,
  })

  return { wallet, transaction }
}
