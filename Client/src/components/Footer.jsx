import { Link } from 'react-router-dom'
import Logo from './Logo.jsx'

export default function Footer() {
  return (
    <footer id="contact" className="home-footer">
      <div className="home-container home-footer__inner">
        <div className="home-footer__col">
          <div className="home-footer__logo">
            <Logo light />
          </div>
          <p className="home-footer__about">
            Thợ điện nước có chứng chỉ, phục vụ tận nhà 24/7.
          </p>
          <ul className="home-footer__contact">
            <li>
              <i className="fa-solid fa-phone" aria-hidden="true" />
              <a href="tel:19006868">1900 6868</a>
            </li>
            <li>
              <i className="fa-solid fa-envelope" aria-hidden="true" />
              <a href="mailto:hotro@luckyrepair.vn">hotro@luckyrepair.vn</a>
            </li>
            <li>
              <i className="fa-solid fa-clock" aria-hidden="true" />
              <span>24/7 kể cả ngày lễ</span>
            </li>
          </ul>
        </div>

        <div className="home-footer__col">
          <h4 className="home-footer__title">Dịch vụ</h4>
          <ul className="home-footer__links">
            <li>
              <Link to="/services/sua-chap-dien">Sửa chập điện, mất điện</Link>
            </li>
            <li>
              <Link to="/services/sua-may-bom-nuoc">Sửa máy bơm nước</Link>
            </li>
            <li>
              <Link to="/services/ro-ri-ong-nuoc">Dò rò rỉ, bục vỡ ống nước</Link>
            </li>
            <li>
              <Link to="/services/thong-tac-cong-bon-cau">Thông tắc cống, bồn cầu</Link>
            </li>
            <li>
              <Link to="/services/lap-binh-nong-lanh">Lắp bình nóng lạnh</Link>
            </li>
          </ul>
        </div>

        <div className="home-footer__col">
          <h4 className="home-footer__title">Hỗ trợ</h4>
          <ul className="home-footer__links">
            <li>
              <a href="/#process">Quy trình</a>
            </li>
            <li>
              <a href="/#pricing">Bảng giá</a>
            </li>
            <li>
              <Link to="/assistant">Trợ lý AI</Link>
            </li>
            <li>
              <a href="/#contact">Liên hệ</a>
            </li>
          </ul>
        </div>
      </div>

      <div className="home-footer__bottom">
        <div className="home-container">
          <p>© 2026 Lucky Repairment</p>
        </div>
      </div>
    </footer>
  )
}
