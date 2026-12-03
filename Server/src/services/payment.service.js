import crypto from 'node:crypto'
import { db } from '../config/firebase.js'
import { badRequest, conflict, forbidden, httpError, notFound } from '../utils/http-error.js'
import { matchesSearch, paginate, readListQuery, sortList } from '../utils/list-query.js'
import { getOrderForViewer, updateOrderStatus } from './order.service.js'
import { getRequest, markRequestPaid } from './request.service.js'
import { deposit, getWallet, settleJobPayment } from './wallet.service.js'

export const PAYMENT_METHODS = ['cod', 'cash', 'momo', 'zalopay', 'stripe']
export const PAYMENT_STATUSES = ['pending', 'confirmed', 'completed', 'failed', 'refund_required']

const paymentsRef = () => db.ref('payments')
const paymentRef = (id) => paymentsRef().child(id)
const requestRef = (id) => db.ref(`requests/${id}`)

const norm = (value) => String(value ?? '').trim()

/** Chế độ demo thanh toán: đọc động để test có thể bật/tắt bằng biến môi trường. */
const isMomoDemoMode = () =>
  process.env.MOMO_DEMO_MODE === 'true' && process.env.NODE_ENV !== 'production'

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
const MOMO_MIN_AMOUNT = 1000
const MOMO_MAX_AMOUNT = 50_000_000
const MOMO_REUSE_WINDOW_MS = 15 * 60 * 1000
const MOMO_PENDING_QUERY_CODES = new Set([1000, 7000, 7002, 9000])
const MOMO_TRANSIENT_QUERY_CODES = new Set([10, 11, 99])

export const signHmac = (raw, secretKey) =>
  crypto.createHmac('sha256', secretKey).update(raw).digest('hex')

export const safeEqual = (left, right) => {
  const a = Buffer.from(String(left ?? ''))
  const b = Buffer.from(String(right ?? ''))
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

const getFrontendBaseUrl = () => {
  const firstClientUrl = norm(process.env.CLIENT_URL)
    .split(',')
    .map((item) => item.trim())
    .find(Boolean)
  return norm(process.env.FRONTEND_URL) || firstClientUrl || 'http://localhost:5173'
}

// Bộ credentials Sandbox công khai của MoMo (dùng cho môi trường thử nghiệm).
// Có thể ghi đè hoàn toàn bằng biến môi trường MOMO_* khi triển khai thật.
const MOMO_SANDBOX_DEFAULTS = {
  partnerCode: 'MOMO',
  accessKey: 'F8BBA842ECF85',
  secretKey: 'K951B6PE1waDMi640xX08PD3vg6EkVlz',
}

/**
 * Cấu hình MoMo Sandbox API v2.
 * Luôn trả về cấu hình hợp lệ nhờ bộ credentials sandbox công khai mặc định;
 * biến môi trường chỉ dùng để ghi đè khi cần.
 */
export function readMomoConfig() {
  const partnerCode =
    norm(process.env.MOMO_PARTNER_CODE) || MOMO_SANDBOX_DEFAULTS.partnerCode
  const accessKey =
    norm(process.env.MOMO_ACCESS_KEY) || MOMO_SANDBOX_DEFAULTS.accessKey
  const secretKey =
    norm(process.env.MOMO_SECRET_KEY) || MOMO_SANDBOX_DEFAULTS.secretKey

  const port = norm(process.env.PORT) || '3001'
  const frontendUrl = getFrontendBaseUrl()
  const backendBaseUrl =
    norm(process.env.MOMO_IPN_BASE_URL) ||
    norm(process.env.BACKEND_URL) ||
    `http://localhost:${port}`
  const endpoint = norm(process.env.MOMO_ENDPOINT) || MOMO_DEFAULT_ENDPOINT
  const queryEndpoint =
    norm(process.env.MOMO_QUERY_ENDPOINT) || endpoint.replace(/\/create\/?$/, '/query')

  return {
    partnerCode,
    accessKey,
    secretKey,
    endpoint,
    queryEndpoint,
    redirectUrl: norm(process.env.MOMO_REDIRECT_URL) || `${frontendUrl}/payment-result`,
    ipnUrl: norm(process.env.MOMO_IPN_URL) || `${backendBaseUrl}/api/momo/ipn`,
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

export function buildMomoCreateRawSignature(
  config,
  { amount, extraData = '', momoOrderId, orderInfo, momoReqId, requestType = 'captureWallet' },
) {
  return [
    `accessKey=${config.accessKey}`,
    `amount=${amount}`,
    `extraData=${extraData}`,
    `ipnUrl=${config.ipnUrl}`,
    `orderId=${momoOrderId}`,
    `orderInfo=${orderInfo}`,
    `partnerCode=${config.partnerCode}`,
    `redirectUrl=${config.redirectUrl}`,
    `requestId=${momoReqId}`,
    `requestType=${requestType}`,
  ].join('&')
}

export function buildMomoResultRawSignature(config, body = {}) {
  return [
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
}

export function buildMomoQueryRawSignature(config, { momoOrderId, momoRequestId }) {
  return [
    `accessKey=${config.accessKey}`,
    `orderId=${momoOrderId}`,
    `partnerCode=${config.partnerCode}`,
    `requestId=${momoRequestId}`,
  ].join('&')
}

function validateMoMoAmount(amount, hasConfig) {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw badRequest('Số tiền thanh toán không hợp lệ.')
  }
  if (hasConfig && amount < MOMO_MIN_AMOUNT) {
    throw badRequest(
      `Cổng thanh toán MoMo yêu cầu số tiền tối thiểu ${MOMO_MIN_AMOUNT.toLocaleString('vi-VN')} ₫.`,
    )
  }
  if (hasConfig && amount > MOMO_MAX_AMOUNT) {
    throw badRequest(
      `Cổng thanh toán MoMo hỗ trợ tối đa ${MOMO_MAX_AMOUNT.toLocaleString('vi-VN')} ₫ mỗi giao dịch.`,
    )
  }
}

/** Tìm giao dịch đang mở của 1 đơn/yêu cầu/ví theo phương thức. */
async function findOpenPayment(targetType, targetId, method) {
  const items = await readAllPayments()
  return (
    items
      .filter((item) => {
        const matchesTarget =
          targetType === 'wallet_debt'
            ? item.targetType === 'wallet_debt' && item.walletUid === targetId
            : targetType === 'request'
              ? item.targetType === 'request' && item.requestId === targetId
              : item.orderId === targetId
        const allowedStatuses =
          targetType === 'wallet_debt' ? ['pending'] : ['pending', 'confirmed']
        return matchesTarget && item.method === method && allowedStatuses.includes(item.status)
      })
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0] ?? null
  )
}

function canReuseOpenMoMoPayment(openPayment, { amount, isSimulated }) {
  if (!openPayment || openPayment.status !== 'pending' || !openPayment.payUrl) {
    return false
  }
  if (Boolean(openPayment.simulated) !== isSimulated) return false
  if (Math.round(Number(openPayment.amount) || 0) !== Math.round(amount)) return false
  return Date.now() - (openPayment.createdAt ?? 0) < MOMO_REUSE_WINDOW_MS
}

async function callMoMoCreateGateway(
  config,
  { paymentId, momoReqId, momoOrderId, amount, orderInfo, extraData = '' },
) {
  const requestType = 'captureWallet'
  const rawSignature = buildMomoCreateRawSignature(config, {
    amount,
    extraData,
    momoOrderId,
    orderInfo,
    momoReqId,
    requestType,
  })

  const payload = {
    partnerCode: config.partnerCode,
    partnerName: 'Lucky Repairment',
    storeId: 'LuckyRepairment',
    requestId: momoReqId,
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
    await paymentRef(paymentId)
      .update({ status: 'failed', failedAt: Date.now(), gatewayError: error.message })
      .catch(() => {})
    throw httpError(502, 'Không kết nối được cổng thanh toán MoMo. Vui lòng thử lại.')
  }

  if (Number(gateway.resultCode) !== 0 || !gateway.payUrl) {
    await paymentRef(paymentId)
      .update({
        status: 'failed',
        failedAt: Date.now(),
        gatewayResultCode: gateway.resultCode ?? null,
        gatewayMessage: gateway.message ?? '',
      })
      .catch(() => {})
    throw httpError(502, gateway.message || 'MoMo từ chối tạo giao dịch.')
  }

  await paymentRef(paymentId).update({
    payUrl: gateway.payUrl,
    qrCodeUrl: gateway.qrCodeUrl || null,
    deeplink: gateway.deeplink || null,
    gatewayResultCode: 0,
    updatedAt: Date.now(),
  })

  return {
    payUrl: gateway.payUrl,
    qrCodeUrl: gateway.qrCodeUrl || null,
    deeplink: gateway.deeplink || null,
  }
}

async function queryMoMoGatewayStatus(config, { momoOrderId, momoRequestId }) {
  const payload = {
    partnerCode: config.partnerCode,
    requestId: momoRequestId,
    orderId: momoOrderId,
    lang: 'vi',
    signature: signHmac(
      buildMomoQueryRawSignature(config, { momoOrderId, momoRequestId }),
      config.secretKey,
    ),
  }

  const response = await fetch(config.queryEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  })
  const gateway = await response.json().catch(() => null)
  if (!response.ok || !gateway) {
    throw httpError(502, 'Không kiểm tra được trạng thái giao dịch từ MoMo.')
  }
  return gateway
}

/** Đọc đơn hàng + số tiền thật (server-side), chặn thao tác trên đơn không thuộc quyền. */
async function loadPayableOrder(actor, orderId) {
  const id = norm(orderId)
  if (!id) throw badRequest('Thiếu mã đơn hàng hoặc yêu cầu.')

  const order = await getOrderForViewer(id, actor)
  if (order.status === 'cancelled') throw conflict('Đơn hàng đã bị hủy.')
  if (order.status === 'completed') throw conflict('Đơn hàng đã hoàn thành.')
  if (order.paymentStatus === 'paid') throw conflict('Đơn hàng đã được thanh toán.')
  if (order.status === 'quoted' && order.quote?.type !== 'online') {
    throw conflict('Vui lòng đồng ý báo giá trước khi thanh toán.')
  }

  const amount = Math.round(Number(order.finalAmount ?? order.totalAmount) || 0)
  if (!Number.isFinite(amount) || amount <= 0) {
    throw badRequest('Đơn hàng không có số tiền thanh toán hợp lệ.')
  }

  return { order, amount }
}

/** Đọc mục tiêu thanh toán (đơn dịch vụ hoặc yêu cầu sửa chữa). */
async function loadPayableTarget(actor, { orderId, requestId }) {
  const reqId = norm(requestId)
  if (reqId) {
    const request = await getRequest(reqId, actor)
    if (actor?.role !== 'admin' && request.customerUid !== actor?.uid) {
      throw forbidden('Bạn chỉ thanh toán được yêu cầu của mình.')
    }
    if (request.status === 'done') throw conflict('Yêu cầu sửa chữa đã hoàn thành.')
    if (request.paymentStatus === 'paid') throw conflict('Yêu cầu này đã được thanh toán.')
    if (!request.quote || request.quote.type !== 'online') {
      throw conflict('Yêu cầu chưa có báo giá thanh toán trực tuyến.')
    }

    const amount = Math.round(Number(request.finalAmount ?? request.quote.total) || 0)
    if (!Number.isFinite(amount) || amount <= 0) {
      throw badRequest('Số tiền báo giá không hợp lệ.')
    }

    return {
      targetType: 'request',
      targetId: request.id,
      target: request,
      amount,
    }
  }

  const { order, amount } = await loadPayableOrder(actor, orderId)
  return {
    targetType: 'order',
    targetId: order.id,
    target: order,
    amount,
  }
}

/**
 * Ghi nhận đơn đã được thanh toán online và cộng tiền ngay vào Ví thu nhập của thợ.
 */
async function markOrderPaid({ orderId, paymentId, method }) {
  if (!orderId) return

  const snapshot = await db.ref(`orders/${orderId}`).once('value')
  const order = snapshot.val()
  if (!order || order.status === 'cancelled') return

  const now = Date.now()
  const patch = {
    paymentMethod: method,
    paymentStatus: 'paid',
    paymentId,
    paidAt: order.paidAt ?? now,
    updatedAt: now,
  }

  if (!order.walletSettledAt && order.repairmanUid) {
    try {
      const amount = Number(order.finalAmount ?? order.totalAmount) || 0
      const settlement = await settleJobPayment({
        jobId: orderId,
        jobType: 'order',
        repairmanUid: order.repairmanUid,
        amount,
        paymentMethod: method,
      })
      if (settlement) {
        patch.walletSettledAt = now
        patch.settlement = {
          gross: settlement.gross,
          commission: settlement.commission,
          net: settlement.net,
          commissionRate: settlement.commissionRate,
          method: settlement.method,
          incomeDelta: settlement.incomeDelta,
          debtDelta: settlement.debtDelta,
          incomeBalanceAfter: settlement.incomeBalanceAfter,
          debtBalanceAfter: settlement.debtBalanceAfter,
          balanceAfter: settlement.balanceAfter,
        }
      }
    } catch (error) {
      console.error('[wallet] Lỗi cộng ví thu nhập khi thanh toán online đơn', orderId, ':', error.message)
    }
  }

  await db.ref(`orders/${orderId}`).update(patch)

  if (['pending', 'payment_verified'].includes(order.status)) {
    await updateOrderStatus(orderId, 'confirmed', {
      role: 'admin',
      uid: 'payment-callback',
    })
  }
}

async function markTargetPaid({ targetType, targetId, paymentId, method }) {
  if (targetType === 'request') {
    await markRequestPaid({ requestId: targetId, paymentId, method })
    return
  }
  await markOrderPaid({ orderId: targetId, paymentId, method })
}

/**
 * Xác nhận giao dịch MoMo theo cơ chế nguyên tử (idempotent) và quyết toán mục tiêu:
 * - order → đánh dấu đã thanh toán + cộng ví thu nhập của thợ
 * - request → đánh dấu đã thanh toán + cộng ví thu nhập của thợ
 * - wallet_debt → nạp tiền vào ví nợ của thợ (trừ debtBalance)
 */
async function applyMoMoPaymentSettlement(paymentId, { transId = null, gatewayBody = null } = {}) {
  let blocked = false
  let claimedPayment = null

  const txResult = await paymentRef(paymentId).transaction((data) => {
    if (!data) {
      blocked = true
      return null
    }
    if (data.status !== 'pending') {
      blocked = true
      claimedPayment = data
      return data
    }
    blocked = false
    claimedPayment = {
      ...data,
      status: 'confirmed',
      confirmedAt: Date.now(),
      updatedAt: Date.now(),
      transactionId: norm(transId) || data.transactionId || null,
      ...(gatewayBody ? { gatewayResponse: gatewayBody } : {}),
    }
    return claimedPayment
  })

  if (!txResult.committed || blocked) {
    const latest = txResult.snapshot?.val() || claimedPayment
    if (latest?.status === 'confirmed' && latest.targetType === 'wallet_debt' && latest.walletUid) {
      const wallet = await getWallet(latest.walletUid).catch(() => null)
      return { newlyConfirmed: false, status: 'confirmed', wallet }
    }
    return { newlyConfirmed: false, status: latest?.status || 'confirmed' }
  }

  const payment = { id: paymentId, ...claimedPayment }

  if (payment.targetType === 'wallet_debt') {
    const targetUid = payment.walletUid || payment.repairmanUid
    const topup = await deposit(targetUid, {
      amount: payment.amount,
      createdBy: targetUid,
      refId: payment.id,
      paymentMethod: 'momo',
      note: `Nạp tiền ví nợ qua MoMo (${Number(payment.amount).toLocaleString('vi-VN')} ₫)`,
    })
    await paymentRef(payment.id)
      .update({
        walletSettledAt: Date.now(),
        debtPaid: topup.debtPaid,
        incomeAdded: topup.incomeAdded,
        updatedAt: Date.now(),
      })
      .catch(() => {})
    return {
      newlyConfirmed: true,
      status: 'confirmed',
      wallet: topup.wallet,
      debtPaid: topup.debtPaid,
      incomeAdded: topup.incomeAdded,
    }
  }

  const isRequestTarget =
    payment.targetType === 'request' ||
    (!payment.orderId && payment.requestId && !String(payment.requestId).startsWith('order_'))

  if (isRequestTarget) {
    try {
      await markRequestPaid({
        requestId: payment.requestId,
        paymentId: payment.id,
        method: 'momo',
      })
    } catch (error) {
      console.warn('[momo] Không cập nhật được trạng thái yêu cầu:', error.message)
    }
  } else if (payment.orderId) {
    try {
      await markOrderPaid({
        orderId: payment.orderId,
        paymentId: payment.id,
        method: 'momo',
      })
    } catch (error) {
      console.warn('[momo] Không cập nhật được trạng thái đơn:', error.message)
    }
  }

  return { newlyConfirmed: true, status: 'confirmed' }
}

/**
 * Tạo giao dịch MoMo Sandbox API v2 cho 1 đơn dịch vụ hoặc yêu cầu sửa chữa.
 * - Số tiền LUÔN lấy từ dữ liệu đã lưu trên server, không dùng amount client gửi.
 * - Backend ký HMAC-SHA256 và gọi thẳng API MoMo, trả `payUrl` cho client chuyển hướng.
 */
export async function createMoMoPayment({ actor, orderId, requestId: targetRequestId, description }) {
  const { targetType, targetId, target, amount } = await loadPayableTarget(actor, {
    orderId,
    requestId: targetRequestId,
  })

  const config = readMomoConfig()
  validateMoMoAmount(amount, true)

  // Chống tạo trùng: đã thanh toán → chặn; đang có giao dịch mở khớp số tiền → dùng lại.
  const openPayment = await findOpenPayment(targetType, targetId, 'momo')
  if (openPayment?.status === 'confirmed') {
    throw conflict('Giao dịch này đã được thanh toán.')
  }
  if (canReuseOpenMoMoPayment(openPayment, { amount, isSimulated: false })) {
    // Chế độ demo: giao dịch đang mở (tạo trước khi bật demo) cũng được xác nhận ngay.
    if (isMomoDemoMode() && openPayment.status === 'pending') {
      await applyMoMoPaymentSettlement(openPayment.id, { transId: `DEMO${openPayment.id}` }).catch(
        (error) => console.warn('[momo] Không xác nhận được giao dịch demo:', error.message),
      )
    }
    return {
      paymentId: openPayment.id,
      momoUrl: openPayment.payUrl,
      payUrl: openPayment.payUrl,
      qrCodeUrl: openPayment.qrCodeUrl || null,
      deeplink: openPayment.deeplink || null,
      simulated: false,
      demoMode: isMomoDemoMode(),
      paid: isMomoDemoMode(),
      amount: Number(openPayment.amount) || amount,
      targetType,
      orderId: targetType === 'order' ? targetId : null,
      requestId: targetType === 'request' ? targetId : null,
      reused: true,
    }
  }

  const momoReqId = `momo_${Date.now()}_${Math.floor(Math.random() * 10000)}`
  const momoOrderId = `${targetId}_${Date.now()}`
  const orderInfo =
    toAscii(description) ||
    (targetType === 'request'
      ? `Thanh toan yeu cau sua chua #${targetId}`
      : `Thanh toan don dich vu #${targetId}`)

  const now = Date.now()
  const ref = await paymentsRef().push({
    requestId: targetType === 'request' ? targetId : `order_${targetId}`,
    orderId: targetType === 'order' ? targetId : null,
    targetType,
    customerUid: actor.uid,
    repairmanUid: target.repairmanUid ?? null,
    amount,
    method: 'momo',
    note: orderInfo,
    status: 'pending',
    momoRequestId: momoReqId,
    momoOrderId,
    simulated: false,
    demo: isMomoDemoMode(),
    createdAt: now,
    updatedAt: now,
    confirmedAt: null,
  })

  const gateway = await callMoMoCreateGateway(config, {
    paymentId: ref.key,
    momoReqId,
    momoOrderId,
    amount,
    orderInfo,
  })

  // Chế độ demo: xác nhận thanh toán + cộng ví thợ ngay khi tạo giao dịch.
  // Vẫn idempotent với IPN/verify thật về sau (payment đã confirmed sẽ bỏ qua).
  if (isMomoDemoMode()) {
    await applyMoMoPaymentSettlement(ref.key, { transId: `DEMO${ref.key}` }).catch((error) =>
      console.warn('[momo] Không xác nhận được giao dịch demo:', error.message),
    )
  }

  return {
    paymentId: ref.key,
    momoUrl: gateway.payUrl,
    payUrl: gateway.payUrl,
    qrCodeUrl: gateway.qrCodeUrl,
    deeplink: gateway.deeplink,
    simulated: false,
    demoMode: isMomoDemoMode(),
    paid: isMomoDemoMode(),
    amount,
    targetType,
    orderId: targetType === 'order' ? targetId : null,
    requestId: targetType === 'request' ? targetId : null,
  }
}

/**
 * Tạo giao dịch MoMo Sandbox để thợ nạp tiền thanh toán Ví nợ.
 * - Số tiền phải > 0 và không vượt quá dư nợ hiện tại.
 * - Khi MoMo xác nhận thành công, tiền tự động trừ vào Ví nợ của thợ.
 */
export async function createMoMoWalletDebtPayment({ actor, amount: inputAmount, description }) {
  if (!actor?.uid) {
    throw forbidden('Vui lòng đăng nhập để nạp tiền vào ví nợ.')
  }

  const wallet = await getWallet(actor.uid)
  const debtBalance = Math.max(0, Math.round(Number(wallet.debtBalance) || 0))
  if (debtBalance <= 0) {
    throw conflict('Ví nợ hiện đang bằng 0 ₫, không có khoản nợ cần thanh toán.')
  }

  const amount =
    inputAmount !== undefined && inputAmount !== null && inputAmount !== ''
      ? Math.round(Number(inputAmount))
      : debtBalance

  const config = readMomoConfig()
  validateMoMoAmount(amount, true)

  if (amount > debtBalance) {
    throw badRequest(
      `Số tiền nạp không được vượt quá dư nợ hiện tại (${debtBalance.toLocaleString('vi-VN')} ₫).`,
    )
  }

  const openPayment = await findOpenPayment('wallet_debt', actor.uid, 'momo')
  if (canReuseOpenMoMoPayment(openPayment, { amount, isSimulated: false })) {
    if (isMomoDemoMode() && openPayment.status === 'pending') {
      await applyMoMoPaymentSettlement(openPayment.id, { transId: `DEMO${openPayment.id}` }).catch(
        (error) => console.warn('[momo] Không xác nhận được giao dịch demo:', error.message),
      )
    }
    return {
      paymentId: openPayment.id,
      momoUrl: openPayment.payUrl,
      payUrl: openPayment.payUrl,
      qrCodeUrl: openPayment.qrCodeUrl || null,
      deeplink: openPayment.deeplink || null,
      simulated: false,
      demoMode: isMomoDemoMode(),
      paid: isMomoDemoMode(),
      amount: Number(openPayment.amount) || amount,
      targetType: 'wallet_debt',
      reused: true,
    }
  }

  const momoReqId = `momo_debt_${Date.now()}_${Math.floor(Math.random() * 10000)}`
  const momoOrderId = `debt_${Date.now()}_${Math.floor(Math.random() * 10000)}`
  const orderInfo =
    toAscii(description) || `Nap tien vi no tho ${actor.uid.slice(0, 12)}`

  const now = Date.now()
  const ref = await paymentsRef().push({
    requestId: `wallet_debt_${actor.uid}`,
    orderId: null,
    walletUid: actor.uid,
    targetType: 'wallet_debt',
    customerUid: null,
    repairmanUid: actor.uid,
    amount,
    method: 'momo',
    note: orderInfo,
    status: 'pending',
    momoRequestId: momoReqId,
    momoOrderId,
    simulated: false,
    demo: isMomoDemoMode(),
    createdAt: now,
    updatedAt: now,
    confirmedAt: null,
  })

  const gateway = await callMoMoCreateGateway(config, {
    paymentId: ref.key,
    momoReqId,
    momoOrderId,
    amount,
    orderInfo,
  })

  if (isMomoDemoMode()) {
    await applyMoMoPaymentSettlement(ref.key, { transId: `DEMO${ref.key}` }).catch((error) =>
      console.warn('[momo] Không xác nhận được giao dịch demo:', error.message),
    )
  }

  return {
    paymentId: ref.key,
    momoUrl: gateway.payUrl,
    payUrl: gateway.payUrl,
    qrCodeUrl: gateway.qrCodeUrl,
    deeplink: gateway.deeplink,
    simulated: false,
    demoMode: isMomoDemoMode(),
    paid: isMomoDemoMode(),
    amount,
    targetType: 'wallet_debt',
  }
}

/**
 * Tạo Stripe checkout session cho 1 đơn dịch vụ hoặc yêu cầu sửa chữa.
 * - Số tiền lấy từ dữ liệu đã lưu (server-side), bỏ qua amount client gửi.
 * - Nếu chưa cấu hình STRIPE_SECRET_KEY: trả URL mô phỏng.
 */
export async function createStripeCheckoutSession({ actor, orderId, requestId: targetRequestId }) {
  const { targetType, targetId, target, amount } = await loadPayableTarget(actor, {
    orderId,
    requestId: targetRequestId,
  })
  const secretKey = process.env.STRIPE_SECRET_KEY
  const frontendUrl =
    process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:5173'

  if (!secretKey && isProduction()) {
    throw httpError(503, 'Cổng thanh toán Stripe chưa được cấu hình trên server.')
  }

  const openPayment = await findOpenPayment(targetType, targetId, 'stripe')
  if (openPayment?.status === 'confirmed') {
    throw conflict('Giao dịch này đã được thanh toán.')
  }
  if (openPayment?.status === 'pending' && openPayment.sessionUrl) {
    return {
      paymentId: openPayment.id,
      sessionUrl: openPayment.sessionUrl,
      sessionId: openPayment.sessionId || null,
      simulated: Boolean(openPayment.simulated),
      amount: Number(openPayment.amount) || amount,
      orderId: targetType === 'order' ? targetId : null,
      requestId: targetType === 'request' ? targetId : null,
      reused: true,
    }
  }

  const now = Date.now()
  const ref = await paymentsRef().push({
    requestId: targetType === 'request' ? targetId : `order_${targetId}`,
    orderId: targetType === 'order' ? targetId : null,
    targetType,
    customerUid: actor.uid,
    repairmanUid: target.repairmanUid ?? null,
    amount,
    method: 'stripe',
    note:
      targetType === 'request'
        ? `Thanh toan yeu cau sua chua #${targetId}`
        : `Thanh toan don dich vu #${targetId}`,
    status: 'pending',
    simulated: !secretKey,
    createdAt: now,
    updatedAt: now,
    confirmedAt: null,
  })

  const queryParam =
    targetType === 'request'
      ? `requestId=${encodeURIComponent(targetId)}`
      : `orderId=${encodeURIComponent(targetId)}`

  // Chưa cấu hình Stripe → dùng luồng mô phỏng
  if (!secretKey) {
    const sessionId = `sim_${ref.key}`
    const sessionUrl = `${frontendUrl}/payment-success?${queryParam}&session_id=${sessionId}&simulated=1`
    await ref.update({
      sessionId,
      sessionUrl,
      simulated: true,
      status: 'confirmed',
      confirmedAt: Date.now(),
    })
    await markTargetPaid({ targetType, targetId, paymentId: ref.key, method: 'stripe' })
    return {
      paymentId: ref.key,
      sessionUrl,
      sessionId,
      simulated: true,
      amount,
      orderId: targetType === 'order' ? targetId : null,
      requestId: targetType === 'request' ? targetId : null,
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
          product_data: {
            name: targetType === 'request' ? `Yêu cầu sửa chữa #${targetId}` : `Đơn hàng #${targetId}`,
          },
        },
        quantity: 1,
      },
    ],
    mode: 'payment',
    success_url: `${frontendUrl}/payment-success?session_id={CHECKOUT_SESSION_ID}&${queryParam}`,
    cancel_url: `${frontendUrl}/payment-cancelled`,
    metadata: {
      targetType,
      orderId: targetType === 'order' ? targetId : '',
      requestId: targetType === 'request' ? targetId : '',
      customerUid: actor.uid,
    },
  })

  await ref.update({ sessionId: session.id, sessionUrl: session.url })

  return {
    paymentId: ref.key,
    sessionUrl: session.url,
    sessionId: session.id,
    amount,
    orderId: targetType === 'order' ? targetId : null,
    requestId: targetType === 'request' ? targetId : null,
  }
}

async function findMoMoPaymentByGatewayIds({ momoOrderId, momoRequestId }) {
  const payments = await readAllPayments()
  return (
    payments.find(
      (item) =>
        item.method === 'momo' &&
        ((momoOrderId && item.momoOrderId === momoOrderId) ||
          (momoRequestId && item.momoRequestId === momoRequestId)),
    ) ?? null
  )
}

function formatMoMoResultPayload(payment, extra = {}) {
  return {
    paymentId: payment.id,
    targetType: payment.targetType || (payment.orderId ? 'order' : 'request'),
    orderId: payment.orderId ?? null,
    requestId:
      payment.targetType === 'request' ? payment.requestId ?? null : null,
    walletUid: payment.walletUid ?? null,
    amount: Number(payment.amount) || 0,
    simulated: Boolean(payment.simulated),
    ...extra,
  }
}

/**
 * Xử lý kết quả giao dịch MoMo (dùng chung cho IPN callback, redirect verify và query status).
 */
async function processMoMoGatewayResult(payment, body = {}) {
  const resultCode = Number(body.resultCode)
  const succeeded = resultCode === 0

  if (succeeded && payment.status === 'confirmed') {
    const wallet =
      payment.targetType === 'wallet_debt' && payment.walletUid
        ? await getWallet(payment.walletUid).catch(() => null)
        : null
    return {
      httpStatus: 200,
      payload: formatMoMoResultPayload(payment, {
        status: 'success',
        resultCode: 0,
        message: 'Giao dịch đã được xác nhận trước đó.',
        ...(wallet ? { wallet } : {}),
      }),
    }
  }

  if (!succeeded && ['confirmed', 'completed', 'refund_required'].includes(payment.status)) {
    return {
      httpStatus: 200,
      payload: formatMoMoResultPayload(payment, {
        status: payment.status === 'refund_required' ? 'refund_required' : 'success',
        resultCode,
        message: 'Giao dịch đã được xử lý trước đó.',
      }),
    }
  }

  if (!succeeded) {
    if (payment.status === 'pending') {
      await paymentRef(payment.id).update({
        status: 'failed',
        failedAt: Date.now(),
        gatewayResultCode: body.resultCode ?? null,
        gatewayMessage: norm(body.message),
        gatewayResponse: body,
        updatedAt: Date.now(),
      })
    }
    return {
      httpStatus: 200,
      payload: formatMoMoResultPayload(payment, {
        status: 'failed',
        resultCode: Number.isFinite(resultCode) ? resultCode : -1,
        message: norm(body.message) || 'Thanh toán MoMo thất bại hoặc đã bị hủy.',
      }),
    }
  }

  const paidAmount = Number(body.amount ?? payment.amount)
  if (
    !Number.isFinite(paidAmount) ||
    Math.round(paidAmount) !== Math.round(Number(payment.amount) || 0)
  ) {
    await paymentRef(payment.id).update({
      status: 'failed',
      failedAt: Date.now(),
      failureReason: 'amount_mismatch',
      gatewayResponse: body,
      updatedAt: Date.now(),
    })
    return {
      httpStatus: 400,
      payload: formatMoMoResultPayload(payment, {
        status: 'failed',
        resultCode: -1,
        message: 'Số tiền thanh toán không khớp với giao dịch.',
      }),
    }
  }

  if (payment.orderId) {
    const snapshot = await db.ref(`orders/${payment.orderId}`).once('value')
    const order = snapshot.val()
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
      return {
        httpStatus: 200,
        payload: formatMoMoResultPayload(payment, {
          status: 'refund_required',
          resultCode: 0,
          message: 'Đơn đã hủy — cần hoàn tiền cho khách.',
        }),
      }
    }
  }

  const settled = await applyMoMoPaymentSettlement(payment.id, {
    transId: body.transId,
    gatewayBody: body,
  })

  return {
    httpStatus: 200,
    payload: formatMoMoResultPayload(payment, {
      status: 'success',
      resultCode: 0,
      message:
        payment.targetType === 'wallet_debt'
          ? 'Nạp tiền vào Ví nợ qua MoMo thành công.'
          : 'Thanh toán MoMo thành công.',
      ...(settled.wallet ? { wallet: settled.wallet } : {}),
      ...(settled.debtPaid !== undefined ? { debtPaid: settled.debtPaid } : {}),
      ...(settled.incomeAdded !== undefined ? { incomeAdded: settled.incomeAdded } : {}),
    }),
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

  const expectedSignature = signHmac(buildMomoResultRawSignature(config, body), config.secretKey)
  if (!safeEqual(norm(body.signature), expectedSignature)) {
    return res.status(400).json({ status: 'error', message: 'Chữ ký MoMo không hợp lệ.' })
  }

  const payment = await findMoMoPaymentByGatewayIds({
    momoOrderId: norm(body.orderId),
    momoRequestId: norm(body.requestId),
  })

  if (!payment) {
    return res
      .status(404)
      .json({ status: 'error', message: 'Không tìm thấy giao dịch MoMo tương ứng.' })
  }

  const { httpStatus, payload } = await processMoMoGatewayResult(payment, body)
  return res.status(httpStatus).json(payload)
}

/**
 * Xác thực kết quả khi trình duyệt quay về `redirectUrl` từ MoMo Sandbox.
 * - Hỗ trợ môi trường localhost (khi MoMo không gọi được IPN về máy local).
 * - Bắt buộc khớp chữ ký HMAC-SHA256 (hoặc truy vấn trực tiếp cổng MoMo `/query` nếu thiếu chữ ký).
 */
export async function verifyMoMoReturn(body = {}) {
  const config = readMomoConfig()

  const momoOrderId = norm(body.orderId)
  const momoRequestId = norm(body.requestId)
  const paymentId = norm(body.paymentId)

  let payment = await findMoMoPaymentByGatewayIds({ momoOrderId, momoRequestId })
  if (!payment && paymentId) {
    payment = await getPayment(paymentId, null).catch(() => null)
  }
  if (!payment) {
    throw notFound('Không tìm thấy giao dịch MoMo tương ứng.')
  }

  let gatewayPayload = body
  const providedSig = norm(body.signature)
  if (providedSig) {
    const expectedSignature = signHmac(buildMomoResultRawSignature(config, body), config.secretKey)
    if (!safeEqual(providedSig, expectedSignature)) {
      throw badRequest('Chữ ký xác thực từ MoMo không hợp lệ.')
    }
  } else {
    gatewayPayload = await queryMoMoGatewayStatus(config, {
      momoOrderId: payment.momoOrderId,
      momoRequestId: payment.momoRequestId,
    })
    const queryCode = Number(gatewayPayload.resultCode)
    if (MOMO_PENDING_QUERY_CODES.has(queryCode)) {
      return formatMoMoResultPayload(payment, {
        status: 'pending',
        resultCode: queryCode,
        message: norm(gatewayPayload.message) || 'Giao dịch đang chờ thanh toán trên MoMo.',
      })
    }
  }

  const { httpStatus, payload } = await processMoMoGatewayResult(payment, gatewayPayload)
  if (httpStatus >= 400) {
    throw httpError(httpStatus, payload.message || 'Xác thực MoMo thất bại.')
  }
  return payload
}

/**
 * Kiểm tra trạng thái giao dịch MoMo (dùng để polling sau khi mở QR hoặc tab thanh toán).
 * Nếu giao dịch vẫn đang `pending` ở local, chủ động gọi MoMo `/query`.
 */
export async function checkMoMoPaymentStatus(paymentId, viewer) {
  const payment = await getPayment(paymentId, viewer)

  if (payment.method !== 'momo' || payment.status !== 'pending') {
    const wallet =
      payment.targetType === 'wallet_debt' && payment.walletUid
        ? await getWallet(payment.walletUid).catch(() => null)
        : null
    return { payment, ...(wallet ? { wallet } : {}) }
  }

  const config = readMomoConfig()

  try {
    const gateway = await queryMoMoGatewayStatus(config, {
      momoOrderId: payment.momoOrderId,
      momoRequestId: payment.momoRequestId,
    })
    const code = Number(gateway.resultCode)
    if (!MOMO_PENDING_QUERY_CODES.has(code) && !MOMO_TRANSIENT_QUERY_CODES.has(code)) {
      await processMoMoGatewayResult(payment, {
        ...gateway,
        amount: gateway.amount ?? payment.amount,
      })
    }
  } catch (error) {
    console.warn('[momo] Không query được trạng thái giao dịch:', error.message)
  }

  const updated = await getPayment(paymentId, viewer)
  const wallet =
    updated.targetType === 'wallet_debt' && updated.walletUid
      ? await getWallet(updated.walletUid).catch(() => null)
      : null
  return { payment: updated, ...(wallet ? { wallet } : {}) }
}


