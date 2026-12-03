import nodemailer from 'nodemailer'
import { env } from '../config/env.js'
import { httpError } from '../utils/http-error.js'

const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char],
  )

/** Đã cấu hình Gmail để gửi mail thật chưa. */
export function isEmailConfigured() {
  return Boolean(env.gmailUser && env.gmailAppPassword)
}

let transporter = null

/** Tạo (và tái sử dụng) kết nối SMTP tới Gmail. */
function getTransporter() {
  if (transporter) return transporter

  transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: env.gmailSmtpPort,
    secure: env.gmailSmtpPort === 465,
    auth: {
      user: env.gmailUser,
      pass: env.gmailAppPassword,
    },
    pool: true,
    maxConnections: 3,
    maxMessages: 50,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  })

  return transporter
}

const fromAddress = () =>
  `"${String(env.mailFromName).replace(/"/g, '')}" <${env.gmailUser}>`

/**
 * Gửi mã OTP qua email.
 * - Có GMAIL_USER + GMAIL_APP_PASSWORD → gửi thật qua Gmail SMTP.
 * - Chưa cấu hình + dev → chỉ log ra console (mã vẫn được trả trong response).
 * - Chưa cấu hình + production → báo lỗi để không âm thầm bỏ qua xác thực.
 */
export async function sendOtpEmail({ to, code, purposeLabel, ttlMinutes }) {
  const email = String(to ?? '').trim()
  if (!email) {
    throw httpError(400, 'Tài khoản chưa có email để nhận mã xác thực.')
  }

  if (!isEmailConfigured()) {
    if (env.isProduction) {
      throw httpError(
        503,
        'Dịch vụ gửi email chưa được cấu hình. Không thể gửi mã xác thực.',
      )
    }

    console.log(
      `\n[otp:dev] ${email} — mã ${purposeLabel}: ${code} (hết hạn sau ${ttlMinutes} phút)\n`,
    )
    return { delivered: false, dev: true }
  }

  const subject = `Mã xác thực ${purposeLabel} — Lucky Repairment`
  const text = [
    `Mã xác thực ${purposeLabel} của bạn là: ${code}`,
    '',
    `Mã có hiệu lực trong ${ttlMinutes} phút và chỉ dùng được 1 lần.`,
    'Nếu bạn không thực hiện thao tác này, hãy bỏ qua email và đổi mật khẩu ngay.',
  ].join('\n')

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#292524">
      <h2 style="margin:0 0 8px;font-size:20px;color:#1c1917">Mã xác thực ${escapeHtml(purposeLabel)}</h2>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#78716c">
        Nhập mã dưới đây để tiếp tục. Mã chỉ dùng được 1 lần.
      </p>
      <div style="display:inline-block;padding:14px 22px;font-size:30px;font-weight:700;letter-spacing:8px;color:#c2410c;background:#fff7ed;border:1px solid #fed7aa;border-radius:12px">
        ${escapeHtml(code)}
      </div>
      <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#78716c">
        Mã có hiệu lực trong ${ttlMinutes} phút. Không chia sẻ mã này với bất kỳ ai.
      </p>
      <p style="margin:12px 0 0;font-size:12px;color:#a8a29e">
        Lucky Repairment
      </p>
    </div>
  `

  let info
  try {
    info = await getTransporter().sendMail({
      from: fromAddress(),
      to: email,
      subject,
      text,
      html,
    })
  } catch (error) {
    console.error('[email] Gmail SMTP lỗi:', error.message)
    throw httpError(502, 'Không gửi được email xác thực. Vui lòng thử lại.')
  }

  const accepted = Array.isArray(info?.accepted) ? info.accepted : []
  if (accepted.length === 0) {
    const rejected = Array.isArray(info?.rejected) ? info.rejected : []
    console.error('[email] Gmail từ chối người nhận:', rejected)
    throw httpError(502, 'Không gửi được email xác thực. Vui lòng thử lại.')
  }

  return { delivered: true, dev: false, messageId: info.messageId }
}
