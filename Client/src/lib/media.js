/**
 * Ảnh dự phòng cho dịch vụ: ảnh thật trên Unsplash theo nhóm dịch vụ.
 * Dùng khi dịch vụ chưa có ảnh riêng hoặc ảnh riêng bị chặn/hỏng.
 */
const PHOTOS = {
  electric: 'photo-1621905251189-08b45d6a269e',
  water: 'photo-1607472586893-edb57bdc0e39',
  default: 'photo-1581092160607-ee22621dd758',
}

const unsplash = (id, width = 800) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&q=70`

export function serviceFallbackImage(category, width = 800) {
  return unsplash(PHOTOS[category] ?? PHOTOS.default, width)
}

export function serviceImage(service, width = 800) {
  return service?.image?.trim() ? service.image : serviceFallbackImage(service?.category, width)
}
