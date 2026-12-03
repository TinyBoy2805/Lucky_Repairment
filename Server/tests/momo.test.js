import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { db, firestore } from '../src/config/firebase.js'
import {
  buildMomoCreateRawSignature,
  buildMomoQueryRawSignature,
  buildMomoResultRawSignature,
  checkMoMoPaymentStatus,
  createMoMoPayment,
  createMoMoWalletDebtPayment,
  momoCallback,
  readMomoConfig,
  safeEqual,
  signHmac,
  verifyMoMoReturn,
} from '../src/services/payment.service.js'
import { getWallet } from '../src/services/wallet.service.js'

/**
 * In-memory Firebase RTDB mock implementing the subset of methods used by
 * payment, order, request, settings, and wallet services.
 */
function createMemoryDb(seed = {}) {
  const store = structuredClone(seed)
  let seq = 1

  const splitPath = (p) => String(p || '').split('/').filter(Boolean)

  const readAt = (pathStr) => {
    const parts = splitPath(pathStr)
    let cur = store
    for (const part of parts) {
      if (cur == null || typeof cur !== 'object') return undefined
      cur = cur[part]
    }
    return cur === undefined ? undefined : structuredClone(cur)
  }

  const writeAt = (pathStr, val) => {
    const parts = splitPath(pathStr)
    if (parts.length === 0) return
    let cur = store
    for (let i = 0; i < parts.length - 1; i++) {
      const key = parts[i]
      if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {}
      cur = cur[key]
    }
    const last = parts[parts.length - 1]
    if (val === null || val === undefined) {
      delete cur[last]
    } else {
      cur[last] = structuredClone(val)
    }
  }

  const updateAt = (pathStr, patch) => {
    const existing = readAt(pathStr)
    const next = {
      ...(existing && typeof existing === 'object' ? existing : {}),
      ...structuredClone(patch),
    }
    writeAt(pathStr, next)
  }

  const makeSnap = (val) => ({
    exists: () => val !== undefined && val !== null,
    val: () => (val === undefined ? null : structuredClone(val)),
  })

  const makeRef = (pathStr) => ({
    key: splitPath(pathStr).at(-1) ?? null,
    child: (sub) => makeRef(`${pathStr}/${sub}`),
    once: async () => makeSnap(readAt(pathStr)),
    set: async (val) => writeAt(pathStr, val),
    update: async (patch) => updateAt(pathStr, patch),
    remove: async () => writeAt(pathStr, null),
    push: async (val) => {
      const id = `mock_${seq++}`
      const childPath = `${pathStr}/${id}`
      writeAt(childPath, val)
      return makeRef(childPath)
    },
    transaction: async (updater) => {
      const cur = readAt(pathStr) ?? null
      const next = updater(cur === null ? null : structuredClone(cur))
      if (next === undefined) {
        return { committed: false, snapshot: makeSnap(readAt(pathStr)) }
      }
      writeAt(pathStr, next)
      return { committed: true, snapshot: makeSnap(readAt(pathStr)) }
    },
  })

  return { store, ref: (pathStr) => makeRef(pathStr) }
}

const TEST_MOMO_ENV = {
  MOMO_PARTNER_CODE: 'MOMOTEST',
  MOMO_ACCESS_KEY: 'ACCESS_TEST',
  MOMO_SECRET_KEY: 'SECRET_TEST_KEY_1234567890',
  MOMO_ENDPOINT: 'https://test-payment.momo.vn/v2/gateway/api/create',
  MOMO_QUERY_ENDPOINT: 'https://test-payment.momo.vn/v2/gateway/api/query',
  MOMO_REDIRECT_URL: 'http://localhost:5173/payment-result',
  MOMO_IPN_URL: 'http://localhost:3001/api/momo/ipn',
  MOMO_DEMO_MODE: 'false',
  FRONTEND_URL: 'http://localhost:5173',
}

function withEnv(vars, fn) {
  const backup = {}
  for (const [k, v] of Object.entries(vars)) {
    backup[k] = process.env[k]
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [k, v] of Object.entries(backup)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    })
}

function signMoMoResult(config, body) {
  return signHmac(buildMomoResultRawSignature(config, body), config.secretKey)
}

test('readMomoConfig and MoMo HMAC signatures', async () => {
  await withEnv(
    { MOMO_PARTNER_CODE: '', MOMO_ACCESS_KEY: '', MOMO_SECRET_KEY: '' },
    () => {
      // Bộ credentials sandbox công khai luôn có sẵn để chạy được ngay.
      const config = readMomoConfig()
      assert.equal(config.partnerCode, 'MOMO')
      assert.equal(config.accessKey, 'F8BBA842ECF85')
      assert.equal(config.secretKey, 'K951B6PE1waDMi640xX08PD3vg6EkVlz')
    },
  )

  await withEnv(TEST_MOMO_ENV, () => {
    const config = readMomoConfig()
    assert.equal(config.partnerCode, 'MOMOTEST')
    assert.equal(config.queryEndpoint, 'https://test-payment.momo.vn/v2/gateway/api/query')

    const createRaw = buildMomoCreateRawSignature(config, {
      amount: 150000,
      extraData: '',
      momoOrderId: 'ord_1',
      orderInfo: 'Test order',
      momoReqId: 'req_1',
      requestType: 'captureWallet',
    })
    assert.equal(
      createRaw,
      'accessKey=ACCESS_TEST&amount=150000&extraData=&ipnUrl=http://localhost:3001/api/momo/ipn&orderId=ord_1&orderInfo=Test order&partnerCode=MOMOTEST&redirectUrl=http://localhost:5173/payment-result&requestId=req_1&requestType=captureWallet',
    )

    const queryRaw = buildMomoQueryRawSignature(config, {
      momoOrderId: 'ord_1',
      momoRequestId: 'req_1',
    })
    assert.equal(
      queryRaw,
      'accessKey=ACCESS_TEST&orderId=ord_1&partnerCode=MOMOTEST&requestId=req_1',
    )

    const sig = signHmac(createRaw, config.secretKey)
    assert.equal(safeEqual(sig, sig), true)
    assert.equal(safeEqual(sig, 'deadbeef'), false)
  })
})

test('Customer order online payment via MoMo Sandbox (create -> verify return -> idempotent IPN)', async () => {
  const mem = createMemoryDb({
    settings: { pricing: { commissionRate: 10, debtLimit: 500000 } },
    orders: {
      ord1: {
        id: 'ord1',
        customerUid: 'cust1',
        repairmanUid: 'rep1',
        status: 'accepted',
        paymentMethod: 'momo',
        paymentStatus: 'pending',
        totalAmount: 200000,
        finalAmount: 200000,
      },
    },
    wallets: {
      rep1: { uid: 'rep1', incomeBalance: 0, debtBalance: 0, balance: 0 },
    },
    payments: {},
    transactions: {},
  })

  mock.method(db, 'ref', mem.ref)
  mock.method(firestore, 'collection', (colName) => ({
    doc: (id) => ({
      get: async () => {
        const val = mem.store[colName]?.[id]
        return {
          exists: Boolean(val),
          data: () => (val ? structuredClone(val) : undefined),
        }
      },
      update: async (patch) => {
        if (!mem.store[colName]) mem.store[colName] = {}
        mem.store[colName][id] = { ...(mem.store[colName][id] || {}), ...structuredClone(patch) }
      },
    }),
  }))
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    assert.equal(url, TEST_MOMO_ENV.MOMO_ENDPOINT)
    return {
      ok: true,
      status: 200,
      json: async () => ({
        resultCode: 0,
        payUrl: 'https://test-payment.momo.vn/v2/gateway/pay?t=mock_ord1',
        qrCodeUrl: 'momo://qr/mock_ord1',
        deeplink: 'momo://app/mock_ord1',
      }),
    }
  }

  try {
    await withEnv(TEST_MOMO_ENV, async () => {
      const created = await createMoMoPayment({
        actor: { uid: 'cust1', role: 'customer' },
        orderId: 'ord1',
      })
      assert.equal(created.simulated, false)
      assert.equal(created.amount, 200000)
      assert.equal(created.payUrl, 'https://test-payment.momo.vn/v2/gateway/pay?t=mock_ord1')

      const paymentRecord = mem.store.payments[created.paymentId]
      const config = readMomoConfig()

      const returnBody = {
        partnerCode: config.partnerCode,
        orderId: paymentRecord.momoOrderId,
        requestId: paymentRecord.momoRequestId,
        amount: '200000',
        orderInfo: paymentRecord.note,
        orderType: 'momo_wallet',
        transId: '99887766',
        resultCode: '0',
        message: 'Successful.',
        payType: 'qr',
        responseTime: '1733150000000',
        extraData: '',
      }
      returnBody.signature = signMoMoResult(config, returnBody)

      const verified = await verifyMoMoReturn(returnBody)
      assert.equal(verified.status, 'success')
      assert.equal(verified.targetType, 'order')
      assert.equal(verified.orderId, 'ord1')

      assert.equal(mem.store.orders.ord1.paymentStatus, 'paid')
      assert.equal(mem.store.wallets.rep1.incomeBalance, 180000)

      // Duplicate IPN callback must be idempotent (wallet stays 180000)
      let resStatus = null
      let resJson = null
      const res = {
        status(code) {
          resStatus = code
          return this
        },
        json(data) {
          resJson = data
          return this
        },
      }
      await momoCallback({ body: returnBody }, res)
      assert.equal(resStatus, 200)
      assert.equal(resJson.status, 'success')
      assert.equal(mem.store.wallets.rep1.incomeBalance, 180000)
    })
  } finally {
    globalThis.fetch = originalFetch
    mock.restoreAll()
  }
})

test('Repairman debt wallet top-up via MoMo Sandbox (partial & full, concurrent idempotency, cancelled flow)', async () => {
  const mem = createMemoryDb({
    users: {
      rep1: { uid: 'rep1', role: 'repairman', displayName: 'Thợ Minh' },
    },
    wallets: {
      rep1: { uid: 'rep1', incomeBalance: 20000, debtBalance: 150000, balance: -130000 },
    },
    payments: {},
    transactions: {},
  })

  mock.method(db, 'ref', mem.ref)
  mock.method(firestore, 'collection', (colName) => ({
    doc: (id) => ({
      get: async () => {
        const val = mem.store[colName]?.[id]
        return {
          exists: Boolean(val),
          data: () => (val ? structuredClone(val) : undefined),
        }
      },
      update: async (patch) => {
        if (!mem.store[colName]) mem.store[colName] = {}
        mem.store[colName][id] = { ...(mem.store[colName][id] || {}), ...structuredClone(patch) }
      },
    }),
  }))
  const originalFetch = globalThis.fetch
  let fetchMode = 'create'
  globalThis.fetch = async (url) => {
    if (url === TEST_MOMO_ENV.MOMO_QUERY_ENDPOINT || fetchMode === 'query') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          resultCode: 0,
          message: 'Successful.',
          transId: 55667788,
          amount: 50000,
        }),
      }
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        resultCode: 0,
        payUrl: 'https://test-payment.momo.vn/v2/gateway/pay?t=mock_debt',
        qrCodeUrl: 'momo://qr/mock_debt',
      }),
    }
  }

  try {
    await withEnv(TEST_MOMO_ENV, async () => {
      // Reject over-debt amount
      await assert.rejects(
        () =>
          createMoMoWalletDebtPayment({
            actor: { uid: 'rep1', role: 'repairman' },
            amount: 200000,
          }),
        /không được vượt quá dư nợ/,
      )

      // 1. Partial debt top-up (50,000) settled via polling /query
      const topup1 = await createMoMoWalletDebtPayment({
        actor: { uid: 'rep1', role: 'repairman' },
        amount: 50000,
      })
      assert.equal(topup1.targetType, 'wallet_debt')
      assert.equal(topup1.amount, 50000)

      fetchMode = 'query'
      const [poll1, poll2] = await Promise.all([
        checkMoMoPaymentStatus(topup1.paymentId, { uid: 'rep1', role: 'repairman' }),
        checkMoMoPaymentStatus(topup1.paymentId, { uid: 'rep1', role: 'repairman' }),
      ])
      assert.equal(poll1.payment.status, 'confirmed')
      assert.equal(poll2.payment.status, 'confirmed')

      const walletAfter1 = await getWallet('rep1')
      assert.equal(walletAfter1.debtBalance, 100000)
      assert.equal(walletAfter1.incomeBalance, 20000)

      // 2. Cancelled MoMo attempt (resultCode 1006) does not reduce debt
      fetchMode = 'create'
      const topupCancelled = await createMoMoWalletDebtPayment({
        actor: { uid: 'rep1', role: 'repairman' },
        amount: 100000,
      })
      const cancelledRecord = mem.store.payments[topupCancelled.paymentId]
      const config = readMomoConfig()
      const cancelBody = {
        partnerCode: config.partnerCode,
        orderId: cancelledRecord.momoOrderId,
        requestId: cancelledRecord.momoRequestId,
        amount: '100000',
        orderInfo: cancelledRecord.note,
        orderType: 'momo_wallet',
        transId: '0',
        resultCode: '1006',
        message: 'User cancelled',
        payType: 'qr',
        responseTime: '1733150001000',
        extraData: '',
      }
      cancelBody.signature = signMoMoResult(config, cancelBody)
      const cancelVerified = await verifyMoMoReturn(cancelBody)
      assert.equal(cancelVerified.status, 'failed')
      assert.equal((await getWallet('rep1')).debtBalance, 100000)

      // 3. Full remaining debt top-up (100,000) with invalid signature rejected
      const topup2 = await createMoMoWalletDebtPayment({
        actor: { uid: 'rep1', role: 'repairman' },
      })
      assert.equal(topup2.amount, 100000)

      const record2 = mem.store.payments[topup2.paymentId]
      const body2 = {
        partnerCode: config.partnerCode,
        orderId: record2.momoOrderId,
        requestId: record2.momoRequestId,
        amount: '100000',
        orderInfo: record2.note,
        orderType: 'momo_wallet',
        transId: '77889900',
        resultCode: '0',
        message: 'Successful.',
        payType: 'qr',
        responseTime: '1733150002000',
        extraData: '',
        signature: 'bad_signature',
      }
      await assert.rejects(() => verifyMoMoReturn(body2), /Chữ ký/)

      body2.signature = signMoMoResult(config, body2)
      const ok2 = await verifyMoMoReturn(body2)
      assert.equal(ok2.status, 'success')
      assert.equal(ok2.debtPaid, 100000)

      const walletAfter2 = await getWallet('rep1')
      assert.equal(walletAfter2.debtBalance, 0)
      assert.equal(walletAfter2.incomeBalance, 20000)

      // Calling again when debt is 0 is rejected
      await assert.rejects(
        () => createMoMoWalletDebtPayment({ actor: { uid: 'rep1', role: 'repairman' } }),
        /bằng 0/,
      )
    })
  } finally {
    globalThis.fetch = originalFetch
    mock.restoreAll()
  }
})

test('Customer repair request online payment via MoMo Sandbox', async () => {
  const mem = createMemoryDb({
    settings: { pricing: { commissionRate: 15, debtLimit: 500000 } },
    users: {
      rep2: { uid: 'rep2', role: 'repairman', displayName: 'Thợ Lan' },
    },
    requests: {
      req1: {
        id: 'req1',
        customerUid: 'cust2',
        repairmanUid: 'rep2',
        status: 'quoted',
        paymentStatus: 'pending',
        finalAmount: 300000,
        quote: { type: 'online', total: 300000 },
      },
    },
    wallets: {
      rep2: { uid: 'rep2', incomeBalance: 0, debtBalance: 80000, balance: -80000 },
    },
    payments: {},
    transactions: {},
  })

  mock.method(db, 'ref', mem.ref)
  mock.method(firestore, 'collection', (colName) => ({
    doc: (id) => ({
      get: async () => {
        const val = mem.store[colName]?.[id]
        return {
          exists: Boolean(val),
          data: () => (val ? structuredClone(val) : undefined),
        }
      },
      update: async (patch) => {
        if (!mem.store[colName]) mem.store[colName] = {}
        mem.store[colName][id] = { ...(mem.store[colName][id] || {}), ...structuredClone(patch) }
      },
    }),
  }))
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      resultCode: 0,
      payUrl: 'https://test-payment.momo.vn/v2/gateway/pay?t=mock_req1',
    }),
  })

  try {
    // Real MoMo Sandbox for repair request
    await withEnv(TEST_MOMO_ENV, async () => {
      const created = await createMoMoPayment({
        actor: { uid: 'cust2', role: 'customer' },
        requestId: 'req1',
      })
      assert.equal(created.targetType, 'request')
      assert.equal(created.requestId, 'req1')

      const paymentRecord = mem.store.payments[created.paymentId]
      const config = readMomoConfig()
      const returnBody = {
        partnerCode: config.partnerCode,
        orderId: paymentRecord.momoOrderId,
        requestId: paymentRecord.momoRequestId,
        amount: '300000',
        orderInfo: paymentRecord.note,
        orderType: 'momo_wallet',
        transId: '44556677',
        resultCode: '0',
        message: 'Successful.',
        payType: 'qr',
        responseTime: '1733150005000',
        extraData: '',
      }
      returnBody.signature = signMoMoResult(config, returnBody)

      const verified = await verifyMoMoReturn(returnBody)
      assert.equal(verified.status, 'success')
      assert.equal(verified.targetType, 'request')
      assert.equal(verified.requestId, 'req1')
      assert.equal(mem.store.requests.req1.paymentStatus, 'paid')
      assert.equal(mem.store.wallets.rep2.incomeBalance, 255000)
    })
  } finally {
    globalThis.fetch = originalFetch
    mock.restoreAll()
  }
})
