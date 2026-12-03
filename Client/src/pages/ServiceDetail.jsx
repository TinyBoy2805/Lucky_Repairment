import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import ServiceBookingModal from '../components/ServiceBookingModal.jsx'
import ServiceComments from '../components/ServiceComments.jsx'
import ServiceAssistant from '../components/ServiceAssistant.jsx'
import { servicesApi } from '../lib/services.js'
import { useCart } from '../context/useCart.js'
import { useAuth } from '../context/useAuth.js'

const CATEGORY_LABEL = {
  electric: 'Sửa chữa điện',
  water: 'Sửa chữa nước',
}

const CATEGORY_ICON = {
  electric: 'fa-bolt',
  water: 'fa-faucet-drip',
}

const FALLBACK_IMAGES = {
  electric:
    'https://images.unsplash.com/photo-1621905251189-08b45d6a269e?auto=format&fit=crop&w=800&q=70',
  water:
    'https://images.unsplash.com/photo-1584622650111-993a426fbf0a?auto=format&fit=crop&w=800&q=70',
}

const handleImageError = (event, category) => {
  const img = event.currentTarget
  if (img.dataset.fallback === 'true') return
  img.dataset.fallback = 'true'
  img.src = FALLBACK_IMAGES[category] || FALLBACK_IMAGES.electric
}

function ServiceCard({ service }) {
  const catType = service.category === 'water' ? 'water' : 'electric'
  return (
    <article className={`service-card service-card--${catType}`}>
      <Link to={`/services/${service.id}`} className="service-card__media">
        <img
          src={service.image}
          alt={`Thợ kỹ thuật xử lý ${service.title}`}
          className="service-card__img"
          loading="lazy"
          decoding="async"
          onError={(event) => handleImageError(event, service.category)}
        />
        <span className={`service-card__badge service-card__badge--${catType}`}>
          <i
            className={`fa-solid ${CATEGORY_ICON[service.category] || 'fa-wrench'}`}
            aria-hidden="true"
          />
          {CATEGORY_LABEL[service.category] || service.categoryName}
        </span>
      </Link>

      <div className="service-card__body">
        <h3 className="service-card__title">
          <Link to={`/services/${service.id}`}>{service.title}</Link>
        </h3>
        <p className="service-card__desc">{service.shortDesc}</p>
        <div className="service-card__meta">
          <span className="service-card__price">{service.priceDisplay}</span>
          <span className="service-card__time">
            <i className="fa-solid fa-clock" aria-hidden="true" />
            {service.responseTime}
          </span>
        </div>
      </div>

      <div className="service-card__actions service-card__actions--single">
        <Link to={`/services/${service.id}`} className="btn btn--outline btn--sm">
          Chi tiết
        </Link>
      </div>
    </article>
  )
}

export default function ServiceDetail() {
  const { id } = useParams()
  const { addItem } = useCart()
  const { user } = useAuth()

  const [service, setService] = useState(null)
  const [relatedServices, setRelatedServices] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [isModalOpen, setIsModalOpen] = useState(false)

  useEffect(() => {
    let isMounted = true
    window.scrollTo({ top: 0, behavior: 'smooth' })

    const loadData = async () => {
      try {
        const { service: srv } = await servicesApi.get(id)
        if (!isMounted) return
        setService(srv)
        setError('')

        // Ghi nhận lượt xem (không chặn giao diện nếu lỗi)
        servicesApi.view(id).catch(() => {})

        // Tải các dịch vụ liên quan
        const { services: all } = await servicesApi.list({ category: srv.category })
        if (!isMounted) return
        setRelatedServices(all.filter((item) => item.id !== srv.id).slice(0, 3))
      } catch (err) {
        if (!isMounted) return
        setError(err.message || 'Không thể tải thông tin dịch vụ.')
      } finally {
        if (isMounted) setLoading(false)
      }
    }

    loadData()
    return () => {
      isMounted = false
    }
  }, [id])

  if (loading) {
    return (
      <div className="service-detail">
        <div className="home-container service-detail__body">
          <div className="service-state">
            <span className="service-state__icon">
              <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />
            </span>
            <p className="service-state__text">Đang tải dịch vụ…</p>
          </div>
        </div>
      </div>
    )
  }

  if (error || !service) {
    const isError = Boolean(error)
    return (
      <div className="service-detail">
        <div className="home-container service-detail__body">
          <div className="service-state">
            <span className={`service-state__icon ${isError ? 'service-state__icon--danger' : ''}`}>
              <i
                className={`fa-solid ${isError ? 'fa-triangle-exclamation' : 'fa-circle-info'}`}
                aria-hidden="true"
              />
            </span>
            <h1 className="service-state__title">
              {isError ? 'Không tải được dịch vụ' : 'Không tìm thấy dịch vụ'}
            </h1>
            <p className="service-state__text">
              {error || 'Dịch vụ này không còn trong danh mục.'}
            </p>
            <div className="service-state__actions">
              <Link to="/services" className="btn btn--primary">
                <i className="fa-solid fa-arrow-left" aria-hidden="true" />
                Về danh mục dịch vụ
              </Link>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const catType = service.category === 'water' ? 'water' : 'electric'

  return (
    <div className={`service-detail service-detail--${catType}`}>
      <main className="home-container service-detail__body">
        <nav className="breadcrumb" aria-label="Đường dẫn trang">
          <Link to="/services">Dịch vụ</Link>
          <span className="breadcrumb__sep" aria-hidden="true">/</span>
          <span className="breadcrumb__current" aria-current="page">{service.title}</span>
        </nav>

        <section className="service-hero">
          <div className="service-hero__media">
            <img
              src={service.image}
              alt={`Thợ kỹ thuật xử lý ${service.title}`}
              className="service-hero__img"
              decoding="async"
              onError={(event) => handleImageError(event, service.category)}
            />
          </div>

          <div className="service-hero__content">
            <span className="service-hero__tag">
              <i
                className={`fa-solid ${CATEGORY_ICON[service.category] || 'fa-wrench'}`}
                aria-hidden="true"
              />
              {CATEGORY_LABEL[service.category] || service.categoryName}
            </span>

            <h1 className="service-hero__title">{service.title}</h1>

            <p className="service-hero__desc">{service.shortDesc}</p>

            <ul className="service-chips">
              <li className="service-chip service-chip--accent">
                <i className="fa-solid fa-tag" aria-hidden="true" />
                <strong>{service.priceDisplay}</strong>
              </li>
              <li className="service-chip">
                <i className="fa-solid fa-clock" aria-hidden="true" />
                Có mặt {service.responseTime}
              </li>
              <li className="service-chip">
                <i className="fa-solid fa-shield-halved" aria-hidden="true" />
                Bảo hành {service.warranty}
              </li>
            </ul>

            <div className="service-hero__actions">
              <button
                type="button"
                className="btn btn--primary btn--lg"
                onClick={() => setIsModalOpen(true)}
              >
                <i className="fa-solid fa-calendar-days" aria-hidden="true" />
                Đặt lịch
              </button>
              <button
                type="button"
                className="btn btn--outline btn--lg"
                onClick={() => addItem(service)}
              >
                <i className="fa-solid fa-cart-shopping" aria-hidden="true" />
                Thêm vào giỏ
              </button>
            </div>

            <a href="tel:19006868" className="service-hotline">
              <i className="fa-solid fa-phone" aria-hidden="true" />
              Hotline 1900 6868
            </a>
          </div>
        </section>

        <ul className="service-perks">
          <li className="service-perk">
            <i className="fa-solid fa-clock" aria-hidden="true" />
            <span className="service-perk__text">Có mặt nhanh</span>
          </li>
          <li className="service-perk">
            <i className="fa-solid fa-tag" aria-hidden="true" />
            <span className="service-perk__text">Báo giá trước</span>
          </li>
          <li className="service-perk">
            <i className="fa-solid fa-screwdriver-wrench" aria-hidden="true" />
            <span className="service-perk__text">Thợ tay nghề cao</span>
          </li>
          <li className="service-perk">
            <i className="fa-solid fa-shield-halved" aria-hidden="true" />
            <span className="service-perk__text">Bảo hành {service.warranty}</span>
          </li>
        </ul>

        <section className="service-block">
          <h2 className="service-block__title">Dấu hiệu sự cố</h2>
          <ul className="service-signs">
            {service.signs?.map((sign, idx) => (
              <li key={idx} className="service-sign">
                <span className="service-sign__icon">
                  <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                </span>
                <p className="service-sign__text">{sign}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="service-block">
          <h2 className="service-block__title">Bảng giá hạng mục</h2>
          <div className="service-table-wrap">
            <table className="service-table">
              <thead>
                <tr>
                  <th>Hạng mục</th>
                  <th>Đơn vị</th>
                  <th>Giá tham khảo</th>
                </tr>
              </thead>
              <tbody>
                {service.priceList?.map((item, idx) => (
                  <tr key={idx}>
                    <td>
                      <strong>{item.item}</strong>
                    </td>
                    <td>{item.unit}</td>
                    <td>
                      <span className="service-price-tag">{item.price}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="service-block">
          <h2 className="service-block__title">Quy trình 4 bước</h2>
          <ol className="service-steps">
            {service.process?.map((step) => (
              <li key={step.step} className="service-step">
                <span className="service-step__num">{step.step}</span>
                <h3 className="service-step__title">{step.title}</h3>
                <p className="service-step__desc">{step.desc}</p>
              </li>
            ))}
          </ol>
        </section>

        <ServiceAssistant service={service} />

        <ServiceComments serviceId={id} user={user} />

        {relatedServices.length > 0 && (
          <section className="service-related">
            <h2 className="service-related__title">Dịch vụ liên quan</h2>
            <div className="services-grid">
              {relatedServices.map((srv) => (
                <ServiceCard key={srv.id} service={srv} />
              ))}
            </div>
          </section>
        )}
      </main>

      <ServiceBookingModal
        service={service}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />
    </div>
  )
}
