import crypto from 'node:crypto'
import { db } from '../config/firebase.js'
import { badRequest, conflict, forbidden, httpError, notFound } from '../utils/http-error.js'
import { matchesSearch, paginate, readListQuery, sortList } from '../utils/list-query.js'
import { getOrderForViewer, updateOrderStatus } from './order.service.js'

export const PAYMENT_METHODS = ['cod', 'cash', 'momo', 'zalopay', 'stripe']
export const PAYMENT_STATUSES = ['pending', 'confirmed', 'completed', 'failed', 'refund_required']

const paymentsRef = () => db.ref('payments')
const paymentRef = (id) => paymentsRef().child(id)
const requestRef = (id) => db.ref(`requests/${id}`)

const norm = (value) => String(value ?? '').trim()

const toList = (value) =>
  Object.entries(value ?? {})
    .filter(([id]) => id !== '_schema')
    .map(([id, data]) => ({ id, ...data }))

async function readAllPayments() {
  const snapshot = await paymentsRef().once('value')
  if (!snapshot.exists()) return []
  return toList(snapshot.val())
}

/**
 * Danh sách thanh toán theo vai trò:
 * - customer → đơn của mình, repairman → đơn mình phụ trách, admin → tất cả.
 */
export async function listPayments(viewer, query = {}) {
  const options = readListQuery(query)
  let items = await readAllPayments()

  if (viewer.role === 'customer') {
    items = items.filter((item) => item.customerUid === viewer.uid)
  } else if (viewer.role === 'repairman') {
    items = items.filter((item) => item.repairmanUid === viewer.uid)
  }

  if (query.status) {
    items = items.filter((item) => item.status === query.status)
  }
  if (query.method) {
    items = items.filter((item) => item.method === query.method)
  }
  if (query.requestId) {
    items = items.filter((item) => item.requestId === query.requestId)
  }

  items = items.filter((item) =>
    matchesSearch(
      item,
      ['requestId', 'customerUid', 'repairmanUid', 'note', 'method'],
      options.search,
    ),
  )
  items = sortList(items, options.sort, options.order, 'createdAt', 'desc')

  return paginate(items, options)
}

/** Lấy 1 payment kèm kiểm tra quyền xem. */
export async function getPayment(id, viewer = null) {
  const snapshot = await paymentRef(id).once('value')
  if (!snapshot.exists()) throw notFound('Không tìm thấy thanh toán.')

  const payment = { id, ...snapshot.val() }
  if (!viewer) return payment

  const canView =
    viewer.role === 'admin' ||
    payment.customerUid === viewer.uid ||
    payment.repairmanUid === viewer.uid

  if (!canView) throw forbidden('Bạn không có quyền xem thanh toán này.')
  return payment
}

/** Khách tạo thanh toán cho đơn của mình. */
export async function createPayment(customer, input = {}) {
  const requestId = norm(input.requestId)
  const method = norm(input.method)
  const clientAmount = Number(input.amount)

  if (!requestId) throw badRequest('Thiếu mã đơn hàng.')
  if (!PAYMENT_METHODS.includes(method)) {
    throw badRequest(
      `Phương thức thanh toán không hợp lệ. Chỉ chấp nhận: ${PAYMENT_METHODS.join(', ')}.`,
    )
  }

  const snapshot = await requestRef(requestId).once('value')
  if (!snapshot.exists()) throw notFound('Không tìm thấy đơn hàng.')

  const request = snapshot.val()
  if (request.customerUid !== customer.uid) {
    throw forbidden('Bạn chỉ thanh toán được đơn của mình.')
  }

  // Nếu đơn đã có báo giá thì server lấy báo giá làm số tiền, bỏ qua amount client gửi.
  const quotedAmount = Number(request.estimatedPrice)
  const amount = Number.isFinite(quotedAmount) && quotedAmount > 0 ? quotedAmount : clientAmount

  if (!Number.isFinite(amount) || amount <= 0) {
    throw badRequest('Số tiền thanh toán không hợp lệ.')
  }

  const now = Date.now()
  const entry = {
    requestId,
    customerUid: customer.uid,
    repairmanUid: request.repairmanUid ?? null,
    amount: Math.round(amount),
    amountSource: Number.isFinite(quotedAmount) && quotedAmount > 0 ? 'quote' : 'client',
    method,
    note: norm(input.note),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
    confirmedAt: null,
  }

  const ref = await paymentsRef().push(entry)
  return { id: ref.key, ...entry }
}

/**
 * Xác nhận / đánh dấu thất bại (chỉ admin):
 * - { action: 'confirm' } → pending → confirmed.
 * - { action: 'fail' }    → pending → failed.
 * - { action: 'complete' } → confirmed → completed (cho COD)
 * Khách hàng không thể tự xác nhận thanh toán của mình.
 */
export async function updatePayment({ id, actor, action }) {
  if (!id) throw badRequest('Thiếu mã thanh toán.')

  const snapshot = await paymentRef(id).once('value')
  if (!snapshot.exists()) throw notFound('Không tìm thấy thanh toán.')

  const payment = snapshot.val()
  // Chỉ admin được xác nhận/thất bại/hoàn tất — khách không tự xác nhận thanh toán của mình.
  if (actor?.role !== 'admin') {
    throw forbidden('Chỉ quản trị viên mới được xác nhận hoặc đánh dấu thanh toán.')
  }

  const patch = { updatedAt: Date.now() }

  if (action === 'confirm') {
    if (payment.status === 'confirmed') {
      throw conflict('Thanh toán này đã được xác nhận.')
    }
    patch.status = 'confirmed'
    patch.confirmedAt = Date.now()
  } else if (action === 'fail') {
    if (payment.status === 'confirmed' || payment.status === 'completed') {
      throw conflict('Không thể đánh dấu thất bại giao dịch đã xác nhận.')
    }
    patch.status = 'failed'
  } else if (action === 'complete') {
    // Chuyển từ confirmed sang completed (cho COD)
    if (payment.status !== 'confirmed') {
      throw badRequest('Chỉ có thể hoàn tất thanh toán đã được xác nhận.')
    }
    patch.status = 'completed'
  } else {
    throw badRequest('Thiếu thao tác hợp lệ (confirm, fail, hoặc complete).')
  }

  await paymentRef(id).update(patch)
  return { id, ...payment, ...patch }
}

// ===== MoMo =====
// Test endpoint mặc định; production đổi bằng MOMO_ENDPOINT.
const MOMO_DEFAULT_ENDPOINT = 'https://test-payment.momo.vn/v2/gateway/api/create'

const signHmac = (raw, secretKey) =>
  crypto.createHmac('sha256', secretKey).update(raw).digest('hex')

const safeEqual = (left, right) => {
  const a = Buffer.from(String(left ?? ''))
  const b = Buffer.from(String(right ?? ''))
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

/** Cấu hình MoMo — null nếu chưa điền đủ (khi đó dùng chế độ mô phỏng ở môi trường dev). */
function readMomoConfig() {
  const partnerCode = norm(process.env.MOMO_PARTNER_CODE)
  const accessKey = norm(process.env.MOMO_ACCESS_KEY)
  const secretKey = norm(process.env.MOMO_SECRET_KEY)
  if (!partnerCode || !accessKey || !secretKey) return null

  const port = norm(process.env.PORT) || '3001'

  return {
    partnerCode,
    accessKey,
    secretKey,
    endpoint: norm(process.env.MOMO_ENDPOINT) || MOMO_DEFAULT_ENDPOINT,
    redirectUrl:
      norm(process.env.MOMO_REDIRECT_URL) || 'http://localhost:5173/payment-success',
    ipnUrl:
      norm(process.env.MOMO_IPN_URL) ||
      `http://localhost:${port}/api/payments/momo/callback`,
  }
}

const isProduction = () => process.env.NODE_ENV === 'production'

/** Bỏ dấu tiếng Việt + ký tự ngoài ASCII (MoMo ký/echo theo ASCII). */
const toAscii = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()

/** Tìm giao dịch đang mở (pending/confirmed) của 1 đơn theo phương thức. */
async function findOpenPayment(orderId, method) {
  const items = await readAllPayments()
  return (
    items
      .filter(
        (item) =>
          item.orderId === orderId &&
          item.method === method &&
          ['pending', 'confirmed'].includes(item.status),
      )
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0] ?? null
  )
}

/** Đọc đơn hàng + số tiền thật (server-side), chặn thao tác trên đơn không thuộc quyền. */
async function loadPayableOrder(actor, orderId) {
  const id = norm(orderId)
  if (!id) throw badRequest('Thiếu mã đơn hàng.')

  const order = await getOrderForViewer(id, actor)
  if (order.status === 'cancelled') throw conflict('Đơn hàng đã bị hủy.')
  if (order.status === 'completed') throw conflict('Đơn hàng đã hoàn thành.')

  const amount = Math.round(Number(order.finalAmount ?? order.totalAmount) || 0)
  if (!Number.isFinite(amount) || amount <= 0) {
    throw badRequest('Đơn hàng không có số tiền thanh toán hợp lệ.')
  }

  return { order, amount }
}

/**
 * Tạo giao dịch MoMo cho 1 đơn dịch vụ.
 * - Số tiền LUÔN lấy từ đơn hàng đã lưu, không dùng amount client gửi.
 * - Chưa cấu hình MOMO_* → trả URL mô phỏng (không gọi cổng thật).
 */
export async function createMoMoPayment({ actor, orderId, description }) {
  const { order, amount } = await loadPayableOrder(actor, orderId)
  const frontendUrl =
    process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:5173'

  const config = readMomoConfig()
  if (!config && isProduction()) {
    throw httpError(503, 'Cổng thanh toán MoMo chưa được cấu hình trên server.')
  }

  // Chống tạo trùng: đơn đã thanh toán → chặn; đang có giao dịch mở → dùng lại.
  const openPayment = await findOpenPayment(order.id, 'momo')
  if (openPayment?.status === 'confirmed') {
    throw conflict('Đơn hàng đã được thanh toán.')
  }
  if (openPayment?.status === 'pending' && openPayment.payUrl) {
    return {
      paymentId: openPayment.id,
      momoUrl: openPayment.payUrl,
      simulated: Boolean(openPayment.simulated),
      amount: Number(openPayment.amount) || amount,
      orderId: order.id,
      reused: true,
    }
  }

  const requestId = `momo_${Date.now()}_${Math.floor(Math.random() * 10000)}`
  const momoOrderId = `${order.id}_${Date.now()}`
  const orderInfo = toAscii(description) || `Thanh toan don dich vu #${order.id}`

  const now = Date.now()
  const ref = await paymentsRef().push({
    requestId: `order_${order.id}`,
    orderId: order.id,
    customerUid: actor.uid,
    repairmanUid: order.repairmanUid ?? null,
    amount,
    method: 'momo',
    note: orderInfo,
    status: 'pending',
    momoRequestId: requestId,
    momoOrderId,
    simulated: !config,
    createdAt: now,
    updatedAt: now,
    confirmedAt: null,
  })

  if (!config) {
    const simulatedUrl = `${frontendUrl}/payment-success?orderId=${encodeURIComponent(order.id)}&paymentId=${ref.key}&simulated=1`
    await ref.update({ payUrl: simulatedUrl })
    return {
      paymentId: ref.key,
      momoUrl: simulatedUrl,
      simulated: true,
      amount,
      orderId: order.id,
    }
  }

  const extraData = ''
  const requestType = 'captureWallet'
  const rawSignature = [
    `accessKey=${config.accessKey}`,
    `amount=${amount}`,
    `extraData=${extraData}`,
    `ipnUrl=${config.ipnUrl}`,
    `orderId=${momoOrderId}`,
    `orderInfo=${orderInfo}`,
    `partnerCode=${config.partnerCode}`,
    `redirectUrl=${config.redirectUrl}`,
    `requestId=${requestId}`,
    `requestType=${requestType}`,
  ].join('&')

  const payload = {
    partnerCode: config.partnerCode,
    partnerName: 'Lucky Repairment',
    storeId: 'LuckyRepairment',
    requestId,
    amount,
    orderId: momoOrderId,
    orderInfo,
    redirectUrl: config.redirectUrl,
    ipnUrl: config.ipnUrl,
    lang: 'vi',
    requestType,
    autoCapture: true,
    extraData,
    signature: signHmac(rawSignature, config.secretKey),
  }

  let gateway
  try {
    const response = await fetch(config.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    })
    gateway = await response.json().catch(() => null)
    if (!response.ok || !gateway) throw new Error(`HTTP ${response.status}`)
  } catch (error) {
    await ref
      .update({ status: 'failed', failedAt: Date.now(), gatewayError: error.message })
      .catch(() => {})
    throw httpError(502, 'Không kết nối được cổng thanh toán MoMo. Vui lòng thử lại.')
  }

  if (Number(gateway.resultCode) !== 0 || !gateway.payUrl) {
    await ref
      .update({
        status: 'failed',
        failedAt: Date.now(),
        gatewayResultCode: gateway.resultCode ?? null,
        gatewayMessage: gateway.message ?? '',
      })
      .catch(() => {})
    throw httpError(502, gateway.message || 'MoMo từ chối tạo giao dịch.')
  }

  await ref.update({ payUrl: gateway.payUrl, gatewayResultCode: 0 })

  return {
    paymentId: ref.key,
    momoUrl: gateway.payUrl,
    simulated: false,
    amount,
    orderId: order.id,
  }
}

/**
 * Tạo Stripe checkout session cho 1 đơn dịch vụ.
 * - Số tiền lấy từ đơn hàng đã lưu (server-side), bỏ qua amount client gửi.
 * - Nếu chưa cấu hình STRIPE_SECRET_KEY: trả URL mô phỏng.
 */
export async function createStripeCheckoutSession({ actor, orderId }) {
  const { order, amount } = await loadPayableOrder(actor, orderId)
  const secretKey = process.env.STRIPE_SECRET_KEY
  const frontendUrl =
    process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:5173'

  if (!secretKey && isProduction()) {
    throw httpError(503, 'Cổng thanh toán Stripe chưa được cấu hình trên server.')
  }

  // Chống tạo trùng: đơn đã thanh toán → chặn; đang có phiên mở → dùng lại.
  const openPayment = await findOpenPayment(order.id, 'stripe')
  if (openPayment?.status === 'confirmed') {
    throw conflict('Đơn hàng đã được thanh toán.')
  }
  if (openPayment?.status === 'pending' && openPayment.sessionUrl) {
    return {
      paymentId: openPayment.id,
      sessionUrl: openPayment.sessionUrl,
      sessionId: openPayment.sessionId || null,
      simulated: Boolean(openPayment.simulated),
      amount: Number(openPayment.amount) || amount,
      orderId: order.id,
      reused: true,
    }
  }

  const now = Date.now()
  const ref = await paymentsRef().push({
    requestId: `order_${order.id}`,
    orderId: order.id,
    customerUid: actor.uid,
    repairmanUid: order.repairmanUid ?? null,
    amount,
    method: 'stripe',
    note: `Thanh toan don dich vu #${order.id}`,
    status: 'pending',
    simulated: !secretKey,
    createdAt: now,
    updatedAt: now,
    confirmedAt: null,
  })

  // Chưa cấu hình Stripe → dùng luồng mô phỏng
  if (!secretKey) {
    const sessionId = `sim_${ref.key}`
    const sessionUrl = `${frontendUrl}/payment-success?orderId=${encodeURIComponent(order.id)}&session_id=${sessionId}&simulated=1`
    await ref.update({ sessionId, sessionUrl, simulated: true })
    return {
      paymentId: ref.key,
      sessionUrl,
      sessionId,
      simulated: true,
      amount,
      orderId: order.id,
    }
  }

  let Stripe
  try {
    Stripe = (await import('stripe')).default
  } catch {
    await ref.update({ status: 'failed', failedAt: Date.now() }).catch(() => {})
    throw badRequest(
      'Chưa cài đặt gói "stripe" trên server. Hãy chạy "npm install stripe" hoặc bỏ cấu hình STRIPE_SECRET_KEY.',
    )
  }

  const stripe = new Stripe(secretKey)
  const session = await stripe.checkout.sessions.create({
    payment_method_types: ['card'],
    line_items: [
      {
        price_data: {
          currency: 'vnd',
          unit_amount: amount,
          product_data: { name: `Đơn hàng #${order.id}` },
        },
        quantity: 1,
      },
    ],
    mode: 'payment',
    success_url: `${frontendUrl}/payment-success?session_id={CHECKOUT_SESSION_ID}&orderId=${encodeURIComponent(order.id)}`,
    cancel_url: `${frontendUrl}/payment-cancelled`,
    metadata: { orderId: order.id, customerUid: actor.uid },
  })

  await ref.update({ sessionId: session.id, sessionUrl: session.url })

  return {
    paymentId: ref.key,
    sessionUrl: session.url,
    sessionId: session.id,
    amount,
    orderId: order.id,
  }
}

/**
 * IPN callback từ MoMo.
 * - Xác thực HMAC-SHA256 bằng MOMO_SECRET_KEY.
 * - Tìm payment theo momoOrderId/momoRequestId đã lưu (không đoán key).
 * - Đối chiếu số tiền trước khi đánh dấu confirmed.
 */
export async function momoCallback(req, res) {
  const body = req.body ?? {}
  const config = readMomoConfig()

  if (!config) {
    return res
      .status(503)
      .json({ status: 'error', message: 'MoMo chưa được cấu hình trên server.' })
  }

  const rawSignature = [
    `accessKey=${config.accessKey}`,
    `amount=${body.amount ?? ''}`,
    `extraData=${body.extraData ?? ''}`,
    `message=${body.message ?? ''}`,
    `orderId=${body.orderId ?? ''}`,
    `orderInfo=${body.orderInfo ?? ''}`,
    `orderType=${body.orderType ?? ''}`,
    `partnerCode=${body.partnerCode ?? ''}`,
    `payType=${body.payType ?? ''}`,
    `requestId=${body.requestId ?? ''}`,
    `responseTime=${body.responseTime ?? ''}`,
    `resultCode=${body.resultCode ?? ''}`,
    `transId=${body.transId ?? ''}`,
  ].join('&')

  const expectedSignature = signHmac(rawSignature, config.secretKey)
  if (!safeEqual(norm(body.signature), expectedSignature)) {
    return res.status(400).json({ status: 'error', message: 'Chữ ký MoMo không hợp lệ.' })
  }

  const momoOrderId = norm(body.orderId)
  const momoRequestId = norm(body.requestId)
  const payments = await readAllPayments()
  const payment = payments.find(
    (item) =>
      item.method === 'momo' &&
      ((momoOrderId && item.momoOrderId === momoOrderId) ||
        (momoRequestId && item.momoRequestId === momoRequestId)),
  )

  if (!payment) {
    return res
      .status(404)
      .json({ status: 'error', message: 'Không tìm thấy giao dịch MoMo tương ứng.' })
  }

  const succeeded = Number(body.resultCode) === 0

  // Idempotent: MoMo có thể retry IPN nhiều lần.
  if (succeeded && payment.status === 'confirmed') {
    return res
      .status(200)
      .json({ status: 'success', message: 'Giao dịch đã được xác nhận trước đó.' })
  }

  // IPN thất bại/đến trễ KHÔNG được lật ngược giao dịch đã xác nhận.
  if (!succeeded && ['confirmed', 'completed', 'refund_required'].includes(payment.status)) {
    return res
      .status(200)
      .json({ status: 'success', message: 'Giao dịch đã được xử lý trước đó.' })
  }

  if (!succeeded) {
    await paymentRef(payment.id).update({
      status: 'failed',
      failedAt: Date.now(),
      gatewayResultCode: body.resultCode ?? null,
      gatewayMessage: norm(body.message),
      gatewayResponse: body,
    })
    return res.status(200).json({ status: 'failed', message: 'Thanh toán MoMo thất bại.' })
  }

  const paidAmount = Number(body.amount)
  if (
    !Number.isFinite(paidAmount) ||
    Math.round(paidAmount) !== Math.round(Number(payment.amount) || 0)
  ) {
    await paymentRef(payment.id).update({
      status: 'failed',
      failedAt: Date.now(),
      failureReason: 'amount_mismatch',
      gatewayResponse: body,
    })
    return res
      .status(400)
      .json({ status: 'failed', message: 'Số tiền thanh toán không khớp với đơn hàng.' })
  }

  // Đọc đơn trước khi xác nhận: đơn đã hủy thì phải hoàn tiền, không đánh dấu thành công.
  let order = null
  if (payment.orderId) {
    const snapshot = await db.ref(`orders/${payment.orderId}`).once('value')
    order = snapshot.val()
  }

  if (order?.status === 'cancelled') {
    await paymentRef(payment.id).update({
      status: 'refund_required',
      failureReason: 'order_cancelled',
      gatewayResponse: body,
      updatedAt: Date.now(),
    })
    console.warn(
      '[momo] Đơn đã hủy nhưng vẫn nhận thanh toán, cần hoàn tiền:',
      payment.orderId,
    )
    return res
      .status(200)
      .json({ status: 'refund_required', message: 'Đơn đã hủy — cần hoàn tiền cho khách.' })
  }

  await paymentRef(payment.id).update({
    status: 'confirmed',
    confirmedAt: Date.now(),
    transactionId: norm(body.transId) || null,
    gatewayResponse: body,
  })

  // Ghi nhận thanh toán lên đơn; chỉ đẩy đơn sang confirmed khi còn chờ thanh toán.
  if (payment.orderId && order) {
    try {
      if (['pending', 'payment_verified'].includes(order.status)) {
        await updateOrderStatus(payment.orderId, 'confirmed', {
          role: 'admin',
          uid: 'momo-callback',
        })
      }
      await db.ref(`orders/${payment.orderId}`).update({
        paymentMethod: 'momo',
        paymentStatus: 'paid',
        paymentId: payment.id,
        paidAt: Date.now(),
        updatedAt: Date.now(),
      })
    } catch (error) {
      console.warn('[momo] Không cập nhật được trạng thái đơn:', error.message)
    }
  }

  return res.status(200).json({ status: 'success', message: 'Thanh toán MoMo thành công.' })
}