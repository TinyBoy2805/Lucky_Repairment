import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import ServiceBookingModal from '../components/ServiceBookingModal.jsx'
import { servicesApi } from '../lib/services.js'
import { useDebounced } from '../lib/query.js'

const CATEGORY_LABEL = {
  electric: 'Điện',
  water: 'Nước',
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

export default function Services() {
  const [services, setServices] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [category, setCategory] = useState('all') // 'all' | 'electric' | 'water'
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounced(search, 500) // 500ms debounce

  const [sort, setSort] = useState('newest') // 'newest' | 'price-asc' | 'price-desc'

  const [counts, setCounts] = useState({ all: 0, electric: 0, water: 0 })

  const [selectedService, setSelectedService] = useState(null)
  const [isModalOpen, setIsModalOpen] = useState(false)

  const loadServices = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await servicesApi.list({ category, search, sort })
      const list = data.services || []
      setServices(list)
      if (category === 'all') {
        setCounts({
          all: list.length,
          electric: list.filter((srv) => srv.category === 'electric').length,
          water: list.filter((srv) => srv.category === 'water').length,
        })
      }
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách dịch vụ.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadServices()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, category, sort])

  const handleSearchSubmit = (e) => {
    e.preventDefault()
    loadServices()
  }

  const handleResetFilters = () => {
    setCategory('all')
    setSearch('')
    setSort('newest')
  }

  const handleQuickBook = (srv) => {
    setSelectedService(srv)
    setIsModalOpen(true)
  }

  return (
    <div className="services-page">
      <div className="home-container services-page__body">
        <header className="services-head">
          <h1 className="services-head__title">Dịch vụ</h1>
          <p className="services-head__sub">
            Sửa điện nước tại nhà, báo giá trước khi làm.
          </p>
        </header>

        <div className="services-toolbar">
          <div className="services-tabs">
            <button
              type="button"
              className={`services-tab services-tab--all ${category === 'all' ? 'is-active' : ''}`}
              aria-pressed={category === 'all'}
              onClick={() => setCategory('all')}
            >
              Tất cả
              <span className="services-tab__count">{counts.all}</span>
            </button>
            <button
              type="button"
              className={`services-tab services-tab--electric ${category === 'electric' ? 'is-active' : ''}`}
              aria-pressed={category === 'electric'}
              onClick={() => setCategory('electric')}
            >
              <i className="fa-solid fa-bolt" aria-hidden="true" />
              Điện
              <span className="services-tab__count">{counts.electric}</span>
            </button>
            <button
              type="button"
              className={`services-tab services-tab--water ${category === 'water' ? 'is-active' : ''}`}
              aria-pressed={category === 'water'}
              onClick={() => setCategory('water')}
            >
              <i className="fa-solid fa-faucet-drip" aria-hidden="true" />
              Nước
              <span className="services-tab__count">{counts.water}</span>
            </button>
          </div>

          <form
            onSubmit={handleSearchSubmit}
            className="services-search"
            role="search"
          >
            <button type="submit" className="services-search__submit" aria-label="Tìm dịch vụ">
              <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
            </button>
            <input
              type="text"
              className="services-search__input"
              placeholder="Tìm theo sự cố (chập điện, máy bơm, rò rỉ…)"
              aria-label="Tìm dịch vụ theo sự cố"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </form>

          <div className="services-sort">
            <select
              className="services-sort__select"
              aria-label="Sắp xếp dịch vụ"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="newest">Mới nhất</option>
              <option value="price-asc">Giá thấp đến cao</option>
              <option value="price-desc">Giá cao đến thấp</option>
              <option value="sales">Bán chạy nhất</option>
            </select>
            <i className="fa-solid fa-chevron-down services-sort__chevron" aria-hidden="true" />
          </div>
        </div>

        {error && (
          <div className="alert alert--error services-error" role="alert">
            <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="page-loading services-loading">
            <div className="page-loading__spinner" />
            <p>Đang tải dịch vụ…</p>
          </div>
        ) : services.length === 0 ? (
          <div className="services-empty">
            <span className="services-empty__icon">
              <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
            </span>
            <p className="services-empty__text">Không có dịch vụ phù hợp</p>
            <button type="button" className="btn btn--outline btn--sm" onClick={handleResetFilters}>
              Xoá bộ lọc
            </button>
          </div>
        ) : (
          <div className="services-grid">
            {services.map((srv) => {
              const catType = srv.category === 'water' ? 'water' : 'electric'
              return (
              <article key={srv.id} className={`service-card service-card--${catType}`}>
                <Link to={`/services/${srv.id}`} className="service-card__media">
                  <img
                    src={srv.image}
                    alt={`Thợ kỹ thuật xử lý ${srv.title}`}
                    className="service-card__img"
                    loading="lazy"
                    decoding="async"
                    onError={(event) => handleImageError(event, srv.category)}
                  />
                  <span className={`service-card__badge service-card__badge--${catType}`}>
                    <i
                      className={`fa-solid ${CATEGORY_ICON[srv.category] || 'fa-wrench'}`}
                      aria-hidden="true"
                    />
                    {CATEGORY_LABEL[srv.category] || srv.categoryName}
                  </span>
                </Link>

                <div className="service-card__body">
                  <h3 className="service-card__title">
                    <Link to={`/services/${srv.id}`}>{srv.title}</Link>
                  </h3>
                  <p className="service-card__desc">{srv.shortDesc}</p>
                  <div className="service-card__meta">
                    <span className="service-card__price">{srv.priceDisplay}</span>
                    <span className="service-card__time">
                      <i className="fa-solid fa-clock" aria-hidden="true" />
                      {srv.responseTime}
                    </span>
                  </div>
                </div>

                <div className="service-card__actions">
                  <Link to={`/services/${srv.id}`} className="btn btn--outline btn--sm">
                    Chi tiết
                  </Link>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => handleQuickBook(srv)}
                  >
                    Đặt lịch
                  </button>
                </div>
              </article>
              )
            })}
          </div>
        )}
      </div>

      {selectedService && (
        <ServiceBookingModal
          service={selectedService}
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
        />
      )}
    </div>
  )
}
