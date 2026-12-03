/**
 * Ô nhập mã OTP 6 chữ số.
 * Dùng 1 input để hỗ trợ dán mã và trình quản lý mật khẩu/one-time-code tốt hơn.
 */
export default function OtpInput({
  id = 'otp',
  value,
  onChange,
  length = 6,
  disabled = false,
  error,
  autoFocus = false,
}) {
  const handleChange = (event) => {
    const digits = event.target.value.replace(/\D/g, '').slice(0, length)
    onChange(digits)
  }

  return (
    <div className={`otp-input${error ? ' is-error' : ''}`}>
      <label className="otp-input__label" htmlFor={id}>
        Mã xác thực
      </label>
      <input
        id={id}
        className="otp-input__field"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={length}
        value={value}
        onChange={handleChange}
        disabled={disabled}
        autoFocus={autoFocus}
        placeholder={'•'.repeat(length)}
        aria-label="Mã xác thực OTP"
        aria-invalid={error ? 'true' : undefined}
      />
      {error && (
        <span className="field__error" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}
