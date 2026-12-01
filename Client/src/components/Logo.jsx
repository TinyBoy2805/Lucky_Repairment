export default function Logo({ light = false }) {
  return (
    <span className={`logo${light ? ' logo--light' : ''}`}>
      <span className="logo__mark">
        <i className="fa-solid fa-wrench" aria-hidden="true" />
      </span>
      <span className="logo__text">Lucky Repairment</span>
    </span>
  )
}
