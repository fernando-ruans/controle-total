import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowUpRight,
  ChartNoAxesColumnIncreasing,
  Check,
  Clock,
  FileText,
  ListClock,
  LoaderCircle,
  Paperclip,
  Pencil,
  Plus,
  ReceiptText,
  RotateCcw,
  SendHorizontal,
  Sparkles,
  SquarePen,
  Target,
  Trash,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  ApiError,
  assistantApi,
  type AssistantAction,
  type AssistantAttachment,
  type AssistantConversationSummary,
  type AssistantErrorPayload,
  type AssistantMessage,
} from '../lib/api'
import { useAuth } from '../lib/auth'

interface ChatEntry extends AssistantMessage {
  isError?: boolean
}

interface PendingAttachment {
  localId: string
  name: string
  mimeType: string
  kind: 'image' | 'pdf' | 'text'
  sizeBytes: number
  dataBase64?: string
  text?: string
  thumbnail?: string
}

const SUGGESTIONS: { icon: LucideIcon; label: string }[] = [
  { icon: ChartNoAxesColumnIncreasing, label: 'Como está meu mês?' },
  { icon: ReceiptText, label: 'Lancei um mercado de R$ 214,30 pago hoje' },
  { icon: ReceiptText, label: 'Onde estou gastando mais?' },
  { icon: Target, label: 'Criei uma meta de R$ 6.000 para viajar em julho' },
]

const MAX_ATTACHMENTS = 3
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const MAX_PDF_BYTES = 6 * 1024 * 1024
const MAX_TEXT_BYTES = 250 * 1024

function shouldShowAction(action: AssistantAction): boolean {
  if (!action.ok) return true
  return !/^(list_|get_)/.test(action.tool)
}

function formatDateTime(iso: string | undefined | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function formatTime(iso: string | undefined | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(date)
}

function formatBytes(bytes: number | undefined): string {
  if (!bytes) return ''
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB'
  return Math.max(1, Math.round(bytes / 1024)) + ' KB'
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return 'Não foi possível falar com o assistente.'
}

function errorPayload(error: unknown): AssistantErrorPayload | null {
  if (error instanceof ApiError && 'payload' in error) {
    return ((error as ApiError & { payload?: AssistantErrorPayload }).payload) ?? null
  }
  return null
}

function newLocalId(): string {
  return 'local_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8)
}

function detectKind(file: File): 'image' | 'pdf' | 'text' | null {
  const name = file.name.toLowerCase()
  const mime = (file.type || '').toLowerCase()
  if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp' || /\.(png|jpe?g|webp)$/.test(name)) return 'image'
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf'
  if (mime.startsWith('text/') || mime === 'application/json' || /\.(txt|md|csv|json)$/.test(name)) return 'text'
  return null
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('Não foi possível ler "' + file.name + '".'))
    reader.readAsDataURL(file)
  })
}

function makeThumbnail(dataUrl: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const image = new window.Image()
    image.onload = () => {
      try {
        const max = 260
        const scale = Math.min(1, max / Math.max(image.width, image.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        const context = canvas.getContext('2d')
        if (!context) {
          resolve(undefined)
          return
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.72))
      } catch {
        resolve(undefined)
      }
    }
    image.onerror = () => resolve(undefined)
    image.src = dataUrl
  })
}

async function fileToPending(file: File): Promise<PendingAttachment> {
  const kind = detectKind(file)
  if (!kind) {
    throw new Error('Formato não suportado em "' + file.name + '". Use imagem (PNG/JPG/WEBP), PDF, TXT, MD, CSV ou JSON.')
  }
  if (kind === 'image') {
    if (file.size > MAX_IMAGE_BYTES) throw new Error('A imagem "' + file.name + '" passa de 4 MB.')
    let mimeType = (file.type || '').toLowerCase()
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) {
      const lower = file.name.toLowerCase()
      mimeType = lower.endsWith('.png') ? 'image/png' : lower.endsWith('.webp') ? 'image/webp' : 'image/jpeg'
    }
    const dataUrl = await readAsDataUrl(file)
    const dataBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
    const thumbnail = await makeThumbnail(dataUrl)
    return { localId: newLocalId(), name: file.name, mimeType, kind, sizeBytes: file.size, dataBase64, thumbnail }
  }
  if (kind === 'pdf') {
    if (file.size > MAX_PDF_BYTES) throw new Error('O PDF "' + file.name + '" passa de 6 MB.')
    const dataUrl = await readAsDataUrl(file)
    return {
      localId: newLocalId(),
      name: file.name,
      mimeType: 'application/pdf',
      kind,
      sizeBytes: file.size,
      dataBase64: dataUrl.slice(dataUrl.indexOf(',') + 1),
    }
  }
  if (file.size > MAX_TEXT_BYTES) throw new Error('O documento "' + file.name + '" passa de 250 KB.')
  const text = (await file.text()).slice(0, 60000)
  const mimeType = (file.type || '').toLowerCase() || 'text/plain'
  return { localId: newLocalId(), name: file.name, mimeType, kind, sizeBytes: file.size, text }
}

function toOutgoingAttachment(item: PendingAttachment): AssistantAttachment {
  return {
    name: item.name,
    mimeType: item.mimeType,
    dataBase64: item.dataBase64,
    text: item.text,
    thumbnail: item.thumbnail,
    sizeBytes: item.sizeBytes,
  }
}

function toViewAttachment(item: PendingAttachment): AssistantAttachment {
  return {
    name: item.name,
    mimeType: item.mimeType,
    kind: item.kind,
    sizeBytes: item.sizeBytes,
    thumbnail: item.thumbnail || (item.kind === 'image' && item.dataBase64 ? 'data:' + item.mimeType + ';base64,' + item.dataBase64 : undefined),
  }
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

function AttachmentView({ attachment }: { attachment: AssistantAttachment }) {
  if (attachment.kind === 'image') {
    const source = attachment.thumbnail || (attachment.dataBase64 ? 'data:' + attachment.mimeType + ';base64,' + attachment.dataBase64 : '')
    return (
      <span className="assistant-attachment assistant-attachment--image">
        {source ? <img src={source} alt={attachment.name} /> : <FileText size={14} aria-hidden="true" />}
        <span className="assistant-attachment__name">{attachment.name}</span>
      </span>
    )
  }
  return (
    <span className="assistant-attachment">
      <FileText size={14} aria-hidden="true" />
      <span className="assistant-attachment__name">{attachment.name}</span>
      {attachment.sizeBytes ? <span className="assistant-attachment__size">{formatBytes(attachment.sizeBytes)}</span> : null}
    </span>
  )
}

export function AssistantChat({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<'chat' | 'sessions'>('chat')
  const [conversations, setConversations] = useState<AssistantConversationSummary[]>([])
  const [conversationsLoading, setConversationsLoading] = useState(false)
  const [conversationsError, setConversationsError] = useState(false)
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null)
  const [conversationMeta, setConversationMeta] = useState<{ createdAt: string; updatedAt: string; title: string } | null>(null)
  const [openingId, setOpeningId] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingAttachment[]>([])
  const [attachError, setAttachError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const refreshConversations = useCallback(async () => {
    setConversationsLoading(true)
    setConversationsError(false)
    try {
      const list = await assistantApi.listConversations()
      setConversations(list)
    } catch {
      setConversationsError(true)
    } finally {
      setConversationsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) void refreshConversations()
  }, [open, refreshConversations])

  useEffect(() => {
    if (open && view === 'chat' && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [entries, busy, open, view])

  useEffect(() => {
    if (!open) return
    const timer = view === 'chat' ? window.setTimeout(() => inputRef.current?.focus(), 80) : undefined
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (editingId) {
          setEditingId(null)
          return
        }
        onClose()
      }
    }
    window.addEventListener('keydown', handler)
    return () => {
      if (timer) window.clearTimeout(timer)
      window.removeEventListener('keydown', handler)
    }
  }, [open, view, editingId, onClose])

  const resizeInput = () => {
    const element = inputRef.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = Math.min(element.scrollHeight, 120) + 'px'
  }

  const startNewConversation = () => {
    if (busy) return
    setActiveConversationId(null)
    setConversationMeta(null)
    setEntries([])
    setPending([])
    setAttachError(null)
    setDraft('')
    setView('chat')
    if (inputRef.current) inputRef.current.style.height = 'auto'
  }

  const openConversation = async (id: string) => {
    if (busy) return
    setOpeningId(id)
    setAttachError(null)
    setPending([])
    setConfirmDeleteId(null)
    try {
      const detail = await assistantApi.getConversation(id)
      setActiveConversationId(detail.id)
      setConversationMeta({ createdAt: detail.createdAt, updatedAt: detail.updatedAt, title: detail.title })
      setEntries(detail.messages.map((message) => ({ ...message, isError: false })))
      setView('chat')
    } catch (error) {
      setEntries([{ role: 'assistant', text: errorMessage(error), isError: true }])
      setActiveConversationId(id)
      setConversationMeta(null)
      setView('chat')
    } finally {
      setOpeningId(null)
    }
  }

  const runFailure = (history: ChatEntry[], error: unknown) => {
    const payload = errorPayload(error)
    if (payload?.conversationId) {
      setActiveConversationId(payload.conversationId)
      void refreshConversations()
    }
    setEntries([
      ...history,
      {
        role: 'assistant',
        text: errorMessage(error),
        actions: payload?.actions,
        isError: true,
        createdAt: new Date().toISOString(),
      },
    ])
  }

  const send = async () => {
    const text = draft.trim()
    if (busy) return
    if (!text && !pending.length) return
    const outgoing = pending.map(toOutgoingAttachment)
    const userEntry: ChatEntry = {
      role: 'user',
      text,
      attachments: pending.map(toViewAttachment),
      createdAt: new Date().toISOString(),
    }
    const history: ChatEntry[] = [...entries, userEntry]
    setEntries(history)
    setDraft('')
    setPending([])
    setAttachError(null)
    if (inputRef.current) inputRef.current.style.height = 'auto'
    setBusy(true)
    try {
      const response = await assistantApi.chat({
        conversationId: activeConversationId,
        message: { text, attachments: outgoing.length ? outgoing : undefined },
      })
      const now = new Date().toISOString()
      setActiveConversationId(response.conversationId)
      setConversationMeta((current) => ({
        createdAt: current?.createdAt ?? now,
        updatedAt: now,
        title: response.title,
      }))
      setEntries([
        ...history,
        {
          role: 'assistant',
          text: response.reply.text,
          actions: response.reply.actions,
          provider: response.reply.provider,
          model: response.reply.model,
          createdAt: now,
        },
      ])
      if (response.reply.actions?.some((action) => action.ok)) void queryClient.invalidateQueries()
      void refreshConversations()
    } catch (error) {
      runFailure(history, error)
    } finally {
      setBusy(false)
    }
  }

  const retryLast = async () => {
    if (busy || !activeConversationId) return
    let lastUser = -1
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      if (entries[index].role === 'user') {
        lastUser = index
        break
      }
    }
    if (lastUser < 0) return
    const trimmed = entries.slice(0, lastUser + 1)
    setEntries(trimmed)
    setBusy(true)
    try {
      const response = await assistantApi.chat({ conversationId: activeConversationId, retry: true })
      const now = new Date().toISOString()
      setEntries([
        ...trimmed,
        {
          role: 'assistant',
          text: response.reply.text,
          actions: response.reply.actions,
          provider: response.reply.provider,
          model: response.reply.model,
          createdAt: now,
        },
      ])
      setConversationMeta((current) => (current ? { ...current, updatedAt: now, title: response.title } : current))
      if (response.reply.actions?.some((action) => action.ok)) void queryClient.invalidateQueries()
      void refreshConversations()
    } catch (error) {
      runFailure(trimmed, error)
    } finally {
      setBusy(false)
    }
  }

  const addFiles = async (files: File[]) => {
    if (!files.length) return
    setAttachError(null)
    const next = [...pending]
    for (const file of files) {
      if (next.length >= MAX_ATTACHMENTS) {
        setAttachError('Envie no máximo 3 anexos por mensagem.')
        break
      }
      try {
        next.push(await fileToPending(file))
      } catch (error) {
        setAttachError(error instanceof Error ? error.message : 'Não foi possível anexar o arquivo.')
      }
    }
    setPending(next)
  }

  const onPickFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    await addFiles(files)
  }

  const removePending = (localId: string) => {
    setPending((current) => current.filter((item) => item.localId !== localId))
    setAttachError(null)
  }

  const startRename = (conversation: AssistantConversationSummary) => {
    setEditingId(conversation.id)
    setEditingTitle(conversation.title)
    setConfirmDeleteId(null)
  }

  const saveRename = async (id: string) => {
    const title = editingTitle.trim()
    if (!title) return
    try {
      await assistantApi.renameConversation(id, title)
      setConversations((current) => current.map((item) => (item.id === id ? { ...item, title } : item)))
      setConversationMeta((current) => (current && activeConversationId === id ? { ...current, title } : current))
      setEditingId(null)
    } catch {
      setEditingId(null)
    }
  }

  const deleteConversation = async (id: string) => {
    try {
      await assistantApi.deleteConversation(id)
      setConversations((current) => current.filter((item) => item.id !== id))
      if (activeConversationId === id) startNewConversation()
      setConfirmDeleteId(null)
    } catch {
      setConfirmDeleteId(null)
    }
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void send()
    }
  }

  if (!open) return null
  const firstName = (user?.name ?? '').split(' ')[0] || 'você'
  const currentTitle = conversationMeta?.title || 'Nova conversa'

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
            <h2>{view === 'sessions' ? 'Conversas' : 'Assistente'}</h2>
            <p>
              {view === 'sessions'
                ? 'Retome, renomeie ou exclua suas conversas.'
                : conversationMeta
                  ? currentTitle
                  : 'Lançamentos, metas e respostas com seus dados.'}
            </p>
          </div>
          <div className="assistant-header__actions">
            {view === 'chat' ? (
              <>
                <button
                  type="button"
                  className="assistant-icon-button"
                  onClick={startNewConversation}
                  aria-label="Nova conversa"
                  title="Nova conversa"
                  disabled={busy}
                >
                  <SquarePen size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="assistant-icon-button"
                  onClick={() => {
                    setView('sessions')
                    setConfirmDeleteId(null)
                    void refreshConversations()
                  }}
                  aria-label={'Conversas' + (conversations.length ? ' (' + conversations.length + ')' : '')}
                  title="Conversas"
                >
                  <ListClock size={17} aria-hidden="true" />
                </button>
              </>
            ) : (
              <button
                type="button"
                className="assistant-icon-button"
                onClick={() => setView('chat')}
                aria-label="Voltar ao chat"
                title="Voltar ao chat"
              >
                <ArrowLeft size={17} aria-hidden="true" />
              </button>
            )}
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

        {view === 'sessions' ? (
          <div className="assistant-sessions-panel">
            <button type="button" className="assistant-new-session" onClick={startNewConversation} disabled={busy}>
              <Plus size={16} aria-hidden="true" />
              Nova conversa
            </button>
            {conversationsError ? (
              <div className="assistant-sessions-state">
                <p>Não foi possível carregar suas conversas.</p>
                <button type="button" className="assistant-retry" onClick={() => void refreshConversations()}>
                  <RotateCcw size={13} aria-hidden="true" />
                  Tentar de novo
                </button>
              </div>
            ) : conversationsLoading && !conversations.length ? (
              <div className="assistant-sessions-state" role="status">
                <LoaderCircle size={15} className="assistant-spin" aria-hidden="true" />
                Carregando conversas…
              </div>
            ) : !conversations.length ? (
              <div className="assistant-sessions-state">
                <p>Nenhuma conversa ainda. Suas conversas com o assistente aparecerão aqui.</p>
                <button type="button" className="assistant-new-session" onClick={startNewConversation}>
                  <Plus size={16} aria-hidden="true" />
                  Iniciar conversa
                </button>
              </div>
            ) : (
              <ul className="assistant-sessions" aria-label="Histórico de conversas">
                {conversations.map((conversation) => (
                  <li
                    key={conversation.id}
                    className={
                      'assistant-session-row' +
                      (conversation.id === activeConversationId ? ' is-active' : '') +
                      (conversation.id === editingId ? ' is-editing' : '')
                    }
                  >
                    {editingId === conversation.id ? (
                      <form
                        className="assistant-session__rename"
                        onSubmit={(event) => {
                          event.preventDefault()
                          void saveRename(conversation.id)
                        }}
                      >
                        <input
                          value={editingTitle}
                          onChange={(event) => setEditingTitle(event.target.value)}
                          aria-label="Novo título da conversa"
                          maxLength={90}
                          autoFocus
                        />
                        <button type="submit" className="assistant-session__save">Salvar</button>
                        <button type="button" onClick={() => setEditingId(null)}>Cancelar</button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="assistant-session"
                          onClick={() => void openConversation(conversation.id)}
                          disabled={busy || openingId === conversation.id}
                        >
                          <span className="assistant-session__title">{conversation.title}</span>
                          {conversation.preview ? (
                            <span className="assistant-session__preview">{conversation.preview}</span>
                          ) : null}
                          <span className="assistant-session__meta">
                            Iniciada em {formatDateTime(conversation.createdAt)} · {conversation.messageCount}{' '}
                            {conversation.messageCount === 1 ? 'mensagem' : 'mensagens'} · última atividade{' '}
                            {formatDateTime(conversation.updatedAt)}
                          </span>
                        </button>
                        <div className="assistant-session__tools">
                          <button
                            type="button"
                            onClick={() => startRename(conversation)}
                            aria-label={'Renomear conversa ' + conversation.title}
                            title="Renomear"
                          >
                            <Pencil size={14} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(conversation.id)}
                            aria-label={'Excluir conversa ' + conversation.title}
                            title="Excluir"
                          >
                            <Trash size={14} aria-hidden="true" />
                          </button>
                        </div>
                        {confirmDeleteId === conversation.id ? (
                          <div className="assistant-session__confirm" role="group" aria-label="Confirmar exclusão">
                            <span>Excluir esta conversa?</span>
                            <button type="button" className="assistant-session__danger" onClick={() => void deleteConversation(conversation.id)}>
                              Excluir
                            </button>
                            <button type="button" onClick={() => setConfirmDeleteId(null)}>
                              Cancelar
                            </button>
                          </div>
                        ) : null}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <>
            <div className="assistant-transcript" ref={listRef} aria-live="polite">
              {entries.length === 0 ? (
                <div className="assistant-intro">
                  <p className="assistant-intro__hello">Oi, {firstName}.</p>
                  <p className="assistant-intro__copy">
                    Peça um lançamento, crie ou ajuste metas e pergunte sobre o seu dinheiro. Você também pode anexar
                    imagens, PDFs e documentos de texto.
                  </p>
                  <div className="assistant-suggestions" role="group" aria-label="Sugestões">
                    {SUGGESTIONS.map(({ icon: Icon, label }) => (
                      <button
                        key={label}
                        type="button"
                        className="assistant-suggestion"
                        onClick={() => {
                          setDraft(label)
                          window.setTimeout(() => inputRef.current?.focus(), 0)
                        }}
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
                  {conversationMeta?.createdAt ? (
                    <li className="assistant-thread__origin">
                      <Clock size={13} aria-hidden="true" />
                      <span>
                        {conversationMeta?.title ? <strong>{conversationMeta.title} · </strong> : null}
                        Conversa iniciada em {formatDateTime(conversationMeta.createdAt)}
                      </span>
                    </li>
                  ) : null}
                  {entries.map((entry, index) => {
                    const shownActions = (entry.actions ?? []).filter(shouldShowAction)
                    return (
                      <li
                        key={entry.id ?? index}
                        className={'assistant-entry assistant-entry--' + entry.role + (entry.isError ? ' is-error' : '')}
                      >
                        {entry.role === 'user' || entry.isError ? (
                          <p className="assistant-entry__text">{entry.text}</p>
                        ) : (
                          <AssistantRichText text={entry.text} />
                        )}
                        {entry.attachments?.length ? (
                          <div className="assistant-entry__attachments">
                            {entry.attachments.map((attachment, attachmentIndex) => (
                              <AttachmentView key={attachment.id ?? attachmentIndex} attachment={attachment} />
                            ))}
                          </div>
                        ) : null}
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
                          <button type="button" className="assistant-retry" onClick={() => void retryLast()} disabled={busy}>
                            <RotateCcw size={13} aria-hidden="true" />
                            Tentar de novo
                          </button>
                        ) : null}
                        {entry.createdAt ? (
                          <time className="assistant-entry__time" dateTime={entry.createdAt}>
                            {formatTime(entry.createdAt)}
                          </time>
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
                void send()
              }}
            >
              {pending.length ? (
                <div className="assistant-pending" aria-label="Anexos prontos para enviar">
                  {pending.map((item) => (
                    <span key={item.localId} className="assistant-pending__item">
                      {item.kind === 'image' && (item.thumbnail || item.dataBase64) ? (
                        <img
                          className="assistant-pending__thumb"
                          src={item.thumbnail || 'data:' + item.mimeType + ';base64,' + item.dataBase64}
                          alt={item.name}
                        />
                      ) : (
                        <FileText size={14} aria-hidden="true" />
                      )}
                      <span className="assistant-pending__name">{item.name}</span>
                      <button
                        type="button"
                        onClick={() => removePending(item.localId)}
                        aria-label={'Remover anexo ' + item.name}
                        title="Remover anexo"
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
              {attachError ? (
                <p className="assistant-attach-error" role="alert">{attachError}</p>
              ) : null}
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="assistant-file-input"
                accept="image/png,image/jpeg,image/webp,application/pdf,.txt,.md,.csv,.json,text/plain,text/markdown,text/csv,application/json"
                onChange={(event) => void onPickFiles(event)}
                tabIndex={-1}
                aria-hidden="true"
              />
              <div className="assistant-composer__field">
                <button
                  type="button"
                  className="assistant-attach-button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Anexar arquivo"
                  title="Anexar imagem, PDF ou documento"
                  disabled={busy || pending.length >= MAX_ATTACHMENTS}
                >
                  <Paperclip size={17} aria-hidden="true" />
                </button>
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={draft}
                  onChange={(event) => {
                    setDraft(event.target.value)
                    resizeInput()
                  }}
                  onKeyDown={onKeyDown}
                  onPaste={(event) => {
                    const files = Array.from(event.clipboardData?.files ?? [])
                    if (files.length) {
                      event.preventDefault()
                      void addFiles(files)
                    }
                  }}
                  placeholder="Peça um lançamento ou faça uma pergunta…"
                  aria-label="Mensagem para o assistente"
                  disabled={busy}
                />
                <button
                  type="submit"
                  className="assistant-send"
                  disabled={busy || (!draft.trim() && !pending.length)}
                  aria-label="Enviar mensagem"
                  title="Enviar"
                >
                  <SendHorizontal size={17} aria-hidden="true" />
                </button>
              </div>
              <p className="assistant-composer__hint">
                Enter envia · Shift + Enter quebra linha · até 3 anexos (imagem, PDF ou texto)
              </p>
            </form>
          </>
        )}
      </aside>
    </div>
  )
}
