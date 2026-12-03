import { db, firestore } from '../config/firebase.js'
import {
  matchesSearch,
  paginate,
  parseRange,
  readListQuery,
  sortList,
  withinRange,
} from '../utils/list-query.js'
import { normalizeQuoteItems, normalizeQuoteType } from '../utils/quote.js'
import { deriveCategoryFromDevice } from './label.service.js'
import { enqueueLabelJob } from './label-queue.service.js'
import { findRepairService } from './repair-service.service.js'
import { getWalletDebtState, settleJobPayment } from './wallet.service.js'

// Các trạng thái hợp lệ của 1 yêu cầu sửa chữa
export const REQUEST_STATUSES = ['pending', 'assigned', 'in_progress', 'quoted', 'done']

// Bước chuyển trạng thái qua action 'status'
const TRANSITIONS = {
  assigned: ['in_progress'],
  in_progress: ['done'],
  quoted: ['done'],
}

const requestsCol = () => firestore.collection('requests')
const requestDoc = (id) => firestore.collection('requests').doc(id)
const requestsRef = () => db.ref('requests')
const requestRtdbRef = (id) => db.ref(`requests/${id}`)
const paymentsRef = () => db.ref('payments')

const badRequest = (message) => Object.assign(new Error(message), { status: 400 })
const unauthorized = (message) => Object.assign(new Error(message), { status: 401 })
const forbidden = (message) => Object.assign(new Error(message), { status: 403 })
const notFound = (message) => Object.assign(new Error(message), { status: 404 })
const conflict = (message) => Object.assign(new Error(message), { status: 409 })

const norm = (value) => String(value ?? '').trim()

const VALID_CATEGORIES = new Set(['electric', 'water'])

async function resolveInitialLabel(serviceId, device) {
  if (serviceId) {
    try {
      const doc = await firestore.collection('services').doc(serviceId).get()
      const category = doc.exists ? doc.data()?.category : null
      if (VALID_CATEGORIES.has(category)) {
        return { category, source: 'real' }
      }
    } catch {}
  }

  const derived = deriveCategoryFromDevice(device)
  if (derived) return { category: derived, source: 'derived' }

  return null
}

/** Đọc dữ liệu request từ Firestore (fallback sang RTDB nếu cần). */
async function loadRequestRecord(id) {
  const doc = await requestDoc(id).get()
  if (doc.exists) return { id, ...doc.data() }

  const snap = await requestRtdbRef(id).once('value')
  if (snap.exists()) return { id, ...snap.val() }
  return null
}

/** Đồng bộ cập nhật vào cả Firestore (requests, bookings) và RTDB (requests). */
async function syncRequestPatch(id, patch) {
  try {
    await requestDoc(id).update(patch)
  } catch (err) {
    console.warn('[requests] Firestore update error:', err.message)
  }

  try {
    await firestore.collection('bookings').doc(id).update(patch)
  } catch {}

  try {
    await requestRtdbRef(id).update(patch)
  } catch {}
}

/**
 * Danh sách yêu cầu theo vai trò:
 * - customer → chỉ thấy đơn của mình.
 * - repairman / admin → thấy tất cả (để nhận việc mới, theo dõi công việc).
 */
export async function listRequests(viewer, query = {}) {
  const options = readListQuery(query)
  const range = parseRange(query)
  const snapshot = await requestsRef().once('value')

  let items = snapshot.exists()
    ? Object.entries(snapshot.val()).map(([id, data]) => ({ id, ...data }))
    : []

  if (viewer.role === 'customer') {
    items = items.filter((item) => item.customerUid === viewer.uid)
  }

  if (query.status) {
    items = items.filter((item) => item.status === query.status)
  }
  if (query.repairmanUid) {
    items = items.filter((item) => item.repairmanUid === query.repairmanUid)
  }
  if (query.category) {
    if (query.category === 'unknown') {
      items = items.filter((item) => !item.category || item.category === 'unknown')
    } else {
      items = items.filter((item) => item.category === query.category)
    }
  }
  if (query.labelStatus) {
    items = items.filter((item) => item.labelStatus === query.labelStatus)
  }

  items = items.filter((item) => withinRange(item.createdAt, range))
  items = items.filter((item) =>
    matchesSearch(
      item,
      ['device', 'issue', 'address', 'customerName', 'customerPhone', 'repairmanName'],
      options.search,
    ),
  )
  items = sortList(items, options.sort, options.order, 'createdAt', 'desc')

  return paginate(items, options)
}

/** Tạo yêu cầu sửa chữa mới — bắt buộc người dùng đã đăng nhập */
export async function createRequest(customer, input = {}) {
  if (!customer?.uid) {
    throw unauthorized('Vui lòng đăng nhập để gửi yêu cầu đặt lịch sửa chữa.')
  }

  const serviceId = norm(input.serviceId)
  const service = serviceId ? await findRepairService(serviceId) : null
  if (serviceId && !service) {
    throw badRequest('Dịch vụ sửa chữa không tồn tại hoặc đã ngừng cung cấp.')
  }
  const serviceName = norm(input.serviceName) || norm(service?.title) || ''
  const device = norm(input.device) || serviceName || 'Sửa chữa điện nước'
  const issue = norm(input.issue)
  const address = norm(input.address)
  const phone = norm(input.phone || customer.phone || '')
  const appointmentDate = norm(input.appointmentDate)
  const appointmentTime = norm(input.appointmentTime)
  // Giá dự kiến lấy từ dịch vụ trên server; không tin estimatedPrice do client gửi.
  const estimatedPrice = service
    ? Math.max(0, Number(service.startingPrice) || 0)
    : null
  const notes = norm(input.notes)

  if (!device) throw badRequest('Vui lòng nhập loại thiết bị hoặc dịch vụ.')
  if (!issue) throw badRequest('Vui lòng mô tả sự cố hoặc yêu cầu sửa chữa.')
  if (!address) throw badRequest('Vui lòng nhập địa chỉ cần sửa chữa.')
  if (!phone) throw badRequest('Vui lòng nhập số điện thoại liên hệ.')

  const initialLabel = await resolveInitialLabel(serviceId, device)
  const now = Date.now()

  const entry = {
    serviceId: serviceId || null,
    serviceName: serviceName || device,
    device,
    issue,
    address,
    phone,
    appointmentDate: appointmentDate || 'Sớm nhất có thể',
    appointmentTime: appointmentTime || '15 - 30 phút tới',
    estimatedPrice,
    notes,
    customerUid: customer.uid,
    customerName: norm(input.customerName || customer.displayName || customer.email || 'Khách hàng'),
    customerPhone: phone,
    customerEmail: customer.email || '',
    status: 'pending',
    repairmanUid: null,
    repairmanName: '',
    category: initialLabel?.category ?? null,
    labelStatus: initialLabel ? 'done' : 'calculating',
    labelSource: initialLabel?.source ?? null,
    labelConfidence: initialLabel ? 1 : null,
    labelMargin: initialLabel ? 1 : null,
    labeledAt: initialLabel ? now : null,
    createdAt: now,
    updatedAt: now,
  }

  const docRef = await requestsCol().add(entry)
  const id = docRef.id
  const fullEntry = { id, ...entry }

  await docRef.set(fullEntry)

  try {
    await firestore.collection('bookings').doc(id).set(fullEntry)
  } catch (err) {
    console.warn('[bookings] Firestore write error:', err.message)
  }

  try {
    await requestRtdbRef(id).set(fullEntry)
  } catch (err) {
    console.warn('[requests] RTDB sync error:', err.message)
  }

  if (!initialLabel) {
    enqueueLabelJob(id)
  }

  console.log(`[bookings] ✅ Đã lưu đơn đặt lịch #${id} vào Cloud Firestore (collection "requests" & "bookings")`)
  return fullEntry
}

/**
 * Thao tác trên 1 yêu cầu:
 * - { action: 'accept' }          → thợ nhận việc (pending → assigned).
 * - { action: 'status', status }  → thợ phụ trách chuyển bước (assigned → in_progress, hoặc quoted → done khi đã thanh toán).
 */
export async function updateRequest({ id, actor, action, status }) {
  if (!id) throw badRequest('Thiếu mã yêu cầu.')

  const request = await loadRequestRecord(id)
  if (!request) {
    throw notFound('Không tìm thấy yêu cầu sửa chữa.')
  }

  const now = Date.now()
  const patch = { updatedAt: now }

  if (action === 'accept') {
    if (actor.role !== 'repairman' && actor.role !== 'admin') {
      throw forbidden('Chỉ thợ sửa chữa mới nhận được yêu cầu.')
    }
    if (request.status !== 'pending') {
      throw conflict('Yêu cầu này đã được nhận rồi.')
    }

    if (actor.role === 'repairman') {
      const debt = await getWalletDebtState(actor.uid)
      if (debt.locked) {
        throw conflict(
          `Ví nợ của bạn đang là ${debt.debtBalance.toLocaleString('vi-VN')} ₫, ` +
            `đã chạm hạn mức ${debt.debtLimit.toLocaleString('vi-VN')} ₫. ` +
            'Vui lòng thanh toán ví nợ để nhận việc mới.',
        )
      }
    }

    patch.status = 'assigned'
    patch.repairmanUid = actor.uid
    patch.repairmanName = actor.displayName || actor.email || 'Thợ kỹ thuật'
    patch.acceptedAt = now
  } else if (action === 'status') {
    if (request.repairmanUid !== actor.uid && actor.role !== 'admin') {
      throw forbidden('Chỉ thợ đang phụ trách mới đổi được trạng thái.')
    }
    const allowed = TRANSITIONS[request.status] || []
    if (!allowed.includes(status)) {
      throw conflict(
        `Không thể chuyển trạng thái "${request.status}" sang "${status}".`,
      )
    }

    if (status === 'in_progress') {
      patch.arrivedAt = request.arrivedAt ?? now
    }

    if (status === 'done') {
      // Nếu đã có báo giá điện tử thì bắt buộc hoàn tất thanh toán trước khi đánh dấu hoàn thành.
      if (request.quote && request.paymentStatus !== 'paid') {
        throw conflict(
          request.quote.type === 'cod'
            ? 'Vui lòng hoàn tất thanh toán tiền mặt (COD) trước khi đánh dấu hoàn thành.'
            : 'Khách hàng chưa hoàn tất thanh toán online. Vui lòng chờ khách thanh toán.',
        )
      }
      if (!request.quote) {
        throw conflict('Vui lòng tạo báo giá điện tử và hoàn tất thanh toán trước khi hoàn thành.')
      }

      patch.completedAt = now

      // Quyết toán ví nợ cho đơn COD khi thợ bấm Hoàn thành (idempotent nhờ walletSettledAt).
      if (!request.walletSettledAt && request.repairmanUid) {
        const payMethod = request.quote?.type || request.paymentMethod || 'cod'
        const amount = Number(request.finalAmount ?? request.quotedAmount ?? request.quote?.total) || 0
        const settlement = await settleJobPayment({
          jobId: id,
          jobType: 'request',
          repairmanUid: request.repairmanUid,
          amount,
          paymentMethod: payMethod,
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
      }
    }

    patch.status = status
  } else {
    throw badRequest('Thiếu thao tác hợp lệ (accept hoặc status).')
  }

  await syncRequestPatch(id, patch)
  return { ...request, ...patch }
}

/**
 * Thợ tạo hoặc cập nhật báo giá điện tử sau khi kiểm tra thực tế tại nhà khách.
 * - Chọn loại thanh toán: `online` hoặc `cod`.
 */
export async function createRequestQuote(id, actor, input = {}) {
  if (!id) throw badRequest('Thiếu mã yêu cầu.')

  const request = await loadRequestRecord(id)
  if (!request) {
    throw notFound('Không tìm thấy yêu cầu sửa chữa.')
  }

  const isAdmin = actor?.role === 'admin'
  const isAssigned = actor?.role === 'repairman' && request.repairmanUid === actor.uid
  if (!isAdmin && !isAssigned) {
    throw forbidden('Chỉ thợ phụ trách mới được tạo báo giá điện tử.')
  }

  if (!['assigned', 'in_progress', 'quoted'].includes(request.status)) {
    throw conflict('Chỉ có thể tạo báo giá sau khi đã nhận việc và kiểm tra thực tế.')
  }
  if (request.paymentStatus === 'paid') {
    throw conflict('Yêu cầu này đã được thanh toán, không thể chỉnh sửa báo giá.')
  }

  const type = normalizeQuoteType(input.type ?? input.paymentType ?? input.paymentMethod)
  const items = normalizeQuoteItems(input.items)
  const total = items.reduce((sum, item) => sum + item.amount, 0)
  if (total <= 0) {
    throw badRequest('Tổng báo giá phải lớn hơn 0 ₫.')
  }

  const now = Date.now()
  const quote = {
    type,
    items,
    subtotal: total,
    total,
    note: norm(input.note).slice(0, 500),
    createdBy: actor?.uid ?? null,
    createdAt: request.quote?.createdAt ?? now,
    updatedAt: now,
  }

  const patch = {
    status: 'quoted',
    quote,
    quotedAmount: total,
    finalAmount: total,
    paymentMethod: type,
    paymentStatus: 'pending',
    arrivedAt: request.arrivedAt ?? now,
    updatedAt: now,
  }

  await syncRequestPatch(id, patch)
  return { ...request, ...patch }
}

/**
 * Xác nhận hoàn tất thanh toán tiền mặt (COD) cho báo giá điện tử của yêu cầu sửa chữa.
 * Sau bước này, nút Hoàn thành bên thợ sẽ được mở khóa (active).
 */
export async function confirmRequestCodPayment(id, actor) {
  if (!id) throw badRequest('Thiếu mã yêu cầu.')

  const request = await loadRequestRecord(id)
  if (!request) {
    throw notFound('Không tìm thấy yêu cầu sửa chữa.')
  }

  const isOwner = actor?.uid && request.customerUid === actor.uid
  const isAssigned = actor?.uid && request.repairmanUid === actor.uid
  const isAdmin = actor?.role === 'admin'
  if (!isOwner && !isAssigned && !isAdmin) {
    throw forbidden('Bạn không có quyền xác nhận thanh toán cho yêu cầu này.')
  }

  if (request.status !== 'quoted' || !request.quote) {
    throw conflict('Yêu cầu chưa có báo giá điện tử để thanh toán.')
  }
  if (request.quote.type !== 'cod') {
    throw conflict('Báo giá này chọn thanh toán online, không thể xác nhận COD.')
  }

  if (request.paymentStatus === 'paid') {
    return { request, alreadyPaid: true }
  }

  const amount = Math.round(Number(request.finalAmount ?? request.quote.total) || 0)
  if (amount <= 0) {
    throw badRequest('Số tiền báo giá không hợp lệ.')
  }

  const now = Date.now()
  const payRef = await paymentsRef().push({
    requestId: id,
    targetType: 'request',
    customerUid: request.customerUid,
    repairmanUid: request.repairmanUid ?? null,
    amount,
    method: 'cod',
    note: `Thanh toán tiền mặt (COD) cho yêu cầu #${id}`,
    status: 'confirmed',
    confirmedAt: now,
    confirmedBy: actor?.uid ?? null,
    createdAt: now,
    updatedAt: now,
  })

  const patch = {
    paymentMethod: 'cod',
    paymentStatus: 'paid',
    paymentId: payRef.key,
    paidAt: now,
    codConfirmedBy: actor?.uid ?? null,
    updatedAt: now,
  }

  await syncRequestPatch(id, patch)
  return { request: { ...request, ...patch }, paymentId: payRef.key }
}

/**
 * Ghi nhận thanh toán Online thành công cho yêu cầu sửa chữa.
 * Cộng ngay tiền thực nhận (sau phí web) vào Ví thu nhập của thợ (idempotent).
 */
export async function markRequestPaid({ requestId, paymentId, method }) {
  if (!requestId) return null

  const request = await loadRequestRecord(requestId)
  if (!request) return null

  if (request.paymentStatus === 'paid' && request.walletSettledAt) {
    return request
  }

  const now = Date.now()
  const patch = {
    paymentMethod: 'online',
    onlineGateway: method,
    paymentStatus: 'paid',
    paymentId,
    paidAt: request.paidAt ?? now,
    updatedAt: now,
  }

  if (!request.walletSettledAt && request.repairmanUid) {
    const amount = Number(request.finalAmount ?? request.quotedAmount ?? request.quote?.total) || 0
    const settlement = await settleJobPayment({
      jobId: requestId,
      jobType: 'request',
      repairmanUid: request.repairmanUid,
      amount,
      paymentMethod: method || 'online',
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
  }

  await syncRequestPatch(requestId, patch)
  return { ...request, ...patch }
}

/**
 * Lấy chi tiết 1 yêu cầu sửa chữa:
 * - admin → xem tất cả.
 * - khách sở hữu (customerUid) → xem đơn của mình.
 * - thợ được gán (repairmanUid) → xem đơn mình phụ trách.
 * - thợ xem yêu cầu đang chờ nhận (pending, chưa có repairmanUid) → xem để quyết định nhận việc.
 */
export async function getRequest(id, actor) {
  if (!id) throw badRequest('Thiếu mã yêu cầu.')

  const request = await loadRequestRecord(id)
  if (!request) {
    throw notFound('Không tìm thấy yêu cầu sửa chữa.')
  }

  const uid = actor?.uid
  const isAdmin = actor?.role === 'admin'
  const isOwner = uid && request.customerUid === uid
  const isAssigned = uid && request.repairmanUid === uid
  const isClaimableByRepairman =
    actor?.role === 'repairman' && !request.repairmanUid && request.status === 'pending'

  if (!isAdmin && !isOwner && !isAssigned && !isClaimableByRepairman) {
    throw forbidden('Bạn không có quyền xem yêu cầu này.')
  }

  return request
}
