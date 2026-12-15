import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowUpRight,
  ChartNoAxesColumnIncreasing,
  Check,
  LoaderCircle,
  ReceiptText,
  RotateCcw,
  SendHorizontal,
  Sparkles,
  Target,
  X,
  type LucideIcon,
} from 'lucide-react'
import { assistantApi, type AssistantAction, type AssistantMessage } from '../lib/api'
import { useAuth } from '../lib/auth'

interface ChatEntry extends AssistantMessage {
  actions?: AssistantAction[]
  model?: string
  isError?: boolean
}

const SUGGESTIONS: { icon: LucideIcon; label: string }[] = [
  { icon: ChartNoAxesColumnIncreasing, label: 'Como está meu mês?' },
  { icon: ReceiptText, label: 'Lancei um mercado de R$ 214,30 pago hoje' },
  { icon: ReceiptText, label: 'Onde estou gastando mais?' },
  { icon: Target, label: 'Criei uma meta de R$ 6.000 para viajar em julho' },
]

const MAX_TRANSCRIPT_MESSAGES = 16

function shouldShowAction(action: AssistantAction): boolean {
  if (!action.ok) return true
  return !/^(list_|get_)/.test(action.tool)
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = /\*\*([^*]+)\*\*|\u0060([^\u0060]+)\u0060/g
  let last = 0
  let match: RegExpExecArray | null
  let index = 0
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    if (match[1] !== undefined) {
      nodes.push(<strong key={keyPrefix + 'b' + index}>{match[1]}</strong>)
    } else {
      nodes.push(<code key={keyPrefix + 'c' + index}>{match[2]}</code>)
    }
    index += 1
    last = match.index + match[0].length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

function AssistantRichText({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let bullets: string[] = []
  const flush = () => {
    if (!bullets.length) return
    const current = bullets
    bullets = []
    blocks.push(
      <ul key={'ul' + blocks.length} className="assistant-richtext__list">
        {current.map((item, itemIndex) => (
          <li key={itemIndex}>{renderInline(item, 'li' + itemIndex + '_')}</li>
        ))}
      </ul>,
    )
  }
  text.split('\n').forEach((raw, lineIndex) => {
    const line = raw.trim()
    if (!line) {
      flush()
      return
    }
    const bullet = line.match(/^[-*\u2022]\s+(.*)$/)
    if (bullet) {
      bullets.push(bullet[1])
      return
    }
    flush()
    const heading = line.match(/^#{1,4}\s+(.*)$/)
    blocks.push(
      <p key={'p' + lineIndex}>{renderInline(heading ? heading[1] : line, 'l' + lineIndex + '_')}</p>,
    )
  })
  flush()
  return <div className="assistant-richtext">{blocks}</div>
}

export function AssistantChat({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (open && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [entries, busy, open])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60)
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', handler)
    }
  }, [open, onClose])

  const resizeInput = () => {
    const element = inputRef.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = Math.min(element.scrollHeight, 120) + 'px'
  }

  const run = async (conversation: ChatEntry[]) => {
    setEntries(conversation)
    setBusy(true)
    try {
      const reply = await assistantApi.chat(
        conversation.slice(-MAX_TRANSCRIPT_MESSAGES).map(({ role, text }) => ({ role, text })),
      )
      if (reply.error && !reply.reply) {
        setEntries([...conversation, { role: 'assistant', text: reply.error, actions: reply.actions, isError: true }])
      } else {
        setEntries([...conversation, { role: 'assistant', text: reply.reply, actions: reply.actions, model: reply.model }])
      }
      if (reply.actions?.some((action) => action.ok)) {
        void queryClient.invalidateQueries()
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível falar com o assistente.'
      setEntries([...conversation, { role: 'assistant', text: message, isError: true }])
    } finally {
      setBusy(false)
    }
  }

  const send = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || busy) return
    setDraft('')
    if (inputRef.current) inputRef.current.style.height = 'auto'
    const conversation: ChatEntry[] = [...entries.slice(-MAX_TRANSCRIPT_MESSAGES), { role: 'user', text: trimmed }]
    void run(conversation)
  }

  const retryLast = () => {
    if (busy) return
    let lastUser = -1
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      if (entries[index].role === 'user') {
        lastUser = index
        break
      }
    }
    if (lastUser < 0) return
    void run(entries.slice(0, lastUser + 1))
  }

  const clearConversation = () => {
    if (busy) return
    setEntries([])
    setDraft('')
    if (inputRef.current) {
      inputRef.current.style.height = 'auto'
      inputRef.current.focus()
    }
  }

  if (!open) return null
  const firstName = (user?.name ?? '').split(' ')[0] || 'você'

  return (
    <div className="assistant-backdrop" onClick={onClose}>
      <aside
        className="assistant-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Assistente Controle Total"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="assistant-header">
          <div className="assistant-header__mark" aria-hidden="true">
            <Sparkles size={18} />
          </div>
          <div className="assistant-header__text">
            <h2>Assistente</h2>
            <p>Lançamentos, metas e respostas com seus dados.</p>
          </div>
          <div className="assistant-header__actions">
            {entries.length ? (
              <button
                type="button"
                className="assistant-icon-button"
                onClick={clearConversation}
                aria-label="Limpar conversa"
                title="Limpar conversa"
                disabled={busy}
              >
                <RotateCcw size={17} aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              className="assistant-icon-button"
              onClick={onClose}
              aria-label="Fechar assistente"
              title="Fechar"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="assistant-transcript" ref={listRef} aria-live="polite">
          {entries.length === 0 ? (
            <div className="assistant-intro">
              <p className="assistant-intro__hello">Oi, {firstName}.</p>
              <p className="assistant-intro__copy">
                Peça um lançamento, crie ou ajuste metas e pergunte sobre o seu dinheiro.
              </p>
              <div className="assistant-suggestions" role="group" aria-label="Sugestões">
                {SUGGESTIONS.map(({ icon: Icon, label }) => (
                  <button
                    key={label}
                    type="button"
                    className="assistant-suggestion"
                    onClick={() => send(label)}
                    disabled={busy}
                  >
                    <Icon size={16} aria-hidden="true" />
                    <span>{label}</span>
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ol className="assistant-thread" aria-label="Conversa">
              {entries.map((entry, index) => {
                const shownActions = (entry.actions ?? []).filter(shouldShowAction)
                return (
                  <li
                    key={index}
                    className={'assistant-entry assistant-entry--' + entry.role + (entry.isError ? ' is-error' : '')}
                  >
                    {entry.role === 'user' || entry.isError ? (
                      <p className="assistant-entry__text">{entry.text}</p>
                    ) : (
                      <AssistantRichText text={entry.text} />
                    )}
                    {shownActions.length ? (
                      <div className="assistant-receipt">
                        <p className="assistant-receipt__label">O que foi feito</p>
                        <ul>
                          {shownActions.map((action, actionIndex) => (
                            <li key={actionIndex} className={action.ok ? 'is-ok' : 'is-failed'}>
                              {action.ok ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
                              <span>{action.summary}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {entry.isError ? (
                      <button type="button" className="assistant-retry" onClick={retryLast} disabled={busy}>
                        <RotateCcw size={13} aria-hidden="true" />
                        Tentar de novo
                      </button>
                    ) : null}
                  </li>
                )
              })}
            </ol>
          )}
          {busy ? (
            <div className="assistant-status" role="status">
              <LoaderCircle size={15} className="assistant-spin" aria-hidden="true" />
              <span>Consultando seus dados…</span>
            </div>
          ) : null}
        </div>

        <form
          className="assistant-composer"
          onSubmit={(event) => {
            event.preventDefault()
            send(draft)
          }}
        >
          <div className="assistant-composer__field">
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value)
                resizeInput()
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  send(draft)
                }
              }}
              placeholder="Peça um lançamento ou faça uma pergunta…"
              aria-label="Mensagem para o assistente"
              disabled={busy}
            />
            <button
              type="submit"
              className="assistant-send"
              disabled={busy || !draft.trim()}
              aria-label="Enviar mensagem"
              title="Enviar"
            >
              <SendHorizontal size={17} aria-hidden="true" />
            </button>
          </div>
          <p className="assistant-composer__hint">Enter envia · Shift + Enter quebra linha</p>
        </form>
      </aside>
    </div>
  )
}
