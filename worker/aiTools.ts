import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm'
import type { Db } from './db'
import * as schema from './schema'
import {
  addMonthsToDate,
  monthOf,
  splitInstallments,
  uuid,
} from './util'

export interface ToolResult {
  ok: boolean
  summary: string
  data?: unknown
}

function ok(summary: string, data?: unknown): ToolResult {
  return { ok: true, summary, data }
}

function fail(summary: string): ToolResult {
  return { ok: false, summary }
}

function cents(value: unknown, label: string): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n) || n <= 0 || n > 2_000_000_000) throw new Error(`${label} inválido.`)
  return n
}

function isoDate(value: unknown, label = 'Data'): string {
  const s = String(value ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(new Date(`${s}T00:00:00Z`).getTime())) {
    throw new Error(`${label} inválida (use AAAA-MM-DD).`)
  }
  return s
}

function isoMonth(value: unknown, label = 'Mês'): string {
  const s = String(value ?? '')
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new Error(`${label} inválido (use AAAA-MM).`)
  return s
}

export interface ToolContext {
  db: Db
  uid: string
  today: string
  currentMonth: string
}

/** Finds a category by (fuzzy) name; creates one when nothing matches. */
async function resolveCategory(ctx: ToolContext, name: string | undefined | null, kind: 'income' | 'expense'): Promise<{ id: string; name: string; created: boolean }> {
  const wanted = (name ?? '').trim().toLowerCase()
  const rows = await ctx.db
    .select()
    .from(schema.categories)
    .where(and(eq(schema.categories.userId, ctx.uid), eq(schema.categories.kind, kind)))
    .orderBy(asc(schema.categories.name))
  const exact = rows.find((row) => row.name.toLowerCase() === wanted)
  if (exact) return { id: exact.id, name: exact.name, created: false }
  if (wanted) {
    const partial = rows.find((row) => row.name.toLowerCase().includes(wanted) || wanted.includes(row.name.toLowerCase()))
    if (partial) return { id: partial.id, name: partial.name, created: false }
  }
  const displayName = (name ?? '').trim().slice(0, 40) || (kind === 'income' ? 'Outros' : 'Outros')
  const id = uuid()
  await ctx.db.insert(schema.categories).values({ id, userId: ctx.uid, name: displayName, kind, color: kind === 'income' ? '#2F6A47' : '#7B7D76', icon: 'Ellipsis', isDefault: false }).onConflictDoNothing()
  const [created] = await ctx.db.select().from(schema.categories).where(and(eq(schema.categories.userId, ctx.uid), eq(schema.categories.id, id))).limit(1)
  if (created) return { id: created.id, name: created.name, created: true }
  const fallback = rows.find((row) => row.name === 'Outros')
  if (fallback) return { id: fallback.id, name: fallback.name, created: false }
  return { id: '', name: displayName, created: true }
}

export type ToolName =
  | 'create_transaction'
  | 'update_transaction'
  | 'delete_transaction'
  | 'list_transactions'
  | 'get_month_summary'
  | 'get_overview'
  | 'create_budget'
  | 'list_budgets'
  | 'create_goal'
  | 'add_goal_contribution'
  | 'list_goals'
  | 'update_goal'
  | 'archive_goal'
  | 'delete_goal'
  | 'create_recurring_rule'
  | 'list_recurring_rules'
  | 'create_installments'
  | 'list_installments'
  | 'create_investment'
  | 'list_investments'
  | 'update_investment'
  | 'delete_investment'
  | 'list_categories'

export async function executeTool(ctx: ToolContext, name: ToolName, args: Record<string, unknown>): Promise<ToolResult> {
  try {
    return await dispatch(ctx, name, args)
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Não foi possível executar a ação.')
  }
}

async function dispatch(ctx: ToolContext, name: ToolName, args: Record<string, unknown>): Promise<ToolResult> {
  switch (name) {
    case 'create_transaction': {
      const type = args.type === 'income' ? 'income' : 'expense'
      const description = String(args.description ?? '').trim().slice(0, 120)
      const amountCents = cents(args.amount_cents, 'Valor')
      const date = args.date ? isoDate(args.date) : ctx.today
      const status = args.status === 'paid' ? 'paid' : 'pending'
      const category = await resolveCategory(ctx, args.category_name as string, type)
      const id = uuid()
      await ctx.db.insert(schema.transactions).values({
        id,
        userId: ctx.uid,
        type,
        description,
        amountCents,
        date,
        month: monthOf(date),
        categoryId: category.id || null,
        status,
        account: args.account ? String(args.account).slice(0, 60) : null,
        notes: args.notes ? String(args.notes).slice(0, 500) : null,
      })
      return ok(
        `Lançamento criado: ${description} · R$ ${(amountCents / 100).toFixed(2).replace('.', ',')} · ${date} · ${status === 'paid' ? 'pago' : 'em aberto'}${category.created ? ` (categoria ${category.name} criada)` : ''}`,
        { id, description, amountCents, date, status, category: category.name },
      )
    }
    case 'update_transaction': {
      const id = String(args.transaction_id ?? '')
      const [current] = await ctx.db.select().from(schema.transactions).where(and(eq(schema.transactions.id, id), eq(schema.transactions.userId, ctx.uid))).limit(1)
      if (!current) return fail('Lançamento não encontrado. Use list_transactions para ver os ids.')
      const updates: Partial<typeof schema.transactions.$inferInsert> = { updatedAt: new Date() }
      if (args.description) updates.description = String(args.description).trim().slice(0, 120)
      if (args.amount_cents !== undefined) updates.amountCents = cents(args.amount_cents, 'Valor')
      if (args.date) {
        const date = isoDate(args.date)
        updates.date = date
        updates.month = monthOf(date)
      }
      if (args.status === 'paid' || args.status === 'pending') updates.status = args.status
      if (args.type === 'income' || args.type === 'expense') updates.type = args.type
      if (args.category_name !== undefined) {
        const category = await resolveCategory(ctx, args.category_name as string, updates.type ?? current.type)
        updates.categoryId = category.id || null
      }
      if (args.notes !== undefined) updates.notes = args.notes ? String(args.notes).slice(0, 500) : null
      await ctx.db.update(schema.transactions).set(updates).where(and(eq(schema.transactions.id, id), eq(schema.transactions.userId, ctx.uid)))
      return ok(`Lançamento atualizado: ${updates.description ?? current.description}`, { id })
    }
    case 'delete_transaction': {
      const result = await ctx.db.delete(schema.transactions).where(and(eq(schema.transactions.id, String(args.transaction_id ?? '')), eq(schema.transactions.userId, ctx.uid))).returning({ description: schema.transactions.description })
      if (!result.length) return fail('Lançamento não encontrado. Use list_transactions para ver os ids.')
      return ok(`Lançamento excluído: ${result[0].description}`)
    }
    case 'list_transactions': {
      const month = args.month ? isoMonth(args.month) : ctx.currentMonth
      const conditions = [eq(schema.transactions.userId, ctx.uid), eq(schema.transactions.month, month)]
      if (args.type === 'income' || args.type === 'expense') conditions.push(eq(schema.transactions.type, args.type))
      if (args.status === 'paid' || args.status === 'pending') conditions.push(eq(schema.transactions.status, args.status))
      const search = String(args.search ?? '').trim()
      if (search) {
        const condition = or(ilike(schema.transactions.description, `%${search}%`), ilike(schema.categories.name, `%${search}%`))
        if (condition) conditions.push(condition)
      }
      const rows = await ctx.db
        .select({
          id: schema.transactions.id,
          type: schema.transactions.type,
          description: schema.transactions.description,
          amountCents: schema.transactions.amountCents,
          date: schema.transactions.date,
          status: schema.transactions.status,
          category: schema.categories.name,
          account: schema.transactions.account,
        })
        .from(schema.transactions)
        .leftJoin(schema.categories, eq(schema.transactions.categoryId, schema.categories.id))
        .where(and(...conditions))
        .orderBy(desc(schema.transactions.date))
      return ok(`${rows.length} lançamento(s) em ${month}`, rows)
    }
    case 'get_month_summary': {
      const month = args.month ? isoMonth(args.month) : ctx.currentMonth
      const rows = await ctx.db
        .select({ type: schema.transactions.type, status: schema.transactions.status, amountCents: schema.transactions.amountCents, category: schema.categories.name })
        .from(schema.transactions)
        .leftJoin(schema.categories, eq(schema.transactions.categoryId, schema.categories.id))
        .where(and(eq(schema.transactions.userId, ctx.uid), eq(schema.transactions.month, month)))
      let income = 0
      let expense = 0
      let paidExpense = 0
      let pendingExpense = 0
      const byCategory = new Map<string, number>()
      for (const row of rows) {
        if (row.type === 'income') income += row.amountCents
        else {
          expense += row.amountCents
          if (row.status === 'paid') paidExpense += row.amountCents
          else pendingExpense += row.amountCents
          const key = row.category ?? 'Sem categoria'
          byCategory.set(key, (byCategory.get(key) ?? 0) + row.amountCents)
        }
      }
      return ok(`Resumo de ${month}`, {
        month,
        receitas: income / 100,
        despesas: expense / 100,
        despesasPagas: paidExpense / 100,
        despesasEmAberto: pendingExpense / 100,
        saldo: (income - expense) / 100,
        porCategoria: [...byCategory.entries()].map(([category, total]) => ({ category, total: total / 100 })),
      })
    }
    case 'get_overview': {
      const year = String(args.year ?? ctx.currentMonth.slice(0, 4))
      const rows = await ctx.db
        .select({ month: schema.transactions.month, type: schema.transactions.type, amountCents: schema.transactions.amountCents })
        .from(schema.transactions)
        .where(and(eq(schema.transactions.userId, ctx.uid), sql`${schema.transactions.month} like ${`${year}-%`}`))
      const months = new Map<string, { income: number; expense: number }>()
      for (const row of rows) {
        const entry = months.get(row.month) ?? { income: 0, expense: 0 }
        if (row.type === 'income') entry.income += row.amountCents
        else entry.expense += row.amountCents
        months.set(row.month, entry)
      }
      const series = [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, totals]) => ({
        month,
        receitas: totals.income / 100,
        despesas: totals.expense / 100,
        saldo: (totals.income - totals.expense) / 100,
      }))
      return ok(`Panorama de ${year}`, { year, series })
    }
    case 'create_budget': {
      const month = args.month ? isoMonth(args.month) : ctx.currentMonth
      const category = await resolveCategory(ctx, args.category_name as string, 'expense')
      if (!category.id) return fail('Categoria inválida.')
      const limitCents = cents(args.limit_cents, 'Limite')
      await ctx.db.insert(schema.budgets).values({ id: uuid(), userId: ctx.uid, categoryId: category.id, month, limitCents }).onConflictDoUpdate({
        target: [schema.budgets.userId, schema.budgets.categoryId, schema.budgets.month],
        set: { limitCents, updatedAt: new Date() },
      })
      return ok(`Orçamento de ${category.name} em ${month}: R$ ${(limitCents / 100).toFixed(2).replace('.', ',')}`)
    }
    case 'list_budgets': {
      const month = args.month ? isoMonth(args.month) : ctx.currentMonth
      const rows = await ctx.db
        .select({ category: schema.categories.name, limitCents: schema.budgets.limitCents })
        .from(schema.budgets)
        .innerJoin(schema.categories, eq(schema.budgets.categoryId, schema.categories.id))
        .where(and(eq(schema.budgets.userId, ctx.uid), eq(schema.budgets.month, month)))
      return ok(`${rows.length} orçamento(s) em ${month}`, rows.map((row) => ({ category: row.category, limite: row.limitCents / 100 })))
    }
    case 'create_goal': {
      const targetCents = cents(args.target_cents, 'Alvo')
      const id = uuid()
      await ctx.db.insert(schema.goals).values({
        id,
        userId: ctx.uid,
        name: String(args.name ?? '').trim().slice(0, 90),
        targetCents,
        targetDate: args.target_date ? isoDate(args.target_date, 'Prazo') : null,
      })
      if (args.initial_cents !== undefined && Number(args.initial_cents) > 0) {
        const initial = cents(args.initial_cents, 'Valor inicial')
        await ctx.db.insert(schema.goalContributions).values({ id: uuid(), goalId: id, userId: ctx.uid, amountCents: initial, date: ctx.today, note: 'Valor inicial' })
      }
      return ok(`Meta "${String(args.name ?? '')}" criada (alvo R$ ${(targetCents / 100).toFixed(2).replace('.', ',')})`, { id })
    }
    case 'list_goals': {
      const rows = await ctx.db.select().from(schema.goals).where(eq(schema.goals.userId, ctx.uid)).orderBy(desc(schema.goals.createdAt))
      const contributions = await ctx.db.select({ goalId: schema.goalContributions.goalId, amountCents: schema.goalContributions.amountCents }).from(schema.goalContributions).where(eq(schema.goalContributions.userId, ctx.uid))
      const payload = rows.map((row) => ({
        id: row.id,
        nome: row.name,
        alvo: row.targetCents / 100,
        guardado: contributions.filter((item) => item.goalId === row.id).reduce((sum, item) => sum + item.amountCents, 0) / 100,
        prazo: row.targetDate,
        status: row.status,
      }))
      return ok(`${rows.length} meta(s)`, payload)
    }
    case 'add_goal_contribution': {
      const goalId = String(args.goal_id ?? '')
      const [goal] = await ctx.db.select().from(schema.goals).where(and(eq(schema.goals.id, goalId), eq(schema.goals.userId, ctx.uid))).limit(1)
      if (!goal) return fail('Meta não encontrada. Use list_goals para ver os ids.')
      const amountCents = cents(args.amount_cents, 'Valor do aporte')
      await ctx.db.insert(schema.goalContributions).values({
        id: uuid(),
        goalId,
        userId: ctx.uid,
        amountCents,
        date: args.date ? isoDate(args.date) : ctx.today,
        note: args.note ? String(args.note).slice(0, 200) : null,
      })
      const [total] = await ctx.db.select({ total: sql<number>`sum(${schema.goalContributions.amountCents})` }).from(schema.goalContributions).where(eq(schema.goalContributions.goalId, goalId))
      const saved = Number(total?.total ?? 0)
      if (saved >= goal.targetCents) {
        await ctx.db.update(schema.goals).set({ status: 'completed', updatedAt: new Date() }).where(eq(schema.goals.id, goalId))
      }
      return ok(`Aporte de R$ ${(amountCents / 100).toFixed(2).replace('.', ',')} na meta ${goal.name}`)
    }
    case 'update_goal': {
      const goalId = String(args.goal_id ?? '')
      const [goal] = await ctx.db.select().from(schema.goals).where(and(eq(schema.goals.id, goalId), eq(schema.goals.userId, ctx.uid))).limit(1)
      if (!goal) return fail('Meta não encontrada. Use list_goals para ver os ids.')
      const updates: Partial<typeof schema.goals.$inferInsert> = { updatedAt: new Date() }
      if (args.name !== undefined) {
        const name = String(args.name).trim().slice(0, 90)
        if (!name) return fail('Informe um nome para a meta.')
        updates.name = name
      }
      if (args.target_cents !== undefined) updates.targetCents = cents(args.target_cents, 'Alvo')
      if (args.target_date !== undefined) updates.targetDate = args.target_date === null || args.target_date === '' ? null : isoDate(args.target_date, 'Prazo')
      if (args.status === 'active' || args.status === 'completed' || args.status === 'archived') updates.status = args.status
      await ctx.db.update(schema.goals).set(updates).where(and(eq(schema.goals.id, goalId), eq(schema.goals.userId, ctx.uid)))
      return ok('Meta "' + (updates.name ?? goal.name) + '" atualizada.', { id: goalId })
    }
    case 'archive_goal': {
      const goalId = String(args.goal_id ?? '')
      const [goal] = await ctx.db.select().from(schema.goals).where(and(eq(schema.goals.id, goalId), eq(schema.goals.userId, ctx.uid))).limit(1)
      if (!goal) return fail('Meta não encontrada. Use list_goals para ver os ids.')
      if (goal.status === 'archived') return ok('A meta "' + goal.name + '" já estava arquivada.')
      await ctx.db.update(schema.goals).set({ status: 'archived', updatedAt: new Date() }).where(and(eq(schema.goals.id, goalId), eq(schema.goals.userId, ctx.uid)))
      return ok('Meta arquivada: ' + goal.name + '. O histórico de aportes foi preservado.')
    }
    case 'delete_goal': {
      const goalId = String(args.goal_id ?? '')
      const [goal] = await ctx.db.select().from(schema.goals).where(and(eq(schema.goals.id, goalId), eq(schema.goals.userId, ctx.uid))).limit(1)
      if (!goal) return fail('Meta não encontrada. Use list_goals para ver os ids.')
      await ctx.db.delete(schema.goals).where(and(eq(schema.goals.id, goalId), eq(schema.goals.userId, ctx.uid)))
      return ok('Meta excluída permanentemente: ' + goal.name + ' (junto com seus aportes).')
    }
    case 'create_recurring_rule': {
      const type = args.type === 'income' ? 'income' : 'expense'
      const category = await resolveCategory(ctx, args.category_name as string, type)
      const id = uuid()
      await ctx.db.insert(schema.recurringRules).values({
        id,
        userId: ctx.uid,
        type,
        description: String(args.description ?? '').trim().slice(0, 120),
        amountCents: cents(args.amount_cents, 'Valor'),
        categoryId: category.id || null,
        dayOfMonth: Math.min(Math.max(Number(args.day_of_month ?? 1), 1), 31),
        startMonth: args.start_month ? isoMonth(args.start_month) : ctx.currentMonth,
        endMonth: args.end_month ? isoMonth(args.end_month) : null,
        account: args.account ? String(args.account).slice(0, 60) : null,
      })
      return ok(`Conta fixa "${String(args.description ?? '')}" criada (todo dia ${Math.min(Math.max(Number(args.day_of_month ?? 1), 1), 31)})`, { id })
    }
    case 'list_recurring_rules': {
      const rows = await ctx.db
        .select({ id: schema.recurringRules.id, description: schema.recurringRules.description, amountCents: schema.recurringRules.amountCents, dayOfMonth: schema.recurringRules.dayOfMonth, active: schema.recurringRules.active, type: schema.recurringRules.type })
        .from(schema.recurringRules)
        .where(eq(schema.recurringRules.userId, ctx.uid))
        .orderBy(desc(schema.recurringRules.active))
      return ok(`${rows.length} conta(s) fixa(s)`, rows.map((row) => ({ ...row, valor: row.amountCents / 100 })))
    }
    case 'create_installments': {
      const total = cents(args.total_amount_cents, 'Valor total')
      const count = Math.min(Math.max(Number(args.installments ?? 2), 2), 60)
      const firstDate = args.first_date ? isoDate(args.first_date) : ctx.today
      const category = await resolveCategory(ctx, args.category_name as string, 'expense')
      const planId = uuid()
      await ctx.db.insert(schema.installmentPlans).values({
        id: planId,
        userId: ctx.uid,
        description: String(args.description ?? '').trim().slice(0, 100),
        totalAmountCents: total,
        installments: count,
        firstDate,
        categoryId: category.id || null,
        account: args.account ? String(args.account).slice(0, 60) : null,
      })
      const amounts = splitInstallments(total, count)
      await ctx.db.insert(schema.transactions).values(
        amounts.map((amountCents, index) => {
          const date = addMonthsToDate(firstDate, index)
          return {
            id: uuid(),
            userId: ctx.uid,
            type: 'expense' as const,
            description: `${String(args.description ?? '')} ${index + 1}/${count}`,
            amountCents,
            date,
            month: monthOf(date),
            categoryId: category.id || null,
            status: date < ctx.today ? ('paid' as const) : ('pending' as const),
            account: args.account ? String(args.account).slice(0, 60) : null,
            installmentPlanId: planId,
            installmentNumber: index + 1,
            installmentCount: count,
          }
        }),
      )
      return ok(`Parcelamento "${String(args.description ?? '')}" criado: ${count}x de ~R$ ${(Math.round(total / count) / 100).toFixed(2).replace('.', ',')}`)
    }
    case 'list_installments': {
      const rows = await ctx.db.select().from(schema.installmentPlans).where(eq(schema.installmentPlans.userId, ctx.uid)).orderBy(desc(schema.installmentPlans.createdAt))
      const transactions = await ctx.db.select({ planId: schema.transactions.installmentPlanId, status: schema.transactions.status }).from(schema.transactions).where(and(eq(schema.transactions.userId, ctx.uid), sql`${schema.transactions.installmentPlanId} is not null`))
      const payload = rows.map((row) => {
        const linked = transactions.filter((item) => item.planId === row.id)
        return {
          id: row.id,
          description: row.description,
          total: row.totalAmountCents / 100,
          parcelas: row.installments,
          pagas: linked.filter((item) => item.status === 'paid').length,
          emAberto: linked.filter((item) => item.status === 'pending').length,
        }
      })
      return ok(`${rows.length} parcelamento(s)`, payload)
    }
    case 'create_investment': {
      const id = uuid()
      const invested = cents(args.invested_cents, 'Valor investido')
      const current = args.current_value_cents !== undefined ? cents(args.current_value_cents, 'Valor atual') : invested
      await ctx.db.insert(schema.investments).values({
        id,
        userId: ctx.uid,
        name: String(args.name ?? '').trim().slice(0, 90),
        assetClass: String(args.asset_class ?? '').trim().slice(0, 40) || 'Outros',
        institution: args.institution ? String(args.institution).slice(0, 60) : null,
        investedCents: invested,
        currentValueCents: current,
        updatedAt: ctx.today,
      })
      return ok(`Investimento "${String(args.name ?? '')}" criado`, { id })
    }
    case 'list_investments': {
      const rows = await ctx.db.select().from(schema.investments).where(eq(schema.investments.userId, ctx.uid)).orderBy(asc(schema.investments.name))
      return ok(`${rows.length} investimento(s)`, rows.map((row) => ({
        id: row.id,
        nome: row.name,
        classe: row.assetClass,
        investido: row.investedCents / 100,
        atual: row.currentValueCents / 100,
        resultado: (row.currentValueCents - row.investedCents) / 100,
      })))
    }
    case 'update_investment': {
      const id = String(args.investment_id ?? '')
      const [current] = await ctx.db.select().from(schema.investments).where(and(eq(schema.investments.id, id), eq(schema.investments.userId, ctx.uid))).limit(1)
      if (!current) return fail('Investimento não encontrado. Use list_investments para ver os ids.')
      const updates: Partial<typeof schema.investments.$inferInsert> = { updatedAt: ctx.today }
      if (args.name) updates.name = String(args.name).trim().slice(0, 90)
      if (args.asset_class) updates.assetClass = String(args.asset_class).trim().slice(0, 40)
      if (args.invested_cents !== undefined) updates.investedCents = cents(args.invested_cents, 'Valor investido')
      if (args.current_value_cents !== undefined) updates.currentValueCents = cents(args.current_value_cents, 'Valor atual')
      if (args.institution !== undefined) updates.institution = args.institution ? String(args.institution).slice(0, 60) : null
      await ctx.db.update(schema.investments).set(updates).where(and(eq(schema.investments.id, id), eq(schema.investments.userId, ctx.uid)))
      return ok(`Investimento ${updates.name ?? current.name} atualizado`)
    }
    case 'delete_investment': {
      const result = await ctx.db.delete(schema.investments).where(and(eq(schema.investments.id, String(args.investment_id ?? '')), eq(schema.investments.userId, ctx.uid))).returning({ name: schema.investments.name })
      if (!result.length) return fail('Investimento não encontrado.')
      return ok(`Investimento excluído: ${result[0].name}`)
    }
    case 'list_categories': {
      const rows = await ctx.db.select().from(schema.categories).where(eq(schema.categories.userId, ctx.uid)).orderBy(asc(schema.categories.kind), asc(schema.categories.name))
      return ok(`${rows.length} categoria(s)`, rows.map((row) => ({ id: row.id, nome: row.name, tipo: row.kind })))
    }
  }
}
