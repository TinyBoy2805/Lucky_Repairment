import { fmtMoney } from '../lib/format.js'

const PRESETS_BY_CATEGORY = {
  electric: [
    { name: 'Kiểm tra & chẩn đoán sự cố điện', unitPrice: 100000 },
    { name: 'Công sửa chữa / đấu nối lại mạch điện', unitPrice: 150000 },
    { name: 'Thay aptomat / CB chống giật', unitPrice: 220000 },
    { name: 'Thay ổ cắm / công tắc điện', unitPrice: 120000 },
    { name: 'Vật tư dây điện, băng keo, phụ kiện', unitPrice: 80000 },
  ],
  water: [
    { name: 'Kiểm tra rò rỉ & áp lực đường ống', unitPrice: 100000 },
    { name: 'Công sửa chữa / thay thế đường ống nước', unitPrice: 180000 },
    { name: 'Thay van khóa / vòi nước', unitPrice: 150000 },
    { name: 'Thông tắc đường ống / bồn rửa', unitPrice: 250000 },
    { name: 'Vật tư ống nối, keo dán, gioăng cao su', unitPrice: 70000 },
  ],
  default: [
    { name: 'Phí kiểm tra thực tế', unitPrice: 100000 },
    { name: 'Công sửa chữa thực tế', unitPrice: 200000 },
    { name: 'Thay thế linh kiện / vật tư', unitPrice: 150000 },
    { name: 'Vệ sinh & bảo dưỡng thiết bị', unitPrice: 120000 },
  ],
}

/**
 * Form tạo/sửa báo giá điện tử (dùng chung cho Yêu cầu sửa chữa & Đơn dịch vụ).
 * Thợ chọn loại thanh toán (`online` hoặc `cod`) và nhập các hạng mục thực tế.
 */
export default function QuoteEditorForm({
  idPrefix,
  quoteType,
  onChangeType,
  items,
  onAddItem,
  onAddPreset,
  onRemoveItem,
  onUpdateItem,
  note,
  onChangeNote,
  error,
  busy,
  onClose,
  onSubmit,
  category,
  discountAmount = 0,
  pointsDiscount = 0,
  commissionRate,
  hideClose = false,
  submitLabel,
}) {
  const draftSubtotal = items.reduce(
    (sum, item) =>
      sum +
      (Math.trunc(Number(item.quantity)) || 0) * (Math.round(Number(item.unitPrice)) || 0),
    0,
  )
  const totalDiscount = Math.max(0, Number(discountAmount) || 0) + Math.max(0, Number(pointsDiscount) || 0)
  const draftTotal = Math.max(0, draftSubtotal - totalDiscount)

  const presets = PRESETS_BY_CATEGORY[category] || PRESETS_BY_CATEGORY.default
  const rate = Number(commissionRate)
  const hasRate = Number.isFinite(rate) && rate > 0
  const estCommission = hasRate ? Math.round((draftTotal * rate) / 100) : 0
  const estNet = Math.max(0, draftTotal - estCommission)

  const handlePresetClick = (preset) => {
    if (busy) return
    if (onAddPreset) {
      onAddPreset(preset)
      return
    }
    const emptyIdx = items.findIndex((item) => !String(item.name || '').trim())
    if (emptyIdx !== -1) {
      onUpdateItem(emptyIdx, 'name', preset.name)
      onUpdateItem(emptyIdx, 'quantity', '1')
      onUpdateItem(emptyIdx, 'unitPrice', String(preset.unitPrice))
    } else {
      onAddItem()
    }
  }

  return (
    <form className="quote-form" onSubmit={onSubmit}>
      <div className="quote-form__head">
        <h3>Báo giá điện tử</h3>
        {!hideClose && onClose && (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={onClose}
            disabled={busy}
          >
            Đóng
          </button>
        )}
      </div>

      <p className="quote-form__hint">
        Nhập hạng mục và đơn giá sau khi đã kiểm tra &amp; thương lượng với khách.
      </p>

      <div className="quote-form__type">
        <span className="quote-form__label">Hình thức thanh toán khách chọn:</span>
        <div className="quote-form__type-options" role="radiogroup" aria-label="Loại báo giá">
          <label className={quoteType === 'online' ? 'quote-type-opt is-selected' : 'quote-type-opt'}>
            <input
              type="radio"
              name={`${idPrefix}-type`}
              value="online"
              checked={quoteType === 'online'}
              onChange={() => onChangeType('online')}
              disabled={busy}
            />
            <span className="quote-type-opt__body">
              <span className="quote-type-opt__title">
                <i className="fa-solid fa-credit-card" aria-hidden="true" />
                Thanh toán Online
              </span>
              <span className="quote-type-opt__sub">
                Khách chuyển khoản · Cộng thực nhận vào Ví thu nhập
              </span>
            </span>
          </label>
          <label className={quoteType === 'cod' ? 'quote-type-opt is-selected' : 'quote-type-opt'}>
            <input
              type="radio"
              name={`${idPrefix}-type`}
              value="cod"
              checked={quoteType === 'cod'}
              onChange={() => onChangeType('cod')}
              disabled={busy}
            />
            <span className="quote-type-opt__body">
              <span className="quote-type-opt__title">
                <i className="fa-solid fa-money-bill-wave" aria-hidden="true" />
                Tiền mặt (COD)
              </span>
              <span className="quote-type-opt__sub">
                Thu trực tiếp từ khách · Ghi phí nền tảng vào Ví nợ
              </span>
            </span>
          </label>
        </div>
      </div>

      <div className="quote-form__presets">
        <span className="quote-form__label">Thêm nhanh hạng mục gợi ý:</span>
        <div className="quote-form__preset-list">
          {presets.map((preset) => (
            <button
              key={preset.name}
              type="button"
              className="quote-preset-chip"
              onClick={() => handlePresetClick(preset)}
              disabled={busy}
              title={`Thêm "${preset.name}" (${fmtMoney(preset.unitPrice)})`}
            >
              <i className="fa-solid fa-plus" aria-hidden="true" />
              <span>{preset.name}</span>
              <strong>{fmtMoney(preset.unitPrice)}</strong>
            </button>
          ))}
        </div>
      </div>

      <div className="quote-form__rows">
        <div className="quote-form__row-head" aria-hidden="true">
          <span>Hạng mục công việc / linh kiện</span>
          <span>SL</span>
          <span>Đơn giá (₫)</span>
          <span>Thành tiền</span>
          <span />
        </div>

        {items.map((item, index) => (
          <div className="quote-form__row" key={index}>
            <input
              className="quote-form__input quote-form__input--name"
              type="text"
              placeholder="Tên hạng mục (VD: Thay van khóa)"
              aria-label={`Tên hạng mục ${index + 1}`}
              value={item.name}
              onChange={(event) => onUpdateItem(index, 'name', event.target.value)}
              disabled={busy}
            />
            <input
              className="quote-form__input"
              type="number"
              min="1"
              step="1"
              aria-label="Số lượng"
              value={item.quantity}
              onChange={(event) => onUpdateItem(index, 'quantity', event.target.value)}
              disabled={busy}
            />
            <input
              className="quote-form__input"
              type="number"
              min="0"
              step="1000"
              placeholder="0"
              aria-label="Đơn giá"
              value={item.unitPrice}
              onChange={(event) => onUpdateItem(index, 'unitPrice', event.target.value)}
              disabled={busy}
            />
            <span className="quote-form__amount">
              {fmtMoney(
                (Math.trunc(Number(item.quantity)) || 0) *
                  (Math.round(Number(item.unitPrice)) || 0),
              )}
            </span>
            <button
              type="button"
              className="btn btn--danger-ghost btn--sm"
              onClick={() => onRemoveItem(index)}
              disabled={busy || items.length === 1}
              aria-label="Xóa hạng mục"
            >
              <i className="fa-solid fa-trash" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>

      <button
        type="button"
        className="btn btn--outline btn--sm quote-form__add"
        onClick={onAddItem}
        disabled={busy}
      >
        <i className="fa-solid fa-plus" aria-hidden="true" />
        Thêm hạng mục trống
      </button>

      <label className="quote-form__label" htmlFor={`${idPrefix}-note`}>
        Ghi chú cho khách
      </label>
      <textarea
        id={`${idPrefix}-note`}
        className="quote-form__textarea"
        rows="2"
        placeholder="Ví dụ: thay van, vệ sinh dàn lạnh, bảo hành 3 tháng…"
        value={note}
        onChange={(event) => onChangeNote(event.target.value)}
        disabled={busy}
      />

      {error && (
        <span className="field__error" role="alert">
          {error}
        </span>
      )}

      {(totalDiscount > 0 || (hasRate && draftTotal > 0)) && (
        <div className="quote-form__summary">
          {totalDiscount > 0 && (
            <>
              <div className="quote-form__summary-row">
                <span>Tạm tính các hạng mục</span>
                <strong>{fmtMoney(draftSubtotal)}</strong>
              </div>
              <div className="quote-form__summary-row">
                <span>Giảm giá khuyến mãi &amp; điểm của khách</span>
                <strong>-{fmtMoney(totalDiscount)}</strong>
              </div>
            </>
          )}
          {hasRate && draftTotal > 0 && (
            <div className="quote-form__summary-row">
              <span>
                {quoteType === 'cod'
                  ? `Dự kiến ghi vào Ví nợ (${rate}% phí web)`
                  : `Dự kiến cộng Ví thu nhập (sau ${rate}% phí web)`}
              </span>
              <strong>
                {quoteType === 'cod' ? fmtMoney(estCommission) : fmtMoney(estNet)}
              </strong>
            </div>
          )}
        </div>
      )}

      <div className="quote-form__foot">
        <span className="quote-form__total">
          Tổng khách thanh toán: <strong>{fmtMoney(draftTotal)}</strong>
        </span>
        <div className="quote-form__actions">
          {!hideClose && onClose && (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={onClose}
              disabled={busy}
            >
              Hủy
            </button>
          )}
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>
            <i className="fa-solid fa-paper-plane" aria-hidden="true" />
            {busy ? 'Đang gửi…' : submitLabel || 'Gửi báo giá điện tử'}
          </button>
        </div>
      </div>
    </form>
  )
}
