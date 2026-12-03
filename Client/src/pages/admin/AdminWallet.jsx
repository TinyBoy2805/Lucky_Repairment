import { useState } from 'react'
import AdminPager from '../../components/AdminPager.jsx'
import { adminApi } from '../../lib/admin.js'
import { buildQuery, useDebounced } from '../../lib/query.js'
import { useAdminList } from '../../lib/useAdminList.js'
import { fmtDateTime, fmtMoney } from '../../lib/format.js'

const TYPE_LABEL = {
  deposit: 'Nạp tiền',
  withdraw: 'Rút tiền',
  payment: 'Thanh toán (Online)',
  refund: 'Hoàn tiền',
  commission: 'Phí nợ (COD)',
  debt_payment: 'Trả ví nợ',
}

const TYPE_OPTIONS = [
  { value: '', label: 'Mọi loại giao dịch' },
  { value: 'deposit', label: 'Nạp tiền' },
  { value: 'withdraw', label: 'Rút tiền' },
  { value: 'payment', label: 'Thanh toán (Online)' },
  { value: 'refund', label: 'Hoàn tiền' },
  { value: 'commission', label: 'Phí nợ (COD)' },
  { value: 'debt_payment', label: 'Trả ví nợ' },
]

const PAGE_SIZE = 8

export default function AdminWallet() {
  const [keyword, setKeyword] = useState('')
  const search = useDebounced(keyword)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(null)
  const [type, setType] = useState('')
  const [txPage, setTxPage] = useState(1)
  const [depositAmount, setDepositAmount] = useState('')
  const [depositBusy, setDepositBusy] = useState(false)
  const [depositError, setDepositError] = useState('')
  const [depositNotice, setDepositNotice] = useState('')

  const walletParams = { search, page, pageSize: PAGE_SIZE }
  const walletKey = buildQuery(walletParams)
  const { data, loading, error, reload } = useAdminList(
    () => adminApi.wallet.list(walletParams),
    walletKey,
  )

  const txParams = { uid: selected?.uid, type, page: txPage, pageSize: PAGE_SIZE }
  const txKey = selected ? buildQuery(txParams) : ''
  const {
    data: txData,
    loading: txLoading,
    error: txError,
  } = useAdminList(
    () =>
      selected
        ? adminApi.transactions(txParams)
        : Promise.resolve({ transactions: [], total: 0 }),
    txKey,
  )

  const wallets = data?.wallets ?? []
  const transactions = txData?.transactions ?? []

  const selectWallet = (wallet) => {
    setSelected(wallet)
    setType('')
    setTxPage(1)
    setDepositAmount('')
    setDepositError('')
    setDepositNotice('')
  }

  const submitDeposit = async (event) => {
    event.preventDefault()
    if (!selected) return

    const amount = Number(depositAmount)
    if (!Number.isFinite(amount) || amount <= 0) {
      setDepositError('Vui lòng nhập số tiền nạp hợp lệ.')
      return
    }

    setDepositBusy(true)
    setDepositError('')
    setDepositNotice('')
    try {
      const result = await adminApi.wallet.deposit(selected.uid, amount)
      const nextWallet = result?.wallet
      const balance = nextWallet?.balance
      setSelected((prev) =>
        prev
          ? {
              ...prev,
              balance: balance ?? prev.balance,
              incomeBalance: nextWallet?.incomeBalance ?? prev.incomeBalance,
              debtBalance: nextWallet?.debtBalance ?? prev.debtBalance,
            }
          : prev,
      )
      setDepositAmount('')
      setDepositNotice(
        `Đã nạp ${fmtMoney(amount)}. Thu nhập: ${fmtMoney(nextWallet?.incomeBalance ?? 0)} · Nợ: ${fmtMoney(nextWallet?.debtBalance ?? 0)}.`,
      )
      reload()
    } catch (depositFailure) {
      setDepositError(depositFailure.message || 'Không nạp được tiền.')
    } finally {
      setDepositBusy(false)
    }
  }

  return (
    <div className="page">
      <header className="page__header">
        <h1>Ví &amp; giao dịch</h1>
        <p>Theo dõi số dư và lịch sử giao dịch.</p>
      </header>

      {error && (
        <div className="alert alert--error" role="alert">
          <span>{error}</span>
        </div>
      )}

      <div className="admin-cols">
        <section className="card">
          <div className="toolbar">
            <h2 className="card__title">
              <i className="fa-solid fa-wallet" aria-hidden="true" />
              Ví ({data?.total ?? 0})
            </h2>
            <span className="toolbar__spacer" />
          </div>

          <div className="toolbar">
            <label className="sr-only" htmlFor="wallet-search">
              Tìm ví
            </label>
            <input
              id="wallet-search"
              className="admin-input"
              type="search"
              placeholder="Tìm tên, email, mã người dùng…"
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value)
                setPage(1)
              }}
            />
          </div>

          {loading ? (
            <p className="card__empty">Đang tải danh sách…</p>
          ) : wallets.length === 0 ? (
            <p className="card__empty">Không có ví nào khớp bộ lọc.</p>
          ) : (
            <ul className="req-list wallet-list">
              {wallets.map((wallet) => (
                <li
                  key={wallet.uid}
                  className={
                    selected?.uid === wallet.uid
                      ? 'req-item wallet-item is-active'
                      : 'req-item wallet-item'
                  }
                >
                  <button
                    className="wallet-item__button"
                    type="button"
                    onClick={() => selectWallet(wallet)}
                  >
                    <span className="wallet-item__name">
                      {wallet.name || wallet.uid}
                    </span>
                    <span
                      className={
                        Number(wallet.debtBalance ?? 0) > 0 && Number(wallet.incomeBalance ?? 0) === 0
                          ? 'wallet-item__balance is-negative'
                          : 'wallet-item__balance'
                      }
                    >
                      Thu nhập: {fmtMoney(wallet.incomeBalance ?? wallet.balance ?? 0)}
                      {Number(wallet.debtBalance ?? 0) > 0
                        ? ` · Nợ: ${fmtMoney(wallet.debtBalance)}`
                        : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <AdminPager
            page={data?.page ?? 1}
            totalPages={data?.totalPages ?? 1}
            total={data?.total ?? 0}
            onChange={setPage}
          />
        </section>

        <section className="card">
          <div className="toolbar">
            <h2 className="card__title">
              <i className="fa-solid fa-receipt" aria-hidden="true" />
              Giao dịch{selected ? ` · ${selected.name || selected.uid}` : ''}
            </h2>
            <span className="toolbar__spacer" />
            {selected && (
              <>
                <label className="sr-only" htmlFor="wallet-type">
                  Loại giao dịch
                </label>
                <select
                  id="wallet-type"
                  className="admin-select"
                  value={type}
                  onChange={(event) => {
                    setType(event.target.value)
                    setTxPage(1)
                  }}
                >
                  {TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>

          {selected && (
            <form className="wallet-deposit" onSubmit={submitDeposit} noValidate>
              <label className="field__label" htmlFor="wallet-deposit-amount">
                Nạp tiền cho {selected.name || selected.uid}
              </label>
              <div className="wallet-deposit__row">
                <input
                  id="wallet-deposit-amount"
                  className="admin-input"
                  type="number"
                  min="0"
                  step="1000"
                  placeholder="Số tiền (₫)"
                  value={depositAmount}
                  onChange={(event) => setDepositAmount(event.target.value)}
                  disabled={depositBusy}
                />
                <button
                  className="btn btn--primary btn--sm"
                  type="submit"
                  disabled={depositBusy}
                >
                  <i className="fa-solid fa-plus" aria-hidden="true" />
                  {depositBusy ? 'Đang nạp…' : 'Nạp tiền'}
                </button>
              </div>
              {depositError && (
                <span className="field__error" role="alert">
                  {depositError}
                </span>
              )}
              {depositNotice && (
                <span className="form__hint">{depositNotice}</span>
              )}
            </form>
          )}

          {!selected ? (
            <p className="card__empty">Chọn một ví bên trái để xem giao dịch.</p>
          ) : txError ? (
            <div className="alert alert--error" role="alert">
              <span>{txError}</span>
            </div>
          ) : txLoading ? (
            <p className="card__empty">Đang tải giao dịch…</p>
          ) : transactions.length === 0 ? (
            <p className="card__empty">Ví này chưa có giao dịch nào.</p>
          ) : (
            <ul className="req-list">
              {transactions.map((transaction) => (
                <li key={transaction.id} className="req-item">
                  <div className="req-item__top">
                    <strong>{TYPE_LABEL[transaction.type] ?? transaction.type}</strong>
                    <span
                      className={
                        ['withdraw', 'commission'].includes(transaction.type)
                          ? 'req-item__amount is-minus'
                          : 'req-item__amount'
                      }
                    >
                      {fmtMoney(transaction.amount)}
                    </span>
                  </div>
                  <div className="req-item__foot">
                    <span className="req-item__date">
                      {fmtDateTime(transaction.createdAt)}
                      {transaction.note ? ` · ${transaction.note}` : ''}
                    </span>
                    <span className="req-item__date">
                      {transaction.incomeBalanceAfter !== undefined
                        ? `Thu nhập: ${fmtMoney(transaction.incomeBalanceAfter)} · Nợ: ${fmtMoney(transaction.debtBalanceAfter ?? 0)}`
                        : `Sau: ${fmtMoney(transaction.balanceAfter)}`}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {selected && (
            <AdminPager
              page={txData?.page ?? 1}
              totalPages={txData?.totalPages ?? 1}
              total={txData?.total ?? 0}
              onChange={setTxPage}
            />
          )}
        </section>
      </div>
    </div>
  )
}
