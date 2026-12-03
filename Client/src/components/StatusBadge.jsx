const STATUS = {
  pending: { label: 'Chờ tiếp nhận', icon: 'fa-clock' },
  assigned: { label: 'Đã nhận việc', icon: 'fa-user-check' },
  in_progress: { label: 'Đang kiểm tra / sửa', icon: 'fa-screwdriver-wrench' },
  done: { label: 'Đã hoàn thành', icon: 'fa-circle-check' },
  on_the_way: { label: 'Đang trên đường tới', icon: 'fa-truck-fast' },
  arrived: { label: 'Đã tới nơi', icon: 'fa-location-dot' },
  quoted: { label: 'Đã gửi báo giá', icon: 'fa-file-invoice-dollar' },
  accepted: { label: 'Đã đồng ý báo giá', icon: 'fa-check' },
  delivering: { label: 'Đang trên đường tới', icon: 'fa-truck-fast' },
  completed: { label: 'Đã hoàn thành', icon: 'fa-circle-check' },
  cancelled: { label: 'Đã hủy', icon: 'fa-circle-xmark' },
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
