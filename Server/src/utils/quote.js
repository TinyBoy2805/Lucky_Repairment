import { badRequest } from './http-error.js'

export const MAX_QUOTE_LINES = 20
export const QUOTE_TYPES = ['online', 'cod']

const norm = (value) => String(value ?? '').trim()

/** Chuẩn hóa loại báo giá điện tử (`online` hoặc `cod`). */
export function normalizeQuoteType(value) {
  const raw = norm(value).toLowerCase()
  if (raw === 'cash') return 'cod'
  if (QUOTE_TYPES.includes(raw)) return raw
  throw badRequest('Loại báo giá phải là thanh toán trực tuyến (online) hoặc tiền mặt (COD).')
}

/** Chuẩn hóa các dòng hạng mục trong báo giá điện tử. */
export function normalizeQuoteItems(input) {
  const rawItems = Array.isArray(input) ? input : []
  if (rawItems.length === 0) {
    throw badRequest('Báo giá phải có ít nhất 1 hạng mục.')
  }
  if (rawItems.length > MAX_QUOTE_LINES) {
    throw badRequest(`Báo giá chỉ được tối đa ${MAX_QUOTE_LINES} hạng mục.`)
  }

  return rawItems.map((item, index) => {
    const name = norm(item?.name ?? item?.productName).slice(0, 200)
    if (!name) {
      throw badRequest(`Hạng mục ${index + 1} chưa có tên.`)
    }

    const quantity = Math.trunc(Number(item?.quantity ?? 1))
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 999) {
      throw badRequest(`Số lượng hạng mục "${name}" phải từ 1 đến 999.`)
    }

    const unitPrice = Math.round(Number(item?.unitPrice ?? item?.price ?? 0))
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw badRequest(`Đơn giá hạng mục "${name}" không hợp lệ.`)
    }

    return {
      name,
      quantity,
      unitPrice,
      amount: quantity * unitPrice,
    }
  })
}
