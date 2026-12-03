import { useState } from 'react'
import Field from './Field.jsx'

export default function PasswordField({ id, label = 'Mật khẩu', ...props }) {
  const [visible, setVisible] = useState(false)

  return (
    <Field
      id={id}
      label={label}
      type={visible ? 'text' : 'password'}
      action={
        <button
          type="button"
          className="field__action"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          aria-pressed={visible}
          tabIndex={-1}
        >
          <i
            className={`fa-solid ${visible ? 'fa-eye-slash' : 'fa-eye'}`}
            aria-hidden="true"
          />
        </button>
      }
      {...props}
    />
  )
}
