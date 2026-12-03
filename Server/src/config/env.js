import 'dotenv/config'

const parseList = (value = '') =>
  value
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)

const toPositiveInt = (value, fallback) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.round(number) : fallback
}

export const env = {
  port: Number(process.env.PORT ?? 3001),
  clientUrls: parseList(process.env.CLIENT_URL ?? 'http://localhost:5173'),
  isProduction: process.env.NODE_ENV === 'production',

  // Danh sách email được gán vai trò admin
  adminEmails: parseList(process.env.ADMIN_EMAILS),

  projectId: process.env.FIREBASE_PROJECT_ID ?? 'lucky-repairment',
  databaseURL:
    process.env.FIREBASE_DATABASE_URL ??
    'https://lucky-repairment-default-rtdb.firebaseio.com',
  serviceAccountFile: process.env.SERVICE_ACCOUNT_FILE ?? './serviceAccountKey.json',
  serviceAccountJson: process.env.FIREBASE_SERVICE_ACCOUNT,

  assistantUrl: process.env.ASSISTANT_URL ?? 'http://127.0.0.1:6767',
  assistantToken: process.env.ASSISTANT_TOKEN ?? '',
  assistantAllowReindex: process.env.ASSISTANT_ALLOW_REINDEX === 'true',

  ollamaEmbedUrl: process.env.OLLAMA_EMBED_URL ?? 'http://127.0.0.1:11435',
  ollamaEmbeddingModel: process.env.OLLAMA_EMBEDDING_MODEL ?? 'qwen3-embedding:0.6b',
  ollamaEmbedTimeoutMs: Number(process.env.OLLAMA_EMBED_TIMEOUT_MS ?? 15000),
  mlDataDir: process.env.ML_DATA_DIR ?? '',
  mlLabelMargin: Number(process.env.ML_LABEL_MARGIN ?? 0.05),

  // ==== OTP qua email (Gmail SMTP) ====
  // Bí mật dùng để băm mã OTP. Production nên đặt chuỗi ngẫu nhiên dài.
  otpSecret: process.env.OTP_SECRET || 'lucky-repairment-dev-otp-secret',
  // Tài khoản Gmail gửi mã + App Password (16 ký tự, có thể nhập kèm dấu cách).
  gmailUser: (process.env.GMAIL_USER || '').trim(),
  gmailAppPassword: (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, ''),
  mailFromName: process.env.MAIL_FROM_NAME || 'Lucky Repairment - Hỗ trợ',
  gmailSmtpPort: toPositiveInt(process.env.GMAIL_SMTP_PORT, 465),
  otpTtlMinutes: toPositiveInt(process.env.OTP_TTL_MINUTES, 10),
  otpMaxAttempts: toPositiveInt(process.env.OTP_MAX_ATTEMPTS, 5),
  otpResendSeconds: toPositiveInt(process.env.OTP_RESEND_SECONDS, 60),
  otpRateWindowMinutes: toPositiveInt(process.env.OTP_RATE_WINDOW_MINUTES, 15),
  otpRateMaxPerWindow: toPositiveInt(process.env.OTP_RATE_MAX_PER_WINDOW, 5),

  // ==== MoMo Sandbox API v2 ====
  // Credentials sandbox công khai của MoMo; ghi đè bằng biến môi trường khi triển khai thật.
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:5173',
  momoPartnerCode: (process.env.MOMO_PARTNER_CODE || 'MOMO').trim(),
  momoAccessKey: (process.env.MOMO_ACCESS_KEY || 'F8BBA842ECF85').trim(),
  momoSecretKey: (
    process.env.MOMO_SECRET_KEY || 'K951B6PE1waDMi640xX08PD3vg6EkVlz'
  ).trim(),
  momoEndpoint:
    (process.env.MOMO_ENDPOINT || '').trim() ||
    'https://test-payment.momo.vn/v2/gateway/api/create',
  momoQueryEndpoint:
    (process.env.MOMO_QUERY_ENDPOINT || '').trim() ||
    'https://test-payment.momo.vn/v2/gateway/api/query',
  momoRedirectUrl:
    (process.env.MOMO_REDIRECT_URL || '').trim() ||
    `${process.env.FRONTEND_URL || 'http://localhost:5173'}/payment-result`,
  momoIpnUrl:
    (process.env.MOMO_IPN_URL || '').trim() ||
    `${process.env.MOMO_IPN_BASE_URL || `http://localhost:${Number(process.env.PORT ?? 3001)}`}/api/momo/ipn`,
}
