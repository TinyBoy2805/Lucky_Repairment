import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import DashboardLayout from '../../layouts/DashboardLayout.jsx'
import QuoteEditorForm from '../../components/QuoteEditorForm.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import { useAuth } from '../../context/useAuth.js'
import { requestsApi } from '../../lib/requests.js'
import { ordersApi } from '../../lib/orders.js'
import { repairmanApi } from '../../lib/repairman.js'
import { mlApi } from '../../lib/ml.js'
import { fmtDate, fmtDateTime, fmtMoney } from '../../lib/format.js'

const ELECTRONIC_PAYMENT_METHODS = ['online', 'momo', 'zalopay', 'stripe']

const REQUEST_STEPS = [
  { key: 'pending', label: 'Chờ nhận', icon: 'fa-inbox' },
  { key: 'assigned', label: 'Đã nhận việc', icon: 'fa-user-check' },
  { key: 'in_progress', label: 'Kiểm tra / sửa', icon: 'fa-screwdriver-wrench' },
  { key: 'quoted', label: 'Báo giá', icon: 'fa-file-invoice-dollar' },
  { key: 'done', label: 'Hoàn thành', icon: 'fa-circle-check' },
]

const REQUEST_STEP_INDEX = {
  pending: 0,
  assigned: 1,
  in_progress: 2,
  quoted: 3,
  done: 4,
}

const ORDER_STEPS = [
  { key: 'pending', label: 'Nhận đơn', icon: 'fa-inbox' },
  { key: 'on_the_way', label: 'Đang đi tới', icon: 'fa-truck-fast' },
  { key: 'arrived', label: 'Đã tới nơi', icon: 'fa-location-dot' },
  { key: 'quoted', label: 'Báo giá', icon: 'fa-file-invoice-dollar' },
  { key: 'completed', label: 'Hoàn thành', icon: 'fa-circle-check' },
]

const ORDER_STEP_INDEX = {
  pending: 0,
  payment_verified: 0,
  confirmed: 0,
  on_the_way: 1,
  delivering: 1,
  arrived: 2,
  quoted: 3,
  accepted: 3,
  completed: 4,
}

const firstValue = (...values) =>
  values.find((value) => value !== undefined && value !== null && value !== '')

const quoteItemName = (item) => firstValue(item?.name, item?.productName, 'Hạng mục')
const quoteItemAmount = (item) => {
  const amount = Number(item?.amount)
  if (Number.isFinite(amount) && amount > 0) return amount
  return (
    (Math.trunc(Number(item?.quantity)) || 0) *
    (Math.round(Number(item?.unitPrice ?? item?.price)) || 0)
  )
}

function RequestCategoryBadge({ request }) {
  if (request.labelStatus === 'calculating') {
    return <span className="status status--pending">Đang phân loại…</span>
  }
  if (request.category === 'electric') {
    return <span className="status status--assigned">Điện</span>
  }
  if (request.category === 'water') {
    return <span className="status status--in_progress">Nước</span>
  }
  return <span className="status status--failed">Chưa xác định</span>
}

function buildInitialQuoteItems(kind, record) {
  if (record?.quote?.items?.length) {
    return record.quote.items.map((item) => ({
      name: item.name || item.productName || '',
      quantity: String(item.quantity ?? 1),
      unitPrice: String(item.unitPrice ?? item.price ?? 0),
    }))
  }

  if (kind === 'order' && Array.isArray(record?.items) && record.items.length > 0) {
    return record.items.map((item) => ({
      name: item.productName || item.name || 'Công sửa chữa',
      quantity: String(item.quantity ?? 1),
      unitPrice: String(item.price ?? 0),
    }))
  }

  return [
    {
      name:
        kind === 'request'
          ? firstValue(record?.serviceName, record?.device, 'Công sửa chữa thực tế')
          : 'Công sửa chữa',
      quantity: '1',
      unitPrice: String(
        kind === 'request'
          ? Number(record?.finalAmount ?? record?.estimatedPrice) || 0
          : Number(record?.finalAmount ?? record?.totalAmount) || 0,
      ),
    },
  ]
}

/**
 * Trang chi tiết công việc dành riêng cho Thợ sửa chữa:
 * - Hỗ trợ cả Yêu cầu sửa chữa (/repairman/requests/:id) và Đơn dịch vụ (/repairman/orders/:id).
 * - Hiển thị tiến trình trực quan để thợ thao tác từng bước ngay trong trang.
 * - Tích hợp trình tạo / chỉnh sửa báo giá điện tử trực tiếp với gợi ý nhanh.
 */
export default function RepairmanJobDetail({ kind = 'request' }) {
  const { id } = useParams()
  const location = useLocation()
  const { user } = useAuth()
  const jobId = decodeURIComponent(id || '')
  const isRequest = kind === 'request'
  const quoteSectionRef = useRef(null)

  const [record, setRecord] = useState(null)
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notFound, setNotFound] = useState(false)

  const [busyAction, setBusyAction] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionNotice, setActionNotice] = useState('')

  // State tạo / chỉnh sửa báo giá
  const [editingQuote, setEditingQuote] = useState(false)
  const [quoteInitialized, setQuoteInitialized] = useState(false)
  const [quoteType, setQuoteType] = useState('online')
  const [quoteItems, setQuoteItems] = useState([])
  const [quoteNote, setQuoteNote] = useState('')
  const [quoteBusy, setQuoteBusy] = useState(false)
  const [quoteError, setQuoteError] = useState('')

  const loadStats = async () => {
    try {
      const data = await repairmanApi.stats()
      setStats(data?.stats ?? data ?? null)
    } catch {
      // Không chặn trang chi tiết nếu thống kê ví tạm thời không tải được.
    }
  }

  const loadJob = async (silent = false) => {
    if (!jobId) {
      setLoading(false)
      setNotFound(true)
      return
    }
    if (!silent) {
      setLoading(true)
      setError('')
      setNotFound(false)
    }
    try {
      const data = isRequest ? await requestsApi.get(jobId) : await ordersApi.get(jobId)
      const next = isRequest ? data?.request : data?.order
      if (next) {
        setRecord(next)
      } else if (!silent) {
        setNotFound(true)
      }
    } catch (loadError) {
      if (!silent) {
        if (loadError?.status === 404) setNotFound(true)
        else setError(loadError?.message || 'Không thể tải chi tiết công việc.')
      }
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    setRecord(null)
    setQuoteInitialized(false)
    setEditingQuote(false)
    setActionError('')
    setActionNotice('')
    loadJob(false)
    loadStats()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, kind])

  // Tự mở sẵn form báo giá khi việc đang ở bước kiểm tra thực tế và chưa có báo giá.
  useEffect(() => {
    if (!record || quoteInitialized) return
    const uid = user?.uid
    const mine = record.repairmanUid === uid
    const readyToQuote =
      mine &&
      !record.quote &&
      record.paymentStatus !== 'paid' &&
      (isRequest
        ? record.status === 'in_progress'
        : ['arrived', 'delivering'].includes(record.status))

    const defaultType =
      record.quote?.type === 'cod' || record.paymentMethod === 'cod' ? 'cod' : 'online'
    setQuoteType(defaultType)
    setQuoteItems(buildInitialQuoteItems(kind, record))
    setQuoteNote(record.quote?.note || '')
    setEditingQuote(readyToQuote)
    setQuoteInitialized(true)
  }, [record, quoteInitialized, user?.uid, isRequest, kind])

  // Tự làm mới ngầm mỗi 5 giây khi việc chưa kết thúc (để cập nhật thanh toán online / phân loại).
  const isTerminal = isRequest
    ? record?.status === 'done'
    : ['completed', 'cancelled'].includes(record?.status)

  useEffect(() => {
    if (!jobId || !record || isTerminal) return undefined
    const timer = setInterval(() => {
      loadJob(true)
    }, 5000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, kind, Boolean(record), isTerminal])

  useEffect(() => {
    if (!jobId) return undefined
    const onPageShow = (event) => {
      if (!event.persisted) return
      loadJob(true)
      loadStats()
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, kind])

  const openQuoteBuilder = (focusScroll = true) => {
    if (!record) return
    const defaultType =
      record.quote?.type === 'cod' || record.paymentMethod === 'cod' ? 'cod' : 'online'
    setQuoteType(defaultType)
    setQuoteItems(buildInitialQuoteItems(kind, record))
    setQuoteNote(record.quote?.note || '')
    setQuoteError('')
    setEditingQuote(true)
    if (focusScroll) {
      setTimeout(() => {
        quoteSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 60)
    }
  }

  const updateQuoteItem = (index, field, value) => {
    setQuoteItems((prev) =>
      prev.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [field]: value } : item,
      ),
    )
  }

  const addQuoteItem = () => {
    setQuoteItems((prev) => [...prev, { name: '', quantity: '1', unitPrice: '' }])
  }

  const addQuotePreset = (preset) => {
    setQuoteItems((prev) => {
      const emptyIndex = prev.findIndex((item) => !String(item.name || '').trim())
      if (emptyIndex !== -1) {
        return prev.map((item, idx) =>
          idx === emptyIndex
            ? {
                name: preset.name,
                quantity: '1',
                unitPrice: String(preset.unitPrice),
              }
            : item,
        )
      }
      return [
        ...prev,
        { name: preset.name, quantity: '1', unitPrice: String(preset.unitPrice) },
      ]
    })
  }

  const removeQuoteItem = (index) => {
    setQuoteItems((prev) => prev.filter((_, itemIndex) => itemIndex !== index))
  }

  const runRequestUpdate = async (body, successMessage, openQuoteAfter = false) => {
    if (busyAction) return
    setBusyAction(body?.action === 'accept' ? 'accept' : body?.status || 'update')
    setActionError('')
    setActionNotice('')
    try {
      const data = await requestsApi.update(jobId, body)
      if (data?.request) setRecord(data.request)
      else await loadJob(true)
      if (body?.status === 'done') await loadStats()
      if (successMessage) setActionNotice(successMessage)
      if (openQuoteAfter && !record?.quote) {
        setQuoteItems(buildInitialQuoteItems(kind, data?.request || record))
        setEditingQuote(true)
        setTimeout(() => {
          quoteSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }, 80)
      }
    } catch (err) {
      setActionError(err?.message || 'Không thể cập nhật trạng thái.')
    } finally {
      setBusyAction('')
    }
  }

  const runOrderStatus = async (status, successMessage, openQuoteAfter = false) => {
    if (busyAction) return
    setBusyAction(status)
    setActionError('')
    setActionNotice('')
    try {
      if (status === 'cancel') {
        if (!window.confirm(`Bạn có chắc muốn hủy đơn dịch vụ #${jobId}?`)) {
          setBusyAction('')
          return
        }
        await ordersApi.cancel(jobId)
        await loadJob(true)
      } else {
        const data = await ordersApi.updateStatus(jobId, status)
        if (data?.order) setRecord(data.order)
        else await loadJob(true)
      }
      if (status === 'completed') await loadStats()
      if (successMessage) setActionNotice(successMessage)
      if (openQuoteAfter && !record?.quote) {
        setQuoteItems(buildInitialQuoteItems(kind, record))
        setEditingQuote(true)
        setTimeout(() => {
          quoteSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }, 80)
      }
    } catch (err) {
      setActionError(err?.message || 'Không thể cập nhật đơn dịch vụ.')
    } finally {
      setBusyAction('')
    }
  }

  const handleConfirmCod = async () => {
    if (busyAction) return
    setBusyAction('cod')
    setActionError('')
    setActionNotice('')
    try {
      const result = isRequest
        ? await requestsApi.codPay(jobId)
        : await ordersApi.codPay(jobId)
      const next = isRequest ? result?.request : result?.order
      if (next) setRecord(next)
      else await loadJob(true)
      setActionNotice(
        'Đã ghi nhận thu tiền mặt (COD). Bạn có thể bấm Hoàn thành công việc ngay.',
      )
    } catch (err) {
      setActionError(err?.message || 'Không xác nhận được thanh toán COD.')
    } finally {
      setBusyAction('')
    }
  }

  const handleRetryLabel = async () => {
    if (busyAction) return
    setBusyAction('retry')
    setActionError('')
    try {
      await mlApi.retryLabel(jobId)
      await loadJob(true)
      setActionNotice('Đã gửi lại yêu cầu phân loại danh mục.')
    } catch (err) {
      setActionError(err?.message || 'Không thể phân loại lại.')
    } finally {
      setBusyAction('')
    }
  }

  const submitQuote = async (event) => {
    event.preventDefault()
    if (quoteBusy) return

    const items = quoteItems
      .map((item) => ({
        name: item.name.trim(),
        quantity: Math.trunc(Number(item.quantity) || 0),
        unitPrice: Math.round(Number(item.unitPrice) || 0),
      }))
      .filter((item) => item.name)

    if (items.length === 0) {
      setQuoteError('Vui lòng nhập ít nhất 1 hạng mục có tên.')
      return
    }
    if (items.some((item) => item.quantity < 1)) {
      setQuoteError('Số lượng mỗi hạng mục phải từ 1 trở lên.')
      return
    }
    if (items.some((item) => item.unitPrice < 0)) {
      setQuoteError('Đơn giá không hợp lệ.')
      return
    }
    if (items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) <= 0) {
      setQuoteError('Tổng báo giá phải lớn hơn 0 ₫.')
      return
    }

    setQuoteBusy(true)
    setQuoteError('')
    setActionError('')
    setActionNotice('')
    try {
      const payload = {
        type: quoteType,
        items,
        note: quoteNote.trim(),
      }
      const data = isRequest
        ? await requestsApi.createQuote(jobId, payload)
        : await ordersApi.createQuote(jobId, payload)
      const updated = isRequest ? data?.request : data?.order
      if (updated) setRecord(updated)
      else await loadJob(true)
      setEditingQuote(false)
      setActionNotice(
        quoteType === 'online'
          ? 'Đã gửi báo giá điện tử (Thanh toán Online) cho khách hàng.'
          : 'Đã gửi báo giá điện tử (Tiền mặt COD). Sau khi thu tiền, xác nhận COD để hoàn thành.',
      )
    } catch (err) {
      setQuoteError(err?.message || 'Không gửi được báo giá.')
    } finally {
      setQuoteBusy(false)
    }
  }

  const backTab =
    location.state?.fromTab ||
    (!isRequest ? 'orders' : record?.status === 'pending' ? 'open' : 'mine')
  const backPath = backTab === 'open' ? '/repairman' : `/repairman?tab=${backTab}`
  const backLabel =
    backTab === 'orders'
      ? 'Quay lại Đơn dịch vụ'
      : backTab === 'open'
        ? 'Quay lại Việc cần nhận'
        : 'Quay lại Việc của tôi'

  // Tính toán trạng thái quyền và bước tiếp theo
  const uid = user?.uid
  const mine = Boolean(record && record.repairmanUid === uid)
  const walletLocked = Boolean(stats?.walletLocked)
  const isPaid = record?.paymentStatus === 'paid'
  const quote = record?.quote
  const settlement = record?.settlement
  const isCodQuote = quote?.type === 'cod' || record?.paymentMethod === 'cod'
  const cancelled = record?.status === 'cancelled'
  const finished = isRequest ? record?.status === 'done' : record?.status === 'completed'

  const canQuote = Boolean(
    record &&
      mine &&
      !isPaid &&
      (isRequest
        ? ['assigned', 'in_progress', 'quoted'].includes(record.status)
        : ['arrived', 'delivering', 'quoted'].includes(record.status)),
  )

  const canConfirmCod = Boolean(
    record &&
      mine &&
      !isPaid &&
      quote?.type === 'cod' &&
      (isRequest
        ? record.status === 'quoted'
        : ['quoted', 'accepted'].includes(record.status) && isCodQuote),
  )

  const canFinishRequest = Boolean(record && isRequest && mine && record.status === 'quoted')
  const canFinishOrder = Boolean(
    record && !isRequest && mine && ['quoted', 'accepted', 'delivering'].includes(record.status),
  )
  const orderWaitingPayment = Boolean(
    record &&
      !isRequest &&
      ['quoted', 'accepted'].includes(record.status) &&
      (Boolean(quote) || ELECTRONIC_PAYMENT_METHODS.includes(record.paymentMethod)) &&
      !isPaid,
  )

  const steps = isRequest ? REQUEST_STEPS : ORDER_STEPS
  const stepLookup = isRequest ? REQUEST_STEP_INDEX : ORDER_STEP_INDEX
  const currentStep = record ? (stepLookup[record.status] ?? 0) : 0

  const stepTimestamps = record
    ? isRequest
      ? [
          record.createdAt,
          record.acceptedAt,
          record.arrivedAt,
          quote?.updatedAt || quote?.createdAt,
          record.completedAt,
        ]
      : [
          record.createdAt,
          record.technicianAcceptedAt,
          record.arrivedAt,
          quote?.updatedAt || quote?.createdAt,
          record.completedAt,
        ]
    : []

  // Xác định thao tác bước tiếp theo cho bảng Tiến trình
  const stepActionHandler = (stepKey) => {
    if (!record || busyAction) return null
    if (isRequest) {
      if (stepKey === 'assigned' && record.status === 'pending' && !walletLocked) {
        return {
          title: 'Nhận việc này',
          run: () =>
            runRequestUpdate(
              { action: 'accept' },
              'Đã nhận việc. Bạn có thể di chuyển tới nhà khách và cập nhật tiến trình.',
            ),
        }
      }
      if (stepKey === 'in_progress' && mine && record.status === 'assigned') {
        return {
          title: 'Xác nhận đã tới nơi kiểm tra',
          run: () =>
            runRequestUpdate(
              { action: 'status', status: 'in_progress' },
              'Đã chuyển sang bước Kiểm tra / sửa. Bạn có thể tạo báo giá ngay bên dưới.',
              true,
            ),
        }
      }
      if (stepKey === 'quoted' && canQuote) {
        return {
          title: quote ? 'Chỉnh sửa báo giá' : 'Tạo báo giá điện tử',
          run: () => openQuoteBuilder(true),
        }
      }
      if (stepKey === 'done' && canFinishRequest && isPaid) {
        return {
          title: 'Hoàn thành công việc',
          run: () =>
            runRequestUpdate(
              { action: 'status', status: 'done' },
              'Đã hoàn thành công việc và cập nhật ví!',
            ),
        }
      }
      return null
    }

    // Order
    const claimable =
      !record.repairmanUid &&
      ['pending', 'payment_verified', 'confirmed'].includes(record.status)
    const canStart =
      mine && ['pending', 'payment_verified', 'confirmed'].includes(record.status)
    if (stepKey === 'on_the_way' && ((claimable && !walletLocked) || canStart)) {
      return {
        title: claimable ? 'Nhận đơn & đi tới' : 'Bắt đầu đi tới',
        run: () =>
          runOrderStatus(
            'on_the_way',
            'Đã nhận đơn và cập nhật trạng thái Đang đi tới nhà khách.',
          ),
      }
    }
    if (stepKey === 'arrived' && mine && ['on_the_way', 'delivering'].includes(record.status)) {
      return {
        title: 'Xác nhận đã tới nơi',
        run: () =>
          runOrderStatus(
            'arrived',
            'Đã xác nhận tới nơi. Hãy kiểm tra thiết bị và gửi báo giá cho khách.',
            true,
          ),
      }
    }
    if (stepKey === 'quoted' && canQuote) {
      return {
        title: quote ? 'Chỉnh sửa báo giá' : 'Tạo báo giá điện tử',
        run: () => openQuoteBuilder(true),
      }
    }
    if (stepKey === 'completed' && canFinishOrder && !orderWaitingPayment) {
      return {
        title: 'Hoàn thành đơn dịch vụ',
        run: () =>
          runOrderStatus(
            'completed',
            'Đã hoàn thành đơn dịch vụ và cập nhật ví!',
          ),
      }
    }
    return null
  }

  const guidanceText = (() => {
    if (!record) return ''
    if (cancelled) return 'Công việc này đã bị hủy.'
    if (finished) return 'Công việc đã hoàn thành và quyết toán xong.'
    if (isRequest) {
      if (record.status === 'pending') {
        return walletLocked
          ? 'Ví nợ đã chạm hạn mức — vui lòng nạp Ví nợ trước khi nhận việc mới.'
          : 'Yêu cầu đang chờ thợ tiếp nhận. Xem kỹ địa chỉ và sự cố rồi bấm Nhận việc.'
      }
      if (record.status === 'assigned') {
        return 'Bạn đã nhận việc. Khi đến nhà khách, bấm "Đã tới nơi kiểm tra" hoặc tạo báo giá trực tiếp.'
      }
      if (record.status === 'in_progress') {
        return 'Đang ở bước kiểm tra thực tế. Hoàn tất kiểm tra và lập báo giá điện tử cho khách bên dưới.'
      }
      if (record.status === 'quoted') {
        if (isPaid) {
          return 'Khách đã hoàn tất thanh toán. Bấm "Hoàn thành công việc" để chốt đơn và nhận tiền.'
        }
        return isCodQuote
          ? 'Đã gửi báo giá Tiền mặt (COD). Sau khi thu đủ tiền mặt, bấm "Đã thu tiền mặt (COD)" để mở khóa Hoàn thành.'
          : 'Đã gửi báo giá Online. Hệ thống đang chờ khách chuyển khoản (tự động cập nhật mỗi 5 giây).'
      }
    } else {
      if (['pending', 'payment_verified', 'confirmed'].includes(record.status)) {
        if (!record.repairmanUid) {
          return walletLocked
            ? 'Ví nợ đã chạm hạn mức — vui lòng nạp Ví nợ trước khi nhận đơn mới.'
            : 'Đơn dịch vụ đang chờ thợ nhận. Bấm "Nhận đơn & bắt đầu đi tới" để phụ trách đơn này.'
        }
        return 'Đơn đã gán cho bạn. Bấm "Bắt đầu đi tới" khi xuất phát.'
      }
      if (['on_the_way', 'delivering'].includes(record.status)) {
        return 'Bạn đang trên đường tới nhà khách. Khi đến nơi, bấm "Đã tới nơi" để bắt đầu kiểm tra.'
      }
      if (record.status === 'arrived') {
        return 'Bạn đã tới nơi. Kiểm tra thực tế và gửi báo giá điện tử ở khung bên dưới.'
      }
      if (['quoted', 'accepted'].includes(record.status)) {
        if (isPaid) {
          return 'Thanh toán đã hoàn tất. Bấm "Hoàn thành đơn dịch vụ" để quyết toán.'
        }
        if (record.status === 'quoted') {
          return isCodQuote
            ? 'Đã gửi báo giá COD. Chờ khách xác nhận hoặc xác nhận đã thu tiền mặt khi hoàn tất sửa chữa.'
            : 'Đã gửi báo giá Online. Chờ khách xác nhận và thanh toán trên ứng dụng.'
        }
        return isCodQuote
          ? 'Khách đã đồng ý báo giá (COD). Sau khi thu tiền mặt, bấm "Đã thu tiền mặt (COD)".'
          : 'Khách đã đồng ý báo giá, đang chờ khách thanh toán online.'
      }
    }
    return ''
  })()

  const customerName = isRequest
    ? firstValue(record?.customerName, 'Khách hàng')
    : firstValue(record?.receiverName, 'Khách hàng')
  const customerPhone = isRequest
    ? firstValue(record?.phone, record?.customerPhone, '')
    : firstValue(record?.phone, '')
  const customerAddress = record?.address || ''
  const mapsUrl = customerAddress
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(customerAddress)}`
    : ''
  const titleText = isRequest
    ? firstValue(record?.serviceName, record?.device, 'Yêu cầu sửa chữa')
    : firstValue(record?.receiverName ? `Đơn của ${record.receiverName}` : '', 'Đơn dịch vụ')
  const totalAmount = Number(
    isRequest
      ? record?.finalAmount ?? record?.estimatedPrice ?? record?.quote?.total
      : record?.finalAmount ?? record?.totalAmount ?? record?.quote?.total,
  ) || 0

  return (
    <DashboardLayout roleLabel="Thợ sửa chữa">
      <div className="page">
        <div className="job-detail-topbar">
          <Link to={backPath} className="detail-back">
            <i className="fa-solid fa-arrow-left" aria-hidden="true" />
            {backLabel}
          </Link>

          {!loading && !notFound && record && (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => {
                loadJob(false)
                loadStats()
              }}
              disabled={Boolean(busyAction)}
            >
              <i className="fa-solid fa-rotate" aria-hidden="true" />
              Làm mới
            </button>
          )}
        </div>

        {loading ? (
          <section className="card">
            <p className="card__empty">Đang tải chi tiết công việc…</p>
          </section>
        ) : error ? (
          <section className="card">
            <div className="alert alert--error" role="alert">
              <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <div className="detail-back__actions">
              <Link to={backPath} className="btn btn--outline">
                {backLabel}
              </Link>
            </div>
          </section>
        ) : notFound || !record ? (
          <section className="card detail-missing">
            <span className="detail-missing__icon">
              <i className="fa-solid fa-wrench" aria-hidden="true" />
            </span>
            <h1>Không tìm thấy công việc</h1>
            <p>Công việc này không tồn tại hoặc không thuộc quyền phụ trách của bạn.</p>
            <Link to={backPath} className="btn btn--primary">
              {backLabel}
            </Link>
          </section>
        ) : (
          <div className="detail-page">
            {/* Đầu trang */}
            <header className="detail-head">
              <div>
                <span className="detail-head__eyebrow">
                  {isRequest ? 'Yêu cầu sửa chữa' : 'Đơn dịch vụ'} · #{record.id}
                </span>
                <h1 className="detail-head__title">{titleText}</h1>
                <p className="detail-head__sub">
                  Tạo lúc {fmtDateTime(record.createdAt) || '—'}
                  {isRequest && record.appointmentDate
                    ? ` · Hẹn ${record.appointmentDate}${
                        record.appointmentTime ? ` (${record.appointmentTime})` : ''
                      }`
                    : ''}
                </p>
              </div>
              <div className="job-detail__badges">
                {isRequest && <RequestCategoryBadge request={record} />}
                <StatusBadge status={record.status} />
              </div>
            </header>

            {walletLocked && !mine && (
              <div className="alert alert--error repairman-debt-banner" role="alert">
                <span>
                  <i className="fa-solid fa-lock" aria-hidden="true" style={{ marginRight: 8 }} />
                  Ví nợ đang là {fmtMoney(stats?.debtBalance ?? 0)} (chạm hạn mức{' '}
                  {fmtMoney(stats?.debtLimit ?? 0)}). Vui lòng nạp Ví nợ để nhận việc mới.
                </span>
                <Link to="/repairman?tab=revenue" className="btn btn--momo btn--sm">
                  <i className="fa-solid fa-wallet" aria-hidden="true" />
                  Tới Thu nhập &amp; Ví
                </Link>
              </div>
            )}

            {actionNotice && (
              <div className="alert alert--success" role="status">
                <i className="fa-solid fa-circle-check" aria-hidden="true" />
                <span>{actionNotice}</span>
              </div>
            )}
            {actionError && (
              <div className="alert alert--error" role="alert">
                <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                <span>{actionError}</span>
              </div>
            )}

            {/* Khối Tiến trình tương tác trực quan */}
            <section className="info-card workflow-card" aria-label="Tiến trình công việc">
              <div className="workflow-card__head">
                <div>
                  <h2 className="info-card__title">Tiến trình thực hiện</h2>
                  <p className="workflow-card__sub">
                    Theo dõi từng giai đoạn và bấm thao tác để chuyển sang bước tiếp theo.
                  </p>
                </div>
                {totalAmount > 0 && (
                  <span className="job-modal__badge">
                    {quote ? `Báo giá: ${fmtMoney(quote.total)}` : `Dự kiến: ${fmtMoney(totalAmount)}`}
                  </span>
                )}
              </div>

              <ol className={`tracker workflow-tracker${cancelled ? ' is-cancelled' : ''}`}>
                {steps.map((step, index) => {
                  const isDone =
                    !cancelled && (index < currentStep || (finished && index === currentStep))
                  const isActive = !cancelled && !finished && index === currentStep
                  const nextAction = stepActionHandler(step.key)
                  const ts = stepTimestamps[index]

                  return (
                    <li
                      key={step.key}
                      className={`tracker__step ${
                        isDone ? 'is-done' : isActive ? 'is-active' : ''
                      }${nextAction ? ' is-actionable' : ''}`}
                    >
                      {nextAction ? (
                        <button
                          type="button"
                          className="tracker__dot tracker__dot--btn"
                          onClick={nextAction.run}
                          disabled={Boolean(busyAction)}
                          title={nextAction.title}
                        >
                          <i className={`fa-solid ${step.icon}`} aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="tracker__dot" aria-hidden="true">
                          {isDone ? (
                            <i className="fa-solid fa-check" />
                          ) : (
                            <i className={`fa-solid ${step.icon}`} />
                          )}
                        </span>
                      )}

                      <span className="tracker__label">{step.label}</span>

                      {ts ? (
                        <span className="tracker__time">{fmtDateTime(ts)}</span>
                      ) : nextAction ? (
                        <button
                          type="button"
                          className="tracker__hint-btn"
                          onClick={nextAction.run}
                          disabled={Boolean(busyAction)}
                        >
                          {nextAction.title}
                        </button>
                      ) : null}
                    </li>
                  )
                })}
              </ol>

              {guidanceText && (
                <div
                  className={`workflow-guide${
                    cancelled
                      ? ' is-danger'
                      : finished || isPaid
                        ? ' is-success'
                        : ' is-info'
                  }`}
                >
                  <i
                    className={`fa-solid ${
                      cancelled
                        ? 'fa-circle-xmark'
                        : finished || isPaid
                          ? 'fa-circle-check'
                          : 'fa-compass'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{guidanceText}</span>
                </div>
              )}

              {/* Thanh nút thao tác rõ ràng theo đúng bước hiện tại */}
              {!cancelled && !finished && (
                <div className="workflow-actions">
                  {isRequest ? (
                    <>
                      {record.status === 'pending' && (
                        <button
                          type="button"
                          className="btn btn--primary"
                          disabled={Boolean(busyAction) || walletLocked}
                          onClick={() =>
                            runRequestUpdate(
                              { action: 'accept' },
                              'Đã nhận việc. Bạn có thể di chuyển tới nhà khách và cập nhật tiến trình.',
                            )
                          }
                        >
                          <i className="fa-solid fa-hand-pointer" aria-hidden="true" />
                          {busyAction === 'accept'
                            ? 'Đang nhận việc…'
                            : walletLocked
                              ? 'Ví nợ đang khóa'
                              : 'Nhận việc này'}
                        </button>
                      )}

                      {mine && record.status === 'assigned' && (
                        <button
                          type="button"
                          className="btn btn--primary"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            runRequestUpdate(
                              { action: 'status', status: 'in_progress' },
                              'Đã chuyển sang bước Kiểm tra / sửa. Bạn có thể tạo báo giá ngay bên dưới.',
                              true,
                            )
                          }
                        >
                          <i className="fa-solid fa-location-dot" aria-hidden="true" />
                          {busyAction === 'in_progress'
                            ? 'Đang cập nhật…'
                            : 'Đã tới nơi & kiểm tra'}
                        </button>
                      )}

                      {canQuote && !editingQuote && (
                        <button
                          type="button"
                          className={
                            record.status === 'in_progress' ? 'btn btn--primary' : 'btn btn--outline'
                          }
                          disabled={Boolean(busyAction)}
                          onClick={() => openQuoteBuilder(true)}
                        >
                          <i className="fa-solid fa-file-invoice-dollar" aria-hidden="true" />
                          {quote ? 'Chỉnh sửa báo giá' : 'Tạo báo giá điện tử'}
                        </button>
                      )}

                      {canConfirmCod && (
                        <button
                          type="button"
                          className="btn btn--primary"
                          disabled={Boolean(busyAction)}
                          onClick={handleConfirmCod}
                        >
                          <i className="fa-solid fa-money-bill-wave" aria-hidden="true" />
                          {busyAction === 'cod'
                            ? 'Đang xác nhận…'
                            : 'Xác nhận đã thu tiền mặt (COD)'}
                        </button>
                      )}

                      {canFinishRequest && (
                        <button
                          type="button"
                          className="btn btn--primary"
                          disabled={Boolean(busyAction) || !isPaid}
                          onClick={() =>
                            runRequestUpdate(
                              { action: 'status', status: 'done' },
                              'Đã hoàn thành công việc và quyết toán ví!',
                            )
                          }
                          title={
                            !isPaid
                              ? isCodQuote
                                ? 'Bấm "Xác nhận đã thu tiền mặt (COD)" trước khi hoàn thành.'
                                : 'Chờ khách hàng hoàn tất thanh toán online.'
                              : undefined
                          }
                        >
                          <i className="fa-solid fa-circle-check" aria-hidden="true" />
                          {busyAction === 'done' ? 'Đang hoàn thành…' : 'Hoàn thành công việc'}
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      {!record.repairmanUid &&
                        ['pending', 'payment_verified', 'confirmed'].includes(record.status) && (
                          <button
                            type="button"
                            className="btn btn--primary"
                            disabled={Boolean(busyAction) || walletLocked}
                            onClick={() =>
                              runOrderStatus(
                                'on_the_way',
                                'Đã nhận đơn và cập nhật trạng thái Đang đi tới nhà khách.',
                              )
                            }
                          >
                            <i className="fa-solid fa-truck-fast" aria-hidden="true" />
                            {busyAction === 'on_the_way'
                              ? 'Đang nhận đơn…'
                              : walletLocked
                                ? 'Ví nợ đang khóa'
                                : 'Nhận đơn & bắt đầu đi tới'}
                          </button>
                        )}

                      {mine &&
                        ['pending', 'payment_verified', 'confirmed'].includes(record.status) && (
                          <button
                            type="button"
                            className="btn btn--primary"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              runOrderStatus(
                                'on_the_way',
                                'Đã cập nhật trạng thái Đang đi tới nhà khách.',
                              )
                            }
                          >
                            <i className="fa-solid fa-truck-fast" aria-hidden="true" />
                            {busyAction === 'on_the_way' ? 'Đang cập nhật…' : 'Bắt đầu đi tới'}
                          </button>
                        )}

                      {mine && ['on_the_way', 'delivering'].includes(record.status) && (
                        <button
                          type="button"
                          className="btn btn--primary"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            runOrderStatus(
                              'arrived',
                              'Đã xác nhận tới nơi. Hãy kiểm tra và lập báo giá bên dưới.',
                              true,
                            )
                          }
                        >
                          <i className="fa-solid fa-location-dot" aria-hidden="true" />
                          {busyAction === 'arrived' ? 'Đang cập nhật…' : 'Đã tới nơi kiểm tra'}
                        </button>
                      )}

                      {canQuote && !editingQuote && (
                        <button
                          type="button"
                          className={
                            record.status === 'arrived' ? 'btn btn--primary' : 'btn btn--outline'
                          }
                          disabled={Boolean(busyAction)}
                          onClick={() => openQuoteBuilder(true)}
                        >
                          <i className="fa-solid fa-file-invoice-dollar" aria-hidden="true" />
                          {quote ? 'Chỉnh sửa báo giá' : 'Tạo báo giá điện tử'}
                        </button>
                      )}

                      {canConfirmCod && (
                        <button
                          type="button"
                          className="btn btn--primary"
                          disabled={Boolean(busyAction)}
                          onClick={handleConfirmCod}
                        >
                          <i className="fa-solid fa-money-bill-wave" aria-hidden="true" />
                          {busyAction === 'cod'
                            ? 'Đang xác nhận…'
                            : 'Xác nhận đã thu tiền mặt (COD)'}
                        </button>
                      )}

                      {canFinishOrder && (
                        <button
                          type="button"
                          className="btn btn--primary"
                          disabled={Boolean(busyAction) || orderWaitingPayment}
                          onClick={() =>
                            runOrderStatus(
                              'completed',
                              'Đã hoàn thành đơn dịch vụ và quyết toán ví!',
                            )
                          }
                          title={
                            orderWaitingPayment
                              ? isCodQuote
                                ? 'Cần xác nhận đã thu tiền mặt (COD) trước khi hoàn thành.'
                                : 'Chờ khách hàng hoàn tất thanh toán online.'
                              : undefined
                          }
                        >
                          <i className="fa-solid fa-circle-check" aria-hidden="true" />
                          {busyAction === 'completed'
                            ? 'Đang hoàn thành…'
                            : 'Hoàn thành đơn dịch vụ'}
                        </button>
                      )}

                      {mine && !['completed', 'cancelled'].includes(record.status) && (
                        <button
                          type="button"
                          className="btn btn--danger-ghost"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            runOrderStatus('cancel', `Đã hủy đơn dịch vụ #${record.id}.`)
                          }
                        >
                          <i className="fa-solid fa-ban" aria-hidden="true" />
                          Hủy đơn
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </section>

            {/* Khu vực Báo giá điện tử trực quan */}
            {(quote || canQuote) && (
              <section
                ref={quoteSectionRef}
                className="info-card quote-card"
                aria-label="Báo giá điện tử"
              >
                <div className="quote-card__head">
                  <div>
                    <h2 className="info-card__title">
                      {editingQuote
                        ? quote
                          ? 'Chỉnh sửa báo giá điện tử'
                          : 'Lập báo giá điện tử'
                        : 'Báo giá điện tử đã gửi'}
                    </h2>
                  </div>

                  <div className="job-detail__badges">
                    {quote && (
                      <span className="quote-card__badge">
                        {quote.type === 'cod' ? 'Tiền mặt (COD)' : 'Thanh toán Online'}
                      </span>
                    )}
                    {quote && (
                      <span className={`status ${isPaid ? 'status--paid' : 'status--pending'}`}>
                        <i
                          className={`fa-solid ${isPaid ? 'fa-circle-check' : 'fa-clock'}`}
                          aria-hidden="true"
                        />
                        {isPaid
                          ? isCodQuote
                            ? 'Đã thu tiền mặt (COD)'
                            : 'Khách đã thanh toán'
                          : isCodQuote
                            ? 'Chờ thu tiền mặt (COD)'
                            : 'Chờ khách thanh toán online'}
                      </span>
                    )}
                    {canQuote && !editingQuote && (
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        onClick={() => openQuoteBuilder(false)}
                      >
                        <i className="fa-solid fa-pen" aria-hidden="true" />
                        Sửa báo giá
                      </button>
                    )}
                  </div>
                </div>

                {editingQuote ? (
                  <QuoteEditorForm
                    idPrefix={`page-${kind}-${record.id}`}
                    quoteType={quoteType}
                    onChangeType={setQuoteType}
                    items={quoteItems}
                    onAddItem={addQuoteItem}
                    onAddPreset={addQuotePreset}
                    onRemoveItem={removeQuoteItem}
                    onUpdateItem={updateQuoteItem}
                    note={quoteNote}
                    onChangeNote={setQuoteNote}
                    error={quoteError}
                    busy={quoteBusy}
                    hideClose={!quote && (record.status === 'in_progress' || record.status === 'arrived')}
                    onClose={() => {
                      setEditingQuote(false)
                      setQuoteError('')
                    }}
                    onSubmit={submitQuote}
                    category={isRequest ? record.category : record.items?.[0]?.category}
                    discountAmount={!isRequest ? record.discountAmount : 0}
                    pointsDiscount={!isRequest ? record.pointsDiscount : 0}
                    commissionRate={stats?.commissionRate}
                    submitLabel={quote ? 'Cập nhật báo giá' : 'Gửi báo giá cho khách'}
                  />
                ) : quote ? (
                  <>
                    <ul className="quote-items">
                      {(quote.items || []).map((item, index) => (
                        <li key={`${quoteItemName(item)}-${index}`} className="quote-item">
                          <div className="quote-item__info">
                            <strong>{quoteItemName(item)}</strong>
                            <span>
                              {fmtMoney(item.unitPrice ?? item.price)} × {item.quantity ?? 1}
                            </span>
                          </div>
                          <span className="quote-item__amount">
                            {fmtMoney(quoteItemAmount(item))}
                          </span>
                        </li>
                      ))}
                    </ul>

                    <dl className="info-list">
                      {!isRequest &&
                        (Number(quote.discountAmount) > 0 || Number(quote.pointsDiscount) > 0) && (
                          <>
                            <div className="info-row">
                              <dt>Tạm tính</dt>
                              <dd>{fmtMoney(quote.subtotal)}</dd>
                            </div>
                            <div className="info-row">
                              <dt>Khuyến mãi &amp; điểm của khách</dt>
                              <dd>
                                -
                                {fmtMoney(
                                  (Number(quote.discountAmount) || 0) +
                                    (Number(quote.pointsDiscount) || 0),
                                )}
                              </dd>
                            </div>
                          </>
                        )}
                      <div className="info-row">
                        <dt>Hình thức thanh toán</dt>
                        <dd>
                          {quote.type === 'cod'
                            ? 'Tiền mặt trực tiếp (COD)'
                            : 'Chuyển khoản / Thanh toán Online'}
                        </dd>
                      </div>
                      <div className="info-row info-row--total">
                        <dt>Tổng báo giá</dt>
                        <dd>{fmtMoney(quote.total)}</dd>
                      </div>
                    </dl>

                    {quote.note && <p className="quote-card__note">{quote.note}</p>}
                  </>
                ) : (
                  <p className="info-card__empty">
                    Bấm <strong>Tạo báo giá điện tử</strong> khi đã kiểm tra thực tế và thống nhất
                    chi phí với khách hàng.
                  </p>
                )}
              </section>
            )}

            {/* Lưới thông tin chi tiết 2 cột */}
            <div className="detail-grid">
              <section className="info-card">
                <div className="workflow-card__head">
                  <h2 className="info-card__title">
                    {isRequest ? 'Thông tin sự cố' : 'Thông tin đơn dịch vụ'}
                  </h2>
                  {isRequest &&
                    (record.labelStatus === 'failed' || !record.category) &&
                    record.labelStatus !== 'calculating' && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={handleRetryLabel}
                        disabled={Boolean(busyAction)}
                      >
                        <i className="fa-solid fa-tag" aria-hidden="true" />
                        Gắn nhãn lại
                      </button>
                    )}
                </div>

                <dl className="info-list">
                  {isRequest ? (
                    <>
                      <div className="info-row">
                        <dt>Dịch vụ / Thiết bị</dt>
                        <dd>{firstValue(record.serviceName, record.device, '—')}</dd>
                      </div>
                      <div className="info-row">
                        <dt>Lịch hẹn</dt>
                        <dd>
                          {record.appointmentDate
                            ? `${record.appointmentDate}${
                                record.appointmentTime ? ` · ${record.appointmentTime}` : ''
                              }`
                            : fmtDate(record.createdAt) || '—'}
                        </dd>
                      </div>
                      <div className="info-row">
                        <dt>Giá dự kiến ban đầu</dt>
                        <dd>{totalAmount > 0 ? fmtMoney(totalAmount) : 'Thỏa thuận sau kiểm tra'}</dd>
                      </div>
                      <div className="info-row info-row--block">
                        <dt>Mô tả sự cố</dt>
                        <dd>{record.issue || '—'}</dd>
                      </div>
                      {record.notes && (
                        <div className="info-row info-row--block">
                          <dt>Ghi chú của khách</dt>
                          <dd>{record.notes}</dd>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="info-row">
                        <dt>Số lượng dịch vụ</dt>
                        <dd>{record.items?.length ?? 0} dịch vụ</dd>
                      </div>
                      <div className="info-row">
                        <dt>Hình thức ban đầu</dt>
                        <dd>
                          {record.paymentMethod === 'cod'
                            ? 'Tiền mặt (COD)'
                            : record.paymentMethod || 'Online'}
                        </dd>
                      </div>
                      <div className="info-row">
                        <dt>Giá trị đơn hiện tại</dt>
                        <dd>{fmtMoney(totalAmount)}</dd>
                      </div>
                      {record.note && (
                        <div className="info-row info-row--block">
                          <dt>Ghi chú của khách</dt>
                          <dd>{record.note}</dd>
                        </div>
                      )}
                    </>
                  )}
                </dl>

                {!isRequest && Array.isArray(record.items) && record.items.length > 0 && (
                  <ul className="order-items">
                    {record.items.map((item, idx) => (
                      <li key={item.productId || `${item.productName}-${idx}`} className="order-item">
                        <span className="order-item__thumb">
                          {item.productImage ? (
                            <img src={item.productImage} alt={item.productName || 'Dịch vụ'} />
                          ) : (
                            <i className="fa-solid fa-wrench" aria-hidden="true" />
                          )}
                        </span>
                        <div className="order-item__info">
                          <div className="order-item__name">
                            {firstValue(item.productName, item.name, 'Dịch vụ')}
                          </div>
                          <div className="order-item__meta">
                            {fmtMoney(item.price)} × {item.quantity ?? 1}
                          </div>
                        </div>
                        <strong className="order-item__total">
                          {fmtMoney(item.subtotal ?? item.price)}
                        </strong>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="info-card">
                <h2 className="info-card__title">Khách hàng &amp; Địa điểm</h2>

                <div className="info-assignee">
                  <span className="info-assignee__avatar" aria-hidden="true">
                    {customerName.charAt(0).toUpperCase()}
                  </span>
                  <div>
                    <strong>{customerName}</strong>
                    <span>
                      {record.repairmanName
                        ? `Thợ phụ trách: ${record.repairmanName}`
                        : 'Chưa có thợ nhận việc'}
                    </span>
                  </div>
                </div>

                <dl className="info-list">
                  <div className="info-row">
                    <dt>Số điện thoại</dt>
                    <dd>
                      {customerPhone ? (
                        <a href={`tel:${customerPhone.replace(/\s+/g, '')}`}>
                          <i className="fa-solid fa-phone" aria-hidden="true" /> {customerPhone}
                        </a>
                      ) : (
                        'Chưa có SĐT'
                      )}
                    </dd>
                  </div>

                  <div className="info-row info-row--block">
                    <dt>Địa chỉ thực hiện</dt>
                    <dd>
                      {customerAddress || '—'}
                      {mapsUrl && (
                        <div className="job-detail__map-link">
                          <a href={mapsUrl} target="_blank" rel="noreferrer">
                            <i className="fa-solid fa-map-location-dot" aria-hidden="true" />
                            Mở trên Google Maps
                          </a>
                        </div>
                      )}
                    </dd>
                  </div>

                  <div className="info-row">
                    <dt>Mã công việc</dt>
                    <dd className="info-mono">#{record.id}</dd>
                  </div>

                  {record.paidAt && (
                    <div className="info-row">
                      <dt>Thời gian thanh toán</dt>
                      <dd>{fmtDateTime(record.paidAt)}</dd>
                    </div>
                  )}

                  {record.completedAt && (
                    <div className="info-row">
                      <dt>Thời gian hoàn thành</dt>
                      <dd>{fmtDateTime(record.completedAt)}</dd>
                    </div>
                  )}
                </dl>
              </section>
            </div>

            {/* Quyết toán ví khi đã thanh toán / hoàn thành */}
            {settlement && (
              <section className="info-card">
                <div className="workflow-card__head">
                  <h2 className="info-card__title">Quyết toán vào ví thợ</h2>
                  <Link to="/repairman?tab=revenue" className="btn btn--ghost btn--sm">
                    <i className="fa-solid fa-wallet" aria-hidden="true" />
                    Xem Thu nhập &amp; Ví
                  </Link>
                </div>
                <dl className="info-list">
                  <div className="info-row">
                    <dt>
                      {settlement.method === 'cod' ? 'Thu tiền mặt (COD)' : 'Khách chuyển khoản'}
                    </dt>
                    <dd>{fmtMoney(settlement.gross)}</dd>
                  </div>
                  <div className="info-row">
                    <dt>Phí nền tảng ({settlement.commissionRate}%)</dt>
                    <dd>-{fmtMoney(settlement.commission)}</dd>
                  </div>
                  <div className="info-row info-row--total">
                    <dt>
                      {settlement.method === 'cod'
                        ? 'Ghi vào Ví nợ'
                        : 'Cộng vào Ví thu nhập'}
                    </dt>
                    <dd>
                      {settlement.method === 'cod'
                        ? fmtMoney(settlement.commission)
                        : fmtMoney(settlement.net)}
                    </dd>
                  </div>
                </dl>
              </section>
            )}
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
