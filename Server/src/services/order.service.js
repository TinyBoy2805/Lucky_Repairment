import { db } from '../config/firebase.js'
import { badRequest, conflict, forbidden, notFound } from '../utils/http-error.js'
import { findRepairService } from './repair-service.service.js'
import {
  awardPoints,
  MAX_REDEEM_PERCENT,
  recordRedeemLog,
  refundPoints,
  reservePoints,
  restorePoints,
  VND_PER_POINT,
} from './loyalty.service.js'

// Phí kiểm tra giữ lại khi hủy đơn sau khi thợ đã đến (VNĐ)
export const INSPECTION_FEE = 60000
// Các trạng thái trước khi thợ đến nhận việc → được hoàn 100%
const BEFORE_TECHNICIAN_ARRIVES = ['pending', 'payment_verified', 'confirmed']

export const ORDER_STATUSES = ['pending', 'payment_verified', 'confirmed', 'delivering', 'completed', 'cancelled']

const ordersRef = () => db.ref('orders')
const orderRef = (id) => ordersRef().child(id)

const norm = (value) => String(value ?? '').trim()

// Số lượng tối đa cho 1 dòng đơn (dịch vụ sửa chữa thường đặt 1 lần)
const MAX_ITEM_QUANTITY = 20
// Số dòng tối đa trong 1 đơn — chặn payload lớn gây quét Firestore nhiều lần
const MAX_ITEM_LINES = 20

/** Chuẩn hóa số lượng: số nguyên trong khoảng 1..MAX_ITEM_QUANTITY. */
const normalizeQuantity = (value) => {
  const quantity = Math.trunc(Number(value))
  if (!Number.isFinite(quantity) || quantity < 1) return 1
  return Math.min(quantity, MAX_ITEM_QUANTITY)
}

// Mã khuyến mãi hợp lệ (đồng bộ với Client/src/lib/promo.js)
export const PROMO_CODES = {
  PROMO10: { percent: 10 },
  SAVE10: { percent: 10 },
  WELCOME5: { amount: 50000 },
}

/** Tính số tiền giảm từ mã khuyến mãi (null nếu mã không hợp lệ). */
const computePromoDiscount = (code, totalAmount) => {
  const promo = PROMO_CODES[norm(code).toUpperCase()]
  if (!promo) return null
  const raw = promo.percent
    ? Math.round((totalAmount * promo.percent) / 100)
    : promo.amount || 0
  return Math.min(totalAmount, Math.max(0, raw))
}

/** Tạo đơn hàng mới */
export async function createOrder(customer, input = {}) {
  const receiverName = norm(input.receiverName || customer?.displayName || '')
  const phone = norm(input.phone || customer?.phone || '')
  const address = norm(input.address)
  const note = norm(input.note)
  const paymentMethod = norm(input.paymentMethod) || 'cod'

  const validMethods = ['cod', 'momo', 'zalopay', 'stripe']
  if (!validMethods.includes(paymentMethod)) {
    throw badRequest(`Phương thức thanh toán không hợp lệ. Chỉ chấp nhận: ${validMethods.join(', ')}.`)
  }

  // Khách vãng lai không thể thanh toán điện tử (không có tài khoản để đối soát/hoàn tiền).
  if (paymentMethod !== 'cod' && (!customer?.uid || customer.uid === 'guest')) {
    throw badRequest('Vui lòng đăng nhập để thanh toán trực tuyến, hoặc chọn COD.')
  }

  if (!receiverName) throw badRequest('Vui lòng nhập họ tên người nhận.')
  if (!phone) throw badRequest('Vui lòng nhập số điện thoại người nhận.')
  if (!address) throw badRequest('Vui lòng nhập địa chỉ nhận hàng/lắp đặt.')

  const rawItems = Array.isArray(input.items) ? input.items : []
  if (rawItems.length === 0) throw badRequest('Đơn hàng không có dịch vụ nào.')
  if (rawItems.length > MAX_ITEM_LINES) {
    throw badRequest(`Đơn hàng tối đa ${MAX_ITEM_LINES} dòng dịch vụ.`)
  }

  // Gộp các dòng trùng dịch vụ để không thể "nhân bản" dòng đơn.
  const quantities = new Map()
  for (const rawItem of rawItems) {
    const serviceId = norm(rawItem?.productId)
    if (!serviceId) throw badRequest('Mỗi dòng đơn phải có mã dịch vụ sửa chữa.')
    const quantity = normalizeQuantity(rawItem?.quantity)
    quantities.set(
      serviceId,
      Math.min(MAX_ITEM_QUANTITY, (quantities.get(serviceId) || 0) + quantity),
    )
  }

  // 1. Giá và tên dịch vụ LUÔN lấy từ Firestore — không tin price/name do client gửi.
  const serviceEntries = await Promise.all(
    [...quantities.keys()].map(async (serviceId) => {
      const service = await findRepairService(serviceId)
      if (!service) {
        throw notFound(`Dịch vụ "${serviceId}" không tồn tại hoặc đã ngừng cung cấp.`)
      }
      return [serviceId, service]
    }),
  )

  const items = []
  let totalAmount = 0

  for (const [serviceId, service] of serviceEntries) {
    const quantity = quantities.get(serviceId) || 1
    const price = Math.max(0, Number(service.startingPrice) || 0)
    const subtotal = price * quantity
    totalAmount += subtotal

    items.push({
      productId: serviceId,
      productName: norm(service.title || service.name) || 'Dịch vụ sửa chữa',
      productImage: norm(service.image),
      category: norm(service.category) || 'other',
      price,
      quantity,
      subtotal,
    })
  }

  // 2. Mã khuyến mãi: chỉ chấp nhận mã có trong danh sách và server tự tính tiền giảm.
  //    discountAmount/discount do client gửi bị bỏ qua hoàn toàn.
  const promo = norm(input.promo || input.promoCode).toUpperCase()
  let discountAmount = 0

  if (promo) {
    const promoDiscount = computePromoDiscount(promo, totalAmount)
    if (promoDiscount === null) {
      throw badRequest('Mã khuyến mãi không hợp lệ.')
    }
    discountAmount = Math.min(totalAmount, promoDiscount)
  }

  // 3. Quy đổi điểm thưởng: tính trên số tiền còn lại SAU giảm giá,
  //    và trừ điểm TRƯỚC khi tạo đơn để không thể tạo đơn "giảm giá khống".
  const payableBeforePoints = Math.max(0, totalAmount - discountAmount)
  let pointsToUse = 0
  let pointsDiscount = 0
  const requestedPoints = Math.trunc(Number(input.pointsToRedeem)) || 0

  if (requestedPoints > 0 && customer?.uid && customer.uid !== 'guest') {
    const maxAllowedPoints = Math.floor(
      (payableBeforePoints * MAX_REDEEM_PERCENT) / VND_PER_POINT,
    )
    pointsToUse = Math.max(0, Math.min(requestedPoints, maxAllowedPoints))
    pointsDiscount = pointsToUse * VND_PER_POINT
  }

  const finalAmount = Math.max(0, totalAmount - discountAmount - pointsDiscount)

  const now = Date.now()
  const orderData = {
    customerUid: customer?.uid || 'guest',
    customerEmail: customer?.email || '',
    receiverName,
    phone,
    address,
    note,
    items,
    totalAmount,
    discountAmount,
    pointsRedeemed: pointsToUse,
    pointsDiscount,
    finalAmount,
    paymentMethod,
    promo,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  }

  // Trừ điểm trước; nếu tạo đơn thất bại thì hoàn lại điểm đã trừ.
  if (pointsToUse > 0) {
    await reservePoints(customer.uid, pointsToUse)
  }

  let ref
  try {
    ref = await ordersRef().push(orderData)
  } catch (error) {
    if (pointsToUse > 0) {
      await restorePoints(customer.uid, pointsToUse, null).catch((restoreError) =>
        console.error(
          '[loyalty] Không hoàn được điểm sau khi tạo đơn thất bại:',
          restoreError.message,
        ),
      )
    }
    throw error
  }

  // Ghi log quy đổi điểm sau khi đã có mã đơn (chỉ để tra soát).
  if (pointsToUse > 0) {
    await recordRedeemLog(customer.uid, pointsToUse, ref.key).catch((error) =>
      console.warn('[loyalty] Không ghi được log quy đổi điểm:', error.message),
    )
  }

  // Tính điểm thưởng dự kiến nhận được sau khi đơn hoàn thành
  const pointsToEarn = Math.floor(finalAmount / 10000)
  return { id: ref.key, ...orderData, pointsToEarn }
}

/** Lấy danh sách đơn hàng theo quyền xem */
export async function listOrders(viewer) {
  const snapshot = await ordersRef().once('value')
  if (!snapshot.exists()) return []

  const all = Object.entries(snapshot.val())
    .map(([id, data]) => ({ id, ...data }))
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))

  if (viewer?.role === 'customer') {
    return all.filter((o) => o.customerUid === viewer.uid)
  }

  // Thợ chỉ quản lý đơn của riêng mình, kèm các đơn chưa có ai nhận để có thể nhận việc
  if (viewer?.role === 'repairman') {
    const claimable = ['pending', 'payment_verified', 'confirmed']
    return all.filter(
      (o) => o.repairmanUid === viewer.uid || (!o.repairmanUid && claimable.includes(o.status)),
    )
  }

  // Admin xem được tất cả
  return all
}

/** Lấy chi tiết đơn hàng */
export async function getOrder(id) {
  if (!id) throw badRequest('Thiếu mã đơn hàng.')
  const snapshot = await orderRef(id).once('value')
  if (!snapshot.exists()) throw notFound('Không tìm thấy đơn hàng.')
  return { id, ...snapshot.val() }
}

/** Kiểm tra quyền truy cập 1 đơn hàng theo vai trò người xem */
export function assertCanAccessOrder(order, viewer) {
  if (!viewer) return
  if (viewer.role === 'admin') return
  if (viewer.role === 'customer' && order.customerUid === viewer.uid) return
  if (viewer.role === 'repairman') {
    const claimable = ['pending', 'payment_verified', 'confirmed']
    if (order.repairmanUid === viewer.uid) return
    if (!order.repairmanUid && claimable.includes(order.status)) return
  }
  throw forbidden('Bạn không có quyền truy cập đơn hàng này.')
}

/** Lấy chi tiết đơn hàng kèm kiểm tra quyền */
export async function getOrderForViewer(id, viewer) {
  const order = await getOrder(id)
  assertCanAccessOrder(order, viewer)
  return order
}

// Luồng trạng thái hợp lệ của đơn dịch vụ.
// - pending → delivering: đơn COD được thợ nhận việc.
// - payment_verified/confirmed → delivering: đơn đã thanh toán được thợ nhận việc.
// - delivering → completed: chỉ khi thợ đã nhận việc.
// Huỷ đơn phải đi qua cancelOrder() để tính hoàn tiền/hoàn điểm.
export const ORDER_TRANSITIONS = {
  pending: ['payment_verified', 'confirmed', 'delivering'],
  payment_verified: ['confirmed', 'delivering'],
  confirmed: ['delivering'],
  delivering: ['completed'],
  completed: [],
  cancelled: [],
}

/**
 * Cập nhật trạng thái đơn hàng (admin hoặc thợ)
 * Flow: pending → payment_verified → confirmed → delivering → completed
 *        pending (COD chưa trả) → delivering → completed
 */
export async function updateOrderStatus(id, status, actor) {
  if (!ORDER_STATUSES.includes(status)) {
    throw badRequest(`Trạng thái không hợp lệ. Chỉ chấp nhận: ${ORDER_STATUSES.join(', ')}`)
  }
  if (status === 'cancelled') {
    throw badRequest('Vui lòng dùng chức năng hủy đơn để tính hoàn tiền và hoàn điểm.')
  }

  const existing = await getOrder(id)

  if (existing.status === status) {
    throw conflict(`Đơn hàng đã ở trạng thái "${status}".`)
  }

  const allowedNext = ORDER_TRANSITIONS[existing.status] || []
  if (!allowedNext.includes(status)) {
    throw conflict(`Không thể chuyển đơn từ "${existing.status}" sang "${status}".`)
  }

  if (actor?.role === 'repairman') {
    // Thợ chỉ được nhận việc hoặc hoàn thành đơn mình phụ trách.
    if (status === 'delivering') {
      assertCanAccessOrder(existing, actor)
    } else if (status === 'completed') {
      if (existing.repairmanUid !== actor.uid) {
        throw forbidden('Chỉ thợ phụ trách đơn mới được đánh dấu hoàn thành.')
      }
    } else {
      throw forbidden('Thợ chỉ được nhận việc (delivering) hoặc hoàn thành (completed) đơn hàng.')
    }
  }

  const patch = { status, updatedAt: Date.now() }

  // Khi chuyển sang delivering, gán repairmanUid
  if (status === 'delivering' && actor?.role === 'repairman') {
    patch.repairmanUid = actor.uid
    patch.repairmanName = actor.displayName || actor.email || 'Thợ kỹ thuật'
  }

  await orderRef(id).update(patch)

  // Tích điểm cho khách hàng khi đơn hoàn thành
  if (status === 'completed') {
    try {
      await awardPoints(existing.customerUid, id, existing.finalAmount ?? existing.totalAmount)
    } catch (e) {
      console.warn('[loyalty] Lỗi tích điểm:', e.message)
    }
  }

  return { ...existing, ...patch }
}

/**
 * Hủy đơn hàng (Rule A):
 * - Trước khi thợ đến (pending / payment_verified / confirmed): hoàn 100%.
 * - Sau khi thợ đã đến (delivering): giữ phí kiểm tra, hoàn phần còn lại.
 * - completed: không thể hủy. cancelled: đã hủy rồi.
 */
export async function cancelOrder(id, actor) {
  const existing = await getOrder(id)

  // Quyền hủy: admin hủy mọi đơn; thợ chỉ hủy đơn mình phụ trách; khách chỉ hủy đơn của mình.
  if (actor?.role === 'repairman' && existing.repairmanUid !== actor.uid) {
    throw forbidden('Thợ chỉ được hủy đơn mình đang phụ trách.')
  }
  assertCanAccessOrder(existing, actor)

  if (existing.status === 'cancelled') {
    throw conflict('Đơn hàng đã được hủy trước đó.')
  }
  if (existing.status === 'completed') {
    throw conflict('Đơn hàng đã hoàn thành, không thể hủy.')
  }

  const now = Date.now()

  let refundAmount = 0
  let inspectionFee = 0
  let message = ''
  let blocked = false

  // Cập nhật trạng thái atomically: 2 request hủy song song không thể hoàn tiền/điểm 2 lần.
  const result = await orderRef(id).transaction((data) => {
    if (!data || data.status === 'cancelled' || data.status === 'completed') {
      // Trả nguyên trạng để Firebase retry với dữ liệu server thật
      // (callback đầu tiên có thể chạy với cache rỗng/null).
      blocked = true
      return data ?? null
    }

    blocked = false
    const paidAmount = Number(data.finalAmount ?? data.totalAmount) || 0

    if (BEFORE_TECHNICIAN_ARRIVES.includes(data.status)) {
      refundAmount = paidAmount
      inspectionFee = 0
      message = `Đơn hàng đã được hủy trước khi thợ đến. Hoàn trả 100%: ${refundAmount.toLocaleString('vi-VN')} VNĐ.`
    } else {
      inspectionFee = Math.min(INSPECTION_FEE, paidAmount)
      refundAmount = Math.max(0, paidAmount - inspectionFee)
      message = `Đơn hàng đã bị hủy sau khi thợ đến. Giữ lại phí kiểm tra ${inspectionFee.toLocaleString('vi-VN')} VNĐ. Hoàn trả: ${refundAmount.toLocaleString('vi-VN')} VNĐ.`
    }

    return {
      ...data,
      status: 'cancelled',
      updatedAt: now,
      cancelledAt: now,
      cancelledBy: actor?.uid || 'system',
      refundAmount,
      inspectionFee,
      refundMessage: message,
    }
  })

  if (!result.committed || blocked) {
    throw conflict('Đơn hàng đã được hủy hoặc hoàn thành trước đó.')
  }

  // Hoàn điểm nếu đơn đã được tích điểm
  try {
    await refundPoints(existing.customerUid, id)
  } catch (e) {
    console.warn('[loyalty] Lỗi hoàn điểm:', e.message)
  }

  // Hoàn lại điểm thưởng nếu khách hàng đã dùng điểm khi đặt đơn này
  if (existing.pointsRedeemed > 0) {
    try {
      const dbRef = db.ref(`loyalty/${existing.customerUid}`)
      await dbRef.transaction((data) => {
        const prev = data ?? { points: 0 }
        return { points: (prev.points ?? 0) + existing.pointsRedeemed, updatedAt: Date.now() }
      })
      await db.ref('loyaltyLogs').push({
        uid: existing.customerUid,
        orderId: id,
        type: 'refund_redeem',
        points: existing.pointsRedeemed,
        createdAt: Date.now(),
      })
    } catch (e) {
      console.warn('[loyalty] Lỗi hoàn lại điểm đã dùng:', e.message)
    }
  }

  return {
    success: true,
    refundAmount,
    inspectionFee,
    message,
  }
}