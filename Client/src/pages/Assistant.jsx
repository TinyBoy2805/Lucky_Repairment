import AssistantChat from '../components/AssistantChat.jsx'
import { useAuth } from '../context/useAuth.js'
import { assistantApi } from '../lib/assistant.js'

const SUGGESTIONS = [
  'Sửa bình nóng lạnh giá bao nhiêu?',
  'Bảo hành bao lâu?',
  'Hủy đơn có mất phí không?',
  'Thanh toán bằng cách nào?',
  'Thông tắc bồn cầu mất bao lâu?',
]

export default function Assistant() {
  const { user } = useAuth()
  const storageKey = `lucky_assistant_v1:chat:${user?.uid ?? 'guest'}`

  return (
    <div className="assistant-page">
      <div className="home-container">
        <header className="assistant-page__header">
          <h1>Trợ lý sửa chữa</h1>
          <p>Hỏi nhanh về giá, bảo hành, đơn hàng và thanh toán.</p>
        </header>

        <AssistantChat
          key={storageKey}
          storageKey={storageKey}
          title="Bạn cần hỗ trợ gì?"
          suggestions={SUGGESTIONS}
          onAsk={(question) => assistantApi.chat({ question })}
        />

        <p className="assistant-page__note">
          <i className="fa-solid fa-circle-info" aria-hidden="true" />
          Giá chỉ mang tính tham khảo, thợ báo giá trước khi sửa.
        </p>
      </div>
    </div>
  )
}
