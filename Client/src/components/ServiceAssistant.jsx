import AssistantChat from './AssistantChat.jsx'
import { useAuth } from '../context/useAuth.js'
import { assistantApi } from '../lib/assistant.js'

const SUGGESTIONS = ['Giá bao nhiêu?', 'Bảo hành bao lâu?', 'Bao lâu thì thợ tới?']

export default function ServiceAssistant({ service }) {
  const { user } = useAuth()
  const storageKey = service
    ? `lucky_assistant_v1:service:${service.id}:${user?.uid ?? 'guest'}`
    : undefined

  if (!service) return null

  return (
    <div className="assistant-embedded">
      <AssistantChat
        key={storageKey}
        storageKey={storageKey}
        title="Hỏi nhanh về dịch vụ"
        description="Trả lời dựa trên thông tin dịch vụ."
        suggestions={SUGGESTIONS}
        onAsk={(question) => assistantApi.serviceChat(service.id, question)}
        placeholder="Hỏi về giá, bảo hành…"
        embedded
      />
    </div>
  )
}
