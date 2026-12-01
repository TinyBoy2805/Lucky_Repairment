import AssistantChat from '../../components/AssistantChat.jsx'
import { useAuth } from '../../context/useAuth.js'
import { assistantApi } from '../../lib/assistant.js'

const SUGGESTIONS = [
  'Có bao nhiêu dịch vụ điện nước?',
  'Dịch vụ nào đắt nhất?',
  'Dịch vụ nào rẻ nhất?',
  'Dịch vụ nào bảo hành dài nhất?',
  'Danh mục sửa chữa nước gồm những gì?',
]

export default function AdminAssistant() {
  const { user } = useAuth()
  const storageKey = `lucky_assistant_v1:admin:${user?.uid ?? 'guest'}`

  return (
    <div className="page">
      <header className="page__header">
        <h1>Trợ lý AI</h1>
        <p>Hỏi nhanh về dịch vụ, giá và bảo hành.</p>
      </header>

      <AssistantChat
        key={storageKey}
        storageKey={storageKey}
        title="Hỏi về danh mục"
        description="Dịch vụ nào đắt nhất, bảo hành bao lâu, danh mục nước gồm gì."
        suggestions={SUGGESTIONS}
        onAsk={(question) => assistantApi.adminQuery({ question })}
      />
    </div>
  )
}
