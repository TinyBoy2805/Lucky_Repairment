import { api } from './api.js'
import { getToken } from './firebase.js'

export const STATUS_LABEL = {
  pending: 'Chờ tiếp nhận',
  assigned: 'Đã nhận việc',
  in_progress: 'Đang kiểm tra / sửa',
  quoted: 'Đã báo giá · thanh toán',
  done: 'Đã hoàn thành',
}

export const requestsApi = {
  list: async () => api.get('/api/requests', await getToken()),
  get: async (id) => api.get(`/api/requests/${encodeURIComponent(id)}`, await getToken()),
  create: async (data) => api.post('/api/requests', data, await getToken()),
  update: async (id, body) => api.patch(`/api/requests/${encodeURIComponent(id)}`, body, await getToken()),
  createQuote: async (id, payload) =>
    api.post(`/api/requests/${encodeURIComponent(id)}/quote`, payload, await getToken()),
  codPay: async (id) =>
    api.post(`/api/requests/${encodeURIComponent(id)}/cod-pay`, {}, await getToken()),
}
