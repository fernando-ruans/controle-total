import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { X, SendHorizontal, Sparkles } from 'lucide-react'
import { assistantApi, type AssistantAction, type AssistantMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { Button } from './ui'

interface ChatEntry extends AssistantMessage {
  actions?: AssistantAction[]
  model?: string
  error?: string
}

const SUGGESTIONS = [
  'Como está meu mês?',
  'Lancei um mercado de R$ 214,30 pago hoje',
  'Onde estou gastando mais?',
  'Criei uma meta de R$ 6.000 para viajar em julho',
]

export function AssistantChat({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [entries, busy, open])

  useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])

  const send = async (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || busy) return
    const history = [...entries.slice(-16), { role: 'user' as const, text: trimmed }]
    setEntries(history)
    setDraft('')
    setBusy(true)
    try {
      const reply = await assistantApi.chat(
        history.map(({ role, text: messageText }) => ({ role, text: messageText })),
      )
      setEntries((current) => [
        ...current,
        {
          role: 'assistant',
          text: reply.error && !reply.reply ? `\u26a0\ufe0f ${reply.error}` : reply.reply,
          actions: reply.actions,
          model: reply.model,
        },
      ])
      if (reply.actions?.some((action) => action.ok)) {
        void queryClient.invalidateQueries()
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível falar com o assistente.'
      setEntries((current) => [...current, { role: 'assistant', text: `\u26a0\ufe0f ${message}` }])
    } finally {
      setBusy(false)
    }
  }

  if (!open) return null
  const firstName = (user?.name ?? '').split(' ')[0] || 'você'

  return (
    <div className="assistant-backdrop" onClick={onClose}>
      <aside
        className="assistant-drawer"
        role="dialog"
        aria-label="Assistente Controle Total"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="assistant-drawer__header">
          <div>
            <h2>Assistente</h2>
            <p>Registra lançamentos e responde com seus dados.</p>
          </div>
          <button className="assistant-drawer__close" onClick={onClose} aria-label="Fechar assistente">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="assistant-drawer__messages" ref={listRef}>
          {entries.length === 0 ? (
            <div className="assistant-empty">
              <Sparkles size={20} aria-hidden="true" />
              <p>Oi, {firstName}. Posso lançar despesas, marcar pagamentos, criar metas e resumir seus números.</p>
              <div className="assistant-empty__suggestions">
                {SUGGESTIONS.map((suggestion) => (
                  <button key={suggestion} onClick={() => void send(suggestion)} disabled={busy}>
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            entries.map((entry, index) => (
              <div key={index} className={`assistant-message assistant-message--${entry.role}`}>
                <p>{entry.text}</p>
                {entry.actions?.length ? (
                  <ul className="assistant-message__actions">
                    {entry.actions.map((action, actionIndex) => (
                      <li key={actionIndex} className={action.ok ? 'is-ok' : 'is-failed'}>
                        {action.ok ? '✓' : '✕'} {action.summary}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))
          )}
          {busy ? <div className="assistant-message assistant-message--assistant"><p className="assistant-typing" aria-label="Assistente digitando">···</p></div> : null}
        </div>

        <form
          className="assistant-drawer__composer"
          onSubmit={(event) => {
            event.preventDefault()
            void send(draft)
          }}
        >
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Peça um lançamento ou faça uma pergunta…"
            aria-label="Mensagem para o assistente"
            disabled={busy}
          />
          <Button variant="primary" size="sm" type="submit" disabled={busy || !draft.trim()}>
            <SendHorizontal size={16} aria-hidden="true" />
            <span className="sr-only">Enviar</span>
          </Button>
        </form>
      </aside>
    </div>
  )
}
