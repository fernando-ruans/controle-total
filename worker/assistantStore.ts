import { and, asc, desc, eq, sql } from 'drizzle-orm'
import type { Db } from './db'
import * as schema from './schema'
import { uuid } from './util'

export type AttachmentKind = 'image' | 'pdf' | 'text'

export interface StoredAttachment {
  id: string
  name: string
  mimeType: string
  kind: AttachmentKind
  sizeBytes: number
  dataBase64?: string
  text?: string
  thumbnail?: string
}

export interface PublicAttachment {
  id: string
  name: string
  mimeType: string
  kind: AttachmentKind
  sizeBytes: number
  thumbnail?: string
}

export interface AssistantActionRecord {
  tool: string
  summary: string
  ok: boolean
}

export interface StoredMessageRow {
  id: string
  role: 'user' | 'assistant'
  text: string
  attachments: StoredAttachment[]
  actions: AssistantActionRecord[]
  provider: string | null
  model: string | null
  createdAt: string
}

export interface AssistantMessageView {
  id: string
  role: 'user' | 'assistant'
  text: string
  attachments: PublicAttachment[]
  actions: AssistantActionRecord[]
  provider: string | null
  model: string | null
  createdAt: string
}

export interface ConversationSummary {
  id: string
  title: string
  preview: string
  messageCount: number
  createdAt: string
  updatedAt: string
}

export interface ConversationDetail extends ConversationSummary {
  messages: AssistantMessageView[]
}

export class AttachmentError extends Error {}

let schemaReady: Promise<void> | null = null

const DDL = [
  'CREATE TABLE IF NOT EXISTS assistant_conversations (' +
    'id uuid PRIMARY KEY, ' +
    'user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, ' +
    "title text NOT NULL DEFAULT 'Nova conversa', " +
    'created_at timestamptz NOT NULL DEFAULT now(), ' +
    'updated_at timestamptz NOT NULL DEFAULT now())',
  'CREATE INDEX IF NOT EXISTS assistant_conversations_user_idx ON assistant_conversations (user_id)',
  'CREATE TABLE IF NOT EXISTS assistant_messages (' +
    'id uuid PRIMARY KEY, ' +
    'conversation_id uuid NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE, ' +
    'user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, ' +
    'role text NOT NULL, ' +
    "text text NOT NULL DEFAULT '', " +
    'attachments jsonb, ' +
    'actions jsonb, ' +
    'provider text, ' +
    'model text, ' +
    'created_at timestamptz NOT NULL DEFAULT now())',
  'CREATE INDEX IF NOT EXISTS assistant_messages_conversation_idx ON assistant_messages (conversation_id, created_at)',
]

/**
 * Creates the assistant tables on first use. This keeps the feature working
 * in environments where the Drizzle migration has not been applied yet; the
 * statements are idempotent and serialized per isolate.
 */
export async function ensureAssistantSchema(db: Db): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      for (const statement of DDL) {
        await db.execute(sql.raw(statement))
      }
    })().catch((error) => {
      schemaReady = null
      throw error
    })
  }
  await schemaReady
}

const MAX_ATTACHMENTS = 3
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const MAX_PDF_BYTES = 6 * 1024 * 1024
const MAX_TEXT_CHARS = 60_000
const MAX_THUMBNAIL_CHARS = 400_000

function extensionOf(name: string): string {
  const index = name.lastIndexOf('.')
  return index >= 0 ? name.slice(index + 1).toLowerCase() : ''
}

function estimateDecodedBytes(base64: string): number {
  return Math.floor((base64.length * 3) / 4)
}

function isBase64(value: string): boolean {
  return /^[A-Za-z0-9+/]+={0,2}$/.test(value.replace(/\s+/g, ''))
}

export function sanitizeAttachments(raw: unknown): StoredAttachment[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw new AttachmentError('Anexos inválidos.')
  if (raw.length > MAX_ATTACHMENTS) throw new AttachmentError('Envie no máximo 3 anexos por mensagem.')
  const result: StoredAttachment[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') throw new AttachmentError('Anexo inválido.')
    const input = item as Record<string, unknown>
    const name = String(input.name ?? '').trim().slice(0, 120) || 'arquivo'
    const declaredMime = String(input.mimeType ?? '').trim().toLowerCase().slice(0, 100)
    const ext = extensionOf(name)
    const dataBase64 = typeof input.dataBase64 === 'string' ? input.dataBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '') : undefined
    const text = typeof input.text === 'string' ? input.text : undefined
    const thumbnail = typeof input.thumbnail === 'string' && input.thumbnail.length <= MAX_THUMBNAIL_CHARS ? input.thumbnail : undefined

    let kind: AttachmentKind
    let mimeType = declaredMime
    if (declaredMime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
      kind = 'image'
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) {
        mimeType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
      }
      if (!dataBase64 || !isBase64(dataBase64)) throw new AttachmentError('Imagem inválida: ' + name + '.')
      const bytes = estimateDecodedBytes(dataBase64)
      if (bytes > MAX_IMAGE_BYTES) throw new AttachmentError('A imagem ' + name + ' passa de 4 MB.')
      result.push({ id: uuid(), name, mimeType, kind, sizeBytes: bytes, dataBase64, thumbnail })
    } else if (declaredMime === 'application/pdf' || ext === 'pdf') {
      kind = 'pdf'
      mimeType = 'application/pdf'
      if (!dataBase64 || !isBase64(dataBase64)) throw new AttachmentError('PDF inválido: ' + name + '.')
      const bytes = estimateDecodedBytes(dataBase64)
      if (bytes > MAX_PDF_BYTES) throw new AttachmentError('O PDF ' + name + ' passa de 6 MB.')
      result.push({ id: uuid(), name, mimeType, kind, sizeBytes: bytes, dataBase64, thumbnail })
    } else if (mimeType.startsWith('text/') || mimeType === 'application/json' || ['txt', 'md', 'csv', 'json'].includes(ext)) {
      kind = 'text'
      if (!mimeType) mimeType = ext === 'json' ? 'application/json' : ext === 'csv' ? 'text/csv' : ext === 'md' ? 'text/markdown' : 'text/plain'
      let content = text
      if (content === undefined && dataBase64) {
        try {
          const binary = atob(dataBase64)
          const bytes = new Uint8Array(binary.length)
          for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
          content = new TextDecoder().decode(bytes)
        } catch {
          throw new AttachmentError('Documento inválido: ' + name + '.')
        }
      }
      if (typeof content !== 'string') throw new AttachmentError('Documento inválido: ' + name + '.')
      content = content.slice(0, MAX_TEXT_CHARS)
      result.push({ id: uuid(), name, mimeType, kind, sizeBytes: new TextEncoder().encode(content).length, text: content, thumbnail })
    } else {
      throw new AttachmentError('Formato não suportado: ' + name + '. Use imagem (PNG/JPG/WEBP), PDF ou documento de texto (TXT, MD, CSV, JSON).')
    }
  }
  return result
}

export function publicAttachment(attachment: StoredAttachment): PublicAttachment {
  return {
    id: attachment.id,
    name: attachment.name,
    mimeType: attachment.mimeType,
    kind: attachment.kind,
    sizeBytes: attachment.sizeBytes,
    thumbnail: attachment.thumbnail || (attachment.kind === 'image' && attachment.dataBase64 ? 'data:' + attachment.mimeType + ';base64,' + attachment.dataBase64 : undefined),
  }
}

function publicActions(value: unknown): AssistantActionRecord[] {
  if (!Array.isArray(value)) return []
  return value.filter((item) => item && typeof item === 'object').map((item: any) => ({
    tool: String(item.tool ?? ''),
    summary: String(item.summary ?? ''),
    ok: Boolean(item.ok),
  }))
}

function mapMessageRow(row: typeof schema.assistantMessages.$inferSelect): AssistantMessageView {
  const attachments = Array.isArray(row.attachments) ? (row.attachments as StoredAttachment[]) : []
  return {
    id: row.id,
    role: row.role === 'assistant' ? 'assistant' : 'user',
    text: row.text,
    attachments: attachments.map(publicAttachment),
    actions: publicActions(row.actions),
    provider: row.provider,
    model: row.model,
    createdAt: row.createdAt.toISOString(),
  }
}

export function deriveConversationTitle(text: string, attachments: StoredAttachment[]): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean) return clean.length > 56 ? clean.slice(0, 56).trimEnd() + '…' : clean
  if (attachments.length) {
    const first = attachments[0]
    return (attachments.length > 1 ? attachments.length + ' anexos: ' : '') + first.name.slice(0, 48)
  }
  return 'Nova conversa'
}

async function allConversations(db: Db, uid: string) {
  return db
    .select()
    .from(schema.assistantConversations)
    .where(eq(schema.assistantConversations.userId, uid))
    .orderBy(desc(schema.assistantConversations.updatedAt))
}

async function messageIndex(db: Db, uid: string) {
  const rows = await db
    .select({
      conversationId: schema.assistantMessages.conversationId,
      role: schema.assistantMessages.role,
      text: schema.assistantMessages.text,
      createdAt: schema.assistantMessages.createdAt,
    })
    .from(schema.assistantMessages)
    .where(eq(schema.assistantMessages.userId, uid))
    .orderBy(asc(schema.assistantMessages.createdAt))
  const map = new Map<string, { count: number; preview: string }>()
  for (const row of rows) {
    const entry = map.get(row.conversationId) ?? { count: 0, preview: '' }
    entry.count += 1
    if (row.role === 'user' && !entry.preview) {
      entry.preview = row.text.replace(/\s+/g, ' ').trim().slice(0, 90)
    }
    map.set(row.conversationId, entry)
  }
  return map
}

export async function listConversations(db: Db, uid: string): Promise<ConversationSummary[]> {
  const [conversations, index] = await Promise.all([allConversations(db, uid), messageIndex(db, uid)])
  return conversations.slice(0, 60).map((row) => {
    const info = index.get(row.id)
    return {
      id: row.id,
      title: row.title,
      preview: info?.preview ?? '',
      messageCount: info?.count ?? 0,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }
  })
}

export async function getConversation(db: Db, uid: string, id: string): Promise<ConversationDetail | null> {
  const [row] = await db
    .select()
    .from(schema.assistantConversations)
    .where(and(eq(schema.assistantConversations.id, id), eq(schema.assistantConversations.userId, uid)))
    .limit(1)
  if (!row) return null
  const messages = await db
    .select()
    .from(schema.assistantMessages)
    .where(and(eq(schema.assistantMessages.conversationId, id), eq(schema.assistantMessages.userId, uid)))
    .orderBy(asc(schema.assistantMessages.createdAt))
  const views = messages.map(mapMessageRow)
  const firstUser = views.find((message) => message.role === 'user')
  return {
    id: row.id,
    title: row.title,
    preview: firstUser?.text.slice(0, 90) ?? '',
    messageCount: views.length,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    messages: views,
  }
}

export async function createConversation(db: Db, uid: string, title: string): Promise<string> {
  const id = uuid()
  await db.insert(schema.assistantConversations).values({ id, userId: uid, title: title || 'Nova conversa' })
  return id
}

export async function renameConversation(db: Db, uid: string, id: string, title: string): Promise<boolean> {
  const result = await db
    .update(schema.assistantConversations)
    .set({ title: title.slice(0, 90), updatedAt: new Date() })
    .where(and(eq(schema.assistantConversations.id, id), eq(schema.assistantConversations.userId, uid)))
    .returning({ id: schema.assistantConversations.id })
  return result.length > 0
}

export async function deleteConversation(db: Db, uid: string, id: string): Promise<boolean> {
  const result = await db
    .delete(schema.assistantConversations)
    .where(and(eq(schema.assistantConversations.id, id), eq(schema.assistantConversations.userId, uid)))
    .returning({ id: schema.assistantConversations.id })
  return result.length > 0
}

export async function touchConversation(db: Db, uid: string, id: string, title?: string): Promise<void> {
  const values: { updatedAt: Date; title?: string } = { updatedAt: new Date() }
  if (title) values.title = title
  await db
    .update(schema.assistantConversations)
    .set(values)
    .where(and(eq(schema.assistantConversations.id, id), eq(schema.assistantConversations.userId, uid)))
}

export async function appendMessage(
  db: Db,
  uid: string,
  conversationId: string,
  message: {
    role: 'user' | 'assistant'
    text: string
    attachments?: StoredAttachment[]
    actions?: AssistantActionRecord[]
    provider?: string | null
    model?: string | null
  },
): Promise<string> {
  const id = uuid()
  await db.insert(schema.assistantMessages).values({
    id,
    conversationId,
    userId: uid,
    role: message.role,
    text: message.text,
    attachments: message.attachments ?? null,
    actions: message.actions ?? null,
    provider: message.provider ?? null,
    model: message.model ?? null,
  })
  return id
}

export async function loadRecentMessages(db: Db, uid: string, conversationId: string, limit = 30): Promise<StoredMessageRow[]> {
  const rows = await db
    .select()
    .from(schema.assistantMessages)
    .where(and(eq(schema.assistantMessages.conversationId, conversationId), eq(schema.assistantMessages.userId, uid)))
    .orderBy(desc(schema.assistantMessages.createdAt))
    .limit(limit)
  return rows.reverse().map((row) => ({
    id: row.id,
    role: row.role === 'assistant' ? 'assistant' : 'user',
    text: row.text,
    attachments: Array.isArray(row.attachments) ? (row.attachments as StoredAttachment[]) : [],
    actions: publicActions(row.actions),
    provider: row.provider,
    model: row.model,
    createdAt: row.createdAt.toISOString(),
  }))
}
