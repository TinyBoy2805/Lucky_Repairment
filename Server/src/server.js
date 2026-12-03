import { env } from './config/env.js'

try {
  const { createApp } = await import('./app.js')
  const { startLabelWorker } = await import('./services/label-queue.service.js')
  const app = createApp()
  startLabelWorker()

  app.listen(env.port, () => {
    console.log('')
    console.log('  ✅ Lucky Repair API đang chạy')
    console.log(`     Local:   http://localhost:${env.port}/api/health`)
    console.log(`     CORS:    ${env.clientUrls.join(', ')}`)
    console.log(
      env.adminEmails.length
        ? `     Admin:   ${env.adminEmails.join(', ')}`
        : '     ⚠️  ADMIN_EMAILS đang trống — chưa có ai được quyền admin. Điền vào file .env',
    )
    if (process.env.MOMO_DEMO_MODE === 'true' && process.env.NODE_ENV !== 'production') {
      console.log('     ⚠️  MOMO_DEMO_MODE=true — thanh toán MoMo tự cộng ví ngay (chỉ để demo)')
    }
    console.log('')
  })
} catch (error) {
  console.error('\n❌ Không thể khởi động server:\n')
  console.error(error.message, '\n')
  process.exit(1)
}
