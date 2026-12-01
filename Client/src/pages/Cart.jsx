import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useCart } from '../context/useCart.js'
import { useAuth } from '../context/useAuth.js'
import CartCheckoutModal from '../components/CartCheckoutModal.jsx'
import { fmtMoney } from '../lib/format.js'

export default function Cart() {
  const { items, totalAmount, totalItems, removeItem } = useCart()
  const { user } = useAuth()
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false)

  if (items.length === 0) {
    return (
      <div className="page">
        <div className="cart-state">
          <div className="cart-state__icon" aria-hidden="true">
            <i className="fa-solid fa-cart-shopping" />
          </div>
          <h1>Giỏ dịch vụ</h1>
          <p>Bạn chưa chọn dịch vụ nào.</p>
          <Link to="/services" className="btn btn--primary">
            Xem dịch vụ
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="page">
      <header className="page__header">
        <h1>Giỏ dịch vụ</h1>
        <p>{totalItems} dịch vụ đã chọn. Giá hiển thị là giá tham khảo.</p>
      </header>

      <div className="cart">
        <section className="cart__list-wrap" aria-label="Dịch vụ trong giỏ">
          <ul className="cart-list">
            {items.map((item) => (
              <li key={item.key} className="cart-item">
                <Link to={`/services/${item.productId}`} className="cart-item__thumb">
                  {item.productImage ? (
                    <img
                      src={item.productImage}
                      alt={item.productName}
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <i className="fa-solid fa-wrench" aria-hidden="true" />
                  )}
                </Link>

                <div className="cart-item__body">
                  <Link to={`/services/${item.productId}`} className="cart-item__name">
                    {item.productName}
                  </Link>
                  <span className="cart-item__price">{fmtMoney(item.price)}</span>
                </div>

                <button
                  type="button"
                  className="cart-item__remove"
                  onClick={() => removeItem(item.key)}
                  aria-label={`Xoá ${item.productName} khỏi giỏ`}
                >
                  <i className="fa-solid fa-xmark" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <aside className="cart__aside">
          <div className="cart-summary">
            <h2 className="cart-summary__title">Tóm tắt</h2>
            <div className="cart-summary__row">
              <span>Tạm tính</span>
              <span>{fmtMoney(totalAmount)}</span>
            </div>
            <div className="cart-summary__row cart-summary__row--total">
              <span>Tổng</span>
              <span>{fmtMoney(totalAmount)}</span>
            </div>
            <button
              type="button"
              className="btn btn--primary btn--block cart-summary__cta"
              onClick={() => setIsCheckoutOpen(true)}
            >
              Thanh toán
            </button>
            <Link to="/services" className="cart-summary__more">
              Chọn thêm dịch vụ
            </Link>
          </div>
        </aside>
      </div>

      {isCheckoutOpen && (
        <CartCheckoutModal
          isOpen={isCheckoutOpen}
          items={items}
          user={user}
          onClose={() => setIsCheckoutOpen(false)}
        />
      )}
    </div>
  )
}
