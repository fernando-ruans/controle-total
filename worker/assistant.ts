import { Hono } from 'hono'
import { z } from 'zod'
import { and, desc, eq, sql } from 'drizzle-orm'
import { todayIso, currentMonth } from '../src/lib/dates'
import { requireAuth, type ApiEnv } from './auth'
import { createDb } from './db'
import * as schema from './schema'
import { generateWithFallback, GeminiError } from './ai'
import {
  callKilo,
  kiloAutoFreeAvailable,
  KiloError,
  type KiloChatMessage,
  type KiloToolDefinition,
} from './kilo'
import { executeTool, type ToolContext, type ToolName } from './aiTools'
import {
  appendMessage,
  AttachmentError,
  createConversation,
  deleteConversation,
  deriveConversationTitle,
  ensureAssistantSchema,
  getConversation,
  listConversations,
  loadRecentMessages,
  renameConversation,
  sanitizeAttachments,
  touchConversation,
  type StoredAttachment,
} from './assistantStore'

const MAX_TOOL_ROUNDS = 6

interface ActionRecord {
  tool: string
  summary: string
  ok: boolean
}

interface ToolCall {
  id: string
  name: string
  args: Record<string, unknown>
}

type HistoryItem =
  | { role: 'user'; text: string; attachments?: StoredAttachment[] }
  | { role: 'assistant'; text: string; toolCalls?: ToolCall[]; geminiParts?: unknown[]; kiloReasoning?: unknown }
  | { role: 'tool'; toolCallId: string; name: string; result: string }

type Provider = 'kilo' | 'gemini'

type Step =
  | { kind: 'text'; text: string; provider: Provider; model: string }
  | {
      kind: 'tools'
      text: string
      calls: ToolCall[]
      provider: Provider
      model: string
      geminiParts?: unknown[]
      kiloReasoning?: unknown
    }

interface ToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
}

const money = (cents: number) => 'R$ ' + (cents / 100).toFixed(2).replace('.', ',')

async function buildUserContext(ctx: ToolContext, month: string): Promise<string> {
  const { db, uid } = ctx
  const [categories, transactions, goals, investments, rules, budgets] = await Promise.all([
    db.select().from(schema.categories).where(eq(schema.categories.userId, uid)),
    db
      .select({
        id: schema.transactions.id,
        type: schema.transactions.type,
        description: schema.transactions.description,
        amountCents: schema.transactions.amountCents,
        date: schema.transactions.date,
        status: schema.transactions.status,
        category: schema.categories.name,
      })
      .from(schema.transactions)
      .leftJoin(schema.categories, eq(schema.transactions.categoryId, schema.categories.id))
      .where(and(eq(schema.transactions.userId, uid), eq(schema.transactions.month, month)))
      .orderBy(desc(schema.transactions.date)),
    db.select().from(schema.goals).where(eq(schema.goals.userId, uid)),
    db.select().from(schema.investments).where(eq(schema.investments.userId, uid)),
    db.select().from(schema.recurringRules).where(and(eq(schema.recurringRules.userId, uid), eq(schema.recurringRules.active, true))),
    db
      .select({ category: schema.categories.name, limitCents: schema.budgets.limitCents })
      .from(schema.budgets)
      .innerJoin(schema.categories, eq(schema.budgets.categoryId, schema.categories.id))
      .where(and(eq(schema.budgets.userId, uid), eq(schema.budgets.month, month))),
  ])
  const savedByGoal = await db
    .select({ goalId: schema.goalContributions.goalId, total: sql<number>`sum(${schema.goalContributions.amountCents})` })
    .from(schema.goalContributions)
    .where(eq(schema.goalContributions.userId, uid))
    .groupBy(schema.goalContributions.goalId)
  const savedMap = new Map(savedByGoal.map((row) => [row.goalId, Number(row.total ?? 0)]))

  let income = 0
  let expense = 0
  let pendingExpense = 0
  let pendingCount = 0
  for (const row of transactions) {
    if (row.type === 'income') income += row.amountCents
    else {
      expense += row.amountCents
      if (row.status === 'pending') {
        pendingExpense += row.amountCents
        pendingCount += 1
      }
    }
  }

  const lines: string[] = []
  lines.push('- Data de hoje: ' + ctx.today + ' · Mês corrente: ' + month)
  lines.push('- Resumo do mês ' + month + ': receitas ' + money(income) + ', despesas ' + money(expense) + ', saldo ' + money(income - expense) + ', em aberto ' + money(pendingExpense) + ' (' + pendingCount + ' lançamentos pendentes)')
  lines.push('- Categorias (nome — tipo): ' + (categories.map((row) => row.name + ' (' + (row.kind === 'income' ? 'receita' : 'despesa') + ')').join(', ') || 'nenhuma'))
  if (transactions.length) {
    lines.push('- Lançamentos de ' + month + ' (id — data — descrição — valor — status — categoria):')
    for (const row of transactions) {
      lines.push('  · ' + row.id + ' — ' + row.date + ' — ' + row.description + ' — ' + money(row.amountCents) + ' — ' + (row.status === 'paid' ? 'pago' : 'em aberto') + ' — ' + (row.category ?? 'sem categoria'))
    }
  } else {
    lines.push('- Nenhum lançamento em ' + month + '.')
  }
  if (budgets.length) {
    lines.push('- Orçamentos de ' + month + ': ' + budgets.map((row) => row.category + ': ' + money(row.limitCents)).join('; '))
  }
  if (goals.length) {
    lines.push('- Metas (id — nome — guardado/alvo — prazo):')
    for (const row of goals) {
      lines.push('  · ' + row.id + ' — ' + row.name + ' — ' + money(savedMap.get(row.id) ?? 0) + '/' + money(row.targetCents) + ' — ' + (row.targetDate ?? 'sem prazo') + ' — ' + row.status)
    }
  }
  if (investments.length) {
    lines.push('- Investimentos (id — nome — classe — investido — atual):')
    for (const row of investments) {
      lines.push('  · ' + row.id + ' — ' + row.name + ' — ' + row.assetClass + ' — ' + money(row.investedCents) + ' — ' + money(row.currentValueCents))
    }
  }
  if (rules.length) {
    lines.push('- Contas fixas ativas: ' + rules.map((row) => row.description + ' (' + money(row.amountCents) + ', dia ' + row.dayOfMonth + ')').join('; '))
  }
  return lines.join('\n')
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

const geminiTools = {
  functionDeclarations: toolDefinitions.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  })),
}

const openAiTools: KiloToolDefinition[] = toolDefinitions.map((tool) => ({
  type: 'function',
  function: {
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  },
}))

function buildSystemPrompt(context: string): string {
  return [
    'Você é o assistente do Controle Total, um app de finanças pessoais em português do Brasil. Você fala de forma direta, calma e adulta, sem jargão bancário.',
    '',
    'CONTEXTO COMPLETO DO USUÁRIO (dados reais do banco):',
    context,
    '',
    'REGRAS DE AÇÃO:',
    '- Você tem autonomia para executar lançamentos e respostas. Use as ferramentas para AGIR no banco quando o pedido for claro.',
    '- Valores: as ferramentas esperam CENTAVOS (ex.: R$ 123,45 → 12345). Converta com cuidado.',
    '- Datas: formato AAAA-MM-DD. "hoje" é a data informada no contexto; "este mês" é o mês corrente.',
    '- Categorias: passe category_name pelo nome; se não existir, a ferramenta cria uma automaticamente.',
    '- Para alterar ou excluir algo que o usuário citou apenas pelo nome, liste primeiro (ferramenta list_*) para achar o id correto e depois execute.',
    '- Se faltar um dado essencial (ex.: valor), pergunte antes de agir. Nunca invente valor.',
    '- Ao concluir ações, confirme em uma frase curta o que foi feito e os valores. Ao responder perguntas, use os números do contexto ou de get_month_summary/get_overview, e cite que são dados do app.',
    '- Excluições (delete_*) devem ser confirmadas de forma implícita: execute quando o usuário pedir claramente, e mencione o que foi excluído na resposta.',
    '- Metas: use archive_goal para arquivar (histórico preservado) e delete_goal para apagar permanentemente (junto com os aportes). Use update_goal para renomear, mudar o alvo, o prazo ou reativar uma meta arquivada (status active). Sempre liste as metas antes para obter o id correto.',
    '- Não dê conselhos de investimento regulados; fale dos dados que o usuário registrou.',
  ].join('\n')
}

function attachmentNotes(attachments: StoredAttachment[] | undefined, includeData: boolean): string {
  if (!attachments || !attachments.length) return ''
  const lines: string[] = []
  for (const item of attachments) {
    if (item.kind === 'text' && includeData && item.text) {
      const limit = 20000
      lines.push('[Documento anexado: ' + item.name + ']\n' + item.text.slice(0, limit) + (item.text.length > limit ? '\n[documento truncado]' : ''))
    } else if (item.kind === 'image') {
      if (!includeData) lines.push('[Imagem anexada anteriormente: ' + item.name + ']')
    } else if (item.kind === 'pdf') {
      lines.push('[PDF anexado: ' + item.name + ']')
    } else {
      lines.push('[Documento anexado: ' + item.name + ']')
    }
  }
  return lines.filter(Boolean).join('\n\n')
}

function lastUserIndex(history: HistoryItem[]): number {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index].role === 'user') return index
  }
  return -1
}

function toKiloMessages(history: HistoryItem[]): KiloChatMessage[] {
  const out: KiloChatMessage[] = []
  const lastUser = lastUserIndex(history)
  history.forEach((item, itemIndex) => {
    if (item.role === 'user') {
      const latest = itemIndex === lastUser
      const attachments = item.attachments ?? []
      const images = latest ? attachments.filter((a) => a.kind === 'image' && a.dataBase64) : []
      const pdfs = latest ? attachments.filter((a) => a.kind === 'pdf') : []
      let text = item.text
      const notes = attachmentNotes(attachments, latest)
      if (notes) text = text ? text + '\n\n' + notes : notes
      if (pdfs.length) {
        text += '\n\n[Observação: há PDF(s) anexado(s) nesta mensagem; se não conseguir ler o conteúdo, avise o usuário.]'
      }
      if (images.length) {
        const parts: unknown[] = [{ type: 'text', text: text || 'Analise a imagem anexada.' }]
        for (const image of images) {
          parts.push({ type: 'image_url', image_url: { url: 'data:' + image.mimeType + ';base64,' + image.dataBase64 } })
        }
        out.push({ role: 'user', content: parts as KiloChatMessage['content'] })
      } else {
        out.push({ role: 'user', content: text })
      }
    } else if (item.role === 'assistant') {
      const msg: KiloChatMessage = { role: 'assistant', content: item.text || null }
      if (item.toolCalls && item.toolCalls.length) {
        msg.tool_calls = item.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: JSON.stringify(call.args) },
        }))
      }
      if (item.kiloReasoning !== undefined) msg.reasoning_details = item.kiloReasoning
      out.push(msg)
    } else {
      out.push({ role: 'tool', tool_call_id: item.toolCallId, content: item.result })
    }
  })
  return out
}

function toGeminiContents(history: HistoryItem[]): unknown[] {
  const contents: unknown[] = []
  const lastUser = lastUserIndex(history)
  let lastAssistantWasGemini = false
  history.forEach((item, itemIndex) => {
    if (item.role === 'user') {
      const latest = itemIndex === lastUser
      const attachments = item.attachments ?? []
      const parts: unknown[] = []
      let text = item.text
      const notes = attachmentNotes(attachments, latest)
      if (notes) text = text ? text + '\n\n' + notes : notes
      if (text) parts.push({ text })
      if (latest) {
        for (const image of attachments) {
          if (image.kind === 'image' && image.dataBase64) {
            parts.push({ inlineData: { mimeType: image.mimeType, data: image.dataBase64 } })
          }
        }
        for (const pdf of attachments) {
          if (pdf.kind === 'pdf' && pdf.dataBase64) {
            parts.push({ inlineData: { mimeType: 'application/pdf', data: pdf.dataBase64 } })
          }
        }
      }
      contents.push({ role: 'user', parts: parts.length ? parts : [{ text: '' }] })
      lastAssistantWasGemini = false
    } else if (item.role === 'assistant') {
      if (item.geminiParts && item.geminiParts.length) {
        contents.push({ role: 'model', parts: item.geminiParts })
        lastAssistantWasGemini = true
      } else if (item.toolCalls && item.toolCalls.length) {
        const parts: unknown[] = []
        if (item.text) parts.push({ text: item.text })
        for (const call of item.toolCalls) {
          parts.push({ text: 'Chamada de ferramenta ' + call.name + ': ' + JSON.stringify(call.args) })
        }
        contents.push({ role: 'model', parts })
        lastAssistantWasGemini = false
      } else {
        contents.push({ role: 'model', parts: [{ text: item.text }] })
        lastAssistantWasGemini = true
      }
    } else {
      if (lastAssistantWasGemini) {
        contents.push({ role: 'user', parts: [{ functionResponse: { name: item.name, response: { result: item.result } } }] })
      } else {
        contents.push({ role: 'user', parts: [{ text: 'Resultado da ferramenta ' + item.name + ': ' + item.result }] })
      }
    }
  })
  return contents
}

async function kiloStep(key: string, system: string, history: HistoryItem[]): Promise<Step> {
  const messages: KiloChatMessage[] = [{ role: 'system', content: system }, ...toKiloMessages(history)]
  const { message, model } = await callKilo(key, messages, openAiTools)
  const text = String(message.content ?? '').trim()
  const rawCalls = (message.tool_calls ?? []).filter((call) => call?.function?.name)
  if (!rawCalls.length) {
    return { kind: 'text', text, provider: 'kilo', model }
  }
  const calls: ToolCall[] = rawCalls.map((call, index) => {
    let args: Record<string, unknown> = {}
    try {
      const parsed = JSON.parse(String(call.function?.arguments ?? '{}'))
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed as Record<string, unknown>
    } catch {
      args = {}
    }
    return { id: String(call.id ?? 'kilo_call_' + index), name: String(call.function?.name), args }
  })
  return { kind: 'tools', text, calls, provider: 'kilo', model, kiloReasoning: message.reasoning_details }
}

async function geminiStep(key: string, system: string, history: HistoryItem[], round: number): Promise<Step> {
  const { data, model } = await generateWithFallback({
    key,
    systemInstruction: system,
    contents: toGeminiContents(history),
    tools: [geminiTools],
  })
  const parts: any[] = (data as any)?.candidates?.[0]?.content?.parts ?? []
  const functionParts = parts.filter((part) => part.functionCall)
  const text = parts.filter((part) => !part.thought).map((part) => part.text ?? '').join('').trim()
  if (!functionParts.length) {
    return { kind: 'text', text, provider: 'gemini', model }
  }
  const calls: ToolCall[] = functionParts.map((part, index) => ({
    id: String(part.functionCall.id ?? 'gemini_call_' + round + '_' + index),
    name: String(part.functionCall.name),
    args: part.functionCall.args && typeof part.functionCall.args === 'object' ? part.functionCall.args : {},
  }))
  return { kind: 'tools', text, calls, provider: 'gemini', model, geminiParts: parts }
}

const attachmentSchema = z.object({
  name: z.string().trim().min(1).max(160),
  mimeType: z.string().trim().min(1).max(100),
  dataBase64: z.string().max(10_000_000).optional(),
  text: z.string().max(80_000).optional(),
  thumbnail: z.string().max(500_000).optional(),
  sizeBytes: z.number().int().nonnegative().optional(),
})

const chatInput = z.object({
  conversationId: z.string().uuid().nullable().optional(),
  retry: z.boolean().optional(),
  message: z.object({
    text: z.string().trim().max(4000).default(''),
    attachments: z.array(attachmentSchema).max(3).optional(),
  }).optional(),
})

const renameInput = z.object({ title: z.string().trim().min(1).max(90) })

export const assistantRoutes = new Hono<ApiEnv>()

assistantRoutes.use('*', requireAuth)

assistantRoutes.get('/conversations', async (c) => {
  const db = createDb(c.env)
  await ensureAssistantSchema(db)
  return c.json({ conversations: await listConversations(db, c.get('uid')) })
})

assistantRoutes.get('/conversations/:id', async (c) => {
  const db = createDb(c.env)
  await ensureAssistantSchema(db)
  const conversation = await getConversation(db, c.get('uid'), c.req.param('id'))
  if (!conversation) return c.json({ error: { code: 'not_found', message: 'Conversa não encontrada.' } }, 404)
  return c.json(conversation)
})

assistantRoutes.patch('/conversations/:id', async (c) => {
  const db = createDb(c.env)
  await ensureAssistantSchema(db)
  const input = renameInput.safeParse(await c.req.json().catch(() => null))
  if (!input.success) return c.json({ error: { code: 'validation_error', message: 'Informe um título válido.' } }, 400)
  const updated = await renameConversation(db, c.get('uid'), c.req.param('id'), input.data.title)
  if (!updated) return c.json({ error: { code: 'not_found', message: 'Conversa não encontrada.' } }, 404)
  return c.json({ ok: true })
})

assistantRoutes.delete('/conversations/:id', async (c) => {
  const db = createDb(c.env)
  await ensureAssistantSchema(db)
  const removed = await deleteConversation(db, c.get('uid'), c.req.param('id'))
  if (!removed) return c.json({ error: { code: 'not_found', message: 'Conversa não encontrada.' } }, 404)
  return c.body(null, 204)
})

assistantRoutes.post('/chat', async (c) => {
  const geminiKey = c.env.GEMINI_API_KEY
  const kiloKey = c.env.KILO_API_KEY
  if (!geminiKey && !kiloKey) {
    return c.json({ error: { code: 'missing_key', message: 'O assistente ainda não está configurado neste ambiente.' } }, 503)
  }
  const input = chatInput.safeParse(await c.req.json().catch(() => null))
  if (!input.success) {
    return c.json({ error: { code: 'validation_error', message: 'Mensagem inválida.' } }, 400)
  }
  const db = createDb(c.env)
  await ensureAssistantSchema(db)
  const uid = c.get('uid')

  let conversationId = input.data.conversationId ?? null
  let title = ''
  if (conversationId) {
    const existing = await getConversation(db, uid, conversationId)
    if (!existing) return c.json({ error: { code: 'not_found', message: 'Conversa não encontrada.' } }, 404)
    title = existing.title
  }

  if (input.data.retry) {
    if (!conversationId) return c.json({ error: { code: 'validation_error', message: 'Nada para tentar novamente.' } }, 400)
  } else {
    const message = input.data.message
    if (!message || (!message.text.trim() && !(message.attachments && message.attachments.length))) {
      return c.json({ error: { code: 'validation_error', message: 'Escreva uma mensagem ou anexe um arquivo.' } }, 400)
    }
    let attachments: StoredAttachment[]
    try {
      attachments = sanitizeAttachments(message.attachments ?? [])
    } catch (error) {
      const text = error instanceof AttachmentError ? error.message : 'Anexo inválido.'
      return c.json({ error: { code: 'invalid_attachment', message: text } }, 400)
    }
    if (!conversationId) {
      title = deriveConversationTitle(message.text, attachments)
      conversationId = await createConversation(db, uid, title)
    } else if (!title) {
      title = deriveConversationTitle(message.text, attachments)
    }
    await appendMessage(db, uid, conversationId, { role: 'user', text: message.text.trim(), attachments })
    await touchConversation(db, uid, conversationId, title || undefined)
  }

  if (!conversationId) {
    return c.json({ error: { code: 'validation_error', message: 'Conversa inválida.' } }, 400)
  }
  const activeId = conversationId

  const stored = await loadRecentMessages(db, uid, activeId, 30)
  const hasUserMessage = stored.some((item) => item.role === 'user')
  if (!hasUserMessage) {
    return c.json({ error: { code: 'validation_error', message: 'Não há mensagem para responder.' } }, 400)
  }
  const history: HistoryItem[] = stored.map((item) => (
    item.role === 'user'
      ? { role: 'user' as const, text: item.text, attachments: item.attachments }
      : { role: 'assistant' as const, text: item.text }
  ))
  const lastUser = [...stored].reverse().find((item) => item.role === 'user')
  const hasPdf = Boolean(lastUser && lastUser.attachments.some((attachment) => attachment.kind === 'pdf'))

  const today = todayIso()
  const month = currentMonth()
  const ctx: ToolContext = { db, uid, today, currentMonth: month }
  const context = await buildUserContext(ctx, month)
  const system = buildSystemPrompt(context)

  const actions: ActionRecord[] = []
  let reply = ''
  let usedModel = ''
  let usedProvider: Provider | '' = ''

  let kiloUsable = Boolean(kiloKey)
  if (kiloUsable && kiloKey) {
    try {
      kiloUsable = await kiloAutoFreeAvailable(kiloKey)
    } catch (error) {
      console.warn('kilo model check failed', error instanceof Error ? error.message : error)
    }
  }
  // PDFs go straight to Gemini (Kilo free models don't read PDFs reliably); otherwise Kilo first.
  let provider: Provider = hasPdf && geminiKey ? 'gemini' : kiloUsable ? 'kilo' : 'gemini'
  if (provider === 'gemini' && !geminiKey) provider = 'kilo'
  if (provider === 'kilo' && !kiloKey) {
    return c.json({ error: { code: 'missing_key', message: 'O assistente ainda não está configurado neste ambiente.' } }, 503)
  }

  let failure: string | null = null
  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      let step: Step
      if (provider === 'kilo' && kiloKey) {
        try {
          step = await kiloStep(kiloKey, system, history)
        } catch (error) {
          console.warn('kilo failed, falling back to gemini', error instanceof Error ? error.message : error)
          if (!geminiKey) throw error
          provider = 'gemini'
          step = await geminiStep(geminiKey, system, history, round)
        }
      } else {
        if (!geminiKey) throw new Error('GEMINI_API_KEY ausente')
        step = await geminiStep(geminiKey, system, history, round)
      }
      usedModel = step.model
      usedProvider = step.provider
      console.log('assistant step', step.provider, step.kind, step.model)
      if (step.kind === 'text') {
        reply = step.text
        break
      }
      history.push({
        role: 'assistant',
        text: step.text,
        toolCalls: step.calls,
        geminiParts: step.geminiParts,
        kiloReasoning: step.kiloReasoning,
      })
      for (const call of step.calls) {
        const result = await executeTool(ctx, call.name as ToolName, call.args)
        actions.push({ tool: call.name, summary: result.summary, ok: result.ok })
        const payload = JSON.stringify({ ok: result.ok, summary: result.summary, data: result.data ?? null })
        history.push({ role: 'tool', toolCallId: call.id, name: call.name, result: payload })
      }
      if (round === MAX_TOOL_ROUNDS - 1) {
        reply = step.text || 'Concluí as ações, mas não consegui gerar o resumo final.'
      }
    }
  } catch (error) {
    const message = error instanceof GeminiError || error instanceof KiloError ? error.message : 'O assistente não conseguiu responder agora.'
    console.error('assistant error', error)
    failure = message
  }

  if (failure) {
    return c.json({ conversationId: activeId, title, error: { code: 'assistant_error', message: failure }, actions }, 502)
  }

  await appendMessage(db, uid, activeId, {
    role: 'assistant',
    text: reply,
    actions,
    provider: usedProvider || null,
    model: usedModel || null,
  })
  await touchConversation(db, uid, activeId)

  return c.json({
    conversationId: activeId,
    title,
    reply: { text: reply, actions, provider: usedProvider, model: usedModel },
  })
})
