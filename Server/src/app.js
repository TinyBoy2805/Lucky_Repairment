import cors from 'cors'
import express from 'express'
import { env } from './config/env.js'
import { errorHandler, notFound } from './middlewares/error.middleware.js'
import authRoutes from './routes/auth.routes.js'
import otpRoutes from './routes/otp.routes.js'
import adminRoutes from './routes/admin.routes.js'
import userRoutes from './routes/user.routes.js'
import requestRoutes from './routes/request.routes.js'
import categoryRoutes from './routes/category.routes.js'
import ratingRoutes from './routes/rating.routes.js'
import walletRoutes from './routes/wallet.routes.js'
import loyaltyRoutes from './routes/loyalty.routes.js'
import transactionRoutes from './routes/transaction.routes.js'
import paymentRoutes from './routes/payment.routes.js'
import momoRoutes from './routes/momo.routes.js'
import chatRoutes from './routes/chat.routes.js'
import scheduleRoutes from './routes/schedule.routes.js'
import reportRoutes from './routes/report.routes.js'
import productRoutes from './routes/product.routes.js'
import orderRoutes from './routes/order.routes.js'
import serviceRoutes from './routes/service.routes.js'
import commentRoutes from './routes/comment.routes.js'
import settingsRoutes from './routes/settings.routes.js'
import repairmanRoutes from './routes/repairman.routes.js'
import assistantRoutes from './routes/assistant.routes.js'
import mlRoutes from './routes/ml.routes.js'

export function createApp() {
  const app = express()

  // Dev: chấp nhận mọi origin (localhost, 127.0.0.1, IP LAN, tunnel...).
  // Production: chỉ chấp nhận danh sách CLIENT_URL để tránh bị gọi chéo.
  app.use(
    cors({
      origin: env.isProduction ? env.clientUrls : true,
      credentials: false,
    }),
  )
  app.use(express.json())

  app.use((req, res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`)
    next()
  })

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', project: env.projectId, time: Date.now() })
  })

  app.use('/api/auth', authRoutes)
  app.use('/api/otp', otpRoutes)
  app.use('/api/admin', adminRoutes)
  app.use('/api/users', userRoutes)
  app.use('/api/requests', requestRoutes)
  app.use('/api/bookings', requestRoutes)
  app.use('/api/services', serviceRoutes)
  app.use('/api/comments', commentRoutes)
  app.use('/api/categories', categoryRoutes)
  app.use('/api/ratings', ratingRoutes)
  app.use('/api/wallet', walletRoutes)
  app.use('/api/loyalty', loyaltyRoutes)
  app.use('/api/transactions', transactionRoutes)
  app.use('/api/payments', paymentRoutes)
  app.use('/api/momo', momoRoutes)
  app.use('/api/chats', chatRoutes)
  app.use('/api/schedules', scheduleRoutes)
  app.use('/api/reports', reportRoutes)
  app.use('/api/products', productRoutes)
  app.use('/api/orders', orderRoutes)
  app.use('/api/settings', settingsRoutes)
  app.use('/api/repairman', repairmanRoutes)
  app.use('/api/assistant', assistantRoutes)
  app.use('/api/ml', mlRoutes)

  app.use(notFound)
  app.use(errorHandler)

  return app
}
