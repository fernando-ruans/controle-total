import { Hono } from 'hono'
import { z } from 'zod'
import { and, desc, eq, sql } from 'drizzle-orm'
import { todayIso, currentMonth } from '../src/lib/dates'
import { requireAuth, type ApiEnv } from './auth'
import { createDb } from './db'
import * as schema from './schema'
import { generateWithFallback, GeminiError } from './ai'
import { executeTool, type ToolContext, type ToolName } from './aiTools'

const MAX_TOOL_ROUNDS = 6

interface ActionRecord {
  tool: string
  summary: string
  ok: boolean
}

const money = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`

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
  lines.push(`- Data de hoje: ${ctx.today} · Mês corrente: ${month}`)
  lines.push(`- Resumo do mês ${month}: receitas ${money(income)}, despesas ${money(expense)}, saldo ${money(income - expense)}, em aberto ${money(pendingExpense)} (${pendingCount} lançamentos pendentes)`)
  lines.push(`- Categorias (nome — tipo): ${categories.map((row) => `${row.name} (${row.kind === 'income' ? 'receita' : 'despesa'})`).join(', ') || 'nenhuma'}`)
  if (transactions.length) {
    lines.push(`- Lançamentos de ${month} (id — data — descrição — valor — status — categoria):`)
    for (const row of transactions) {
      lines.push(`  · ${row.id} — ${row.date} — ${row.description} — ${money(row.amountCents)} — ${row.status === 'paid' ? 'pago' : 'em aberto'} — ${row.category ?? 'sem categoria'}`)
    }
  } else {
    lines.push(`- Nenhum lançamento em ${month}.`)
  }
  if (budgets.length) {
    lines.push(`- Orçamentos de ${month}: ${budgets.map((row) => `${row.category}: ${money(row.limitCents)}`).join('; ')}`)
  }
  if (goals.length) {
    lines.push(`- Metas (id — nome — guardado/alvo — prazo):`)
    for (const row of goals) {
      lines.push(`  · ${row.id} — ${row.name} — ${money(savedMap.get(row.id) ?? 0)}/${money(row.targetCents)} — ${row.targetDate ?? 'sem prazo'} — ${row.status}`)
    }
  }
  if (investments.length) {
    lines.push(`- Investimentos (id — nome — classe — investido — atual):`)
    for (const row of investments) {
      lines.push(`  · ${row.id} — ${row.name} — ${row.assetClass} — ${money(row.investedCents)} — ${money(row.currentValueCents)}`)
    }
  }
  if (rules.length) {
    lines.push(`- Contas fixas ativas: ${rules.map((row) => `${row.description} (${money(row.amountCents)}, dia ${row.dayOfMonth})`).join('; ')}`)
  }
  return lines.join('\n')
}

const toolDeclarations = {
  functionDeclarations: [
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
    { name: 'create_recurring_rule', description: 'Cria uma conta fixa mensal.', parameters: { type: 'object', properties: { type: { type: 'string', enum: ['income', 'expense'] }, description: { type: 'string' }, amount_cents: { type: 'integer' }, category_name: { type: 'string' }, day_of_month: { type: 'integer' }, start_month: { type: 'string' }, end_month: { type: 'string' }, account: { type: 'string' } }, required: ['type', 'description', 'amount_cents', 'day_of_month'] } },
    { name: 'list_recurring_rules', description: 'Lista contas fixas com ids.', parameters: { type: 'object' } },
    { name: 'create_installments', description: 'Cria uma compra parcelada com geração automática das parcelas.', parameters: { type: 'object', properties: { description: { type: 'string' }, total_amount_cents: { type: 'integer' }, installments: { type: 'integer' }, first_date: { type: 'string' }, category_name: { type: 'string' }, account: { type: 'string' } }, required: ['description', 'total_amount_cents', 'installments', 'first_date'] } },
    { name: 'list_installments', description: 'Lista compras parceladas com ids e status das parcelas.', parameters: { type: 'object' } },
    { name: 'create_investment', description: 'Cria um investimento manual.', parameters: { type: 'object', properties: { name: { type: 'string' }, asset_class: { type: 'string' }, institution: { type: 'string' }, invested_cents: { type: 'integer' }, current_value_cents: { type: 'integer' } }, required: ['name', 'asset_class', 'invested_cents'] } },
    { name: 'list_investments', description: 'Lista investimentos com ids e valores.', parameters: { type: 'object' } },
    { name: 'update_investment', description: 'Atualiza um investimento pelo id.', parameters: { type: 'object', properties: { investment_id: { type: 'string' }, name: { type: 'string' }, asset_class: { type: 'string' }, institution: { type: 'string' }, invested_cents: { type: 'integer' }, current_value_cents: { type: 'integer' } }, required: ['investment_id'] } },
    { name: 'delete_investment', description: 'Exclui um investimento pelo id.', parameters: { type: 'object', properties: { investment_id: { type: 'string' } }, required: ['investment_id'] } },
    { name: 'list_categories', description: 'Lista as categorias do usuário.', parameters: { type: 'object' } },
  ],
}

function buildSystemPrompt(context: string): string {
  return `Você é o assistente do Controle Total, um app de finanças pessoais em português do Brasil. Você fala de forma direta, calma e adulta, sem jargão bancário.

CONTEXTO COMPLETO DO USUÁRIO (dados reais do banco):
${context}

REGRAS DE AÇÃO:
- Você tem autonomia para executar lançamentos e respostas. Use as ferramentas para AGIR no banco quando o pedido for claro.
- Valores: as ferramentas esperam CENTAVOS (ex.: R$ 123,45 → 12345). Converta com cuidado.
- Datas: formato AAAA-MM-DD. "hoje" é a data informada no contexto; "este mês" é o mês corrente.
- Categorias: passe category_name pelo nome; se não existir, a ferramenta cria uma automaticamente.
- Para alterar ou excluir algo que o usuário citou apenas pelo nome, liste primeiro (ferramenta list_*) para achar o id correto e depois execute.
- Se faltar um dado essencial (ex.: valor), pergunte antes de agir. Nunca invente valor.
- Ao concluir ações, confirme em uma frase curta o que foi feito e os valores. Ao responder perguntas, use os números do contexto ou de get_month_summary/get_overview, e cite que são dados do app.
- Excluições (delete_*) devem ser confirmadas de forma implícita: execute quando o usuário pedir claramente, e mencione o que foi excluído na resposta.
- Não dê conselhos de investimento regulados; fale dos dados que o usuário registrou.`
}

const chatInput = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    text: z.string().trim().min(1).max(4000),
  })).min(1).max(20),
})

export const assistantRoutes = new Hono<ApiEnv>()

assistantRoutes.use('*', requireAuth)

assistantRoutes.post('/chat', async (c) => {
  const key = c.env.GEMINI_API_KEY
  if (!key) {
    return c.json({ error: { code: 'missing_key', message: 'O assistente ainda não está configurado neste ambiente.' } }, 503)
  }
  const input = chatInput.safeParse(await c.req.json())
  if (!input.success) {
    return c.json({ error: { code: 'validation_error', message: 'Conversa inválida.' } }, 400)
  }
  const db = createDb(c.env)
  const uid = c.get('uid')
  const today = todayIso()
  const month = currentMonth()
  const ctx: ToolContext = { db, uid, today, currentMonth: month }
  const context = await buildUserContext(ctx, month)

  const contents: unknown[] = []
  for (const message of input.data.messages.slice(-16)) {
    contents.push({ role: message.role === 'user' ? 'user' : 'model', parts: [{ text: message.text }] })
  }
  const actions: ActionRecord[] = []
  let reply = ''
  let usedModel = ''

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const { data, model } = await generateWithFallback({
        key,
        systemInstruction: buildSystemPrompt(context),
        contents,
        tools: [toolDeclarations],
      })
      usedModel = model
      const candidates = (data as any)?.candidates ?? []
      const parts = candidates[0]?.content?.parts ?? []
      const functionCalls = parts.filter((part: any) => part.functionCall).map((part: any) => part.functionCall)
      const text = parts.map((part: any) => part.text ?? '').join('').trim()
      if (!functionCalls.length) {
        reply = text
        break
      }
      contents.push({ role: 'model', parts: functionCalls.map((call: any) => ({ functionCall: call })) })
      const responses: unknown[] = []
      for (const call of functionCalls) {
        const result = await executeTool(ctx, call.name as ToolName, call.args ?? {})
        actions.push({ tool: call.name, summary: result.summary, ok: result.ok })
        responses.push({ functionResponse: { name: call.name, response: { result: JSON.stringify(result.data ?? { summary: result.summary }), summary: result.summary, ok: result.ok } } })
      }
      contents.push({ role: 'user', parts: responses })
      if (round === MAX_TOOL_ROUNDS - 1) {
        reply = text || 'Concluí as ações, mas não consegui gerar o resumo final.'
      }
    }
  } catch (error) {
    const message = error instanceof GeminiError ? error.message : 'O assistente não conseguiu responder agora.'
    return c.json({ reply: '', actions, model: usedModel, error: message }, 502)
  }

  return c.json({ reply, actions, model: usedModel })
})
