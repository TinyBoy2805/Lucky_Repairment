import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/useAuth.js'
import { api } from '../lib/api.js'
import { getToken } from '../lib/firebase.js'

export default function Report() {
  const { user } = useAuth()
  const [form, setForm] = useState({
    targetType: 'user',
    targetId: '',
    reason: '',
    description: '',
  })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')

  const update = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }))
    setErrors((prev) => (prev[name] ? { ...prev, [name]: undefined } : prev))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSuccess('')
    setError('')

    const nextErrors = {}
    if (!form.targetId.trim()) nextErrors.targetId = 'Vui lòng nhập mã đối tượng bị báo cáo.'
    if (!form.reason.trim()) nextErrors.reason = 'Vui lòng nhập nội dung báo cáo.'

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setBusy(true)
    try {
      const token = await getToken()
      await api.post(
        '/api/reports',
        {
          targetType: form.targetType,
          targetId: form.targetId.trim(),
          reason: form.reason.trim(),
          description: form.description.trim(),
        },
        token,
      )
      setForm({ targetType: 'user', targetId: '', reason: '', description: '' })
      setSuccess('Đã gửi báo cáo.')
    } catch (err) {
      setError(err.message || 'Báo cáo thất bại, bạn thử lại sau.')
    } finally {
      setBusy(false)
    }
  }

  if (!user) return null

  return (
    <div className="page report">
      <header className="page__header">
        <h1>Báo cáo</h1>
        <p>Gửi báo cáo về shop, khách hàng hoặc đơn hàng vi phạm.</p>
      </header>

      {error && (
        <div className="alert alert--error" role="alert">
          <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="alert alert--success" role="status">
          <i className="fa-solid fa-circle-check" aria-hidden="true" />
          <span>{success}</span>
        </div>
      )}
      {busy && (
        <div className="alert alert--info" role="status">
          <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />
          <span>Đang gửi báo cáo.</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="form report__form" noValidate>
        <div className="report__row">
          <div className="field">
            <label htmlFor="report-target">Loại báo cáo</label>
            <div className="field__control">
              <select
                id="report-target"
                value={form.targetType}
                onChange={(e) => update('targetType', e.target.value)}
              >
                <option value="user">Người dùng / Shop</option>
                <option value="request">Đơn hàng</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="report-target-id">
              {form.targetType === 'request' ? 'Mã đơn hàng *' : 'Mã người dùng *'}
            </label>
            <div className="field__control">
              <input
                id="report-target-id"
                type="text"
                placeholder={form.targetType === 'request' ? 'VD: -Nxyz123' : 'VD: uid khách hàng'}
                value={form.targetId}
                onChange={(e) => update('targetId', e.target.value)}
              />
            </div>
            {errors.targetId && (
              <span className="field__error">
                <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
                {errors.targetId}
              </span>
            )}
          </div>
        </div>

        <div className="field">
          <label htmlFor="report-reason">Nội dung *</label>
          <div className="field__control">
            <textarea
              id="report-reason"
              rows="4"
              placeholder="Mô tả vấn đề bạn gặp phải"
              value={form.reason}
              onChange={(e) => update('reason', e.target.value)}
            />
          </div>
          {errors.reason && (
            <span className="field__error">
              <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
              {errors.reason}
            </span>
          )}
        </div>

        <div className="form__actions">
          <Link to="/customer" className="btn btn--outline">
            Quay lại
          </Link>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            <i
              className={`fa-solid ${busy ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`}
              aria-hidden="true"
            />
            {busy ? 'Đang gửi' : 'Gửi báo cáo'}
          </button>
        </div>
      </form>
    </div>
  )
}
