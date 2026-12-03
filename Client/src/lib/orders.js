import { api } from './api.js'
import { getToken } from './firebase.js'

/**
 * Đơn dịch vụ sửa chữa (đặt dịch vụ / thanh toán / lịch sử).
 * Mặt hàng trong đơn giữ tên trường trung tính (productId/productName/productImage)
 * để tương thích với API đơn hàng hiện có.
 */
export const ordersApi = {
  /** Tạo đơn dịch vụ mới */
  create: async (orderData) => {
    const token = await getToken()
    return api.post('/api/orders', orderData, token)
  },

  /** Danh sách đơn dịch vụ của người dùng hiện tại */
  list: async () => {
    const token = await getToken()
    return api.get('/api/orders', token)
  },

  /** Xem chi tiết đơn dịch vụ */
  get: async (id) => {
    const token = await getToken()
    return api.get(`/api/orders/${encodeURIComponent(id)}`, token)
  },

  /** Cập nhật trạng thái đơn (thợ / admin) */
  updateStatus: async (id, status) => {
    const token = await getToken()
    return api.patch(`/api/orders/${encodeURIComponent(id)}`, { status }, token)
  },

  /** Hủy đơn dịch vụ (khách hàng / admin) */
  cancel: async (id) => {
    const token = await getToken()
    return api.patch(`/api/orders/${encodeURIComponent(id)}/cancel`, {}, token)
  },

  /** Thợ gửi báo giá điện tử sau khi kiểm tra thực tế */
  createQuote: async (id, payload) => {
    const token = await getToken()
    return api.post(`/api/orders/${encodeURIComponent(id)}/quote`, payload, token)
  },

  /** Khách đồng ý / từ chối báo giá; chọn COD hoặc thanh toán online */
  respondQuote: async (id, action, paymentMethod) => {
    const token = await getToken()
    return api.post(
      `/api/orders/${encodeURIComponent(id)}/quote/respond`,
      { action, paymentMethod },
      token,
    )
  },

  /** Xác nhận hoàn tất thanh toán tiền mặt (COD) cho báo giá đơn dịch vụ */
  codPay: async (id) => {
    const token = await getToken()
    return api.post(`/api/orders/${encodeURIComponent(id)}/cod-pay`, {}, token)
  },
}

export const paymentsApi = {
  /** Tạo phiên thanh toán MoMo cho đơn dịch vụ (trả về URL/quét QR) */
  createMoMo: async (orderId, amount, description) => {
    const token = await getToken()
    return api.post('/api/payments/momo/create', { orderId, amount, description }, token)
  },

  /** Tạo phiên thanh toán Stripe cho đơn dịch vụ */
  createStripe: async (orderId, amount) => {
    const token = await getToken()
    return api.post('/api/payments/stripe/create', { orderId, amount }, token)
  },

  /** Tạo phiên thanh toán MoMo cho yêu cầu sửa chữa */
  createRequestMoMo: async (requestId, amount, description) => {
    const token = await getToken()
    return api.post('/api/payments/momo/create', { requestId, amount, description }, token)
  },

  /** Tạo phiên thanh toán Stripe cho yêu cầu sửa chữa */
  createRequestStripe: async (requestId, amount) => {
    const token = await getToken()
    return api.post('/api/payments/stripe/create', { requestId, amount }, token)
  },

  /** Xác thực kết quả redirect từ cổng MoMo */
  verifyMoMo: async (params) => api.post('/api/payments/momo/verify', params),

  /** Kiểm tra trạng thái giao dịch MoMo (polling sau khi hiển thị QR/link) */
  checkMoMoStatus: async (paymentId) => {
    const token = await getToken()
    return api.get(`/api/payments/${encodeURIComponent(paymentId)}/momo-status`, token)
  },
}
