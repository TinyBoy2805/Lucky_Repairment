const STATUS = {
  pending: { label: 'Chờ tiếp nhận', icon: 'fa-clock' },
  assigned: { label: 'Đã nhận việc', icon: 'fa-user-check' },
  in_progress: { label: 'Đang sửa', icon: 'fa-screwdriver-wrench' },
  done: { label: 'Hoàn thành', icon: 'fa-circle-check' },
}

export default function StatusBadge({ status }) {
  if (!status) return null

  const meta = STATUS[status]

  return (
    <span className={`status status--${status}`}>
      <i className={`fa-solid ${meta?.icon ?? 'fa-circle-info'}`} aria-hidden="true" />
      {meta?.label ?? status}
    </span>
  )
}
