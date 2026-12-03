import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import DashboardLayout from '../layouts/DashboardLayout.jsx'
import Field from '../components/Field.jsx'
import OtpInput from '../components/OtpInput.jsx'
import QuoteEditorForm from '../components/QuoteEditorForm.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { useAuth } from '../context/useAuth.js'
import { requestsApi } from '../lib/requests.js'
import { ordersApi } from '../lib/orders.js'
import { servicesApi } from '../lib/services.js'
import { walletApi } from '../lib/wallet.js'
import { otpApi } from '../lib/otp.js'
import { repairmanApi } from '../lib/repairman.js'
import { mlApi } from '../lib/ml.js'
import { fmtDate, fmtMoney } from '../lib/format.js'
import {
  consumeDemoPaymentNotice,
  demoPaymentNoticeText,
  rememberDemoPayment,
} from '../lib/paymentDemo.js'

const TABS = [
  { key: 'open', label: 'Việc cần nhận' },
  { key: 'mine', label: 'Việc của tôi' },
  { key: 'orders', label: 'Đơn dịch vụ' },
  { key: 'services', label: 'Dịch vụ' },
  { key: 'revenue', label: 'Thu nhập & Ví' },
]

const ORDER_STATUS = {
  pending: { label: 'Chờ nhận việc', cls: 'status--pending' },
  payment_verified: { label: 'Đã thanh toán', cls: 'status--assigned' },
  confirmed: { label: 'Đã xác nhận', cls: 'status--assigned' },
  on_the_way: { label: 'Đang trên đường tới', cls: 'status--in_progress' },
  arrived: { label: 'Đã tới nơi · đang kiểm tra', cls: 'status--in_progress' },
  quoted: { label: 'Đã gửi báo giá', cls: 'status--pending' },
  accepted: { label: 'Khách đã đồng ý báo giá', cls: 'status--assigned' },
  delivering: { label: 'Đang trên đường tới', cls: 'status--in_progress' },
  completed: { label: 'Đã hoàn thành', cls: 'status--done' },
  cancelled: { label: 'Đã hủy', cls: 'status--failed' },
}

const ELECTRONIC_PAYMENT_METHODS = ['online', 'momo', 'zalopay', 'stripe']

const CATEGORY_OPTIONS = [
  { value: 'electric', label: 'Sửa chữa điện' },
  { value: 'water', label: 'Sửa chữa nước' },
]

const REQUEST_CATEGORY_OPTIONS = [
  { value: 'all', label: 'Tất cả danh mục' },
  { value: 'electric', label: 'Điện' },
  { value: 'water', label: 'Nước' },
  { value: 'unknown', label: 'Chưa xác định' },
]

function RequestCategoryBadge({ request }) {
  if (request.labelStatus === 'calculating') {
    return <span className="status status--pending">Đang tính…</span>
  }
  if (request.category === 'electric') {
    return <span className="status status--assigned">Điện</span>
  }
  if (request.category === 'water') {
    return <span className="status status--in_progress">Nước</span>
  }
  return <span className="status status--failed">Chưa xác định</span>
}

const categoryLabel = (value) =>
  CATEGORY_OPTIONS.find((option) => option.value === value)?.label || 'Sửa chữa điện'

const emptyService = {
  title: '',
  category: 'electric',
  startingPrice: '',
  priceDisplay: '',
  responseTime: '',
  warranty: '',
  image: '',
  shortDesc: '',
  description: '',
  signs: '',
}

const textToLines = (value) =>
  String(value || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

function quoteStateText({ quote, paymentStatus, paymentMethod, status }) {
  const isCod = quote?.type === 'cod' || paymentMethod === 'cod'
  if (paymentStatus === 'paid') {
    if (status === 'done' || status === 'completed') {
      return isCod ? 'Đã thanh toán tiền mặt (COD)' : 'Đã thanh toán online'
    }
    return isCod
      ? 'Đã thu tiền mặt (COD) · Có thể hoàn thành'
      : 'Khách đã chuyển khoản · Có thể hoàn thành'
  }
  return isCod ? 'Chờ thanh toán tiền mặt (COD)' : 'Chờ khách thanh toán online'
}

export default function Repairman() {
  const { user } = useAuth()
  const location = useLocation()
  const initialMoMo = location.state?.momoResult
  const [searchParams, setSearchParams] = useSearchParams()
  const initialTab = searchParams.get('tab')
  const [activeTab, setActiveTabState] = useState(
    TABS.some((t) => t.key === initialTab) ? initialTab : 'open',
  )

  const setActiveTab = (nextTab) => {
    setActiveTabState(nextTab)
    if (nextTab === 'open') {
      setSearchParams({}, { replace: true })
    } else {
      setSearchParams({ tab: nextTab }, { replace: true })
    }
  }

  // Trạng thái sẵn sàng nhận việc
  const [available, setAvailable] = useState(false)
  const [availabilityBusy, setAvailabilityBusy] = useState(false)
  const [availabilityError, setAvailabilityError] = useState('')

  // Việc sửa chữa (requests)
  const [requests, setRequests] = useState([])
  const [requestsLoading, setRequestsLoading] = useState(true)
  const [requestsError, setRequestsError] = useState('')
  const [requestsNotice, setRequestsNotice] = useState('')
  const [busyRequestId, setBusyRequestId] = useState(null)
  const [requestCategory, setRequestCategory] = useState('all')
  const loadRequestsRef = useRef(null)

  // Đơn dịch vụ (orders)
  const [orders, setOrders] = useState([])
  const [ordersLoading, setOrdersLoading] = useState(true)
  const [ordersError, setOrdersError] = useState('')
  const [ordersNotice, setOrdersNotice] = useState('')
  const [busyOrderId, setBusyOrderId] = useState(null)
  const loadOrdersRef = useRef(null)

  // Báo giá điện tử dùng chung cho cả Yêu cầu sửa chữa & Đơn dịch vụ
  const [quoteTarget, setQuoteTarget] = useState(null) // { kind: 'request' | 'order', id }
  const [quoteType, setQuoteType] = useState('online')
  const [quoteItems, setQuoteItems] = useState([])
  const [quoteNote, setQuoteNote] = useState('')
  const [quoteBusy, setQuoteBusy] = useState(false)
  const [quoteError, setQuoteError] = useState('')

  // Doanh thu & 2 Ví (Ví thu nhập + Ví nợ)
  const [stats, setStats] = useState(null)
  const [statsError, setStatsError] = useState('')
  const [wallet, setWallet] = useState(null)
  const [walletError, setWalletError] = useState('')
  const [withdrawAmount, setWithdrawAmount] = useState('')
  const [withdrawBusy, setWithdrawBusy] = useState(false)
  const [withdrawNotice, setWithdrawNotice] = useState('')
  const [withdrawError, setWithdrawError] = useState('')
  const [withdrawOtp, setWithdrawOtp] = useState(null)
  const [withdrawCode, setWithdrawCode] = useState('')
  const [debtBusy, setDebtBusy] = useState(false)
  const [debtNotice, setDebtNotice] = useState(() =>
    initialMoMo?.status === 'success'
      ? `Đã nạp ${fmtMoney(initialMoMo.amount || 0)} vào Ví nợ qua MoMo thành công.`
      : '',
  )
  const [debtError, setDebtError] = useState('')
  const [debtTopupAmount, setDebtTopupAmount] = useState('')
  const [debtTopupBusy, setDebtTopupBusy] = useState(false)
  const [debtTopupError, setDebtTopupError] = useState(() =>
    initialMoMo?.status === 'cancelled' || initialMoMo?.status === 'failed'
      ? initialMoMo.message || 'Giao dịch nạp Ví nợ qua MoMo đã bị hủy hoặc chưa hoàn tất.'
      : '',
  )

  // Dịch vụ của thợ
  const [services, setServices] = useState([])
  const [servicesLoading, setServicesLoading] = useState(true)
  const [servicesError, setServicesError] = useState('')
  const [serviceForm, setServiceForm] = useState(emptyService)
  const [editingId, setEditingId] = useState(null)
  const [serviceBusy, setServiceBusy] = useState(false)
  const [busyServiceId, setBusyServiceId] = useState(null)
  const [serviceNotice, setServiceNotice] = useState('')
  const [serviceFormError, setServiceFormError] = useState('')

  const loadAvailability = async () => {
    try {
      const data = await repairmanApi.availability()
      const value = data?.availability?.available ?? data?.available
      setAvailable(Boolean(value))
      setAvailabilityError('')
    } catch {
      setAvailabilityError('Chưa tải được trạng thái sẵn sàng.')
    }
  }

  const loadRequests = async (silent = false) => {
    if (!silent) {
      setRequestsLoading(true)
      setRequestsError('')
    }
    try {
      const data = await requestsApi.list()
      setRequests(data.requests || [])
    } catch (loadError) {
      if (!silent) setRequestsError(loadError.message)
    } finally {
      if (!silent) setRequestsLoading(false)
    }
  }

  const loadOrders = async (silent = false) => {
    if (!silent) {
      setOrdersLoading(true)
      setOrdersError('')
    }
    try {
      const data = await ordersApi.list()
      setOrders(data.orders || [])
    } catch (loadError) {
      if (!silent) setOrdersError(loadError.message)
    } finally {
      if (!silent) setOrdersLoading(false)
    }
  }

  const loadRevenue = async () => {
    const [statsResult, walletResult] = await Promise.allSettled([
      repairmanApi.stats(),
      walletApi.current(),
    ])

    if (statsResult.status === 'fulfilled') {
      setStats(statsResult.value?.stats ?? statsResult.value ?? null)
      setStatsError('')
    } else {
      setStats(null)
      setStatsError('Chưa có số liệu doanh thu.')
    }

    if (walletResult.status === 'fulfilled') {
      setWallet(walletResult.value?.wallet ?? null)
      setWalletError('')
    } else {
      setWallet(null)
      setWalletError(walletResult.reason?.message || 'Chưa tải được ví.')
    }
  }

  const loadServices = async () => {
    setServicesLoading(true)
    setServicesError('')
    try {
      const data = await servicesApi.list({ ownerUid: 'mine' })
      setServices(data.services || [])
    } catch (loadError) {
      setServicesError(loadError.message)
    } finally {
      setServicesLoading(false)
    }
  }

  useEffect(() => {
    loadAvailability()
    loadRequests()
    loadOrders()
    loadRevenue()
    loadServices()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Thanh toán demo: hiện thông báo khi thợ quay lại từ cổng MoMo.
  useEffect(() => {
    const demo = consumeDemoPaymentNotice()
    if (demo) {
      setDebtNotice(demoPaymentNoticeText(demo))
      loadRevenue()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Quay lại từ cổng thanh toán (bfcache): cập nhật ví/doanh thu và danh sách việc.
  useEffect(() => {
    const onPageShow = (event) => {
      if (!event.persisted) return
      loadRevenue()
      loadRequests()
      loadOrders()
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    loadRequestsRef.current = loadRequests
    loadOrdersRef.current = loadOrders
  })

  const hasCalculatingRequests = requests.some(
    (item) => item.labelStatus === 'calculating',
  )

  useEffect(() => {
    if (!hasCalculatingRequests) return undefined
    const id = setInterval(() => loadRequestsRef.current?.(true), 4000)
    return () => clearInterval(id)
  }, [hasCalculatingRequests])

  // Tự đồng bộ ngầm mỗi 6s để khi khách hoàn tất thanh toán, nút Hoàn thành tự mở khóa.
  useEffect(() => {
    if (!['open', 'mine', 'orders', 'revenue'].includes(activeTab)) return undefined
    const id = setInterval(() => {
      loadRequestsRef.current?.(true)
      loadOrdersRef.current?.(true)
    }, 6000)
    return () => clearInterval(id)
  }, [activeTab])

  const toggleAvailability = async () => {
    const next = !available
    setAvailabilityBusy(true)
    setAvailabilityError('')
    try {
      await repairmanApi.setAvailability(next)
      setAvailable(next)
    } catch (toggleError) {
      setAvailabilityError(toggleError.message || 'Không cập nhật được trạng thái.')
    } finally {
      setAvailabilityBusy(false)
    }
  }

  const doRequestAction = async (id, body) => {
    setBusyRequestId(id)
    setRequestsError('')
    setRequestsNotice('')
    try {
      await requestsApi.update(id, body)
      await loadRequests(true)
      if (body?.action === 'accept') {
        setActiveTab('mine')
        setRequestsNotice('Đã nhận việc. Khách hàng đã thấy tên thợ phụ trách.')
      } else if (body?.status === 'done') {
        await loadRevenue()
        setRequestsNotice('Đã hoàn thành yêu cầu sửa chữa và cập nhật ví.')
      }
    } catch (actionError) {
      setRequestsError(actionError.message)
    } finally {
      setBusyRequestId(null)
    }
  }

  const confirmRequestCod = async (id) => {
    setBusyRequestId(id)
    setRequestsError('')
    setRequestsNotice('')
    try {
      await requestsApi.codPay(id)
      await loadRequests(true)
      setRequestsNotice('Đã ghi nhận thu tiền mặt (COD). Bạn có thể bấm Hoàn thành.')
    } catch (actionError) {
      setRequestsError(actionError.message)
    } finally {
      setBusyRequestId(null)
    }
  }

  const retryRequestLabel = async (id) => {
    setRequestsError('')
    try {
      await mlApi.retryLabel(id)
      await loadRequests(true)
    } catch (retryError) {
      setRequestsError(retryError.message)
    }
  }

  const doOrderAction = async (id, action) => {
    setBusyOrderId(id)
    setOrdersError('')
    setOrdersNotice('')
    try {
      if (action === 'cancel') {
        await ordersApi.cancel(id)
      } else {
        await ordersApi.updateStatus(id, action)
      }
      await loadOrders(true)
      if (action === 'completed') {
        await loadRevenue()
        setOrdersNotice('Đã hoàn thành đơn dịch vụ và cập nhật ví.')
      }
    } catch (actionError) {
      setOrdersError(actionError.message)
    } finally {
      setBusyOrderId(null)
    }
  }

  const confirmOrderCod = async (id) => {
    setBusyOrderId(id)
    setOrdersError('')
    setOrdersNotice('')
    try {
      await ordersApi.codPay(id)
      await loadOrders(true)
      setOrdersNotice('Đã ghi nhận thu tiền mặt (COD). Bạn có thể bấm Hoàn thành.')
    } catch (actionError) {
      setOrdersError(actionError.message)
    } finally {
      setBusyOrderId(null)
    }
  }

  /** Danh sách nút thao tác cho 1 yêu cầu sửa chữa. */
  const requestActionsFor = (request, busy = busyRequestId === request.id) => {
    const mine = request.repairmanUid === uid
    const quote = request.quote
    const isPaid = request.paymentStatus === 'paid'
    const walletLocked = Boolean(stats?.walletLocked)
    const canRetry =
      (request.labelStatus === 'failed' || !request.category) &&
      request.labelStatus !== 'calculating'
    const canArrive = mine && request.status === 'assigned'
    const canQuote =
      mine && ['assigned', 'in_progress', 'quoted'].includes(request.status) && !isPaid
    const showComplete = mine && request.status === 'quoted'
    const canConfirmCod =
      mine && request.status === 'quoted' && quote?.type === 'cod' && !isPaid

    const actions = []

    if (canRetry) {
      actions.push({
        key: 'retry',
        label: 'Gắn nhãn lại',
        className: 'btn btn--ghost btn--sm',
        onClick: () => retryRequestLabel(request.id),
      })
    }

    if (request.status === 'pending') {
      actions.push({
        key: 'accept',
        label: walletLocked ? 'Ví đang khóa' : 'Nhận việc',
        busyLabel: 'Đang nhận…',
        className: 'btn btn--primary btn--sm',
        onClick: () => doRequestAction(request.id, { action: 'accept' }),
        disabled: busy || walletLocked,
        title: walletLocked
          ? 'Ví nợ đã chạm hạn mức — thanh toán ví nợ để nhận việc mới.'
          : undefined,
      })
    }

    if (canArrive) {
      actions.push({
        key: 'arrive',
        label: 'Đã tới nơi kiểm tra',
        busyLabel: 'Đang xử lý…',
        className: 'btn btn--outline btn--sm',
        onClick: () => doRequestAction(request.id, { action: 'status', status: 'in_progress' }),
        disabled: busy,
      })
    }

    if (canQuote) {
      actions.push({
        key: 'quote',
        label: request.status === 'quoted' ? 'Sửa báo giá' : 'Tạo báo giá điện tử',
        icon: 'fa-file-invoice-dollar',
        className: 'btn btn--outline btn--sm',
        onClick: () => openQuoteEditor('request', request),
        disabled: busy,
      })
    }

    if (canConfirmCod) {
      actions.push({
        key: 'cod',
        label: 'Đã thu tiền mặt (COD)',
        icon: 'fa-money-bill-wave',
        className: 'btn btn--outline btn--sm',
        onClick: () => confirmRequestCod(request.id),
        disabled: busy,
      })
    }

    if (showComplete) {
      actions.push({
        key: 'complete',
        label: 'Hoàn thành',
        busyLabel: 'Đang xử lý…',
        className: 'btn btn--primary btn--sm',
        onClick: () => doRequestAction(request.id, { action: 'status', status: 'done' }),
        disabled: busy || !isPaid,
        title: !isPaid
          ? quote?.type === 'cod'
            ? 'Nút Hoàn thành chỉ mở khóa sau khi hoàn tất thanh toán COD.'
            : 'Chờ khách chuyển khoản thanh toán online.'
          : undefined,
      })
    }

    return actions
  }

  /** Danh sách nút thao tác cho 1 đơn dịch vụ (dùng chung cho thẻ và hộp thoại chi tiết). */
  const orderActionsFor = (order, busy = busyOrderId === order.id) => {
    const mine = order.repairmanUid === uid
    const walletLocked = Boolean(stats?.walletLocked)
    const claimable =
      !order.repairmanUid &&
      ['pending', 'payment_verified', 'confirmed'].includes(order.status)
    const canStart =
      mine && ['pending', 'payment_verified', 'confirmed'].includes(order.status)
    const canArrive = mine && ['on_the_way', 'delivering'].includes(order.status)
    const isPaid = order.paymentStatus === 'paid'
    const canQuote = mine && ['arrived', 'quoted'].includes(order.status) && !isPaid
    const isCodQuote = order.quote?.type === 'cod' || order.paymentMethod === 'cod'
    const canConfirmCod =
      mine && ['quoted', 'accepted'].includes(order.status) && isCodQuote && !isPaid
    const canFinish = mine && ['quoted', 'accepted', 'delivering'].includes(order.status)
    const waitingPayment =
      ['quoted', 'accepted'].includes(order.status) &&
      (Boolean(order.quote) || ELECTRONIC_PAYMENT_METHODS.includes(order.paymentMethod)) &&
      !isPaid
    const canCancel = mine && !['completed', 'cancelled'].includes(order.status)

    const actions = []

    if (claimable) {
      actions.push({
        key: 'claim',
        label: walletLocked ? 'Ví đang khóa' : 'Nhận đơn',
        busyLabel: 'Đang xử lý…',
        className: 'btn btn--primary btn--sm',
        onClick: () => doOrderAction(order.id, 'on_the_way'),
        disabled: busy || walletLocked,
        title: walletLocked
          ? 'Ví nợ đã chạm hạn mức — thanh toán ví nợ để nhận đơn mới.'
          : undefined,
      })
    }

    if (canStart) {
      actions.push({
        key: 'start',
        label: 'Bắt đầu đi tới',
        busyLabel: 'Đang xử lý…',
        className: 'btn btn--primary btn--sm',
        onClick: () => doOrderAction(order.id, 'on_the_way'),
        disabled: busy,
      })
    }

    if (canArrive) {
      actions.push({
        key: 'arrive',
        label: 'Đã tới nơi',
        busyLabel: 'Đang xử lý…',
        className: 'btn btn--primary btn--sm',
        onClick: () => doOrderAction(order.id, 'arrived'),
        disabled: busy,
      })
    }

    if (canQuote) {
      actions.push({
        key: 'quote',
        label:
          order.status === 'quoted' ? 'Sửa báo giá' : 'Hoàn tất kiểm tra & báo giá',
        icon: 'fa-file-invoice-dollar',
        className: 'btn btn--outline btn--sm',
        onClick: () => openQuoteEditor('order', order),
        disabled: busy,
      })
    }

    if (canConfirmCod) {
      actions.push({
        key: 'cod',
        label: 'Đã thu tiền mặt (COD)',
        icon: 'fa-money-bill-wave',
        className: 'btn btn--outline btn--sm',
        onClick: () => confirmOrderCod(order.id),
        disabled: busy,
      })
    }

    if (canFinish) {
      actions.push({
        key: 'complete',
        label: 'Hoàn thành',
        busyLabel: 'Đang xử lý…',
        className: 'btn btn--primary btn--sm',
        onClick: () => doOrderAction(order.id, 'completed'),
        disabled: busy || waitingPayment,
        title: waitingPayment
          ? isCodQuote
            ? 'Nút Hoàn thành chỉ mở khóa sau khi hoàn tất thanh toán COD.'
            : 'Khách chưa thanh toán online.'
          : undefined,
      })
    }

    if (canCancel) {
      actions.push({
        key: 'cancel',
        label: 'Hủy đơn',
        className: 'btn btn--danger-ghost btn--sm',
        onClick: () => doOrderAction(order.id, 'cancel'),
        disabled: busy,
      })
    }

    return actions
  }

  const openQuoteEditor = (kind, record) => {
    const existingItems = record.quote?.items?.length
      ? record.quote.items
      : [
          {
            name:
              kind === 'request'
                ? record.serviceName || record.device || 'Công sửa chữa thực tế'
                : record.items?.[0]?.productName || 'Công sửa chữa',
            quantity: 1,
            unitPrice:
              kind === 'request'
                ? Number(record.finalAmount ?? record.estimatedPrice) || 0
                : Number(record.finalAmount ?? record.totalAmount) || 0,
          },
        ]

    const defaultType =
      record.quote?.type === 'cod' || record.paymentMethod === 'cod' ? 'cod' : 'online'

    setQuoteTarget({ kind, id: record.id })
    setQuoteType(defaultType)
    setQuoteItems(
      existingItems.map((item) => ({
        name: item.name || item.productName || '',
        quantity: String(item.quantity ?? 1),
        unitPrice: String(item.unitPrice ?? item.price ?? 0),
      })),
    )
    setQuoteNote(record.quote?.note || '')
    setQuoteError('')
  }

  const closeQuoteEditor = () => {
    setQuoteTarget(null)
    setQuoteType('online')
    setQuoteItems([])
    setQuoteNote('')
    setQuoteError('')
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

  const submitQuote = async (event) => {
    event.preventDefault()
    if (!quoteTarget || quoteBusy) return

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
    try {
      const payload = {
        type: quoteType,
        items,
        note: quoteNote.trim(),
      }
      if (quoteTarget.kind === 'request') {
        await requestsApi.createQuote(quoteTarget.id, payload)
        closeQuoteEditor()
        await loadRequests(true)
        setRequestsNotice(
          quoteType === 'online'
            ? 'Đã gửi báo giá điện tử (Thanh toán Online) cho khách.'
            : 'Đã gửi báo giá điện tử (COD). Nút Hoàn thành sẽ mở khóa sau khi thanh toán COD hoàn tất.',
        )
      } else {
        await ordersApi.createQuote(quoteTarget.id, payload)
        closeQuoteEditor()
        await loadOrders(true)
        setOrdersNotice(
          quoteType === 'online'
            ? 'Đã gửi báo giá điện tử (Thanh toán Online) cho khách.'
            : 'Đã gửi báo giá điện tử (COD). Nút Hoàn thành sẽ mở khóa sau khi thanh toán COD hoàn tất.',
        )
      }
    } catch (quoteFailure) {
      setQuoteError(quoteFailure.message || 'Không gửi được báo giá.')
    } finally {
      setQuoteBusy(false)
    }
  }

  const handleSettleDebtFromIncome = async () => {
    if (debtBusy) return
    setDebtBusy(true)
    setDebtError('')
    setDebtNotice('')
    try {
      const result = await walletApi.settleDebt()
      if (result?.wallet) setWallet(result.wallet)
      await loadRevenue()
      setDebtNotice(
        `Đã thanh toán ${fmtMoney(result?.paidAmount ?? 0)} vào Ví nợ từ Ví thu nhập.`,
      )
    } catch (err) {
      setDebtError(err?.message || 'Không thể thanh toán ví nợ.')
    } finally {
      setDebtBusy(false)
    }
  }

  const submitDebtTopup = async (event) => {
    event.preventDefault()
    if (debtTopupBusy) return
    const currentDebt = Math.max(0, Math.round(Number(wallet?.debtBalance ?? stats?.debtBalance ?? 0)))
    if (currentDebt <= 0) {
      setDebtTopupError('Ví nợ hiện đang bằng 0 ₫, không có khoản nợ cần nạp.')
      return
    }

    const raw = debtTopupAmount.trim()
    const amount = raw ? Math.round(Number(raw)) : currentDebt
    if (!Number.isFinite(amount) || amount <= 0) {
      setDebtTopupError('Vui lòng nhập số tiền nạp hợp lệ.')
      return
    }
    if (amount > currentDebt) {
      setDebtTopupError(`Số tiền nạp không được vượt quá dư nợ hiện tại (${fmtMoney(currentDebt)}).`)
      return
    }

    setDebtTopupBusy(true)
    setDebtTopupError('')
    try {
      const result = await walletApi.topupDebtMoMo(amount, 'Nap tien thanh toan vi no tho')
      const url = result?.payUrl || result?.momoUrl || ''
      if (url) {
        // Chuyển thẳng sang cổng MoMo Sandbox thật để thanh toán.
        rememberDemoPayment(result)
        window.location.href = url
      } else {
        await loadRevenue()
        setDebtTopupError('Không nhận được liên kết thanh toán MoMo. Vui lòng thử lại.')
      }
    } catch (err) {
      setDebtTopupError(err?.message || 'Không tạo được phiên thanh toán MoMo.')
    } finally {
      setDebtTopupBusy(false)
    }
  }

  const submitWithdraw = async (event) => {
    event.preventDefault()
    const amount = Number(withdrawAmount)
    const incomeBalance = Number(wallet?.incomeBalance ?? wallet?.balance ?? 0)
    if (!Number.isFinite(amount) || amount <= 0) {
      setWithdrawError('Vui lòng nhập số tiền hợp lệ.')
      return
    }
    if (wallet && amount > incomeBalance) {
      setWithdrawError('Số dư ví thu nhập không đủ để rút.')
      return
    }

    if (!withdrawOtp) {
      setWithdrawBusy(true)
      setWithdrawError('')
      setWithdrawNotice('')
      try {
        const challenge = await otpApi.request('withdraw')
        setWithdrawOtp(challenge)
        setWithdrawCode('')
        setWithdrawNotice(
          `Mã xác thực đã được gửi tới ${
            challenge.maskedEmail || 'email của bạn'
          }. Nhập mã để hoàn tất rút tiền.`,
        )
      } catch (requestError) {
        setWithdrawError(requestError.message || 'Không gửi được mã xác thực.')
      } finally {
        setWithdrawBusy(false)
      }
      return
    }

    if (withdrawCode.replace(/\D/g, '').length !== 6) {
      setWithdrawError('Vui lòng nhập đủ 6 chữ số xác thực.')
      return
    }

    setWithdrawBusy(true)
    setWithdrawError('')
    setWithdrawNotice('')
    try {
      const result = await walletApi.withdraw(
        amount,
        withdrawOtp.challengeId,
        withdrawCode,
      )
      setWallet(result?.wallet ?? wallet)
      setWithdrawAmount('')
      setWithdrawOtp(null)
      setWithdrawCode('')
      setWithdrawNotice('Đã rút tiền thành công từ Ví thu nhập.')
      await loadRevenue()
    } catch (withdrawFailure) {
      setWithdrawError(withdrawFailure.message)
    } finally {
      setWithdrawBusy(false)
    }
  }

  const handleResendWithdrawOtp = async () => {
    if (withdrawBusy) return
    setWithdrawBusy(true)
    setWithdrawError('')
    setWithdrawNotice('')
    try {
      const challenge = await otpApi.request('withdraw')
      setWithdrawOtp(challenge)
      setWithdrawCode('')
      setWithdrawNotice(
        `Đã gửi lại mã tới ${challenge.maskedEmail || 'email của bạn'}.`,
      )
    } catch (requestError) {
      setWithdrawError(requestError.message || 'Không gửi lại được mã xác thực.')
    } finally {
      setWithdrawBusy(false)
    }
  }

  const setServiceField = (name, value) =>
    setServiceForm((prev) => ({ ...prev, [name]: value }))

  const resetServiceForm = () => {
    setServiceForm(emptyService)
    setEditingId(null)
    setServiceFormError('')
  }

  const submitService = async (event) => {
    event.preventDefault()

    if (!serviceForm.title.trim()) {
      setServiceFormError('Vui lòng nhập tên dịch vụ.')
      return
    }
    if (!Number(serviceForm.startingPrice) || Number(serviceForm.startingPrice) <= 0) {
      setServiceFormError('Vui lòng nhập giá khởi điểm hợp lệ (lớn hơn 0).')
      return
    }

    const price = Number(serviceForm.startingPrice)
    const payload = {
      title: serviceForm.title.trim(),
      category: serviceForm.category,
      categoryName: categoryLabel(serviceForm.category),
      startingPrice: price,
      priceDisplay: serviceForm.priceDisplay.trim() || `Từ ${fmtMoney(price)}`,
      responseTime: serviceForm.responseTime.trim(),
      warranty: serviceForm.warranty.trim(),
      image: serviceForm.image.trim(),
      shortDesc: serviceForm.shortDesc.trim(),
      description: serviceForm.description.trim(),
      signs: textToLines(serviceForm.signs),
    }

    setServiceBusy(true)
    setServiceFormError('')
    setServiceNotice('')
    try {
      if (editingId) {
        await servicesApi.update(editingId, payload)
        setServiceNotice('Đã cập nhật dịch vụ.')
      } else {
        await servicesApi.create(payload)
        setServiceNotice('Đã thêm dịch vụ mới.')
      }
      resetServiceForm()
      await loadServices()
    } catch (submitError) {
      setServiceFormError(submitError.message)
    } finally {
      setServiceBusy(false)
    }
  }

  const startEditService = (service) => {
    setEditingId(service.id)
    setServiceForm({
      title: service.title || '',
      category: service.category || 'electric',
      startingPrice: String(service.startingPrice ?? ''),
      priceDisplay: service.priceDisplay || '',
      responseTime: service.responseTime || '',
      warranty: service.warranty || '',
      image: service.image || '',
      shortDesc: service.shortDesc || '',
      description: service.description || '',
      signs: Array.isArray(service.signs)
        ? service.signs
            .map((sign) =>
              sign && typeof sign === 'object' ? sign.text ?? sign.label ?? '' : String(sign),
            )
            .filter(Boolean)
            .join('\n')
        : '',
    })
    setServiceFormError('')
    setServiceNotice('')
  }

  const removeService = async (service) => {
    if (!window.confirm(`Bạn có chắc muốn xoá dịch vụ "${service.title}"?`)) return

    setBusyServiceId(service.id)
    setServiceFormError('')
    setServiceNotice('')
    try {
      await servicesApi.remove(service.id)
      if (editingId === service.id) resetServiceForm()
      setServiceNotice('Đã xoá dịch vụ.')
      await loadServices()
    } catch (removeError) {
      setServiceFormError(removeError.message)
    } finally {
      setBusyServiceId(null)
    }
  }

  const uid = user?.uid
  const visibleRequests = requests.filter((request) => {
    const assigned =
      request.repairmanUid === uid ||
      (!request.repairmanUid && request.status === 'pending')
    if (!assigned) return false
    if (requestCategory === 'all') return true
    if (requestCategory === 'unknown') {
      return !request.category || request.category === 'unknown'
    }
    return request.category === requestCategory
  })
  const openRequests = visibleRequests.filter((request) => request.status === 'pending')
  const myRequests = visibleRequests.filter((request) => request.status !== 'pending')

  const visibleOrders = orders.filter(
    (order) =>
      order.repairmanUid === uid ||
      (!order.repairmanUid &&
        ['pending', 'payment_verified', 'confirmed'].includes(order.status)),
  )
  const completedOrders = visibleOrders.filter((order) => order.status === 'completed')
  const completedRequests = myRequests.filter((request) => request.status === 'done')

  const incomeBalance = Number(wallet?.incomeBalance ?? stats?.incomeBalance ?? 0)
  const debtBalance = Number(wallet?.debtBalance ?? stats?.debtBalance ?? 0)
  const debtLimit = Number(stats?.debtLimit ?? 0)

  const tabCounts = {
    open: openRequests.length,
    mine: myRequests.length,
    orders: visibleOrders.length,
    services: services.length,
  }

  return (
    <DashboardLayout roleLabel="Thợ sửa chữa">
      <div className="page">
        <header className="dash-head">
          <div className="dash-head__text">
            <h1>
              Xin chào
              {user?.displayName
                ? `, ${user.displayName.trim().split(' ').slice(-1)[0]}`
                : ''}
            </h1>
            <p>Nhận việc, kiểm tra thực tế, báo giá điện tử và quản lý ví thu nhập / ví nợ.</p>
          </div>

          <div className="dash-head__actions">
            <button
              type="button"
              className={`btn btn--sm ${available ? 'btn--primary' : 'btn--outline'}`}
              onClick={toggleAvailability}
              disabled={availabilityBusy}
            >
              <i
                className={`fa-solid ${
                  availabilityBusy
                    ? 'fa-spinner fa-spin'
                    : available
                      ? 'fa-circle-check'
                      : 'fa-power-off'
                }`}
                aria-hidden="true"
              />
              {availabilityBusy
                ? 'Đang lưu…'
                : available
                  ? 'Đang nhận việc'
                  : 'Tạm nghỉ'}
            </button>
          </div>
        </header>

        {availabilityError && (
          <div className="alert alert--error" role="alert">
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
            <span>{availabilityError}</span>
          </div>
        )}

        {debtBalance > 0 && activeTab !== 'revenue' && (
          <div
            className={`alert ${stats?.walletLocked ? 'alert--error' : 'alert--info'} repairman-debt-banner`}
            role="status"
          >
            <span>
              <i
                className={`fa-solid ${stats?.walletLocked ? 'fa-lock' : 'fa-wallet'}`}
                aria-hidden="true"
                style={{ marginRight: 8 }}
              />
              {stats?.walletLocked
                ? `Ví nợ đang là ${fmtMoney(debtBalance)} (chạm hạn mức ${fmtMoney(debtLimit)}), tài khoản tạm khóa nhận việc mới.`
                : `Bạn đang có dư nợ Ví nợ ${fmtMoney(debtBalance)} từ các đơn COD.`}
            </span>
            <button
              type="button"
              className="btn btn--momo btn--sm"
              onClick={() => setActiveTab('revenue')}
            >
              <i className="fa-solid fa-qrcode" aria-hidden="true" />
              Nạp Ví nợ (MoMo)
            </button>
          </div>
        )}

        <div className="dash-tabs">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={activeTab === tab.key ? 'dash-tabs__item is-active' : 'dash-tabs__item'}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label}
              {tabCounts[tab.key] !== undefined && (
                <span className="dash-tabs__count">{tabCounts[tab.key]}</span>
              )}
            </button>
          ))}
        </div>

        {(activeTab === 'open' || activeTab === 'mine') && (
          <>
            {requestsNotice && (
              <div className="alert alert--success" role="status">
                <i className="fa-solid fa-circle-check" aria-hidden="true" />
                <span>{requestsNotice}</span>
              </div>
            )}
            {requestsError && (
              <div className="alert alert--error" role="alert">
                <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                <span>{requestsError}</span>
              </div>
            )}

            <div className="toolbar">
              <select
                className="admin-select"
                value={requestCategory}
                onChange={(event) => setRequestCategory(event.target.value)}
                aria-label="Lọc theo danh mục"
              >
                {REQUEST_CATEGORY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <span className="toolbar__spacer" />
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => loadRequests(false)}
                disabled={requestsLoading}
              >
                <i
                  className={`fa-solid ${
                    requestsLoading ? 'fa-spinner fa-spin' : 'fa-rotate'
                  }`}
                  aria-hidden="true"
                />
                Làm mới
              </button>
            </div>

            {requestsLoading ? (
              <section className="card">
                <p className="card__empty">Đang tải danh sách…</p>
              </section>
            ) : (
              <ul className="req-list">
                {(activeTab === 'open' ? openRequests : myRequests).map((request) => {
                  const price = Number(request.finalAmount ?? request.estimatedPrice) || 0
                  const busy = busyRequestId === request.id
                  const quote = request.quote
                  const detailPath = `/repairman/requests/${encodeURIComponent(request.id)}`

                  return (
                    <li key={request.id} className="job job--interactive">
                      <Link
                        to={detailPath}
                        state={{ fromTab: activeTab }}
                        className="job__link"
                      >
                        <div className="job__top">
                          <div className="job__title">
                            <strong className="job__code">#{request.id}</strong>
                            <span className="job__service">
                              {request.serviceName || request.device || 'Yêu cầu sửa chữa'}
                            </span>
                          </div>
                          <div className="job__badges">
                            <RequestCategoryBadge request={request} />
                            <StatusBadge status={request.status} />
                          </div>
                        </div>

                        <ul className="job__meta">
                          <li>
                            <i className="fa-solid fa-location-dot" aria-hidden="true" />
                            <span>{request.address || '—'}</span>
                          </li>
                          <li>
                            <i className="fa-solid fa-clock" aria-hidden="true" />
                            <span>
                              {request.appointmentTime
                                ? `Hẹn ${request.appointmentDate} · ${request.appointmentTime}`
                                : `Gửi ${fmtDate(request.createdAt)}`}
                            </span>
                          </li>
                          <li>
                            <i className="fa-solid fa-phone" aria-hidden="true" />
                            <span>
                              {request.customerName || '—'} ·{' '}
                              {request.phone || request.customerPhone || 'Chưa có SĐT'}
                            </span>
                          </li>
                          {price > 0 && (
                            <li>
                              <i className="fa-solid fa-tag" aria-hidden="true" />
                              <span>
                                <strong>{fmtMoney(price)}</strong>
                              </span>
                            </li>
                          )}
                        </ul>

                        {quote && (
                          <div className="quote-summary">
                            <div className="quote-summary__main">
                              <span className="quote-summary__label">
                                Báo giá điện tử ({quote.type === 'cod' ? 'COD' : 'Online'}) ·{' '}
                                {quote.items?.length ?? 0} hạng mục
                              </span>
                              <strong>{fmtMoney(quote.total)}</strong>
                            </div>
                            <span className="quote-summary__state">
                              {quoteStateText({
                                quote,
                                paymentStatus: request.paymentStatus,
                                paymentMethod: request.paymentMethod,
                                status: request.status,
                              })}
                            </span>
                          </div>
                        )}

                        {request.status === 'done' && request.settlement && (
                          <div className="quote-summary">
                            <div className="quote-summary__main">
                              <span className="quote-summary__label">
                                {request.settlement.method === 'cod'
                                  ? `Thu tiền mặt ${fmtMoney(request.settlement.gross)} · Phí web (${request.settlement.commissionRate}%)`
                                  : `Khách chuyển khoản ${fmtMoney(request.settlement.gross)} · Phí web (${request.settlement.commissionRate}%)`}
                              </span>
                              <strong>
                                {request.settlement.method === 'cod'
                                  ? `+${fmtMoney(request.settlement.commission)} vào Ví nợ`
                                  : `+${fmtMoney(request.settlement.net)} vào Ví thu nhập`}
                              </strong>
                            </div>
                          </div>
                        )}
                      </Link>

                      <div className="job__foot">
                        <span className="job__note">
                          {request.repairmanName
                            ? `Phụ trách: ${request.repairmanName}`
                            : 'Chưa có thợ nhận'}
                        </span>
                        <div className="job__actions">
                          <Link
                            className="btn btn--outline btn--sm"
                            to={detailPath}
                            state={{ fromTab: activeTab }}
                          >
                            Chi tiết
                            <i className="fa-solid fa-chevron-right" aria-hidden="true" />
                          </Link>
                          {requestActionsFor(request, busy).map((action) => (
                            <button
                              key={action.key}
                              className={action.className}
                              type="button"
                              onClick={action.onClick}
                              disabled={action.disabled}
                              title={action.title}
                            >
                              {action.icon && (
                                <i className={`fa-solid ${action.icon}`} aria-hidden="true" />
                              )}
                              {busy && action.busyLabel ? action.busyLabel : action.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {quoteTarget?.kind === 'request' &&
                        quoteTarget.id === request.id && (
                        <QuoteEditorForm
                          idPrefix={`req-${request.id}`}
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
                          onClose={closeQuoteEditor}
                          onSubmit={submitQuote}
                          category={request.category}
                          commissionRate={stats?.commissionRate}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            )}

            {!requestsLoading &&
              (activeTab === 'open' ? openRequests : myRequests).length === 0 && (
                <div className="card">
                  <div className="empty-block">
                    <span className="empty-block__icon">
                      <i className="fa-solid fa-wrench" aria-hidden="true" />
                    </span>
                    <p>
                      {activeTab === 'open'
                        ? 'Hiện không có yêu cầu mới nào.'
                        : 'Bạn chưa nhận việc nào.'}
                    </p>
                  </div>
                </div>
              )}
          </>
        )}

        {activeTab === 'orders' && (
          <section className="card">
            <div className="toolbar">
              <h2 className="card__title">Đơn dịch vụ ({visibleOrders.length})</h2>
              <span className="toolbar__spacer" />
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => loadOrders(false)}
                disabled={ordersLoading}
              >
                <i
                  className={`fa-solid ${
                    ordersLoading ? 'fa-spinner fa-spin' : 'fa-rotate'
                  }`}
                  aria-hidden="true"
                />
                Làm mới
              </button>
            </div>

            {ordersNotice && (
              <div className="alert alert--success" role="status">
                <i className="fa-solid fa-circle-check" aria-hidden="true" />
                <span>{ordersNotice}</span>
              </div>
            )}
            {ordersError && (
              <div className="alert alert--error" role="alert">
                <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                <span>{ordersError}</span>
              </div>
            )}

            {ordersLoading ? (
              <p className="card__empty">Đang tải danh sách đơn hàng…</p>
            ) : visibleOrders.length === 0 ? (
              <div className="empty-block">
                <span className="empty-block__icon">
                  <i className="fa-solid fa-receipt" aria-hidden="true" />
                </span>
                <p>Chưa có đơn hàng nào cần xử lý.</p>
              </div>
            ) : (
              <ul className="req-list">
                {visibleOrders.map((order) => {
                  const statusInfo = ORDER_STATUS[order.status] || {
                    label: order.status,
                    cls: 'status--pending',
                  }
                  const total = order.finalAmount ?? order.totalAmount ?? 0
                  const itemCount = order.items?.length ?? 0
                  const busy = busyOrderId === order.id
                  const quote = order.quote
                  const detailPath = `/repairman/orders/${encodeURIComponent(order.id)}`

                  return (
                    <li key={order.id} className="job job--interactive">
                      <Link
                        to={detailPath}
                        state={{ fromTab: 'orders' }}
                        className="job__link"
                      >
                        <div className="job__top">
                          <div className="job__title">
                            <strong className="job__code">#{order.id}</strong>
                            <span className="job__service">
                              {order.receiverName || 'Đơn dịch vụ'} · {itemCount} dịch vụ
                            </span>
                          </div>
                          <span className={`status ${statusInfo.cls}`}>
                            {statusInfo.label}
                          </span>
                        </div>

                        <ul className="job__meta">
                          <li>
                            <i className="fa-solid fa-location-dot" aria-hidden="true" />
                            <span>{order.address || '—'}</span>
                          </li>
                          <li>
                            <i className="fa-solid fa-clock" aria-hidden="true" />
                            <span>Đặt {fmtDate(order.createdAt)}</span>
                          </li>
                          <li>
                            <i className="fa-solid fa-phone" aria-hidden="true" />
                            <span>{order.phone || '—'}</span>
                          </li>
                          <li>
                            <i className="fa-solid fa-receipt" aria-hidden="true" />
                            <span>
                              <strong>{fmtMoney(total)}</strong>
                            </span>
                          </li>
                        </ul>

                        {quote && (
                          <div className="quote-summary">
                            <div className="quote-summary__main">
                              <span className="quote-summary__label">
                                Báo giá điện tử ({quote.type === 'cod' ? 'COD' : 'Online'}) ·{' '}
                                {quote.items?.length ?? 0} hạng mục
                              </span>
                              <strong>{fmtMoney(quote.total)}</strong>
                            </div>
                            <span className="quote-summary__state">
                              {quoteStateText({
                                quote,
                                paymentStatus: order.paymentStatus,
                                paymentMethod: order.paymentMethod,
                                status: order.status,
                              })}
                            </span>
                          </div>
                        )}
                      </Link>

                      <div className="job__foot">
                        <span className="job__note">
                          {order.repairmanName
                            ? `Phụ trách: ${order.repairmanName}`
                            : 'Chưa có thợ nhận'}
                        </span>
                        <div className="job__actions">
                          <Link
                            className="btn btn--outline btn--sm"
                            to={detailPath}
                            state={{ fromTab: 'orders' }}
                          >
                            Chi tiết
                            <i className="fa-solid fa-chevron-right" aria-hidden="true" />
                          </Link>
                          {orderActionsFor(order, busy).map((action) => (
                            <button
                              key={action.key}
                              className={action.className}
                              type="button"
                              onClick={action.onClick}
                              disabled={action.disabled}
                              title={action.title}
                            >
                              {action.icon && (
                                <i className={`fa-solid ${action.icon}`} aria-hidden="true" />
                              )}
                              {busy && action.busyLabel ? action.busyLabel : action.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {quoteTarget?.kind === 'order' &&
                        quoteTarget.id === order.id && (
                        <QuoteEditorForm
                          idPrefix={`ord-${order.id}`}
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
                          onClose={closeQuoteEditor}
                          onSubmit={submitQuote}
                          category={order.items?.[0]?.category}
                          discountAmount={order.discountAmount}
                          pointsDiscount={order.pointsDiscount}
                          commissionRate={stats?.commissionRate}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )}

        {activeTab === 'revenue' && (
          <>
            <section className="card">
              <h2 className="card__title">Ví thu nhập &amp; Ví nợ</h2>

              {statsError && (
                <div className="alert alert--error" role="alert">
                  <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                  <span>{statsError}</span>
                </div>
              )}

              {stats?.walletLocked && (
                <div className="alert alert--error" role="alert">
                  <i className="fa-solid fa-lock" aria-hidden="true" />
                  <span>
                    Ví nợ đang là {fmtMoney(debtBalance)}, đã chạm hạn mức{' '}
                    {fmtMoney(debtLimit)}. Vui lòng thanh toán ví nợ để nhận việc mới.
                  </span>
                </div>
              )}

              {debtNotice && (
                <div className="alert alert--success" role="status">
                  <i className="fa-solid fa-circle-check" aria-hidden="true" />
                  <span>{debtNotice}</span>
                </div>
              )}
              {debtError && (
                <div className="alert alert--error" role="alert">
                  <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                  <span>{debtError}</span>
                </div>
              )}

              <dl className="income">
                <div className="income__row">
                  <dt>Ví thu nhập (tiền chuyển khoản Online khả dụng)</dt>
                  <dd>{fmtMoney(incomeBalance)}</dd>
                </div>
                <div className="income__row">
                  <dt>Ví nợ (phí web từ đơn COD chưa thanh toán)</dt>
                  <dd className={debtBalance > 0 ? 'is-negative' : undefined}>
                    {fmtMoney(debtBalance)}
                  </dd>
                </div>
                <div className="income__row">
                  <dt>Hạn mức nợ tối đa</dt>
                  <dd>{fmtMoney(debtLimit)}</dd>
                </div>
                <div className="income__row">
                  <dt>Phí nền tảng (hoa hồng web)</dt>
                  <dd>{stats?.commissionRate ?? 0}%</dd>
                </div>
                <div className="income__row">
                  <dt>Tổng doanh thu đã hoàn thành</dt>
                  <dd>{fmtMoney(stats?.revenue ?? 0)}</dd>
                </div>
                <div className="income__row">
                  <dt>Yêu cầu đã hoàn thành / Đơn dịch vụ đã xong</dt>
                  <dd>
                    {stats?.completedRequests ?? 0} yêu cầu · {stats?.completedOrders ?? 0} đơn
                  </dd>
                </div>
              </dl>

              {debtBalance > 0 && incomeBalance > 0 && (
                <div className="form__actions" style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    className="btn btn--outline"
                    onClick={handleSettleDebtFromIncome}
                    disabled={debtBusy}
                  >
                    <i className="fa-solid fa-scale-balanced" aria-hidden="true" />
                    {debtBusy
                      ? 'Đang thanh toán nợ…'
                      : `Thanh toán Ví nợ bằng Ví thu nhập (${fmtMoney(
                          Math.min(debtBalance, incomeBalance),
                        )})`}
                  </button>
                </div>
              )}
            </section>

            <section className="card momo-card">
              <div className="toolbar">
                <h2 className="card__title">Nạp tiền vào Ví nợ qua MoMo</h2>
                <span className="toolbar__spacer" />
                <span className="momo-badge">
                  <i className="fa-solid fa-qrcode" aria-hidden="true" />
                  MoMo Sandbox
                </span>
              </div>

              {debtTopupError && (
                <div className="alert alert--error" role="alert">
                  <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                  <span>{debtTopupError}</span>
                </div>
              )}

              {debtBalance <= 0 ? (
                <div className="form">
                  <p className="form__hint">
                    Ví nợ hiện đang bằng <strong>0 ₫</strong>. Khi hoàn thành các đơn tiền mặt
                    (COD), phí nền tảng sẽ cộng vào Ví nợ và bạn có thể nạp trực tiếp qua cổng
                    MoMo Sandbox tại đây.
                  </p>
                  <div className="form__actions">
                    <button type="button" className="btn btn--momo" disabled>
                      <i className="fa-solid fa-qrcode" aria-hidden="true" />
                      Nạp tiền qua MoMo (Chưa có dư nợ)
                    </button>
                  </div>
                </div>
              ) : (
                <form className="form" onSubmit={submitDebtTopup} noValidate>
                  <Field
                    id="debt-topup-amount"
                    label={`Số tiền nạp vào Ví nợ (dư nợ hiện tại: ${fmtMoney(debtBalance)})`}
                    type="number"
                    min="1000"
                    max={debtBalance}
                    step="1000"
                    value={debtTopupAmount}
                    onChange={(event) => {
                      setDebtTopupAmount(event.target.value)
                      if (debtTopupError) setDebtTopupError('')
                    }}
                    placeholder={`Để trống để nạp toàn bộ ${fmtMoney(debtBalance)}`}
                    disabled={debtTopupBusy}
                  />

                  <div className="form__actions">
                    <button
                      className="btn btn--momo"
                      type="submit"
                      disabled={debtTopupBusy}
                    >
                      <i className="fa-solid fa-qrcode" aria-hidden="true" />
                      {debtTopupBusy
                        ? 'Đang mở MoMo Sandbox…'
                        : `Nạp ${fmtMoney(
                            debtTopupAmount.trim()
                              ? Math.max(0, Math.round(Number(debtTopupAmount) || 0))
                              : debtBalance,
                          )} qua MoMo`}
                    </button>
                    {debtTopupAmount.trim() !== String(debtBalance) && (
                      <button
                        type="button"
                        className="btn btn--outline"
                        onClick={() => {
                          setDebtTopupAmount(String(debtBalance))
                          if (debtTopupError) setDebtTopupError('')
                        }}
                        disabled={debtTopupBusy}
                      >
                        Điền toàn bộ nợ ({fmtMoney(debtBalance)})
                      </button>
                    )}
                  </div>
                </form>
              )}
            </section>

            <section className="card">
              <h2 className="card__title">Rút tiền từ Ví thu nhập</h2>

              {walletError && (
                <div className="alert alert--error" role="alert">
                  <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                  <span>{walletError}</span>
                </div>
              )}

              {withdrawNotice && (
                <div className="alert alert--success" role="status">
                  <i className="fa-solid fa-circle-check" aria-hidden="true" />
                  <span>{withdrawNotice}</span>
                </div>
              )}
              {withdrawError && (
                <div className="alert alert--error" role="alert">
                  <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                  <span>{withdrawError}</span>
                </div>
              )}

              <form className="form" onSubmit={submitWithdraw} noValidate>
                <Field
                  id="withdraw-amount"
                  label={`Số tiền rút (khả dụng: ${fmtMoney(incomeBalance)})`}
                  type="number"
                  min="0"
                  value={withdrawAmount}
                  onChange={(event) => setWithdrawAmount(event.target.value)}
                  placeholder="VD: 200000"
                />

                {withdrawOtp && (
                  <div className="otp-block">
                    {withdrawOtp.devCode && (
                      <p className="form__hint">
                        Mã thử nghiệm (dev):{' '}
                        <strong>{withdrawOtp.devCode}</strong>
                      </p>
                    )}
                    <OtpInput
                      id="withdraw-otp"
                      value={withdrawCode}
                      onChange={setWithdrawCode}
                      disabled={withdrawBusy}
                      autoFocus
                    />
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={handleResendWithdrawOtp}
                      disabled={withdrawBusy}
                    >
                      <i className="fa-solid fa-rotate" aria-hidden="true" />
                      Gửi lại mã
                    </button>
                  </div>
                )}

                <div className="form__actions">
                  <button className="btn btn--primary" type="submit" disabled={withdrawBusy}>
                    <i className="fa-solid fa-wallet" aria-hidden="true" />
                    {withdrawBusy
                      ? 'Đang xử lý…'
                      : withdrawOtp
                        ? 'Xác nhận rút tiền'
                        : 'Rút tiền'}
                  </button>
                </div>
              </form>
            </section>

            <section className="card">
              <h2 className="card__title">
                Công việc đã hoàn thành ({completedRequests.length + completedOrders.length})
              </h2>

              {ordersLoading && requestsLoading ? (
                <p className="card__empty">Đang tải danh sách…</p>
              ) : completedRequests.length === 0 && completedOrders.length === 0 ? (
                <div className="empty-block">
                  <span className="empty-block__icon">
                    <i className="fa-solid fa-receipt" aria-hidden="true" />
                  </span>
                  <p>Chưa có công việc nào hoàn thành.</p>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Mã</th>
                        <th>Khách hàng</th>
                        <th>Hình thức</th>
                        <th>Ngày</th>
                        <th className="dash-table__num">Giá trị</th>
                      </tr>
                    </thead>
                    <tbody>
                      {completedRequests.map((req) => (
                        <tr key={`req-${req.id}`}>
                          <td>#{req.id}</td>
                          <td>{req.customerName || '—'}</td>
                          <td>
                            {req.quote?.type === 'cod' || req.paymentMethod === 'cod'
                              ? 'COD (Ví nợ)'
                              : 'Online (Ví thu nhập)'}
                          </td>
                          <td className="dash-table__muted">
                            {fmtDate(req.completedAt ?? req.createdAt)}
                          </td>
                          <td className="dash-table__num">
                            {fmtMoney(req.finalAmount ?? req.quote?.total ?? 0)}
                          </td>
                        </tr>
                      ))}
                      {completedOrders.map((order) => (
                        <tr key={`ord-${order.id}`}>
                          <td>#{order.id}</td>
                          <td>{order.receiverName || '—'}</td>
                          <td>
                            {order.quote?.type === 'cod' || order.paymentMethod === 'cod'
                              ? 'COD (Ví nợ)'
                              : 'Online (Ví thu nhập)'}
                          </td>
                          <td className="dash-table__muted">
                            {fmtDate(order.completedAt ?? order.createdAt)}
                          </td>
                          <td className="dash-table__num">
                            {fmtMoney(order.finalAmount ?? order.totalAmount ?? 0)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}

        {activeTab === 'services' && (
          <div className="admin-cols">
            <section className="card">
              <h2 className="card__title">{editingId ? 'Sửa dịch vụ' : 'Thêm dịch vụ'}</h2>

              {serviceFormError && (
                <div className="alert alert--error" role="alert">
                  <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                  <span>{serviceFormError}</span>
                </div>
              )}
              {serviceNotice && (
                <div className="alert alert--success" role="status">
                  <i className="fa-solid fa-circle-check" aria-hidden="true" />
                  <span>{serviceNotice}</span>
                </div>
              )}

              <form className="form" onSubmit={submitService} noValidate>
                <Field
                  id="rm-service-title"
                  label="Tên dịch vụ *"
                  value={serviceForm.title}
                  onChange={(event) => setServiceField('title', event.target.value)}
                  placeholder="VD: Sửa chữa điện chập, mất điện cục bộ"
                />

                <div className="field">
                  <label htmlFor="rm-service-category">Danh mục</label>
                  <div className="field__control">
                    <select
                      id="rm-service-category"
                      className="admin-select"
                      value={serviceForm.category}
                      onChange={(event) => setServiceField('category', event.target.value)}
                    >
                      {CATEGORY_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form__grid">
                  <Field
                    id="rm-service-price"
                    label="Giá khởi điểm (₫) *"
                    type="number"
                    min="0"
                    value={serviceForm.startingPrice}
                    onChange={(event) => setServiceField('startingPrice', event.target.value)}
                    placeholder="VD: 200000"
                  />
                  <Field
                    id="rm-service-price-display"
                    label="Hiển thị giá"
                    value={serviceForm.priceDisplay}
                    onChange={(event) => setServiceField('priceDisplay', event.target.value)}
                    placeholder="Để trống để tự tạo"
                  />
                </div>

                <div className="form__grid">
                  <Field
                    id="rm-service-response"
                    label="Thời gian có mặt"
                    value={serviceForm.responseTime}
                    onChange={(event) => setServiceField('responseTime', event.target.value)}
                    placeholder="VD: 15 - 30 phút"
                  />
                  <Field
                    id="rm-service-warranty"
                    label="Bảo hành"
                    value={serviceForm.warranty}
                    onChange={(event) => setServiceField('warranty', event.target.value)}
                    placeholder="VD: 6 tháng"
                  />
                </div>

                <Field
                  id="rm-service-image"
                  label="Ảnh (URL)"
                  value={serviceForm.image}
                  onChange={(event) => setServiceField('image', event.target.value)}
                  placeholder="https://..."
                />

                <div className="field">
                  <label htmlFor="rm-service-short">Mô tả ngắn</label>
                  <div className="field__control">
                    <textarea
                      id="rm-service-short"
                      rows="2"
                      value={serviceForm.shortDesc}
                      onChange={(event) => setServiceField('shortDesc', event.target.value)}
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="rm-service-desc">Mô tả chi tiết</label>
                  <div className="field__control">
                    <textarea
                      id="rm-service-desc"
                      rows="4"
                      value={serviceForm.description}
                      onChange={(event) => setServiceField('description', event.target.value)}
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="rm-service-signs">Dấu hiệu sự cố (mỗi dòng một mục)</label>
                  <div className="field__control">
                    <textarea
                      id="rm-service-signs"
                      rows="4"
                      value={serviceForm.signs}
                      onChange={(event) => setServiceField('signs', event.target.value)}
                      placeholder={'Aptomat nhảy liên tục\nỔ cắm bị đen, nóng chảy'}
                    />
                  </div>
                </div>

                <div className="form__actions">
                  <button className="btn btn--primary" type="submit" disabled={serviceBusy}>
                    {serviceBusy ? 'Đang lưu…' : editingId ? 'Lưu thay đổi' : 'Thêm dịch vụ'}
                  </button>
                  {editingId && (
                    <button
                      className="btn btn--outline"
                      type="button"
                      onClick={resetServiceForm}
                      disabled={serviceBusy}
                    >
                      Huỷ
                    </button>
                  )}
                </div>
              </form>
            </section>

            <section className="card">
              <div className="toolbar">
                <h2 className="card__title">Dịch vụ của tôi ({services.length})</h2>
                <span className="toolbar__spacer" />
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={loadServices}
                  disabled={servicesLoading}
                >
                  <i
                    className={`fa-solid ${
                      servicesLoading ? 'fa-spinner fa-spin' : 'fa-rotate'
                    }`}
                    aria-hidden="true"
                  />
                  Làm mới
                </button>
              </div>

              {servicesError && (
                <div className="alert alert--error" role="alert">
                  <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                  <span>{servicesError}</span>
                </div>
              )}

              {servicesLoading ? (
                <p className="card__empty">Đang tải danh sách…</p>
              ) : services.length === 0 ? (
                <div className="empty-block">
                  <span className="empty-block__icon">
                    <i className="fa-solid fa-screwdriver-wrench" aria-hidden="true" />
                  </span>
                  <p>Bạn chưa tạo dịch vụ nào.</p>
                </div>
              ) : (
                <ul className="req-list">
                  {services.map((service) => (
                    <li key={service.id} className="svc-item">
                      <span className="svc-item__thumb">
                        {service.image ? (
                          <img
                            src={service.image}
                            alt={service.title}
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <i className="fa-solid fa-wrench" aria-hidden="true" />
                        )}
                      </span>

                      <div className="svc-item__body">
                        <div className="svc-item__head">
                          <strong className="svc-item__title">{service.title}</strong>
                          <span className="chip">
                            {service.categoryName || categoryLabel(service.category)}
                          </span>
                        </div>
                        <p className="svc-item__meta">
                          <strong>
                            {service.priceDisplay || fmtMoney(service.startingPrice)}
                          </strong>
                          {service.responseTime
                            ? ` · Có mặt sau ${service.responseTime}`
                            : ''}
                          {service.warranty ? ` · Bảo hành ${service.warranty}` : ''}
                        </p>
                        <p className="svc-item__meta">
                          Cập nhật {fmtDate(service.updatedAt)}
                        </p>
                      </div>

                      <div className="svc-item__actions">
                        <button
                          className="btn btn--outline btn--sm"
                          type="button"
                          onClick={() => startEditService(service)}
                        >
                          Sửa
                        </button>
                        <button
                          className="btn btn--ghost btn--sm"
                          type="button"
                          onClick={() => removeService(service)}
                          disabled={busyServiceId === service.id}
                        >
                          Xoá
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
