import { readFileSync } from 'node:fs'
import path from 'node:path'
import { auth, db, firestore } from '../src/config/firebase.js'

// Smoke test end-to-end trên Realtime Database thật (có dọn dẹp sau khi chạy).
// Chạy: npm run smoke-test
// Có thể override web API key bằng biến môi trường FIREBASE_WEB_API_KEY.

const TEST_USERS = {
  customer: { uid: 'smokeCustomer', email: 'smoke.customer@example.com', name: 'Smoke Customer', role: 'customer' },
  repairman: { uid: 'smokeRepairman', email: 'smoke.repairman@example.com', name: 'Smoke Repairman', role: 'repairman' },
  admin: { uid: 'smokeAdmin', email: 'smoke.admin@example.com', name: 'Smoke Admin', role: 'admin' },
  stranger: { uid: 'smokeStranger', email: 'smoke.stranger@example.com', name: 'Smoke Stranger', role: 'customer' },
}

let passed = 0
let failed = 0
const failures = []

function check(name, condition, detail) {
  if (condition) {
    passed++
    console.log(`  ✔ ${name}`)
  } else {
    failed++
    failures.push(name)
    console.log(`  ✘ ${name}${detail === undefined ? '' : ` → ${JSON.stringify(detail)}`}`)
  }
}

function section(title) {
  console.log(`\n${title}`)
}

function loadWebApiKey() {
  if (process.env.FIREBASE_WEB_API_KEY) return process.env.FIREBASE_WEB_API_KEY
  const file = path.resolve(process.cwd(), '../Client/src/lib/firebase.js')
  const content = readFileSync(file, 'utf8')
  const match = content.match(/apiKey:\s*'([^']+)'/)
  if (!match) throw new Error('Không tìm thấy apiKey trong Client/src/lib/firebase.js')
  return match[1]
}

async function idTokenFor(uid, apiKey) {
  const customToken = await auth.createCustomToken(uid)
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    },
  )
  const data = await res.json()
  if (!res.ok) throw new Error(`signInWithCustomToken lỗi: ${JSON.stringify(data)}`)
  return data.idToken
}

function makeApi(base) {
  return async function api(method, route, { token, body } = {}) {
    const res = await fetch(base + route, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    let data = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = text
    }
    return { status: res.status, data }
  }
}

async function setupUser(user) {
  try {
    await auth.deleteUser(user.uid)
  } catch {
    // chưa tồn tại
  }
  await db.ref(`users/${user.uid}`).remove()
  await auth.createUser({
    uid: user.uid,
    email: user.email,
    displayName: user.name,
    emailVerified: true,
  })
  const now = Date.now()
  await db.ref(`users/${user.uid}`).set({
    uid: user.uid,
    email: user.email,
    displayName: user.name,
    phone: '',
    photoURL: '',
    role: user.role,
    createdAt: now,
    updatedAt: now,
  })
}

async function cleanup(created) {
  for (const id of created.requestIds) await db.ref(`requests/${id}`).remove()
  for (const id of created.orderIds) await db.ref(`orders/${id}`).remove()
  for (const id of created.categoryIds) await db.ref(`categories/${id}`).remove()
  for (const id of created.ratingIds) await db.ref(`ratings/${id}`).remove()
  for (const id of created.paymentIds) await db.ref(`payments/${id}`).remove()
  for (const id of created.reportIds) await db.ref(`reports/${id}`).remove()
  for (const requestId of created.chatRequestIds) await db.ref(`chats/${requestId}`).remove()
  for (const id of created.serviceIds) await firestore.collection('services').doc(id).delete()

  await db.ref(`schedules/${TEST_USERS.repairman.uid}`).remove()
  await db.ref(`wallets/${TEST_USERS.customer.uid}`).remove()

  const txSnap = await db.ref('transactions').once('value')
  const tx = txSnap.val() ?? {}
  for (const [id, value] of Object.entries(tx)) {
    if (id !== '_schema' && value && value.uid === TEST_USERS.customer.uid) {
      await db.ref(`transactions/${id}`).remove()
    }
  }

  for (const user of Object.values(TEST_USERS)) {
    await db.ref(`users/${user.uid}`).remove()
    try {
      await auth.deleteUser(user.uid)
    } catch {
      // bỏ qua
    }
  }

  if (created.originalPricing === null) {
    await db.ref('settings/pricing').remove()
  } else if (created.originalPricing) {
    await db.ref('settings/pricing').set(created.originalPricing)
  }
}

async function main() {
  const apiKey = loadWebApiKey()
  const { createApp } = await import('../src/app.js')
  const app = createApp()
  const server = await new Promise((resolve) => {
    const srv = app.listen(0, () => resolve(srv))
  })
  const base = `http://localhost:${server.address().port}`
  const api = makeApi(base)
  console.log(`Server test: ${base}`)

  const created = {
    requestIds: [],
    orderIds: [],
    serviceIds: [],
    categoryIds: [],
    ratingIds: [],
    paymentIds: [],
    reportIds: [],
    chatRequestIds: [],
    originalPricing: undefined,
  }

  const tokens = {}

  try {
    // ===== Chuẩn bị user + token =====
    section('Thiết lập tài khoản test')
    for (const user of Object.values(TEST_USERS)) {
      await setupUser(user)
    }
    tokens.customer = await idTokenFor(TEST_USERS.customer.uid, apiKey)
    tokens.repairman = await idTokenFor(TEST_USERS.repairman.uid, apiKey)
    tokens.admin = await idTokenFor(TEST_USERS.admin.uid, apiKey)
    tokens.stranger = await idTokenFor(TEST_USERS.stranger.uid, apiKey)
    check('tạo + đăng nhập 4 user test (customer/repairman/admin/stranger)', Boolean(tokens.customer && tokens.repairman && tokens.admin && tokens.stranger))

    // Dọn dữ liệu cũ của ví/schedule để test tất định
    await db.ref(`wallets/${TEST_USERS.customer.uid}`).remove()
    await db.ref(`schedules/${TEST_USERS.repairman.uid}`).remove()

    // ===== Auth guard =====
    section('AUTH — chặn request thiếu token')
    let res = await api('GET', '/api/health')
    check('GET /api/health → 200', res.status === 200, res)
    res = await api('GET', '/api/categories')
    check('GET /api/categories không token → 401', res.status === 401, res.status)

    // ===== Categories =====
    section('CATEGORIES')
    res = await api('GET', '/api/categories', { token: tokens.customer })
    check('customer xem danh sách → 200', res.status === 200 && Array.isArray(res.data.categories), res.status)

    res = await api('POST', '/api/categories', { token: tokens.customer, body: { name: 'Smoke Điện nước' } })
    check('customer tạo danh mục → 403', res.status === 403, res.status)

    res = await api('POST', '/api/categories', { token: tokens.admin, body: { name: 'Smoke Điện nước', description: 'danh mục test' } })
    check('admin tạo danh mục → 201', res.status === 201 && res.data.category?.id, res.status)
    const categoryId = res.data.category?.id
    if (categoryId) created.categoryIds.push(categoryId)

    res = await api('POST', '/api/categories', { token: tokens.admin, body: { name: 'smoke điện nước' } })
    check('tạo trùng tên → 409', res.status === 409, res.status)

    res = await api('PATCH', `/api/categories/${categoryId}`, { token: tokens.admin, body: { description: 'đã sửa' } })
    check('admin cập nhật danh mục → 200', res.status === 200 && res.data.category?.description === 'đã sửa', res.data)

    res = await api('GET', `/api/categories/${categoryId}`, { token: tokens.customer })
    check('xem chi tiết danh mục → 200', res.status === 200 && res.data.category?.id === categoryId, res.status)

    res = await api('GET', '/api/categories/khong-ton-tai', { token: tokens.customer })
    check('danh mục không tồn tại → 404', res.status === 404, res.status)

    res = await api('DELETE', `/api/categories/${categoryId}`, { token: tokens.admin })
    check('admin xoá danh mục → 200', res.status === 200, res.status)
    if (categoryId) created.categoryIds = created.categoryIds.filter((id) => id !== categoryId)

    // ===== Requests (tạo dữ liệu nền) =====
    section('REQUESTS — tạo & chuyển trạng thái')
    res = await api('POST', '/api/requests', { token: tokens.customer, body: { device: 'Máy giặt', issue: 'Không vắt', address: '1 Test', phone: '0900000000' } })
    check('customer tạo đơn → 201', res.status === 201 && res.data.request?.id, res.status)
    const requestId = res.data.request?.id
    if (requestId) created.requestIds.push(requestId)

    res = await api('PATCH', `/api/requests/${requestId}`, { token: tokens.repairman, body: { action: 'accept' } })
    check('repairman nhận đơn → assigned', res.status === 200 && res.data.request?.status === 'assigned', res.data?.request?.status)

    res = await api('PATCH', `/api/requests/${requestId}`, { token: tokens.repairman, body: { action: 'status', status: 'in_progress' } })
    check('chuyển sang in_progress → 200', res.status === 200 && res.data.request?.status === 'in_progress', res.data?.request?.status)

    res = await api('PATCH', `/api/requests/${requestId}`, { token: tokens.repairman, body: { action: 'status', status: 'done' } })
    check('chuyển sang done → 200', res.status === 200 && res.data.request?.status === 'done', res.data?.request?.status)

    // Đơn pending thứ 2 để test chat-before-assign + rating-not-done
    res = await api('POST', '/api/requests', { token: tokens.customer, body: { device: 'Tủ lạnh', issue: 'Không lạnh', address: '2 Test', phone: '0900000000' } })
    const pendingId = res.data.request?.id
    if (pendingId) created.requestIds.push(pendingId)
    check('tạo đơn pending thứ 2 → 201', res.status === 201 && Boolean(pendingId), res.status)

    // ===== Ratings =====
    section('RATINGS')
    res = await api('POST', '/api/ratings', { token: tokens.repairman, body: { requestId, score: 5 } })
    check('repairman đánh giá → 403', res.status === 403, res.status)

    res = await api('POST', '/api/ratings', { token: tokens.customer, body: { requestId: pendingId, score: 5 } })
    check('đánh giá đơn chưa done → 409', res.status === 409, res.status)

    res = await api('POST', '/api/ratings', { token: tokens.customer, body: { requestId, score: 4, comment: 'tốt' } })
    check('customer đánh giá đơn done → 201', res.status === 201 && res.data.rating?.id, res.status)
    const ratingId = res.data.rating?.id
    if (ratingId) created.ratingIds.push(ratingId)

    res = await api('POST', '/api/ratings', { token: tokens.customer, body: { requestId, score: 3 } })
    check('đánh giá trùng đơn → 409', res.status === 409, res.status)

    res = await api('POST', '/api/ratings', { token: tokens.customer, body: { requestId, score: 9 } })
    check('điểm không hợp lệ → 400', res.status === 400, res.status)

    res = await api('GET', '/api/ratings', { token: tokens.customer })
    check('customer xem ratings của mình → 200', res.status === 200 && res.data.ratings.some((r) => r.id === ratingId), res.status)

    res = await api('GET', '/api/ratings', { token: tokens.admin })
    check('admin xem tất cả ratings → 200', res.status === 200 && res.data.ratings.some((r) => r.id === ratingId), res.status)

    res = await api('GET', `/api/ratings/${ratingId}`, { token: tokens.admin })
    check('xem chi tiết rating → 200', res.status === 200 && res.data.rating?.id === ratingId, res.status)

    res = await api('DELETE', `/api/ratings/${ratingId}`, { token: tokens.customer })
    check('customer xoá rating → 403', res.status === 403, res.status)

    res = await api('DELETE', `/api/ratings/${ratingId}`, { token: tokens.admin })
    check('admin xoá rating → 200', res.status === 200, res.status)
    if (ratingId) created.ratingIds = created.ratingIds.filter((id) => id !== ratingId)

    // ===== Wallet + Transactions =====
    section('WALLET + TRANSACTIONS')
    res = await api('GET', '/api/wallet', { token: tokens.customer })
    check('xem ví → 200, số dư 0', res.status === 200 && res.data.wallet?.balance === 0, res.data)

    res = await api('POST', '/api/wallet/deposit', { token: tokens.customer, body: { amount: 100000 } })
    check('customer tự nạp tiền → 403', res.status === 403, res.status)

    res = await api('POST', '/api/wallet/deposit', { token: tokens.admin, body: { uid: TEST_USERS.customer.uid, amount: 100000 } })
    check('admin nạp 100000 cho khách → 201, số dư 100000', res.status === 201 && res.data.wallet?.balance === 100000, res.data?.wallet)

    res = await api('POST', '/api/wallet/deposit', { token: tokens.admin, body: { amount: -5 } })
    check('admin nạp số âm → 400', res.status === 400, res.status)

    res = await api('POST', '/api/wallet/withdraw', { token: tokens.customer, body: { amount: 999999999 } })
    check('rút quá số dư → 409', res.status === 409, res.status)

    res = await api('POST', '/api/wallet/withdraw', { token: tokens.customer, body: { amount: 40000 } })
    check('rút 40000 → 201, số dư 60000', res.status === 201 && res.data.wallet?.balance === 60000, res.data?.wallet)

    res = await api('GET', '/api/wallet/all', { token: tokens.customer })
    check('user thường xem all wallets → 403', res.status === 403, res.status)

    res = await api('GET', '/api/wallet/all', { token: tokens.admin })
    check('admin xem all wallets → 200', res.status === 200 && Array.isArray(res.data.wallets), res.status)

    res = await api('GET', '/api/transactions', { token: tokens.customer })
    check('customer xem lịch sử giao dịch → 200 (deposit + withdraw)', res.status === 200 && res.data.transactions.length >= 2, res.data?.total)

    res = await api('GET', '/api/transactions?type=withdraw', { token: tokens.customer })
    check('lọc giao dịch theo type → 200', res.status === 200 && res.data.transactions.every((t) => t.type === 'withdraw'), res.status)

    // ===== Payments =====
    section('PAYMENTS')
    res = await api('POST', '/api/payments', { token: tokens.repairman, body: { requestId, method: 'cash', amount: 200000 } })
    check('repairman tạo payment → 403', res.status === 403, res.status)

    res = await api('POST', '/api/payments', { token: tokens.customer, body: { requestId, method: 'sai', amount: 200000 } })
    check('phương thức không hợp lệ → 400', res.status === 400, res.status)

    res = await api('POST', '/api/payments', { token: tokens.customer, body: { requestId, method: 'cash', amount: 200000 } })
    check('customer tạo payment → 201 pending', res.status === 201 && res.data.payment?.status === 'pending', res.status)
    const paymentId = res.data.payment?.id
    if (paymentId) created.paymentIds.push(paymentId)

    res = await api('PATCH', `/api/payments/${paymentId}`, { token: tokens.customer, body: { action: 'confirm' } })
    check('customer tự xác nhận payment → 403', res.status === 403, res.status)

    res = await api('PATCH', `/api/payments/${paymentId}`, { token: tokens.admin, body: { action: 'confirm' } })
    check('admin xác nhận payment → confirmed', res.status === 200 && res.data.payment?.status === 'confirmed', res.data?.payment?.status)

    res = await api('PATCH', `/api/payments/${paymentId}`, { token: tokens.admin, body: { action: 'confirm' } })
    check('admin xác nhận lần 2 → 409', res.status === 409, res.status)

    res = await api('PATCH', `/api/payments/${paymentId}`, { token: tokens.stranger, body: { action: 'confirm' } })
    check('người khác xác nhận payment → 403', res.status === 403, res.status)

    res = await api('GET', `/api/payments/${paymentId}`, { token: tokens.customer })
    check('chủ payment xem chi tiết → 200', res.status === 200 && res.data.payment?.id === paymentId, res.status)

    res = await api('GET', `/api/payments/${paymentId}`, { token: tokens.stranger })
    check('người khác xem payment → 403', res.status === 403, res.status)

    // ===== Chats =====
    section('CHATS')
    res = await api('POST', `/api/chats/${pendingId}/messages`, { token: tokens.customer, body: { text: 'chưa nhận đơn' } })
    check('nhắn khi đơn chưa nhận → 403', res.status === 403, res.status)

    res = await api('POST', `/api/chats/${requestId}/messages`, { token: tokens.customer, body: { text: 'Xin chào' } })
    check('customer gửi tin nhắn → 201', res.status === 201 && res.data.message?.id, res.status)
    if (res.status === 201) created.chatRequestIds.push(requestId)

    res = await api('POST', `/api/chats/${requestId}/messages`, { token: tokens.repairman, body: { text: 'Đã tới' } })
    check('repairman gửi tin nhắn → 201', res.status === 201, res.status)

    res = await api('POST', `/api/chats/${requestId}/messages`, { token: tokens.customer, body: { text: '   ' } })
    check('tin nhắn rỗng → 400', res.status === 400, res.status)

    res = await api('GET', `/api/chats/${requestId}/messages`, { token: tokens.admin })
    check('admin xem tin nhắn → 200 (>=2)', res.status === 200 && res.data.messages.length >= 2, res.data?.total)

    res = await api('POST', `/api/chats/${requestId}/messages`, { token: tokens.stranger, body: { text: 'tôi là ai' } })
    check('người ngoài gửi tin nhắn → 403', res.status === 403, res.status)

    res = await api('GET', `/api/chats/${requestId}/messages`, { token: tokens.stranger })
    check('người ngoài đọc tin nhắn → 403', res.status === 403, res.status)

    res = await api('GET', '/api/chats', { token: tokens.customer })
    check('customer xem danh sách chat → 200', res.status === 200 && res.data.chats.some((c) => c.requestId === requestId), res.status)

    // ===== Schedules =====
    section('SCHEDULES')
    res = await api('GET', '/api/schedules/me', { token: tokens.customer })
    check('customer xem lịch (mặc định) → 200', res.status === 200 && res.data.schedule?.defaultStart === '08:00', res.data?.schedule?.defaultStart)

    res = await api('PUT', '/api/schedules/me', { token: tokens.customer, body: { online: true } })
    check('customer sửa lịch → 403', res.status === 403, res.status)

    res = await api('PUT', '/api/schedules/me', { token: tokens.repairman, body: { online: true, defaultStart: '09:00', defaultEnd: '18:00', workDays: [1, 2, 3] } })
    check('repairman cập nhật lịch → 200', res.status === 200 && res.data.schedule?.online === true && res.data.schedule?.defaultStart === '09:00', res.data?.schedule)

    res = await api('POST', '/api/schedules/me/timeoff', { token: tokens.repairman, body: { start: '2026-01-01 09:00', end: '2026-01-01 12:00', reason: 'test' } })
    check('thêm time-off → 201', res.status === 201 && res.data.timeOff?.id, res.status)
    const timeOffId = res.data.timeOff?.id

    res = await api('DELETE', `/api/schedules/me/timeoff/${timeOffId}`, { token: tokens.repairman })
    check('xoá time-off → 200', res.status === 200, res.status)

    res = await api('DELETE', '/api/schedules/me/timeoff/khong-ton-tai', { token: tokens.repairman })
    check('xoá time-off không tồn tại → 404', res.status === 404, res.status)

    // ===== Reports =====
    section('REPORTS')
    res = await api('POST', '/api/reports', { token: tokens.customer, body: { targetType: 'sai', targetId: requestId, reason: 'test' } })
    check('targetType không hợp lệ → 400', res.status === 400, res.status)

    res = await api('POST', '/api/reports', { token: tokens.customer, body: { targetType: 'request', targetId: requestId, reason: 'thợ tới trễ' } })
    check('customer gửi báo cáo → 201 open', res.status === 201 && res.data.report?.status === 'open', res.status)
    const reportId = res.data.report?.id
    if (reportId) created.reportIds.push(reportId)

    res = await api('PATCH', `/api/reports/${reportId}`, { token: tokens.customer, body: { action: 'resolve' } })
    check('customer xử lý báo cáo → 403', res.status === 403, res.status)

    res = await api('PATCH', `/api/reports/${reportId}`, { token: tokens.admin, body: { action: 'resolve' } })
    check('admin resolve báo cáo → resolved', res.status === 200 && res.data.report?.status === 'resolved', res.data?.report?.status)

    res = await api('PATCH', `/api/reports/${reportId}`, { token: tokens.admin, body: { action: 'resolve' } })
    check('xử lý lần 2 → 409', res.status === 409, res.status)

    res = await api('GET', '/api/reports', { token: tokens.customer })
    check('customer xem báo cáo của mình → 200', res.status === 200 && res.data.reports.some((r) => r.id === reportId), res.status)

    res = await api('GET', '/api/reports', { token: tokens.admin })
    check('admin xem tất cả báo cáo → 200', res.status === 200, res.status)

    res = await api('GET', '/api/reports/khong-ton-tai', { token: tokens.admin })
    check('báo cáo không tồn tại → 404', res.status === 404, res.status)

    // ===== Dịch vụ (services) — tạo để test home / view / sort =====
    section('DỊCH VỤ (SERVICES)')
    const serviceId = `smoke-service-${Date.now()}`
    res = await api('POST', '/api/services', {
      token: tokens.customer,
      body: { title: 'Smoke service', category: 'electric', startingPrice: 100000 },
    })
    check('customer tạo dịch vụ → 403', res.status === 403, res.status)

    res = await api('POST', '/api/services', {
      token: tokens.admin,
      body: { id: serviceId, title: 'Smoke dịch vụ sửa chữa', category: 'electric', startingPrice: 100000 },
    })
    check('admin tạo dịch vụ → 201', res.status === 201 && res.data.service?.id === serviceId, res.status)
    if (res.status === 201) created.serviceIds.push(serviceId)

    res = await api('GET', `/api/services/${serviceId}`)
    check('xem chi tiết dịch vụ (public) → 200', res.status === 200 && res.data.service?.id === serviceId, res.status)

    res = await api('GET', '/api/services/khong-ton-tai-xyz')
    check('dịch vụ không tồn tại → 404', res.status === 404, res.status)

    res = await api('POST', `/api/services/${serviceId}/view`, { body: {} })
    check('tăng lượt xem dịch vụ → 200 (views=1)', res.status === 200 && res.data.views === 1, res.data)

    res = await api('POST', `/api/services/${serviceId}/view`, { body: {} })
    check('tăng lượt xem lần 2 → views=2', res.status === 200 && res.data.views === 2, res.data)

    res = await api('POST', '/api/services/khong-ton-tai-xyz/view', { body: {} })
    check('tăng lượt xem dịch vụ không tồn tại → 404', res.status === 404, res.status)

    // ===== Đơn dịch vụ (orders) + đánh giá đơn =====
    section('ĐƠN DỊCH VỤ (ORDERS) + ĐÁNH GIÁ ĐƠN')
    // Client cố tình gửi giá 1đ + giảm giá khống: server phải tự tính lại từ dịch vụ.
    res = await api('POST', '/api/orders', {
      token: tokens.customer,
      body: {
        receiverName: 'Smoke Customer',
        phone: '0900000000',
        address: '1 Test',
        paymentMethod: 'cod',
        promoCode: 'PROMO10',
        discountAmount: 99999999,
        items: [
          { productId: serviceId, productName: 'Giá giả', price: 1, quantity: 2 },
        ],
      },
    })
    check(
      'customer tạo đơn dịch vụ → 201 pending',
      res.status === 201 && res.data.order?.status === 'pending',
      res.status,
    )
    check(
      'server bỏ qua giá client, tính theo startingPrice',
      res.data?.order?.totalAmount === 200000 && res.data?.order?.items?.[0]?.price === 100000,
      res.data?.order,
    )
    check(
      'server tự tính giảm giá 10% (bỏ discountAmount client)',
      res.data?.order?.discountAmount === 20000 && res.data?.order?.finalAmount === 180000,
      res.data?.order,
    )
    const orderId = res.data.order?.id
    if (orderId) created.orderIds.push(orderId)

    // MoMo Sandbox thật: mặc định KHÔNG gọi cổng để tránh tạo giao dịch ngoài ý muốn.
    // Bật bằng biến môi trường SMOKE_MOMO=1 khi muốn kiểm tra luồng tạo thanh toán thật.
    if (orderId && process.env.SMOKE_MOMO === '1') {
      res = await api('POST', '/api/payments/momo/create', {
        token: tokens.customer,
        body: { orderId, amount: 1, description: 'Smoke MoMo' },
      })
      check(
        'MoMo Sandbox dùng số tiền server, bỏ qua amount client',
        res.status === 200 &&
          res.data?.simulated === false &&
          res.data?.amount === 180000 &&
          typeof res.data?.payUrl === 'string' &&
          res.data.payUrl.startsWith('https://'),
        res.data,
      )
      const firstPaymentId = res.data?.paymentId
      if (firstPaymentId) created.paymentIds.push(firstPaymentId)

      if (firstPaymentId) {
        res = await api('POST', '/api/payments/momo/create', {
          token: tokens.customer,
          body: { orderId, amount: 1, description: 'Smoke MoMo lần 2' },
        })
        check(
          'gọi MoMo lần 2 → dùng lại giao dịch đang mở (không tạo trùng)',
          res.status === 200 &&
            res.data?.paymentId === firstPaymentId &&
            res.data?.reused === true,
          res.data,
        )
      }
    } else if (orderId) {
      console.log('  - Bỏ qua kiểm tra MoMo Sandbox (đặt SMOKE_MOMO=1 để bật).')
    }

    res = await api('POST', '/api/orders', {
      token: tokens.customer,
      body: {
        receiverName: 'Thiếu SĐT',
        address: '1 Test',
        items: [{ productId: serviceId, productName: 'x', price: 1, quantity: 1 }],
      },
    })
    check('tạo đơn thiếu SĐT → 400', res.status === 400, res.status)

    res = await api('POST', '/api/orders', {
      token: tokens.customer,
      body: { receiverName: 'A', phone: '0900000000', address: '1 Test', items: [] },
    })
    check('tạo đơn không có dịch vụ → 400', res.status === 400, res.status)

    res = await api('POST', '/api/orders', {
      token: tokens.customer,
      body: {
        receiverName: 'A',
        phone: '0900000000',
        address: '1 Test',
        paymentMethod: 'bitcoin',
        items: [{ productId: serviceId, productName: 'x', price: 1, quantity: 1 }],
      },
    })
    check('tạo đơn sai phương thức thanh toán → 400', res.status === 400, res.status)

    res = await api('POST', '/api/orders', {
      token: tokens.customer,
      body: {
        receiverName: 'A',
        phone: '0900000000',
        address: '1 Test',
        promoCode: 'KHONG-CO',
        discountAmount: 99999999,
        items: [{ productId: serviceId, price: 1, quantity: 1 }],
      },
    })
    check('mã khuyến mãi không tồn tại → 400 (không nhận giảm giá client)', res.status === 400, res.status)

    res = await api('POST', '/api/orders', {
      token: tokens.customer,
      body: {
        receiverName: 'A',
        phone: '0900000000',
        address: '1 Test',
        items: [{ productId: 'khong-ton-tai-xyz', price: 1, quantity: 1 }],
      },
    })
    check('dịch vụ không tồn tại → 404', res.status === 404, res.status)

    res = await api('POST', `/api/orders/${orderId}/pay`, { token: tokens.customer, body: {} })
    check('customer tự xác nhận thanh toán đơn → 403', res.status === 403, res.status)

    res = await api('PATCH', `/api/orders/${orderId}`, {
      token: tokens.admin,
      body: { status: 'completed' },
    })
    check('admin nhảy cóc pending → completed → 409', res.status === 409, res.status)

    res = await api('POST', `/api/orders/${orderId}/pay`, { token: tokens.admin, body: {} })
    check(
      'admin xác nhận COD → payment_verified',
      res.status === 200 && res.data.order?.status === 'payment_verified',
      res.data?.order?.status,
    )

    res = await api('POST', '/api/ratings', { token: tokens.customer, body: { orderId, score: 5 } })
    check('đánh giá đơn chưa completed → 409', res.status === 409, res.status)

    res = await api('POST', '/api/ratings', { token: tokens.stranger, body: { orderId, score: 5 } })
    check('người khác đánh giá đơn của customer → 403', res.status === 403, res.status)

    res = await api('GET', `/api/orders/${orderId}`, { token: tokens.customer })
    check('customer xem chi tiết đơn của mình → 200', res.status === 200 && res.data.order?.id === orderId, res.status)

    res = await api('GET', `/api/orders/${orderId}`, { token: tokens.stranger })
    check('người khác xem đơn → 403', res.status === 403, res.status)

    res = await api('PATCH', `/api/orders/${orderId}`, { token: tokens.repairman, body: { status: 'delivering' } })
    check('thợ nhận đơn → delivering', res.status === 200 && res.data.order?.status === 'delivering', res.data?.order?.status)

    res = await api('PATCH', `/api/orders/${orderId}`, { token: tokens.repairman, body: { status: 'completed' } })
    check('thợ hoàn thành đơn → completed', res.status === 200 && res.data.order?.status === 'completed', res.data?.order?.status)

    res = await api('PATCH', `/api/orders/${orderId}/cancel`, { token: tokens.customer })
    check('hủy đơn đã hoàn thành → 409', res.status === 409, res.status)

    res = await api('POST', '/api/ratings', { token: tokens.customer, body: { orderId, score: 9 } })
    check('đánh giá đơn điểm không hợp lệ → 400', res.status === 400, res.status)

    res = await api('POST', '/api/ratings', { token: tokens.customer, body: { score: 5 } })
    check('đánh giá thiếu orderId/requestId → 400', res.status === 400, res.status)

    res = await api('POST', '/api/ratings', { token: tokens.customer, body: { orderId: 'khong-ton-tai', score: 5 } })
    check('đánh giá đơn không tồn tại → 404', res.status === 404, res.status)

    res = await api('POST', '/api/ratings', { token: tokens.customer, body: { orderId, score: 5, comment: 'dịch vụ tốt' } })
    check('customer đánh giá đơn completed → 201', res.status === 201 && res.data.rating?.id, res.status)
    const orderRatingId = res.data.rating?.id
    if (orderRatingId) created.ratingIds.push(orderRatingId)

    res = await api('POST', '/api/ratings', { token: tokens.customer, body: { orderId, score: 3 } })
    check('đánh giá trùng đơn → 409', res.status === 409, res.status)

    res = await api('GET', `/api/ratings?orderId=${orderId}`, { token: tokens.customer })
    check('lọc đánh giá theo orderId → 200', res.status === 200 && res.data.ratings.some((r) => r.id === orderRatingId), res.status)

    // ===== Trang chủ: 4 mục + sort theo lượt bán =====
    section('TRANG CHỦ (HOME SECTIONS) + SORT LƯỢT BÁN')
    res = await api('GET', '/api/services/home')
    check(
      'GET /api/services/home → 200 đủ 4 mục',
      res.status === 200 &&
        Array.isArray(res.data.home?.bestSellers) &&
        Array.isArray(res.data.home?.newest) &&
        Array.isArray(res.data.home?.mostViewed) &&
        Array.isArray(res.data.home?.recommended),
      res.status,
    )

    check(
      'trang chủ: bán chạy chứa dịch vụ vừa đặt',
      (res.data.home?.bestSellers || []).some((s) => s.id === serviceId),
      (res.data.home?.bestSellers || []).map((s) => s.id),
    )

    check(
      'trang chủ: mục xem nhiều sắp xếp giảm dần theo lượt xem',
      (res.data.home?.mostViewed || []).every(
        (item, index, arr) => index === 0 || (Number(arr[index - 1].views) || 0) >= (Number(item.views) || 0),
      ),
      (res.data.home?.mostViewed || []).map((s) => s.views),
    )

    res = await api('GET', `/api/services/${serviceId}`)
    check(
      'lượt xem được lưu vào dịch vụ (views=2)',
      res.status === 200 && res.data.service?.views === 2,
      res.data?.service?.views,
    )

    res = await api('GET', '/api/services?sort=sales', { token: tokens.customer })
    const salesList = res.data.services || []
    check(
      'sort=sales: danh sách giảm dần theo lượt bán',
      res.status === 200 &&
        salesList.every(
          (item, index) =>
            index === 0 ||
            (Number(salesList[index - 1].salesCount) || 0) >= (Number(item.salesCount) || 0),
        ),
      salesList.slice(0, 3).map((s) => [s.id, s.salesCount]),
    )
    check(
      'sort=sales: đơn vừa tạo được cộng vào lượt bán (>= 2)',
      (Number(salesList.find((s) => s.id === serviceId)?.salesCount) || 0) >= 2,
      salesList.find((s) => s.id === serviceId)?.salesCount,
    )

    res = await api('GET', '/api/services/home', { token: tokens.customer })
    check(
      'trang chủ: gợi ý không chứa dịch vụ vừa mua',
      !(res.data.home?.recommended || []).some((s) => s.id === serviceId),
      (res.data.home?.recommended || []).map((s) => s.id),
    )

    section('QUẢN TRỊ')
    res = await api('GET', '/api/admin/stats', { token: tokens.customer })
    check('người thường xem thống kê → 403', res.status === 403, res.status)

    res = await api('GET', '/api/admin/stats', { token: tokens.admin })
    check('admin xem thống kê → 200', res.status === 200 && res.data.stats?.users?.total >= 4, res.status)

    check(
      'thống kê đơn hàng đủ trạng thái done + pending',
      res.data.stats?.requests?.byStatus?.done >= 1 && res.data.stats?.requests?.byStatus?.pending >= 1,
      res.data?.stats?.requests?.byStatus,
    )

    check(
      'thống kê doanh thu payment đã xác nhận',
      res.data.stats?.payments?.confirmedAmount >= 200000,
      res.data?.stats?.payments,
    )

    res = await api('GET', '/api/admin/summary', { token: tokens.admin })
    check(
      'admin xem tổng hợp badge → 200',
      res.status === 200 && typeof res.data.summary?.pendingOrders === 'number' && typeof res.data.summary?.openReports === 'number',
      res.data,
    )

    res = await api('GET', '/api/admin/stats?range=today', { token: tokens.admin })
    check(
      'thống kê theo hôm nay → 200',
      res.status === 200 && res.data.stats?.range === 'today' && typeof res.data.stats?.users?.inRange === 'number',
      res.status,
    )

    res = await api('GET', '/api/admin/summary', { token: tokens.customer })
    check('người thường xem tổng hợp → 403', res.status === 403, res.status)

    section('THỐNG KÊ THEO KHOẢNG NGÀY')
    const statsFrom = Date.now() - 24 * 60 * 60 * 1000
    const statsTo = Date.now() + 24 * 60 * 60 * 1000

    res = await api('GET', `/api/admin/stats?type=column&from=${statsFrom}&to=${statsTo}`, { token: tokens.admin })
    check(
      'biểu đồ cột khoảng tuỳ chọn → 200 có nhãn',
      res.status === 200 && Array.isArray(res.data.labels) && res.data.labels.length >= 1,
      res.status,
    )
    check(
      'doanh thu khoảng tuỳ chọn bao gồm đơn vừa tạo',
      res.data.stats?.orders?.revenueInRange >= 200000,
      res.data?.stats?.orders?.revenueInRange,
    )

    res = await api('GET', `/api/admin/stats?type=column&from=${statsTo}&to=${statsFrom}`, { token: tokens.admin })
    check(
      'khoảng ngày đảo ngược (from > to) → 200, không nhãn',
      res.status === 200 && res.data.labels.length === 0,
      res.data?.labels,
    )

    res = await api('GET', `/api/admin/stats?from=${statsFrom}&to=${statsTo}`, { token: tokens.customer })
    check('người thường xem thống kê khoảng ngày → 403', res.status === 403, res.status)

    section('BỘ LỌC + PHÂN TRANG')
    res = await api('GET', '/api/requests?status=done', { token: tokens.admin })
    check(
      'lọc đơn theo trạng thái → 200',
      res.status === 200 && res.data.requests.every((r) => r.status === 'done'),
      res.status,
    )

    res = await api('GET', '/api/requests?search=Máy giặt', { token: tokens.admin })
    check(
      'tìm đơn theo từ khóa → 200',
      res.status === 200 && res.data.requests.some((r) => r.id === requestId),
      res.data?.total,
    )

    res = await api('GET', '/api/requests?page=1&pageSize=1', { token: tokens.admin })
    check(
      'phân trang đơn hàng → 1 phần tử + total',
      res.status === 200 && res.data.requests.length <= 1 && typeof res.data.total === 'number' && res.data.page === 1,
      res.data,
    )

    res = await api('GET', '/api/users?role=repairman', { token: tokens.admin })
    check(
      'lọc người dùng theo vai trò → 200',
      res.status === 200 && res.data.users.every((u) => u.role === 'repairman'),
      res.status,
    )

    res = await api('GET', '/api/users?search=smoke', { token: tokens.admin })
    check('tìm người dùng theo từ khóa → 200', res.status === 200 && res.data.users.length >= 1, res.data?.total)

    res = await api('GET', '/api/reports?status=resolved&targetType=request', { token: tokens.admin })
    check(
      'lọc báo cáo theo trạng thái + đối tượng → 200',
      res.status === 200 && res.data.reports.every((r) => r.status === 'resolved' && r.targetType === 'request'),
      res.status,
    )

    res = await api('GET', '/api/payments?status=confirmed', { token: tokens.admin })
    check(
      'lọc thanh toán theo trạng thái → 200',
      res.status === 200 && res.data.payments.every((p) => p.status === 'confirmed'),
      res.status,
    )

    res = await api('GET', '/api/payments?method=cash', { token: tokens.admin })
    check(
      'lọc thanh toán theo phương thức → 200',
      res.status === 200 && res.data.payments.every((p) => p.method === 'cash'),
      res.status,
    )

    res = await api('GET', `/api/payments?requestId=${requestId}`, { token: tokens.admin })
    check(
      'lọc thanh toán theo đơn → 200',
      res.status === 200 && res.data.payments.some((p) => p.id === paymentId),
      res.data?.total,
    )

    res = await api('GET', `/api/ratings?requestId=${requestId}`, { token: tokens.admin })
    check('lọc đánh giá theo đơn → 200', res.status === 200, res.status)

    res = await api('GET', '/api/categories?search=__smoke_none__', { token: tokens.admin })
    check('tìm danh mục không khớp → 0', res.status === 200 && res.data.categories.length === 0, res.data?.total)

    res = await api('GET', '/api/wallet/all?search=smoke', { token: tokens.admin })
    check('tìm ví theo từ khóa → 200', res.status === 200, res.status)

    res = await api('GET', '/api/transactions?type=deposit&page=1&pageSize=1', { token: tokens.admin })
    check(
      'lọc + phân trang giao dịch → 200',
      res.status === 200 && res.data.transactions.every((t) => t.type === 'deposit') && res.data.transactions.length <= 1,
      res.data?.total,
    )

    section('LỊCH LÀM VIỆC (ADMIN)')
    res = await api('GET', '/api/schedules', { token: tokens.admin })
    check(
      'admin xem danh sách lịch → 200',
      res.status === 200 && Array.isArray(res.data.schedules) && res.data.schedules.some((s) => s.uid === TEST_USERS.repairman.uid),
      res.status,
    )

    res = await api('GET', '/api/schedules', { token: tokens.customer })
    check('người thường xem danh sách lịch → 403', res.status === 403, res.status)

    res = await api('GET', `/api/schedules/${TEST_USERS.repairman.uid}`, { token: tokens.admin })
    check(
      'admin xem chi tiết lịch thợ → 200',
      res.status === 200 && res.data.schedule?.uid === TEST_USERS.repairman.uid,
      res.status,
    )

    res = await api('PUT', `/api/schedules/${TEST_USERS.repairman.uid}`, {
      token: tokens.admin,
      body: { defaultStart: '07:00', defaultEnd: '16:00' },
    })
    check(
      'admin sửa lịch thợ → 200',
      res.status === 200 && res.data.schedule?.defaultStart === '07:00',
      res.data?.schedule,
    )

    res = await api('POST', `/api/schedules/${TEST_USERS.repairman.uid}/timeoff`, {
      token: tokens.admin,
      body: { start: '2026-02-01 09:00', end: '2026-02-01 10:00', reason: 'admin test' },
    })
    check('admin thêm time-off cho thợ → 201', res.status === 201 && res.data.timeOff?.id, res.status)
    const adminTimeOffId = res.data.timeOff?.id

    res = await api('DELETE', `/api/schedules/${TEST_USERS.repairman.uid}/timeoff/${adminTimeOffId}`, {
      token: tokens.admin,
    })
    check('admin xoá time-off của thợ → 200', res.status === 200, res.status)

    section('CẤU HÌNH GIÁ')
    const pricingSnapshot = await db.ref('settings/pricing').once('value')
    created.originalPricing = pricingSnapshot.exists() ? pricingSnapshot.val() : null

    res = await api('GET', '/api/settings/pricing', { token: tokens.customer })
    check('người thường xem cấu hình giá → 403', res.status === 403, res.status)

    res = await api('GET', '/api/settings/pricing', { token: tokens.admin })
    check(
      'admin xem cấu hình giá → 200',
      res.status === 200 && typeof res.data.pricing?.commissionRate === 'number',
      res.status,
    )

    res = await api('PUT', '/api/settings/pricing', {
      token: tokens.admin,
      body: { commissionRate: 12.5, minServiceFee: 20000, note: 'smoke' },
    })
    check(
      'admin lưu cấu hình giá → 200',
      res.status === 200 && res.data.pricing?.commissionRate === 12.5 && res.data.pricing?.minServiceFee === 20000,
      res.data?.pricing,
    )

    res = await api('PUT', '/api/settings/pricing', {
      token: tokens.admin,
      body: { commissionRate: 200 },
    })
    check('tỷ lệ hoa hồng không hợp lệ → 400', res.status === 400, res.status)

    section('ML — GỢI Ý DỊCH VỤ THEO SỰ CỐ')
    res = await api('POST', '/api/ml/classify', {
      body: { text: 'ổ điện bị hư', selectedCategory: 'water' },
    })
    check('classify không token → 401', res.status === 401, res.status)

    res = await api('POST', '/api/ml/classify', {
      token: tokens.customer,
      body: {
        text: 'ổ điện bị hư',
        selectedCategory: 'water',
        excludeServiceId: 'sua-may-bom-nuoc',
      },
    })
    check(
      'phát hiện lệch danh mục → 200',
      res.status === 200 &&
        res.data.mismatch === true &&
        res.data.issueCategory === 'electric',
      res.data,
    )
    check(
      'gợi ý đúng nhóm điện',
      Array.isArray(res.data.recommendations) &&
        res.data.recommendations.length > 0 &&
        res.data.recommendations.every((service) => service.category === 'electric'),
      res.data?.recommendations?.map((service) => service.id),
    )
    check(
      'không gợi ý lại dịch vụ đang chọn',
      res.data.recommendations.every((service) => service.id !== 'sua-may-bom-nuoc'),
      res.data?.recommendations?.map((service) => service.id),
    )

    res = await api('POST', '/api/ml/classify', {
      token: tokens.customer,
      body: { text: 'máy bơm không lên nước', selectedCategory: 'water' },
    })
    check(
      'cùng danh mục → không cảnh báo',
      res.status === 200 &&
        res.data.mismatch === false &&
        res.data.recommendations.length === 0,
      res.data,
    )

    res = await api('POST', '/api/ml/classify', {
      token: tokens.customer,
      body: { text: 'hỏng', selectedCategory: 'water' },
    })
    check(
      'mô tả quá ngắn → không cảnh báo',
      res.status === 200 && res.data.mismatch === false,
      res.data,
    )
  } finally {
    section('DỌN DẸP')
    await cleanup(created)
    console.log('  ✔ đã xoá dữ liệu test + tài khoản test')
    server.close()
  }

  console.log(`\n===== KẾT QUẢ: ${passed} passed, ${failed} failed =====`)
  if (failures.length) {
    console.log('Thất bại:')
    for (const name of failures) console.log('  -', name)
  }
  process.exit(failed ? 1 : 0)
}

main().catch((error) => {
  console.error('\n❌ Smoke test lỗi:', error.message, '\n')
  process.exit(1)
})
