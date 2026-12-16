import { demoApi } from './demo'
import { currentMonth, todayIso } from './dates'
import { kvGet, kvRemove, kvSet, getSetting, scopedKey, setSetting } from './localDb'

export interface AiConfig {
  baseUrl: string
  model: string
  apiKey: string
}

const AI_CONFIG_KEY = 'ai_config'
const DEFAULT_AI_CONFIG: AiConfig = {
  baseUrl: 'https://ai-gateway.kilo.ai/api/v1',
  model: 'kilo-auto/free',
  apiKey: '',
}

export function getAiConfig(): AiConfig {
  const raw = getSetting(AI_CONFIG_KEY)
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<AiConfig>
      return {
        baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : DEFAULT_AI_CONFIG.baseUrl,
        model: typeof parsed.model === 'string' ? parsed.model : DEFAULT_AI_CONFIG.model,
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      }
    } catch {
      // fall through to defaults
    }
  }
  return { ...DEFAULT_AI_CONFIG }
}

export function setAiConfig(config: Partial<AiConfig>): AiConfig {
  const next: AiConfig = { ...getAiConfig(), ...config }
  next.baseUrl = next.baseUrl.trim()
  next.model = next.model.trim()
  setSetting(AI_CONFIG_KEY, JSON.stringify(next))
  return next
}

interface ToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
}

interface ToolResult {
  ok: boolean
  summary: string
  data?: unknown
}

const toolDefinitions: ToolDefinition[] = [
  { name: 'create_transaction', description: 'Cria um lançamento de receita ou despesa.', parameters: { type: 'object', properties: { type: { type: 'string', enum: ['income', 'expense'] }, description: { type: 'string' }, amount_cents: { type: 'integer' }, date: { type: 'string' }, category_name: { type: 'string' }, status: { type: 'string', enum: ['paid', 'pending'] }, account: { type: 'string' }, notes: { type: 'string' } }, required: ['type', 'description', 'amount_cents'] } },
  { name: 'update_transaction', description: 'Atualiza um lançamento existente pelo id.', parameters: { type: 'object', properties: { transaction_id: { type: 'string' }, description: { type: 'string' }, amount_cents: { type: 'integer' }, date: { type: 'string' }, status: { type: 'string', enum: ['paid', 'pending'] }, type: { type: 'string', enum: ['income', 'expense'] }, category_name: { type: 'string' }, notes: { type: 'string' } }, required: ['transaction_id'] } },
  { name: 'delete_transaction', description: 'Exclui um lançamento pelo id.', parameters: { type: 'object', properties: { transaction_id: { type: 'string' } }, required: ['transaction_id'] } },
  { name: 'list_transactions', description: 'Lista lançamentos de um mês, com filtros opcionais e ids.', parameters: { type: 'object', properties: { month: { type: 'string' }, type: { type: 'string', enum: ['income', 'expense'] }, status: { type: 'string', enum: ['paid', 'pending'] }, search: { type: 'string' } } } },
  { name: 'get_month_summary', description: 'Resumo financeiro de um mês: totais, saldo e gasto por categoria.', parameters: { type: 'object', properties: { month: { type: 'string' } } } },
  { name: 'get_overview', description: 'Panorama de um ano inteiro: receitas, despesas e saldo por mês.', parameters: { type: 'object', properties: { year: { type: 'string' } } } },
  { name: 'create_budget', description: 'Define o orçamento mensal de uma categoria.', parameters: { type: 'object', properties: { category_name: { type: 'string' }, limit_cents: { type: 'integer' }, month: { type: 'string' } }, required: ['category_name', 'limit_cents'] } },
  { name: 'list_budgets', description: 'Lista orçamentos definidos para um mês.', parameters: { type: 'object', properties: { month: { type: 'string' } } } },
  { name: 'create_goal', description: 'Cria uma meta financeira.', parameters: { type: 'object', properties: { name: { type: 'string' }, target_cents: { type: 'integer' }, target_date: { type: 'string' }, initial_cents: { type: 'integer' } }, required: ['name', 'target_cents'] } },
  { name: 'list_goals', description: 'Lista metas com ids, alvos e valores guardados.', parameters: { type: 'object' } },
  { name: 'add_goal_contribution', description: 'Registra um aporte em uma meta pelo id.', parameters: { type: 'object', properties: { goal_id: { type: 'string' }, amount_cents: { type: 'integer' }, date: { type: 'string' }, note: { type: 'string' } }, required: ['goal_id', 'amount_cents'] } },
  { name: 'update_goal', description: 'Atualiza nome, valor-alvo, prazo ou status (active/completed/archived) de uma meta pelo id.', parameters: { type: 'object', properties: { goal_id: { type: 'string' }, name: { type: 'string' }, target_cents: { type: 'integer' }, target_date: { type: 'string' }, status: { type: 'string', enum: ['active', 'completed', 'archived'] } }, required: ['goal_id'] } },
  { name: 'archive_goal', description: 'Arquiva uma meta pelo id, preservando o histórico de aportes.', parameters: { type: 'object', properties: { goal_id: { type: 'string' } }, required: ['goal_id'] } },
  { name: 'delete_goal', description: 'Exclui permanentemente uma meta e seus aportes pelo id.', parameters: { type: 'object', properties: { goal_id: { type: 'string' } }, required: ['goal_id'] } },
  { name: 'create_recurring_rule', description: 'Cria uma conta fixa mensal.', parameters: { type: 'object', properties: { type: { type: 'string', enum: ['income', 'expense'] }, description: { type: 'string' }, amount_cents: { type: 'integer' }, category_name: { type: 'string' }, day_of_month: { type: 'integer' }, start_month: { type: 'string' }, end_month: { type: 'string' }, account: { type: 'string' } }, required: ['type', 'description', 'amount_cents', 'day_of_month'] } },
  { name: 'list_recurring_rules', description: 'Lista contas fixas com ids.', parameters: { type: 'object' } },
  { name: 'create_installments', description: 'Cria uma compra parcelada com geração automática das parcelas.', parameters: { type: 'object', properties: { description: { type: 'string' }, total_amount_cents: { type: 'integer' }, installments: { type: 'integer' }, first_date: { type: 'string' }, category_name: { type: 'string' }, account: { type: 'string' } }, required: ['description', 'total_amount_cents', 'installments', 'first_date'] } },
  { name: 'list_installments', description: 'Lista compras parceladas com ids e status das parcelas.', parameters: { type: 'object' } },
  { name: 'create_investment', description: 'Cria um investimento manual.', parameters: { type: 'object', properties: { name: { type: 'string' }, asset_class: { type: 'string' }, institution: { type: 'string' }, invested_cents: { type: 'integer' }, current_value_cents: { type: 'integer' } }, required: ['name', 'asset_class', 'invested_cents'] } },
  { name: 'list_investments', description: 'Lista investimentos com ids e valores.', parameters: { type: 'object' } },
  { name: 'update_investment', description: 'Atualiza um investimento pelo id.', parameters: { type: 'object', properties: { investment_id: { type: 'string' }, name: { type: 'string' }, asset_class: { type: 'string' }, institution: { type: 'string' }, invested_cents: { type: 'integer' }, current_value_cents: { type: 'integer' } }, required: ['investment_id'] } },
  { name: 'delete_investment', description: 'Exclui um investimento pelo id.', parameters: { type: 'object', properties: { investment_id: { type: 'string' } }, required: ['investment_id'] } },
  { name: 'list_categories', description: 'Lista as categorias do usuário.', parameters: { type: 'object' } },
]

interface StoredAttachment {
  id: string
  name: string
  mimeType: string
  kind: 'image' | 'pdf' | 'text'
  sizeBytes: number
  thumbnail?: string
}

interface IncomingAttachment {
  name: string
  mimeType: string
  dataBase64?: string
  text?: string
  thumbnail?: string
  sizeBytes?: number
}

interface MessageAction {
  tool: string
  summary: string
  ok: boolean
}

interface StoredMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  attachments: StoredAttachment[]
  actions: MessageAction[]
  provider: string | null
  model: string | null
  createdAt: string
}

interface ConversationSummary {
  id: string
  title: string
  preview: string
  messageCount: number
  createdAt: string
  updatedAt: string
}

interface ConversationDetail extends ConversationSummary {
  messages: StoredMessage[]
}

export class LocalAssistantError extends Error {
  status: number
  payload?: unknown

  constructor(message: string, payload?: unknown, status = 500) {
    super(message)
    this.status = status
    this.payload = payload
  }
}

function money(cents: number): string {
  return 'R$ ' + (cents / 100).toFixed(2).replace('.', ',')
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10)
}

function urlBase(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '')
}

function kindOf(mimeType: string, name: string): 'image' | 'pdf' | 'text' | null {
  const mime = (mimeType || '').toLowerCase()
  const lower = (name || '').toLowerCase()
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp)$/.test(lower)) return 'image'
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf'
  if (mime.startsWith('text/') || mime === 'application/json' || /\.(txt|md|csv|json)$/.test(lower)) return 'text'
  return null
}

function sanitizeIncoming(raw: unknown): { stored: StoredAttachment[]; full: IncomingAttachment[] } {
  if (!Array.isArray(raw) || !raw.length) return { stored: [], full: [] }
  if (raw.length > 3) throw new LocalAssistantError('Envie no máximo 3 anexos por mensagem.', undefined, 400)
  const stored: StoredAttachment[] = []
  const full: IncomingAttachment[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const input = item as IncomingAttachment
    const name = String(input.name ?? 'arquivo').slice(0, 120)
    const mimeType = String(input.mimeType ?? '').toLowerCase()
    const kind = kindOf(mimeType, name)
    if (!kind) throw new LocalAssistantError('Formato não suportado: ' + name + '. Use imagem (PNG/JPG/WEBP), PDF, TXT, MD, CSV ou JSON.', undefined, 400)
    const dataBase64 = typeof input.dataBase64 === 'string' ? input.dataBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '') : undefined
    const text = typeof input.text === 'string' ? input.text.slice(0, 60000) : undefined
    const sizeBytes = typeof input.sizeBytes === 'number' && input.sizeBytes > 0 ? input.sizeBytes : dataBase64 ? Math.floor(dataBase64.length * 3 / 4) : (text?.length ?? 0)
    if (kind === 'image') {
      if (!dataBase64) throw new LocalAssistantError('Imagem inválida: ' + name + '.', undefined, 400)
      if (sizeBytes > 4 * 1024 * 1024) throw new LocalAssistantError('A imagem ' + name + ' passa de 4 MB.', undefined, 400)
    }
    if (kind === 'pdf') {
      if (!dataBase64) throw new LocalAssistantError('PDF inválido: ' + name + '.', undefined, 400)
      if (sizeBytes > 6 * 1024 * 1024) throw new LocalAssistantError('O PDF ' + name + ' passa de 6 MB.', undefined, 400)
    }
    if (kind === 'text' && typeof text !== 'string') throw new LocalAssistantError('Documento inválido: ' + name + '.', undefined, 400)
    const thumb = typeof input.thumbnail === 'string' && input.thumbnail.length <= 500000 ? input.thumbnail : undefined
    stored.push({
      id: newId(),
      name,
      mimeType: kind === 'pdf' ? 'application/pdf' : mimeType || (kind === 'image' ? 'image/png' : 'text/plain'),
      kind,
      sizeBytes,
      thumbnail: thumb || (kind === 'image' && dataBase64 ? 'data:' + (mimeType || 'image/png') + ';base64,' + dataBase64 : undefined),
    })
    full.push({ name, mimeType: mimeType || (kind === 'pdf' ? 'application/pdf' : kind === 'image' ? 'image/png' : 'text/plain'), dataBase64, text, thumbnail: thumb, sizeBytes })
  }
  return { stored, full }
}

function deriveTitle(text: string, attachments: StoredAttachment[]): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean) return clean.length > 56 ? clean.slice(0, 56).trimEnd() + '…' : clean
  if (attachments.length) return (attachments.length > 1 ? attachments.length + ' anexos: ' : '') + attachments[0].name.slice(0, 48)
  return 'Nova conversa'
}

function loadIndex(): ConversationSummary[] {
  const raw = kvGet(scopedKey('assistant:conversations'))
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as ConversationSummary[]) : []
  } catch {
    return []
  }
}

function saveIndex(list: ConversationSummary[]): void {
  kvSet(scopedKey('assistant:conversations'), JSON.stringify(list))
}

function upsertIndex(detail: ConversationDetail): void {
  const list = loadIndex().filter((item) => item.id !== detail.id)
  list.unshift({
    id: detail.id,
    title: detail.title,
    preview: detail.preview,
    messageCount: detail.messageCount,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  })
  saveIndex(list)
}

function loadConversation(id: string): ConversationDetail | null {
  const raw = kvGet(scopedKey('assistant:conversation:' + id))
  if (!raw) return null
  try {
    return JSON.parse(raw) as ConversationDetail
  } catch {
    return null
  }
}

function saveConversation(detail: ConversationDetail): void {
  detail.messageCount = detail.messages.length
  const firstUser = detail.messages.find((message) => message.role === 'user')
  detail.preview = firstUser?.text.replace(/\s+/g, ' ').trim().slice(0, 90) ?? ''
  kvSet(scopedKey('assistant:conversation:' + detail.id), JSON.stringify(detail))
  upsertIndex(detail)
}

async function resolveCategory(name: string | undefined | null, kind: 'income' | 'expense'): Promise<{ id: string; name: string; created: boolean }> {
  const { categories } = await demoApi.getBootstrap()
  const list = categories.filter((item) => item.kind === kind)
  const wanted = (name ?? '').trim().toLowerCase()
  const exact = list.find((item) => item.name.toLowerCase() === wanted)
  if (exact) return { id: exact.id, name: exact.name, created: false }
  if (wanted) {
    const partial = list.find((item) => item.name.toLowerCase().includes(wanted) || wanted.includes(item.name.toLowerCase()))
    if (partial) return { id: partial.id, name: partial.name, created: false }
  }
  const created = await demoApi.createCategory({
    name: (name ?? '').trim().slice(0, 40) || 'Outros',
    kind,
    color: kind === 'income' ? '#2F6A47' : '#7B7D76',
    icon: 'Ellipsis',
  })
  return { id: created.id, name: created.name, created: true }
}

function centsOf(value: unknown): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n) || n <= 0) throw new Error('Valor inválido (informe em centavos).')
  return n
}

function isoDateOf(value: unknown): string {
  const s = String(value ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Data inválida (use AAAA-MM-DD).')
  return s
}

function isoMonthOf(value: unknown): string {
  const s = String(value ?? '')
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new Error('Mês inválido (use AAAA-MM).')
  return s
}

async function runLocalTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  try {
    return await dispatchLocalTool(name, args)
  } catch (error) {
    return { ok: false, summary: error instanceof Error ? error.message : 'Não foi possível executar a ação.' }
  }
}

async function dispatchLocalTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  switch (name) {
    case 'create_transaction': {
      const type = args.type === 'income' ? 'income' : 'expense'
      const description = String(args.description ?? '').trim().slice(0, 120)
      if (!description) throw new Error('Informe uma descrição.')
      const amountCents = centsOf(args.amount_cents)
      const date = args.date ? isoDateOf(args.date) : todayIso()
      const status = args.status === 'paid' ? 'paid' : 'pending'
      const category = await resolveCategory(args.category_name as string, type)
      const created = await demoApi.createTransaction({ type, description, amountCents, date, categoryId: category.id, status, account: args.account ? String(args.account).slice(0, 60) : null, notes: args.notes ? String(args.notes).slice(0, 500) : null })
      return { ok: true, summary: 'Lançamento criado: ' + description + ' · ' + money(amountCents) + ' · ' + date + ' · ' + (status === 'paid' ? 'pago' : 'em aberto') + (category.created ? ' (categoria ' + category.name + ' criada)' : ''), data: { id: created.id, description, amountCents, date, status, category: category.name } }
    }
    case 'update_transaction': {
      const id = String(args.transaction_id ?? '')
      const current = await demoApi.findTransaction(id)
      if (!current) return { ok: false, summary: 'Lançamento não encontrado. Use list_transactions para ver os ids.' }
      const patch: Record<string, unknown> = {}
      if (args.description) patch.description = String(args.description).trim().slice(0, 120)
      if (args.amount_cents !== undefined) patch.amountCents = centsOf(args.amount_cents)
      if (args.date) patch.date = isoDateOf(args.date)
      if (args.status === 'paid' || args.status === 'pending') patch.status = args.status
      if (args.type === 'income' || args.type === 'expense') patch.type = args.type
      if (args.category_name !== undefined) {
        const cat = await resolveCategory(args.category_name as string, (patch.type as 'income' | 'expense') ?? current.type)
        patch.categoryId = cat.id
      }
      if (args.notes !== undefined) patch.notes = args.notes ? String(args.notes).slice(0, 500) : null
      await demoApi.updateTransaction(id, patch as never)
      return { ok: true, summary: 'Lançamento atualizado: ' + String(patch.description ?? current.description), data: { id } }
    }
    case 'delete_transaction': {
      const id = String(args.transaction_id ?? '')
      const current = await demoApi.findTransaction(id)
      if (!current) return { ok: false, summary: 'Lançamento não encontrado. Use list_transactions para ver os ids.' }
      await demoApi.deleteTransaction(id)
      return { ok: true, summary: 'Lançamento excluído: ' + current.description }
    }
    case 'list_transactions': {
      const month = args.month ? isoMonthOf(args.month) : currentMonth()
      const rows = await demoApi.getTransactions(month, {
        type: args.type === 'income' || args.type === 'expense' ? args.type : undefined,
        status: args.status === 'paid' || args.status === 'pending' ? args.status : undefined,
        query: typeof args.search === 'string' ? args.search : undefined,
      })
      const data = rows.slice(0, 100).map((row) => ({ id: row.id, type: row.type, description: row.description, amountCents: row.amountCents, date: row.date, status: row.status, category: row.categoryName, account: row.account }))
      return { ok: true, summary: data.length + ' lançamento(s) em ' + month, data }
    }
    case 'get_month_summary': {
      const month = args.month ? isoMonthOf(args.month) : currentMonth()
      const dashboard = await demoApi.getDashboard(month)
      return { ok: true, summary: 'Resumo de ' + month, data: { month, receitas: dashboard.summary.incomeCents / 100, despesas: dashboard.summary.expenseCents / 100, despesasPagas: dashboard.summary.paidExpenseCents / 100, despesasEmAberto: dashboard.summary.pendingExpenseCents / 100, saldo: dashboard.summary.balanceCents / 100, porCategoria: dashboard.categories.map((item) => ({ category: item.name, total: item.amountCents / 100 })) } }
    }
    case 'get_overview': {
      const year = String(args.year ?? currentMonth().slice(0, 4))
      const overview = await demoApi.getOverview(/^\d{4}$/.test(year) ? Number(year) : 'all')
      return { ok: true, summary: 'Panorama de ' + year, data: { year, summary: { receitas: overview.summary.incomeCents / 100, despesas: overview.summary.expenseCents / 100, saldo: overview.summary.balanceCents / 100 }, series: overview.months.map((item) => ({ month: item.month, receitas: item.incomeCents / 100, despesas: item.expenseCents / 100, saldo: item.balanceCents / 100 })) } }
    }
    case 'create_budget': {
      const month = args.month ? isoMonthOf(args.month) : currentMonth()
      const category = await resolveCategory(args.category_name as string, 'expense')
      const limitCents = centsOf(args.limit_cents)
      await demoApi.setBudget(category.id, month, limitCents)
      return { ok: true, summary: 'Orçamento de ' + category.name + ' em ' + month + ': ' + money(limitCents) }
    }
    case 'list_budgets': {
      const month = args.month ? isoMonthOf(args.month) : currentMonth()
      const { rows } = await demoApi.getBudgets(month)
      const budgets = rows.filter((row) => row.limitCents > 0).map((row) => ({ category: row.categoryName, limite: row.limitCents / 100, gasto: row.spentCents / 100 }))
      return { ok: true, summary: budgets.length + ' orçamento(s) em ' + month, data: budgets }
    }
    case 'create_goal': {
      const targetCents = centsOf(args.target_cents)
      const goal = await demoApi.createGoal({ name: String(args.name ?? '').trim().slice(0, 90), targetCents, targetDate: args.target_date ? isoDateOf(args.target_date) : null, initialCents: args.initial_cents !== undefined && Number(args.initial_cents) > 0 ? centsOf(args.initial_cents) : undefined })
      return { ok: true, summary: 'Meta "' + goal.name + '" criada (alvo ' + money(targetCents) + ')', data: { id: goal.id } }
    }
    case 'list_goals': {
      const goals = await demoApi.getGoals()
      const data = goals.map((row) => ({ id: row.id, nome: row.name, alvo: row.targetCents / 100, guardado: row.savedCents / 100, prazo: row.targetDate, status: row.status }))
      return { ok: true, summary: data.length + ' meta(s)', data }
    }
    case 'add_goal_contribution': {
      const goalId = String(args.goal_id ?? '')
      const goal = (await demoApi.getGoals()).find((item) => item.id === goalId)
      if (!goal) return { ok: false, summary: 'Meta não encontrada. Use list_goals para ver os ids.' }
      const amountCents = centsOf(args.amount_cents)
      const updated = await demoApi.addContribution(goalId, amountCents, args.date ? isoDateOf(args.date) : todayIso(), args.note ? String(args.note).slice(0, 200) : null)
      return { ok: true, summary: 'Aporte de ' + money(amountCents) + ' na meta ' + updated.name, data: { id: goalId } }
    }
    case 'update_goal': {
      const goalId = String(args.goal_id ?? '')
      const goal = (await demoApi.getGoals()).find((item) => item.id === goalId)
      if (!goal) return { ok: false, summary: 'Meta não encontrada. Use list_goals para ver os ids.' }
      const patch: Record<string, unknown> = {}
      if (args.name !== undefined) {
        const value = String(args.name).trim().slice(0, 90)
        if (!value) throw new Error('Informe um nome para a meta.')
        patch.name = value
      }
      if (args.target_cents !== undefined) patch.targetCents = centsOf(args.target_cents)
      if (args.target_date !== undefined) patch.targetDate = args.target_date === null || args.target_date === '' ? null : isoDateOf(args.target_date)
      if (args.status === 'active' || args.status === 'completed' || args.status === 'archived') patch.status = args.status
      const updated = await demoApi.updateGoal(goalId, patch as never)
      return { ok: true, summary: 'Meta "' + updated.name + '" atualizada.', data: { id: goalId } }
    }
    case 'archive_goal': {
      const goalId = String(args.goal_id ?? '')
      const goal = (await demoApi.getGoals()).find((item) => item.id === goalId)
      if (!goal) return { ok: false, summary: 'Meta não encontrada. Use list_goals para ver os ids.' }
      if (goal.status === 'archived') return { ok: true, summary: 'A meta "' + goal.name + '" já estava arquivada.' }
      await demoApi.archiveGoal(goalId)
      return { ok: true, summary: 'Meta arquivada: ' + goal.name + '. O histórico de aportes foi preservado.' }
    }
    case 'delete_goal': {
      const goalId = String(args.goal_id ?? '')
      const goal = (await demoApi.getGoals()).find((item) => item.id === goalId)
      if (!goal) return { ok: false, summary: 'Meta não encontrada. Use list_goals para ver os ids.' }
      await demoApi.deleteGoal(goalId)
      return { ok: true, summary: 'Meta excluída permanentemente: ' + goal.name + ' (junto com seus aportes).' }
    }
    case 'create_recurring_rule': {
      const type = args.type === 'income' ? 'income' : 'expense'
      const category = await resolveCategory(args.category_name as string, type)
      const rule = await demoApi.createRule({ type, description: String(args.description ?? '').trim().slice(0, 120), amountCents: centsOf(args.amount_cents), categoryId: category.id, dayOfMonth: Math.min(Math.max(Number(args.day_of_month ?? 1), 1), 31), startMonth: args.start_month ? isoMonthOf(args.start_month) : currentMonth(), endMonth: args.end_month ? isoMonthOf(args.end_month) : null, account: args.account ? String(args.account).slice(0, 60) : null })
      return { ok: true, summary: 'Conta fixa "' + rule.description + '" criada (todo dia ' + rule.dayOfMonth + ')', data: { id: rule.id } }
    }
    case 'list_recurring_rules': {
      const rules = await demoApi.getRules()
      return { ok: true, summary: rules.length + ' conta(s) fixa(s)', data: rules.map((rule) => ({ id: rule.id, description: rule.description, valor: rule.amountCents / 100, dia: rule.dayOfMonth, ativa: rule.active, tipo: rule.type })) }
    }
    case 'create_installments': {
      const total = centsOf(args.total_amount_cents)
      const count = Math.min(Math.max(Number(args.installments ?? 2), 2), 60)
      const firstDate = args.first_date ? isoDateOf(args.first_date) : todayIso()
      const category = await resolveCategory(args.category_name as string, 'expense')
      const plan = await demoApi.createInstallments({ description: String(args.description ?? '').trim().slice(0, 100), totalAmountCents: total, installments: count, firstDate, categoryId: category.id, account: args.account ? String(args.account).slice(0, 60) : null })
      return { ok: true, summary: 'Parcelamento "' + plan.description + '" criado: ' + count + 'x de ~' + money(Math.round(total / count)), data: { id: plan.id } }
    }
    case 'list_installments': {
      const plans = await demoApi.getInstallments()
      return { ok: true, summary: plans.length + ' parcelamento(s)', data: plans.map((plan) => ({ id: plan.id, description: plan.description, total: plan.totalAmountCents / 100, parcelas: plan.installments, pagas: plan.paidCount, emAberto: plan.pendingCount })) }
    }
    case 'create_investment': {
      const invested = centsOf(args.invested_cents)
      const current = args.current_value_cents !== undefined ? centsOf(args.current_value_cents) : invested
      const created = await demoApi.createInvestment({ name: String(args.name ?? '').trim().slice(0, 90), assetClass: String(args.asset_class ?? '').trim().slice(0, 40) || 'Outros', institution: args.institution ? String(args.institution).slice(0, 60) : null, investedCents: invested, currentValueCents: current })
      return { ok: true, summary: 'Investimento "' + created.name + '" criado', data: { id: created.id } }
    }
    case 'list_investments': {
      const investments = await demoApi.getInvestments()
      return { ok: true, summary: investments.length + ' investimento(s)', data: investments.map((item) => ({ id: item.id, nome: item.name, classe: item.assetClass, investido: item.investedCents / 100, atual: item.currentValueCents / 100, resultado: (item.currentValueCents - item.investedCents) / 100 })) }
    }
    case 'update_investment': {
      const id = String(args.investment_id ?? '')
      const investment = (await demoApi.getInvestments()).find((item) => item.id === id)
      if (!investment) return { ok: false, summary: 'Investimento não encontrado. Use list_investments para ver os ids.' }
      const patch: Record<string, unknown> = {}
      if (args.name) patch.name = String(args.name).trim().slice(0, 90)
      if (args.asset_class) patch.assetClass = String(args.asset_class).trim().slice(0, 40)
      if (args.institution !== undefined) patch.institution = args.institution ? String(args.institution).slice(0, 60) : null
      if (args.invested_cents !== undefined) patch.investedCents = centsOf(args.invested_cents)
      if (args.current_value_cents !== undefined) patch.currentValueCents = centsOf(args.current_value_cents)
      await demoApi.updateInvestment(id, patch as never)
      return { ok: true, summary: 'Investimento ' + String(patch.name ?? investment.name) + ' atualizado' }
    }
    case 'delete_investment': {
      const id = String(args.investment_id ?? '')
      const investment = (await demoApi.getInvestments()).find((item) => item.id === id)
      if (!investment) return { ok: false, summary: 'Investimento não encontrado.' }
      await demoApi.deleteInvestment(id)
      return { ok: true, summary: 'Investimento excluído: ' + investment.name }
    }
    case 'list_categories': {
      const { categories } = await demoApi.getBootstrap()
      return { ok: true, summary: categories.length + ' categoria(s)', data: categories.map((cat) => ({ id: cat.id, nome: cat.name, tipo: cat.kind })) }
    }
    default:
      return { ok: false, summary: 'Ferramenta desconhecida: ' + name }
  }
}

async function buildLocalSystemPrompt(): Promise<string> {
  const month = currentMonth()
  const today = todayIso()
  const [dashboard, transactions, goals, investments, rules, budgets, bootstrap] = await Promise.all([
    demoApi.getDashboard(month),
    demoApi.getTransactions(month),
    demoApi.getGoals(),
    demoApi.getInvestments(),
    demoApi.getRules(),
    demoApi.getBudgets(month),
    demoApi.getBootstrap(),
  ])
  const lines: string[] = []
  lines.push('Você é o assistente do Controle Total, um app de finanças pessoais em português do Brasil. Responda de forma direta, calma e adulta, sem jargão bancário.')
  lines.push('')
  lines.push('CONTEXTO COMPLETO DO USUÁRIO (dados reais salvos neste aparelho):')
  lines.push('- Data de hoje: ' + today + ' · Mês corrente: ' + month)
  lines.push('- Resumo do mês ' + month + ': receitas ' + money(dashboard.summary.incomeCents) + ', despesas ' + money(dashboard.summary.expenseCents) + ', saldo ' + money(dashboard.summary.balanceCents) + ', em aberto ' + money(dashboard.summary.pendingExpenseCents) + ' (' + dashboard.summary.pendingCount + ' lançamentos pendentes)')
  lines.push('- Categorias: ' + (bootstrap.categories.map((cat) => cat.name + ' (' + (cat.kind === 'income' ? 'receita' : 'despesa') + ')').join(', ') || 'nenhuma'))
  if (transactions.length) {
    lines.push('- Lançamentos de ' + month + ' (id — data — descrição — valor — status — categoria):')
    for (const row of transactions.slice(0, 100)) lines.push('  · ' + row.id + ' — ' + row.date + ' — ' + row.description + ' — ' + money(row.amountCents) + ' — ' + (row.status === 'paid' ? 'pago' : 'em aberto') + ' — ' + (row.categoryName ?? 'sem categoria'))
  } else {
    lines.push('- Nenhum lançamento em ' + month + '.')
  }
  const activeBudgets = budgets.rows.filter((row) => row.limitCents > 0)
  if (activeBudgets.length) lines.push('- Orçamentos de ' + month + ': ' + activeBudgets.map((row) => row.categoryName + ': ' + money(row.limitCents)).join('; '))
  if (goals.length) {
    lines.push('- Metas (id — nome — guardado/alvo — prazo — status):')
    for (const row of goals) lines.push('  · ' + row.id + ' — ' + row.name + ' — ' + money(row.savedCents) + '/' + money(row.targetCents) + ' — ' + (row.targetDate ?? 'sem prazo') + ' — ' + row.status)
  }
  if (investments.length) {
    lines.push('- Investimentos (id — nome — classe — investido — atual):')
    for (const row of investments) lines.push('  · ' + row.id + ' — ' + row.name + ' — ' + row.assetClass + ' — ' + money(row.investedCents) + ' — ' + money(row.currentValueCents))
  }
  const activeRules = rules.filter((rule) => rule.active)
  if (activeRules.length) lines.push('- Contas fixas ativas: ' + activeRules.map((rule) => rule.description + ' (' + money(rule.amountCents) + ', dia ' + rule.dayOfMonth + ')').join('; '))
  lines.push('')
  lines.push('REGRAS DE AÇÃO:')
  lines.push('- Você tem autonomia para executar lançamentos e responder perguntas. Use as ferramentas para AGIR quando o pedido for claro.')
  lines.push('- Valores: as ferramentas esperam CENTAVOS (ex.: R$ 123,45 → 12345). Converta com cuidado.')
  lines.push('- Datas: AAAA-MM-DD. "hoje" é a data informada; "este mês" é o mês corrente. Anexos de imagem/documento estão na última mensagem do usuário.')
  lines.push('- Categorias: passe category_name pelo nome; se não existir, a ferramenta cria uma automaticamente.')
  lines.push('- Para alterar ou excluir algo citado pelo nome, liste primeiro (ferramentas list_*) para achar o id correto e depois execute.')
  lines.push('- Se faltar um dado essencial (ex.: valor), pergunte antes de agir. Nunca invente valor.')
  lines.push('- Ao concluir ações, confirme em uma frase curta o que foi feito e os valores. Ao responder perguntas, use os números do contexto ou das ferramentas.')
  lines.push('- Metas: use archive_goal para arquivar (histórico preservado) e delete_goal para apagar permanentemente. Use update_goal para editar ou reativar uma meta arquivada (status active).')
  lines.push('- Não dê conselhos de investimento regulados; fale dos dados registrados.')
  return lines.join('\n')
}

function latestUserIndex(messages: StoredMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === 'user') return index
  }
  return -1
}

function buildLiveUserContent(message: StoredMessage, full: IncomingAttachment[]): unknown {
  const atts = message.attachments
  let text = message.text
  const fullByKey = new Map<string, IncomingAttachment>()
  for (let index = 0; index < full.length && index < atts.length; index += 1) fullByKey.set(atts[index].name + '|' + atts[index].kind, full[index])
  let imageCount = 0
  let pdfCount = 0
  let docCount = 0
  const images: { mime: string; data: string }[] = []
  const pdfs: { name: string; data: string }[] = []
  for (const att of atts) {
    if (att.kind === 'text') {
      const match = full[docCount]
      docCount += 1
      if (match?.text) text += '\n\n[Documento anexado: ' + att.name + ']\n' + match.text.slice(0, 20000) + (match.text.length > 20000 ? '\n[documento truncado]' : '')
    }
  }
  for (const att of atts) {
    if (att.kind === 'image') {
      const match = full[imageCount]
      imageCount += 1
      if (match?.dataBase64) images.push({ mime: att.mimeType || match.mimeType, data: match.dataBase64 })
    } else if (att.kind === 'pdf') {
      const match = full[pdfCount]
      pdfCount += 1
      if (match?.dataBase64) pdfs.push({ name: att.name, data: match.dataBase64 })
    }
  }
  void fullByKey
  if (!images.length && !pdfs.length) return text || '(mensagem sem texto)'
  const parts: unknown[] = [{ type: 'text', text: text || 'Analise os anexos desta mensagem.' }]
  for (const image of images) parts.push({ type: 'image_url', image_url: { url: 'data:' + image.mime + ';base64,' + image.data } })
  for (const pdf of pdfs) parts.push({ type: 'file', file: { filename: pdf.name, file_data: 'data:application/pdf;base64,' + pdf.data } })
  return parts
}

const openAiTools = toolDefinitions.map((tool) => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } }))

async function callEndpoint(messages: unknown[], config: AiConfig): Promise<any> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 90_000)
  try {
    let response: Response
    try {
      response = await fetch(urlBase(config.baseUrl) + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(config.apiKey ? { Authorization: 'Bearer ' + config.apiKey } : {}) },
        body: JSON.stringify({ model: config.model, messages, tools: openAiTools }),
        signal: controller.signal,
      })
    } catch (error) {
      const aborted = error instanceof DOMException && error.name === 'AbortError'
      throw new LocalAssistantError(aborted ? 'O endpoint de IA demorou demais para responder.' : 'Não foi possível conectar ao endpoint de IA configurado. Verifique o endereço e a conexão.', undefined, 502)
    }
    const data = await response.json().catch(() => null)
    if (!response.ok) {
      const detail = data?.error?.message ?? data?.message ?? 'Falha no endpoint de IA (' + response.status + ').'
      throw new LocalAssistantError(String(detail), undefined, 502)
    }
    const message = data?.choices?.[0]?.message
    if (!message) throw new LocalAssistantError('Resposta vazia do endpoint de IA.', undefined, 502)
    return message
  } finally {
    window.clearTimeout(timer)
  }
}

export const localAssistantApi = {
  async listConversations(): Promise<ConversationSummary[]> {
    return loadIndex().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  },

  async getConversation(id: string): Promise<ConversationDetail> {
    const detail = loadConversation(id)
    if (!detail) throw new LocalAssistantError('Conversa não encontrada.', undefined, 404)
    return detail
  },

  async renameConversation(id: string, title: string): Promise<void> {
    const detail = loadConversation(id)
    if (!detail) throw new LocalAssistantError('Conversa não encontrada.', undefined, 404)
    detail.title = title.trim().slice(0, 90) || detail.title
    saveConversation(detail)
  },

  async deleteConversation(id: string): Promise<void> {
    kvRemove(scopedKey('assistant:conversation:' + id))
    saveIndex(loadIndex().filter((item) => item.id !== id))
  },

  async chat(input: { conversationId?: string | null; retry?: boolean; message?: { text: string; attachments?: IncomingAttachment[] } }): Promise<{ conversationId: string; title: string; reply: { text: string; actions: MessageAction[]; provider: string | null; model: string | null } }> {
    const config = getAiConfig()
    if (!config.baseUrl || !config.model) throw new LocalAssistantError('Configure o endpoint de IA em Ajustes antes de usar o assistente.', undefined, 400)
    let detail: ConversationDetail
    if (input.conversationId) {
      const existing = loadConversation(input.conversationId)
      if (!existing) throw new LocalAssistantError('Conversa não encontrada.', undefined, 404)
      detail = existing
    } else {
      if (input.retry) throw new LocalAssistantError('Nada para tentar novamente.', undefined, 400)
      const now = new Date().toISOString()
      detail = { id: newId(), title: 'Nova conversa', preview: '', messageCount: 0, createdAt: now, updatedAt: now, messages: [] }
    }

    let liveFull: IncomingAttachment[] = []
    let hadAttachment = false
    if (!input.retry) {
      const text = (input.message?.text ?? '').trim()
      const { stored, full } = sanitizeIncoming(input.message?.attachments)
      if (!text && !stored.length) throw new LocalAssistantError('Escreva uma mensagem ou anexe um arquivo.', undefined, 400)
      if (!detail.messages.length || detail.title === 'Nova conversa') detail.title = deriveTitle(text, stored)
      detail.messages.push({ id: newId(), role: 'user', text, attachments: stored, actions: [], provider: null, model: null, createdAt: new Date().toISOString() })
      detail.updatedAt = new Date().toISOString()
      saveConversation(detail)
      liveFull = full
      hadAttachment = stored.length > 0
    } else {
      const lastUser = [...detail.messages].reverse().find((message) => message.role === 'user')
      if (!lastUser) throw new LocalAssistantError('Não há mensagem para responder.', undefined, 400)
      hadAttachment = lastUser.attachments.length > 0
    }

    const actions: MessageAction[] = []
    try {
      const systemPrompt = await buildLocalSystemPrompt()
      const modelMessages: unknown[] = [{ role: 'system', content: systemPrompt }]
      const lastUser = latestUserIndex(detail.messages)
      detail.messages.forEach((message, index) => {
        if (message.role === 'assistant') {
          modelMessages.push({ role: 'assistant', content: message.text || '' })
        } else if (index === lastUser) {
          modelMessages.push({ role: 'user', content: buildLiveUserContent(message, input.retry ? [] : liveFull) })
        } else {
          let text = message.text
          for (const att of message.attachments) text += '\n\n[' + (att.kind === 'image' ? 'Imagem' : att.kind === 'pdf' ? 'PDF' : 'Documento') + ' anexado: ' + att.name + ']'
          modelMessages.push({ role: 'user', content: text || '(mensagem sem texto)' })
        }
      })
      if (input.retry && hadAttachment) {
        const lastUserMessage = detail.messages[lastUser]
        modelMessages[modelMessages.length - 1] = { role: 'user', content: buildLiveUserContent(lastUserMessage, []) }
      }

      let reply = ''
      let usedModel = config.model
      for (let round = 0; round < 6; round += 1) {
        const message = await callEndpoint(modelMessages, config)
        if (message.model) usedModel = config.model
        const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls.filter((call: any) => call?.function?.name) : []
        if (!toolCalls.length) {
          reply = String(message.content ?? '').trim()
          break
        }
        modelMessages.push({ role: 'assistant', content: message.content ?? null, tool_calls: toolCalls, ...(message.reasoning_details ? { reasoning_details: message.reasoning_details } : {}) })
        for (const call of toolCalls) {
          let args: Record<string, unknown> = {}
          try {
            const parsed = JSON.parse(String(call.function.arguments ?? '{}'))
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed
          } catch {
            args = {}
          }
          const result = await runLocalTool(String(call.function.name), args)
          actions.push({ tool: String(call.function.name), summary: result.summary, ok: result.ok })
          modelMessages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify({ ok: result.ok, summary: result.summary, data: result.data ?? null }) })
        }
        if (round === 5) reply = String(message.content ?? '').trim() || 'Concluí as ações, mas não consegui gerar o resumo final.'
      }

      const assistantMessage: StoredMessage = { id: newId(), role: 'assistant', text: reply, attachments: [], actions, provider: 'local', model: usedModel, createdAt: new Date().toISOString() }
      detail.messages.push(assistantMessage)
      detail.updatedAt = assistantMessage.createdAt
      saveConversation(detail)
      return { conversationId: detail.id, title: detail.title, reply: { text: reply, actions, provider: 'ia-local', model: usedModel } }
    } catch (error) {
      if (error instanceof LocalAssistantError) throw new LocalAssistantError(error.message, { conversationId: detail.id, title: detail.title, actions }, error.status)
      throw new LocalAssistantError(error instanceof Error ? error.message : 'O assistente não conseguiu responder agora.', { conversationId: detail.id, title: detail.title, actions }, 502)
    }
  },
}
