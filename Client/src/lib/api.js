// Luôn gọi API cùng host đang mở web (localhost / 127.0.0.1 / IP LAN / tunnel),
// tránh lỗi CORS và lỗi "localhost" trỏ sai máy khi mở từ điện thoại.
const defaultApiUrl =
  typeof window !== 'undefined' && window.location?.hostname
    ? `${window.location.protocol}//${window.location.hostname}:3001`
    : 'http://localhost:3001'

const API_URL = import.meta.env.VITE_API_URL ?? defaultApiUrl

export class ApiError extends Error {
  constructor(status, message, code) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

async function request(path, { method = 'GET', body, token } = {}) {
  let response

  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(
      0,
      'Không thể kết nối máy chủ. Hãy chắc chắn server đang chạy ở ' + API_URL,
    )
  }

  const data = await response.json().catch(() => null)

  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.error || 'Có lỗi xảy ra. Vui lòng thử lại.',
      data?.code,
    )
  }

  return data
}

export const api = {
  get: (path, token) => request(path, { token }),
  post: (path, body, token) => request(path, { method: 'POST', body, token }),
  put: (path, body, token) => request(path, { method: 'PUT', body, token }),
  patch: (path, body, token) => request(path, { method: 'PATCH', body, token }),
  delete: (path, token) => request(path, { method: 'DELETE', token }),
}
