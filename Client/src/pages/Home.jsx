import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import ServiceBookingModal from '../components/ServiceBookingModal.jsx'
import { servicesApi } from '../lib/services.js'
import { serviceFallbackImage, serviceImage } from '../lib/media.js'

const HERO_IMAGE =
  'https://images.unsplash.com/photo-1621905251189-08b45d6a269e?auto=format&fit=crop&w=900&q=70'

const CATEGORY_TABS = [
  { key: 'all', label: 'Tất cả' },
  { key: 'electric', label: 'Điện', icon: 'fa-bolt' },
  { key: 'water', label: 'Nước', icon: 'fa-faucet-drip' },
]

const CATEGORY_ICON = {
  electric: 'fa-bolt',
  water: 'fa-faucet-drip',
}

const PROCESS_STEPS = [
  {
    number: '01',
    icon: 'fa-calendar-days',
    title: 'Đặt lịch',
    desc: 'Chọn dịch vụ và khung giờ bạn muốn.',
  },
  {
    number: '02',
    icon: 'fa-phone',
    title: 'Xác nhận',
    desc: 'Thợ gọi lại trong 5 phút để chốt lịch.',
  },
  {
    number: '03',
    icon: 'fa-receipt',
    title: 'Báo giá',
    desc: 'Kiểm tra tại nhà, báo giá trước khi sửa.',
  },
  {
    number: '04',
    icon: 'fa-circle-check',
    title: 'Hoàn tất',
    desc: 'Chạy thử, dọn dẹp và kích hoạt bảo hành.',
  },
]

const PRICING_ROWS = [
  { item: 'Khảo sát sự cố điện, nước', price: '50.000 – 100.000đ', time: '20–30 phút' },
  { item: 'Xử lý chập điện, mất điện cục bộ', price: 'Từ 200.000đ', time: '45–90 phút' },
  { item: 'Thay aptomat, cầu dao chống giật', price: '80.000 – 150.000đ', time: '30 phút' },
  { item: 'Lắp bóng đèn, công tắc, ổ cắm', price: '60.000 – 120.000đ', time: '20–30 phút' },
  { item: 'Lắp quạt trần, quạt hút thông gió', price: '150.000 – 250.000đ', time: '45–60 phút' },
  { item: 'Xử lý rò rỉ, bục vỡ đường ống', price: 'Từ 150.000đ', time: '60–120 phút' },
  { item: 'Thông tắc bồn cầu, chậu rửa, thoát sàn', price: '250.000 – 450.000đ', time: '30–60 phút' },
  { item: 'Sửa hoặc lắp máy bơm nước', price: '200.000 – 350.000đ', time: '45–90 phút' },
  { item: 'Lắp bình nóng lạnh gia đình', price: '200.000 – 300.000đ', time: '60–90 phút' },
]

/** Thẻ dịch vụ trên trang chủ: ảnh 4:3, tên, giá, 2 nút. */
function HomeServiceCard({ service, onBook }) {
  const fallback = serviceFallbackImage(service.category)
  const [src, setSrc] = useState(serviceImage(service))
  const catType = service.category === 'water' ? 'water' : service.category === 'electric' ? 'electric' : 'other'

  const handleError = () => {
    if (src !== fallback) setSrc(fallback)
    else setSrc('')
  }

  return (
    <article className={`home-service-card home-service-card--${catType}`}>
      <div className="home-service-card__media">
        {src ? (
          <img
            src={src}
            alt={service.title}
            loading="lazy"
            decoding="async"
            onError={handleError}
          />
        ) : (
          <span className="home-service-card__media-fallback">
            <i className="fa-solid fa-screwdriver-wrench" aria-hidden="true" />
          </span>
        )}
        <span className={`home-service-card__cat home-service-card__cat--${catType}`}>
          <i className={`fa-solid ${CATEGORY_ICON[service.category] || 'fa-wrench'}`} aria-hidden="true" />
          {service.category === 'electric'
            ? 'Điện'
            : service.category === 'water'
              ? 'Nước'
              : 'Dịch vụ'}
        </span>
      </div>

      <div className="home-service-card__body">
        <h3 className="home-service-card__title">
          <Link to={`/services/${service.id}`}>{service.title}</Link>
        </h3>
        <span className="home-service-card__price">{service.priceDisplay}</span>
      </div>

      <div className="home-service-card__actions">
        <Link to={`/services/${service.id}`} className="btn btn--outline btn--sm">
          Chi tiết
        </Link>
        <button type="button" className="btn btn--primary btn--sm" onClick={() => onBook(service)}>
          Đặt lịch
        </button>
      </div>
    </article>
  )
}

export default function Home() {
  const navigate = useNavigate()
  const [services, setServices] = useState([])
  const [selectedService, setSelectedService] = useState(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [activeCategory, setActiveCategory] = useState('all')
  const [heroImageFailed, setHeroImageFailed] = useState(false)

  useEffect(() => {
    let cancelled = false

    servicesApi
      .list({ sort: 'sales' })
      .then((data) => {
        if (!cancelled) setServices(data?.services ?? [])
      })
      .catch((err) => console.warn('Không thể tải dịch vụ trang chủ:', err))

    return () => {
      cancelled = true
    }
  }, [])

  const openBooking = (service) => {
    setSelectedService(service)
    setIsModalOpen(true)
  }

  const handleBookingClick = () => {
    const el = document.getElementById('services-featured')
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' })
    } else {
      navigate('/services')
    }
  }

  const featuredServices = useMemo(() => services.slice(0, 9), [services])

  const visibleServices =
    activeCategory === 'all'
      ? featuredServices
      : featuredServices.filter((service) => service.category === activeCategory)

  return (
    <>
      {/* ===== Hero ===== */}
      <section className="home-hero">
        <div className="home-container home-hero__inner">
          <div className="home-hero__content">
            <span className="home-badge">
              <i className="fa-solid fa-clock" aria-hidden="true" />
              Có mặt trong 30 phút
            </span>

            <h1 className="home-hero__title">
              Sửa <span className="home-hero__electric">điện</span>{' '}
              <span className="home-hero__water">nước</span> tại nhà trong 30 phút
            </h1>

            <p className="home-hero__desc">
              Thợ có chứng chỉ, báo giá trước khi sửa và bảo hành tới 12 tháng.
            </p>

            <div className="home-hero__actions">
              <button type="button" className="btn btn--primary" onClick={handleBookingClick}>
                <i className="fa-solid fa-calendar-days" aria-hidden="true" />
                Đặt lịch
              </button>
              <a href="tel:19006868" className="btn btn--outline">
                <i className="fa-solid fa-phone" aria-hidden="true" />
                1900 6868
              </a>
            </div>

            <div className="home-hero__chips">
              <span className="home-hero__chip">
                <i className="fa-solid fa-shield-halved" aria-hidden="true" />
                Bảo hành 12 tháng
              </span>
              <span className="home-hero__chip">
                <i className="fa-solid fa-circle-check" aria-hidden="true" />
                Thợ có chứng chỉ
              </span>
              <span className="home-hero__chip">
                <i className="fa-solid fa-receipt" aria-hidden="true" />
                Giá báo trước
              </span>
            </div>
          </div>

          <div className="home-hero__media">
            {heroImageFailed ? (
              <span className="home-hero__media-fallback">
                <i className="fa-solid fa-screwdriver-wrench" aria-hidden="true" />
              </span>
            ) : (
              <img
                src={HERO_IMAGE}
                alt="Thợ điện kiểm tra ổ cắm và bảng điện trong nhà"
                decoding="async"
                onError={() => setHeroImageFailed(true)}
              />
            )}
          </div>
        </div>
      </section>

      {/* ===== Dịch vụ phổ biến ===== */}
      <section id="services" className="home-section">
        <div id="services-featured" className="home-container">
          <div className="home-section__header">
            <div className="home-section__heading">
              <h2 className="home-section__title">Dịch vụ phổ biến</h2>
            </div>
            <Link to="/services" className="home-section__link">
              Xem tất cả
              <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </Link>
          </div>

          <div className="home-services__tabs" aria-label="Lọc dịch vụ theo nhóm">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                aria-pressed={activeCategory === tab.key}
                className={`home-tab home-tab--${tab.key} ${activeCategory === tab.key ? 'home-tab--active' : ''}`}
                onClick={() => setActiveCategory(tab.key)}
              >
                {tab.icon && <i className={`fa-solid ${tab.icon}`} aria-hidden="true" />}
                {tab.label}
              </button>
            ))}
          </div>

          {visibleServices.length > 0 ? (
            <div className="home-services__grid">
              {visibleServices.map((service) => (
                <HomeServiceCard key={service.id} service={service} onBook={openBooking} />
              ))}
            </div>
          ) : (
            <div className="home-services__empty">
              <i className="fa-solid fa-wrench" aria-hidden="true" />
              <p>Chưa có dịch vụ trong nhóm này.</p>
            </div>
          )}
        </div>
      </section>

      {/* ===== Quy trình ===== */}
      <section id="process" className="home-section home-section--gray">
        <div className="home-container">
          <div className="home-section__header">
            <div className="home-section__heading">
              <h2 className="home-section__title">Quy trình 4 bước</h2>
            </div>
          </div>

          <div className="home-process-grid">
            {PROCESS_STEPS.map((step) => (
              <div key={step.number} className="process-step">
                <div className="process-step__top">
                  <span className="process-step__number">{step.number}</span>
                  <span className="process-step__icon">
                    <i className={`fa-solid ${step.icon}`} aria-hidden="true" />
                  </span>
                </div>
                <h3 className="process-step__title">{step.title}</h3>
                <p className="process-step__desc">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ===== Bảng giá tham khảo ===== */}
      <section id="pricing" className="home-section">
        <div className="home-container">
          <div className="home-section__header">
            <div className="home-section__heading">
              <h2 className="home-section__title">Bảng giá tham khảo</h2>
            </div>
          </div>

          <div className="pricing-table-card">
            <div className="pricing-table-wrap">
              <table className="pricing-table">
                <thead>
                  <tr>
                    <th>Hạng mục</th>
                    <th>Giá</th>
                    <th>Thời gian</th>
                  </tr>
                </thead>
                <tbody>
                  {PRICING_ROWS.map((row) => (
                    <tr key={row.item}>
                      <td>{row.item}</td>
                      <td>
                        <span className="price-tag">{row.price}</span>
                      </td>
                      <td>{row.time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="pricing-note">Giá tham khảo, thợ báo giá trước khi sửa.</p>
          </div>
        </div>
      </section>

      {/* ===== CTA cuối ===== */}
      <section className="home-cta">
        <div className="home-container">
          <div className="home-cta-box">
            <h2 className="home-cta-box__title">Cần thợ ngay hôm nay?</h2>
            <div className="home-cta-box__actions">
              <button type="button" className="btn btn--primary" onClick={handleBookingClick}>
                Đặt lịch
              </button>
            </div>
          </div>
        </div>
      </section>

      {isModalOpen && (
        <ServiceBookingModal
          service={selectedService}
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
        />
      )}
    </>
  )
}
