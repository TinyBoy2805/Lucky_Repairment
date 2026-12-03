const STATUS = {
  open: { label: 'Đang mở', icon: 'fa-inbox' },
  resolved: { label: 'Đã xử lý', icon: 'fa-circle-check' },
  rejected: { label: 'Đã từ chối', icon: 'fa-ban' },
  pending: { label: 'Chờ xử lý', icon: 'fa-clock' },
  confirmed: { label: 'Đã xác nhận', icon: 'fa-check' },
  failed: { label: 'Thất bại', icon: 'fa-circle-xmark' },
}

export default function AdminBadge({ status }) {
  if (!status) return null

  const meta = STATUS[status]

  return (
    <span className={`status status--${status}`}>
      <i className={`fa-solid ${meta?.icon ?? 'fa-circle-info'}`} aria-hidden="true" />
      {meta?.label ?? status}
    </span>
  )
}
