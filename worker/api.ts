import { Hono } from 'hono'
import type { Context } from 'hono'
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import type {
  BootstrapData,
  BudgetRow,
  Category,
  DashboardData,
  Goal,
  InstallmentPlan,
  Investment,
  OverviewData,
  OverviewMonth,
  OverviewPoint,
  RecurringRule,
  Transaction,
  UserProfile,
} from '../src/lib/types'
import { addMonths } from '../src/lib/dates'
import { requireAuth, type ApiEnv } from './auth'
import { assistantRoutes } from './assistant'
import { createDb, type Db } from './db'
import * as schema from './schema'
import {
  addMonthsToDate,
  dateForMonthDay,
  isMonth,
  monthOf,
  nextMonth,
  splitInstallments,
  startOfMonth,
  uuid,
} from './util'

type Ctx = Context<ApiEnv>

class HttpError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const MAX_CENTS = 2_000_000_000
const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`)
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  }, 'Data inválida.')
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido.')
const nullableId = z.string().uuid().nullable().optional()

const transactionInput = z.object({
  type: z.enum(['income', 'expense']),
  description: z.string().trim().min(1, 'Informe uma descrição.').max(120),
  amountCents: z.number().int().positive('Informe um valor maior que zero.').max(MAX_CENTS),
  date: dateSchema,
  categoryId: nullableId,
  status: z.enum(['paid', 'pending']).default('pending'),
  account: z.string().trim().max(60).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
})

const transactionPatch = transactionInput.partial()

const goalInput = z.object({
  name: z.string().trim().min(1, 'Dê um nome à meta.').max(90),
  targetCents: z.number().int().positive('O alvo deve ser maior que zero.').max(MAX_CENTS),
  targetDate: dateSchema.nullable().optional(),
  initialCents: z.number().int().nonnegative().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
})

const investmentInput = z.object({
  name: z.string().trim().min(1, 'Informe o nome do investimento.').max(90),
  assetClass: z.string().trim().min(1).max(40),
  institution: z.string().trim().max(60).nullable().optional(),
  investedCents: z.number().int().nonnegative().max(MAX_CENTS),
  currentValueCents: z.number().int().nonnegative().max(MAX_CENTS),
})

const recurringInput = z.object({
  type: z.enum(['income', 'expense']),
  description: z.string().trim().min(1, 'Informe uma descrição.').max(120),
  amountCents: z.number().int().positive().max(MAX_CENTS),
  categoryId: nullableId,
  dayOfMonth: z.number().int().min(1).max(31),
  startMonth: monthSchema,
  endMonth: monthSchema.nullable().optional(),
  active: z.boolean().optional(),
  account: z.string().trim().max(60).nullable().optional(),
})

const installmentInput = z.object({
  description: z.string().trim().min(1, 'Informe uma descrição.').max(100),
  totalAmountCents: z.number().int().positive('O total deve ser maior que zero.').max(MAX_CENTS),
  installments: z.number().int().min(2).max(60),
  firstDate: dateSchema,
  categoryId: nullableId,
  account: z.string().trim().max(60).nullable().optional(),
})

const budgetInput = z.object({
  limitCents: z.number().int().nonnegative().max(MAX_CENTS),
})

const DEFAULT_CATEGORIES = [
  { name: 'Moradia', kind: 'expense' as const, color: '#42695A', icon: 'House' },
  { name: 'Alimentação', kind: 'expense' as const, color: '#9A6A47', icon: 'Utensils' },
  { name: 'Transporte', kind: 'expense' as const, color: '#607B91', icon: 'Car' },
  { name: 'Saúde', kind: 'expense' as const, color: '#8D5F71', icon: 'HeartPulse' },
  { name: 'Educação', kind: 'expense' as const, color: '#716A9B', icon: 'BookOpen' },
  { name: 'Lazer', kind: 'expense' as const, color: '#A47A3E', icon: 'Coffee' },
  { name: 'Assinaturas', kind: 'expense' as const, color: '#5F7D73', icon: 'Repeat' },
  { name: 'Cartão', kind: 'expense' as const, color: '#8E584F', icon: 'CreditCard' },
  { name: 'Outros', kind: 'expense' as const, color: '#7B7D76', icon: 'Ellipsis' },
  { name: 'Salário', kind: 'income' as const, color: '#2F6A47', icon: 'Briefcase' },
  { name: 'Freelance', kind: 'income' as const, color: '#507B5D', icon: 'Laptop' },
  { name: 'Rendimentos', kind: 'income' as const, color: '#6A7E48', icon: 'Sprout' },
  { name: 'Outros', kind: 'income' as const, color: '#708272', icon: 'Ellipsis' },
]

function parseBody<T>(schemaValue: z.ZodType<T>, body: unknown): T {
  const parsed = schemaValue.safeParse(body)
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'Dados inválidos.'
    throw new HttpError(400, 'validation_error', message)
  }
  return parsed.data
}

function requireMonth(c: Ctx): string {
  const month = c.req.query('mes') ?? ''
  if (!isMonth(month)) throw new HttpError(400, 'invalid_month', 'Informe um mês válido.')
  return month
}

function mapTransaction(row: {
  id: string
  type: 'income' | 'expense'
  description: string
  amountCents: number
  date: string
  month: string
  categoryId: string | null
  categoryName: string | null
  categoryColor: string | null
  status: 'paid' | 'pending'
  account: string | null
  notes: string | null
  recurringRuleId: string | null
  installmentPlanId: string | null
  installmentNumber: number | null
  installmentCount: number | null
  createdAt: Date
}): Transaction {
  return { ...row, createdAt: row.createdAt.toISOString() }
}

function transactionSelect(db: Db, uid: string) {
  void uid
  return db
    .select({
      id: schema.transactions.id,
      type: schema.transactions.type,
      description: schema.transactions.description,
      amountCents: schema.transactions.amountCents,
      date: schema.transactions.date,
      month: schema.transactions.month,
      categoryId: schema.transactions.categoryId,
      categoryName: schema.categories.name,
      categoryColor: schema.categories.color,
      status: schema.transactions.status,
      account: schema.transactions.account,
      notes: schema.transactions.notes,
      recurringRuleId: schema.transactions.recurringRuleId,
      installmentPlanId: schema.transactions.installmentPlanId,
      installmentNumber: schema.transactions.installmentNumber,
      installmentCount: schema.transactions.installmentCount,
      createdAt: schema.transactions.createdAt,
    })
    .from(schema.transactions)
    .leftJoin(schema.categories, eq(schema.transactions.categoryId, schema.categories.id))
}

async function categoryBelongsTo(db: Db, uid: string, categoryId: string | null | undefined, kind: 'income' | 'expense') {
  if (!categoryId) return null
  const [row] = await db
    .select()
    .from(schema.categories)
    .where(and(eq(schema.categories.id, categoryId), eq(schema.categories.userId, uid), eq(schema.categories.kind, kind)))
    .limit(1)
  if (!row) throw new HttpError(400, 'invalid_category', 'Escolha uma categoria compatível com este lançamento.')
  return row
}

async function ensureUser(c: Ctx, db: Db): Promise<UserProfile> {
  const uid = c.get('uid')
  const profile = c.get('authProfile')
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.id, uid)).limit(1)
  if (!existing) {
    await db.insert(schema.users).values({
      id: uid,
      email: profile.email,
      name: profile.name,
      photoUrl: profile.picture,
    })
    await db.insert(schema.categories).values(
      DEFAULT_CATEGORIES.map((item) => ({
        id: uuid(),
        userId: uid,
        ...item,
        isDefault: true,
      })),
    )
  } else {
    await db
      .update(schema.users)
      .set({ email: profile.email, name: profile.name, photoUrl: profile.picture, updatedAt: new Date() })
      .where(eq(schema.users.id, uid))
  }
  return { id: uid, email: profile.email, name: profile.name, photoUrl: profile.picture }
}

async function listBudgets(db: Db, uid: string, month: string): Promise<BudgetRow[]> {
  const cats = await db
    .select()
    .from(schema.categories)
    .where(and(eq(schema.categories.userId, uid), eq(schema.categories.kind, 'expense')))
    .orderBy(asc(schema.categories.name))
  const limits = await db
    .select()
    .from(schema.budgets)
    .where(and(eq(schema.budgets.userId, uid), eq(schema.budgets.month, month)))
  const spentRows = await db
    .select({ categoryId: schema.transactions.categoryId, total: sql<number>`sum(${schema.transactions.amountCents})` })
    .from(schema.transactions)
    .where(
      and(
        eq(schema.transactions.userId, uid),
        eq(schema.transactions.month, month),
        eq(schema.transactions.type, 'expense'),
      ),
    )
    .groupBy(schema.transactions.categoryId)
  const limitMap = new Map(limits.map((row) => [row.categoryId, row.limitCents]))
  const spentMap = new Map(spentRows.map((row) => [row.categoryId, Number(row.total ?? 0)]))
  return cats.map((cat) => ({
    categoryId: cat.id,
    categoryName: cat.name,
    categoryColor: cat.color,
    categoryIcon: cat.icon,
    limitCents: limitMap.get(cat.id) ?? 0,
    spentCents: spentMap.get(cat.id) ?? 0,
  }))
}

function summarize(rows: Transaction[]) {
  let incomeCents = 0
  let expenseCents = 0
  let paidIncomeCents = 0
  let paidExpenseCents = 0
  let pendingExpenseCents = 0
  let pendingCount = 0
  for (const row of rows) {
    if (row.type === 'income') {
      incomeCents += row.amountCents
      if (row.status === 'paid') paidIncomeCents += row.amountCents
    } else {
      expenseCents += row.amountCents
      if (row.status === 'paid') paidExpenseCents += row.amountCents
      else {
        pendingExpenseCents += row.amountCents
        pendingCount += 1
      }
    }
  }
  return {
    incomeCents,
    expenseCents,
    paidIncomeCents,
    paidExpenseCents,
    pendingExpenseCents,
    pendingCount,
    balanceCents: incomeCents - expenseCents,
    realizedBalanceCents: paidIncomeCents - paidExpenseCents,
    savingsRate: incomeCents > 0 ? (incomeCents - expenseCents) / incomeCents : 0,
  }
}

async function listGoals(db: Db, uid: string): Promise<Goal[]> {
  const goalRows = await db
    .select()
    .from(schema.goals)
    .where(eq(schema.goals.userId, uid))
    .orderBy(desc(schema.goals.createdAt))
  if (!goalRows.length) return []
  const contributionRows = await db
    .select()
    .from(schema.goalContributions)
    .where(eq(schema.goalContributions.userId, uid))
    .orderBy(desc(schema.goalContributions.date))
  return goalRows.map((goal) => {
    const contributions = contributionRows
      .filter((row) => row.goalId === goal.id)
      .map((row) => ({ ...row, createdAt: undefined, userId: undefined }))
    return {
      id: goal.id,
      name: goal.name,
      targetCents: goal.targetCents,
      targetDate: goal.targetDate,
      color: goal.color,
      status: goal.status,
      savedCents: contributions.reduce((sum, row) => sum + row.amountCents, 0),
      contributions: contributions.map((row) => ({
        id: row.id,
        goalId: row.goalId,
        amountCents: row.amountCents,
        date: row.date,
        note: row.note,
      })),
      createdAt: goal.createdAt.toISOString(),
    }
  })
}

async function listInstallments(db: Db, uid: string): Promise<InstallmentPlan[]> {
  const plans = await db
    .select({
      id: schema.installmentPlans.id,
      description: schema.installmentPlans.description,
      totalAmountCents: schema.installmentPlans.totalAmountCents,
      installments: schema.installmentPlans.installments,
      firstDate: schema.installmentPlans.firstDate,
      categoryId: schema.installmentPlans.categoryId,
      categoryName: schema.categories.name,
      categoryColor: schema.categories.color,
      account: schema.installmentPlans.account,
      createdAt: schema.installmentPlans.createdAt,
    })
    .from(schema.installmentPlans)
    .leftJoin(schema.categories, eq(schema.installmentPlans.categoryId, schema.categories.id))
    .where(eq(schema.installmentPlans.userId, uid))
    .orderBy(desc(schema.installmentPlans.createdAt))
  if (!plans.length) return []
  const rows = await db
    .select({
      planId: schema.transactions.installmentPlanId,
      status: schema.transactions.status,
      amountCents: schema.transactions.amountCents,
    })
    .from(schema.transactions)
    .where(and(eq(schema.transactions.userId, uid), inArray(schema.transactions.installmentPlanId, plans.map((p) => p.id))))
  return plans.map((plan) => {
    const linked = rows.filter((row) => row.planId === plan.id)
    return {
      ...plan,
      createdAt: plan.createdAt.toISOString(),
      paidCount: linked.filter((row) => row.status === 'paid').length,
      pendingCount: linked.filter((row) => row.status === 'pending').length,
      pendingCents: linked.filter((row) => row.status === 'pending').reduce((sum, row) => sum + row.amountCents, 0),
    }
  })
}

async function listRules(db: Db, uid: string): Promise<RecurringRule[]> {
  const rows = await db
    .select({
      id: schema.recurringRules.id,
      type: schema.recurringRules.type,
      description: schema.recurringRules.description,
      amountCents: schema.recurringRules.amountCents,
      categoryId: schema.recurringRules.categoryId,
      categoryName: schema.categories.name,
      categoryColor: schema.categories.color,
      dayOfMonth: schema.recurringRules.dayOfMonth,
      startMonth: schema.recurringRules.startMonth,
      endMonth: schema.recurringRules.endMonth,
      active: schema.recurringRules.active,
      account: schema.recurringRules.account,
    })
    .from(schema.recurringRules)
    .leftJoin(schema.categories, eq(schema.recurringRules.categoryId, schema.categories.id))
    .where(eq(schema.recurringRules.userId, uid))
    .orderBy(desc(schema.recurringRules.active), asc(schema.recurringRules.dayOfMonth))
  return rows
}

export const apiRoutes = new Hono<ApiEnv>()

apiRoutes.use('*', requireAuth)

apiRoutes.route('/assistant', assistantRoutes)

apiRoutes.get('/me', async (c) => {
  const db = createDb(c.env)
  const profile = await ensureUser(c, db)
  const rows = await db
    .select()
    .from(schema.categories)
    .where(eq(schema.categories.userId, c.get('uid')))
    .orderBy(asc(schema.categories.kind), asc(schema.categories.name))
  const categories: Category[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    color: row.color,
    icon: row.icon,
    isDefault: row.isDefault,
  }))
  const payload: BootstrapData = { user: profile, categories }
  return c.json(payload)
})

apiRoutes.get('/transactions', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const month = requireMonth(c)
  const conditions = [eq(schema.transactions.userId, uid), eq(schema.transactions.month, month)]
  const type = c.req.query('tipo')
  if (type === 'income' || type === 'expense') conditions.push(eq(schema.transactions.type, type))
  const status = c.req.query('status')
  if (status === 'paid' || status === 'pending') conditions.push(eq(schema.transactions.status, status))
  const categoryId = c.req.query('categoria')
  if (categoryId) conditions.push(eq(schema.transactions.categoryId, categoryId))
  const search = c.req.query('busca')?.trim()
  const searchCondition = search
    ? or(ilike(schema.transactions.description, `%${search}%`), ilike(schema.categories.name, `%${search}%`))
    : undefined
  if (searchCondition) conditions.push(searchCondition)
  const rows = await transactionSelect(db, uid)
    .where(and(...conditions))
    .orderBy(desc(schema.transactions.date), desc(schema.transactions.createdAt))
  return c.json(rows.map(mapTransaction))
})

apiRoutes.post('/transactions', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const input = parseBody(transactionInput, await c.req.json())
  await categoryBelongsTo(db, uid, input.categoryId, input.type)
  const id = uuid()
  await db.insert(schema.transactions).values({
    id,
    userId: uid,
    type: input.type,
    description: input.description,
    amountCents: input.amountCents,
    date: input.date,
    month: monthOf(input.date),
    categoryId: input.categoryId ?? null,
    status: input.status,
    account: input.account ?? null,
    notes: input.notes ?? null,
  })
  const [row] = await transactionSelect(db, uid)
    .where(and(eq(schema.transactions.id, id), eq(schema.transactions.userId, uid)))
    .limit(1)
  return c.json(mapTransaction(row), 201)
})

apiRoutes.patch('/transactions/:id', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const input = parseBody(transactionPatch, await c.req.json())
  const [current] = await db
    .select()
    .from(schema.transactions)
    .where(and(eq(schema.transactions.id, c.req.param('id')), eq(schema.transactions.userId, uid)))
    .limit(1)
  if (!current) throw new HttpError(404, 'not_found', 'Lançamento não encontrado.')
  const effectiveType = input.type ?? current.type
  if (input.categoryId !== undefined) {
    await categoryBelongsTo(db, uid, input.categoryId, effectiveType)
  } else if (input.type && current.categoryId) {
    await categoryBelongsTo(db, uid, current.categoryId, effectiveType)
  }
  await db
    .update(schema.transactions)
    .set({
      ...input,
      categoryId: input.categoryId === undefined ? current.categoryId : input.categoryId,
      date: input.date ?? current.date,
      month: input.date ? monthOf(input.date) : current.month,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.transactions.id, current.id), eq(schema.transactions.userId, uid)))
  const [row] = await transactionSelect(db, uid)
    .where(and(eq(schema.transactions.id, current.id), eq(schema.transactions.userId, uid)))
    .limit(1)
  return c.json(mapTransaction(row))
})

apiRoutes.delete('/transactions/:id', async (c) => {
  const db = createDb(c.env)
  const result = await db
    .delete(schema.transactions)
    .where(and(eq(schema.transactions.id, c.req.param('id')), eq(schema.transactions.userId, c.get('uid'))))
    .returning({ id: schema.transactions.id })
  if (!result.length) throw new HttpError(404, 'not_found', 'Lançamento não encontrado.')
  return c.body(null, 204)
})

apiRoutes.get('/budgets', async (c) => {
  const db = createDb(c.env)
  const month = requireMonth(c)
  return c.json({ month, rows: await listBudgets(db, c.get('uid'), month) })
})

apiRoutes.put('/budgets/:categoryId', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const month = requireMonth(c)
  const input = parseBody(budgetInput, await c.req.json())
  const categoryId = c.req.param('categoryId')
  const [cat] = await db
    .select()
    .from(schema.categories)
    .where(and(eq(schema.categories.id, categoryId), eq(schema.categories.userId, uid), eq(schema.categories.kind, 'expense')))
    .limit(1)
  if (!cat) throw new HttpError(404, 'not_found', 'Categoria não encontrada.')
  if (input.limitCents === 0) {
    await db
      .delete(schema.budgets)
      .where(and(eq(schema.budgets.userId, uid), eq(schema.budgets.categoryId, categoryId), eq(schema.budgets.month, month)))
  } else {
    await db
      .insert(schema.budgets)
      .values({ id: uuid(), userId: uid, categoryId, month, limitCents: input.limitCents })
      .onConflictDoUpdate({
        target: [schema.budgets.userId, schema.budgets.categoryId, schema.budgets.month],
        set: { limitCents: input.limitCents, updatedAt: new Date() },
      })
  }
  return c.json({ ok: true })
})

apiRoutes.get('/dashboard', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const month = requireMonth(c)
  const first = addMonths(month, -5)
  const rows = await transactionSelect(db, uid)
    .where(
      and(
        eq(schema.transactions.userId, uid),
        gte(schema.transactions.date, startOfMonth(first)),
        lt(schema.transactions.date, startOfMonth(nextMonth(month))),
      ),
    )
    .orderBy(desc(schema.transactions.date))
  const transactions = rows.map(mapTransaction)
  const current = transactions.filter((row) => row.month === month)
  const summary = summarize(current)
  const series = Array.from({ length: 6 }, (_, index) => {
    const key = addMonths(month, index - 5)
    const monthRows = transactions.filter((row) => row.month === key)
    return {
      month: key,
      incomeCents: monthRows.filter((row) => row.type === 'income').reduce((sum, row) => sum + row.amountCents, 0),
      expenseCents: monthRows.filter((row) => row.type === 'expense').reduce((sum, row) => sum + row.amountCents, 0),
    }
  })
  const categoryMap = new Map<string, { name: string; color: string; amountCents: number }>()
  for (const row of current) {
    if (row.type !== 'expense') continue
    const key = row.categoryId ?? 'none'
    const value = categoryMap.get(key) ?? { name: row.categoryName ?? 'Sem categoria', color: row.categoryColor ?? '#7B7D76', amountCents: 0 }
    value.amountCents += row.amountCents
    categoryMap.set(key, value)
  }
  const categorySpends = [...categoryMap.entries()]
    .map(([categoryId, row]) => ({
      categoryId,
      ...row,
      share: summary.expenseCents ? row.amountCents / summary.expenseCents : 0,
    }))
    .sort((a, b) => b.amountCents - a.amountCents)
  const budgets = await listBudgets(db, uid, month)
  const goals = await listGoals(db, uid)
  const activeGoals = goals.filter((goal) => goal.status === 'active')
  const investmentRows = await db.select().from(schema.investments).where(eq(schema.investments.userId, uid))
  const payload: DashboardData = {
    month,
    summary,
    series,
    categories: categorySpends,
    pending: current.filter((row) => row.type === 'expense' && row.status === 'pending').sort((a, b) => a.date.localeCompare(b.date)),
    budget: {
      budgetedCents: budgets.reduce((sum, row) => sum + row.limitCents, 0),
      spentCents: budgets.reduce((sum, row) => sum + row.spentCents, 0),
    },
    goals: {
      totalTargetCents: activeGoals.reduce((sum, goal) => sum + goal.targetCents, 0),
      totalSavedCents: activeGoals.reduce((sum, goal) => sum + goal.savedCents, 0),
      activeCount: activeGoals.length,
      top: activeGoals.slice(0, 3),
    },
    investments: {
      investedCents: investmentRows.reduce((sum, row) => sum + row.investedCents, 0),
      currentCents: investmentRows.reduce((sum, row) => sum + row.currentValueCents, 0),
      resultCents: investmentRows.reduce((sum, row) => sum + row.currentValueCents - row.investedCents, 0),
    },
  }
  return c.json(payload)
})

apiRoutes.get('/overview', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const yearParam = c.req.query('ano') ?? String(new Date().getUTCFullYear())
  const selectedYear = yearParam === 'all' ? null : Number(yearParam)
  if (selectedYear !== null && (!Number.isInteger(selectedYear) || selectedYear < 1900 || selectedYear > 2200)) {
    throw new HttpError(400, 'invalid_year', 'Informe um ano válido.')
  }
  const rows = (await transactionSelect(db, uid)
    .where(eq(schema.transactions.userId, uid))
    .orderBy(desc(schema.transactions.date))).map(mapTransaction)
  const availableYears = [...new Set(rows.map((row) => Number(row.month.slice(0, 4))))].sort((a, b) => b - a)
  const currentYear = new Date().getUTCFullYear()
  if (!availableYears.includes(currentYear)) availableYears.unshift(currentYear)
  const scoped = selectedYear === null ? rows : rows.filter((row) => row.month.startsWith(`${selectedYear}-`))
  const summary = summarize(scoped)
  const categoryMap = new Map<string, { name: string; color: string; amountCents: number }>()
  for (const row of scoped) {
    if (row.type !== 'expense') continue
    const key = row.categoryId ?? 'none'
    const value = categoryMap.get(key) ?? { name: row.categoryName ?? 'Sem categoria', color: row.categoryColor ?? '#7B7D76', amountCents: 0 }
    value.amountCents += row.amountCents
    categoryMap.set(key, value)
  }
  const categories = [...categoryMap.entries()]
    .map(([categoryId, row]) => ({ categoryId, ...row, share: summary.expenseCents ? row.amountCents / summary.expenseCents : 0 }))
    .sort((a, b) => b.amountCents - a.amountCents)

  let series: OverviewPoint[] = []
  let months: OverviewMonth[] = []
  if (selectedYear !== null) {
    series = Array.from({ length: 12 }, (_, index) => {
      const key = `${selectedYear}-${String(index + 1).padStart(2, '0')}`
      const monthRows = scoped.filter((row) => row.month === key)
      const monthSummary = summarize(monthRows)
      return {
        key,
        label: new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })
          .format(new Date(Date.UTC(selectedYear, index, 1)))
          .replace('.', ''),
        incomeCents: monthSummary.incomeCents,
        expenseCents: monthSummary.expenseCents,
      }
    })
    months = series.map((point) => {
      const monthSummary = summarize(scoped.filter((row) => row.month === point.key))
      return {
        ...point,
        month: point.key,
        balanceCents: monthSummary.balanceCents,
        savingsRate: monthSummary.savingsRate,
        hasData: scoped.some((row) => row.month === point.key),
      }
    })
  } else {
    const years = [...new Set(scoped.map((row) => Number(row.month.slice(0, 4))))].sort((a, b) => a - b)
    series = years.map((itemYear) => {
      const yearRows = scoped.filter((row) => row.month.startsWith(`${itemYear}-`))
      return {
        key: String(itemYear),
        label: String(itemYear),
        incomeCents: yearRows.filter((row) => row.type === 'income').reduce((sum, row) => sum + row.amountCents, 0),
        expenseCents: yearRows.filter((row) => row.type === 'expense').reduce((sum, row) => sum + row.amountCents, 0),
      }
    })
  }

  let previousYear: OverviewData['previousYear'] = null
  if (selectedYear !== null) {
    const previousRows = rows.filter((row) => row.month.startsWith(`${selectedYear - 1}-`))
    const previousSummary = summarize(previousRows)
    previousYear = {
      year: selectedYear - 1,
      incomeCents: previousSummary.incomeCents,
      expenseCents: previousSummary.expenseCents,
      balanceCents: previousSummary.balanceCents,
      savingsRate: previousSummary.savingsRate,
      hasData: previousRows.length > 0,
    }
  }

  const payload: OverviewData = {
    scope: selectedYear === null ? 'all' : 'year',
    year: selectedYear,
    availableYears,
    summary,
    series,
    categories,
    months,
    previousYear,
  }
  return c.json(payload)
})

apiRoutes.get('/goals', async (c) => {
  const db = createDb(c.env)
  return c.json(await listGoals(db, c.get('uid')))
})

apiRoutes.post('/goals', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const input = parseBody(goalInput, await c.req.json())
  const id = uuid()
  await db.insert(schema.goals).values({
    id,
    userId: uid,
    name: input.name,
    targetCents: input.targetCents,
    targetDate: input.targetDate ?? null,
    color: input.color ?? '#1F5138',
  })
  if (input.initialCents && input.initialCents > 0) {
    await db.insert(schema.goalContributions).values({
      id: uuid(),
      goalId: id,
      userId: uid,
      amountCents: input.initialCents,
      date: new Date().toISOString().slice(0, 10),
      note: 'Valor inicial',
    })
    if (input.initialCents >= input.targetCents) {
      await db.update(schema.goals).set({ status: 'completed', updatedAt: new Date() }).where(eq(schema.goals.id, id))
    }
  }
  const goals = await listGoals(db, uid)
  return c.json(goals.find((goal) => goal.id === id), 201)
})

apiRoutes.patch('/goals/:id', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const id = c.req.param('id')
  const schemaPatch = goalInput.partial().extend({ status: z.enum(['active', 'completed', 'archived']).optional() })
  const input = parseBody(schemaPatch, await c.req.json())
  const [current] = await db.select().from(schema.goals).where(and(eq(schema.goals.id, id), eq(schema.goals.userId, uid))).limit(1)
  if (!current) throw new HttpError(404, 'not_found', 'Meta não encontrada.')
  const { initialCents: _initial, ...updates } = input
  void _initial
  await db.update(schema.goals).set({ ...updates, updatedAt: new Date() }).where(eq(schema.goals.id, id))
  const goals = await listGoals(db, uid)
  return c.json(goals.find((goal) => goal.id === id))
})

apiRoutes.post('/goals/:id/contributions', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const id = c.req.param('id')
  const input = parseBody(
    z.object({ amountCents: z.number().int().positive(), date: dateSchema, note: z.string().max(200).nullable().optional() }),
    await c.req.json(),
  )
  const [goal] = await db.select().from(schema.goals).where(and(eq(schema.goals.id, id), eq(schema.goals.userId, uid))).limit(1)
  if (!goal) throw new HttpError(404, 'not_found', 'Meta não encontrada.')
  await db.insert(schema.goalContributions).values({
    id: uuid(),
    goalId: id,
    userId: uid,
    amountCents: input.amountCents,
    date: input.date,
    note: input.note ?? null,
  })
  const total = await db
    .select({ total: sql<number>`sum(${schema.goalContributions.amountCents})` })
    .from(schema.goalContributions)
    .where(eq(schema.goalContributions.goalId, id))
  if (Number(total[0]?.total ?? 0) >= goal.targetCents) {
    await db.update(schema.goals).set({ status: 'completed', updatedAt: new Date() }).where(eq(schema.goals.id, id))
  }
  const goals = await listGoals(db, uid)
  return c.json(goals.find((item) => item.id === id), 201)
})

apiRoutes.delete('/goals/:id', async (c) => {
  const db = createDb(c.env)
  const result = await db
    .delete(schema.goals)
    .where(and(eq(schema.goals.id, c.req.param('id')), eq(schema.goals.userId, c.get('uid'))))
    .returning({ id: schema.goals.id })
  if (!result.length) throw new HttpError(404, 'not_found', 'Meta não encontrada.')
  return c.body(null, 204)
})

apiRoutes.get('/investments', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const rows = await db.select().from(schema.investments).where(eq(schema.investments.userId, uid)).orderBy(asc(schema.investments.name))
  const payload: Investment[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    assetClass: row.assetClass,
    institution: row.institution,
    investedCents: row.investedCents,
    currentValueCents: row.currentValueCents,
    updatedAt: row.updatedAt,
  }))
  return c.json(payload)
})

apiRoutes.post('/investments', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const input = parseBody(investmentInput, await c.req.json())
  const id = uuid()
  const today = new Date().toISOString().slice(0, 10)
  await db.insert(schema.investments).values({
    id,
    userId: uid,
    name: input.name,
    assetClass: input.assetClass,
    institution: input.institution ?? null,
    investedCents: input.investedCents,
    currentValueCents: input.currentValueCents,
    updatedAt: today,
  })
  const [row] = await db.select().from(schema.investments).where(eq(schema.investments.id, id)).limit(1)
  return c.json(row, 201)
})

apiRoutes.patch('/investments/:id', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const input = parseBody(investmentInput.partial(), await c.req.json())
  const [row] = await db
    .update(schema.investments)
    .set({ ...input, updatedAt: new Date().toISOString().slice(0, 10) })
    .where(and(eq(schema.investments.id, c.req.param('id')), eq(schema.investments.userId, uid)))
    .returning()
  if (!row) throw new HttpError(404, 'not_found', 'Investimento não encontrado.')
  return c.json(row)
})

apiRoutes.delete('/investments/:id', async (c) => {
  const db = createDb(c.env)
  const result = await db
    .delete(schema.investments)
    .where(and(eq(schema.investments.id, c.req.param('id')), eq(schema.investments.userId, c.get('uid'))))
    .returning({ id: schema.investments.id })
  if (!result.length) throw new HttpError(404, 'not_found', 'Investimento não encontrado.')
  return c.body(null, 204)
})

apiRoutes.get('/recurring-rules', async (c) => {
  const db = createDb(c.env)
  return c.json(await listRules(db, c.get('uid')))
})

apiRoutes.post('/recurring-rules', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const input = parseBody(recurringInput, await c.req.json())
  await categoryBelongsTo(db, uid, input.categoryId, input.type)
  const id = uuid()
  await db.insert(schema.recurringRules).values({
    id,
    userId: uid,
    type: input.type,
    description: input.description,
    amountCents: input.amountCents,
    categoryId: input.categoryId ?? null,
    dayOfMonth: input.dayOfMonth,
    startMonth: input.startMonth,
    endMonth: input.endMonth ?? null,
    active: input.active ?? true,
    account: input.account ?? null,
  })
  const rules = await listRules(db, uid)
  return c.json(rules.find((rule) => rule.id === id), 201)
})

apiRoutes.patch('/recurring-rules/:id', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const input = parseBody(recurringInput.partial(), await c.req.json())
  const [current] = await db
    .select()
    .from(schema.recurringRules)
    .where(and(eq(schema.recurringRules.id, c.req.param('id')), eq(schema.recurringRules.userId, uid)))
    .limit(1)
  if (!current) throw new HttpError(404, 'not_found', 'Conta fixa não encontrada.')
  const effectiveType = input.type ?? current.type
  if (input.categoryId !== undefined) await categoryBelongsTo(db, uid, input.categoryId, effectiveType)
  else if (input.type && current.categoryId) await categoryBelongsTo(db, uid, current.categoryId, effectiveType)
  const [row] = await db
    .update(schema.recurringRules)
    .set(input)
    .where(and(eq(schema.recurringRules.id, c.req.param('id')), eq(schema.recurringRules.userId, uid)))
    .returning()
  if (!row) throw new HttpError(404, 'not_found', 'Conta fixa não encontrada.')
  const rules = await listRules(db, uid)
  return c.json(rules.find((rule) => rule.id === row.id))
})

apiRoutes.delete('/recurring-rules/:id', async (c) => {
  const db = createDb(c.env)
  const result = await db
    .delete(schema.recurringRules)
    .where(and(eq(schema.recurringRules.id, c.req.param('id')), eq(schema.recurringRules.userId, c.get('uid'))))
    .returning({ id: schema.recurringRules.id })
  if (!result.length) throw new HttpError(404, 'not_found', 'Conta fixa não encontrada.')
  return c.body(null, 204)
})

apiRoutes.post('/months/ensure', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const input = parseBody(z.object({ month: monthSchema }), await c.req.json())
  const month = input.month
  const rules = await db
    .select()
    .from(schema.recurringRules)
    .where(
      and(
        eq(schema.recurringRules.userId, uid),
        eq(schema.recurringRules.active, true),
        sql`${schema.recurringRules.startMonth} <= ${month}`,
        or(isNull(schema.recurringRules.endMonth), sql`${schema.recurringRules.endMonth} >= ${month}`),
      ),
    )
  if (!rules.length) return c.json({ created: 0 })
  const existing = await db
    .select({ recurringRuleId: schema.transactions.recurringRuleId })
    .from(schema.transactions)
    .where(and(eq(schema.transactions.userId, uid), eq(schema.transactions.month, month), sql`${schema.transactions.recurringRuleId} is not null`))
  const existingIds = new Set(existing.map((row) => row.recurringRuleId))
  const missing = rules.filter((rule) => !existingIds.has(rule.id))
  if (!missing.length) return c.json({ created: 0 })
  const created = await db.insert(schema.transactions).values(
    missing.map((rule) => ({
      id: uuid(),
      userId: uid,
      type: rule.type,
      description: rule.description,
      amountCents: rule.amountCents,
      date: dateForMonthDay(month, rule.dayOfMonth),
      month,
      categoryId: rule.categoryId,
      status: 'pending' as const,
      account: rule.account,
      recurringRuleId: rule.id,
    })),
  ).onConflictDoNothing().returning({ id: schema.transactions.id })
  return c.json({ created: created.length })
})

apiRoutes.get('/installments', async (c) => {
  const db = createDb(c.env)
  return c.json(await listInstallments(db, c.get('uid')))
})

apiRoutes.post('/installments', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const input = parseBody(installmentInput, await c.req.json())
  await categoryBelongsTo(db, uid, input.categoryId, 'expense')
  const planId = uuid()
  await db.insert(schema.installmentPlans).values({
    id: planId,
    userId: uid,
    description: input.description,
    totalAmountCents: input.totalAmountCents,
    installments: input.installments,
    firstDate: input.firstDate,
    categoryId: input.categoryId ?? null,
    account: input.account ?? null,
  })
  const amounts = splitInstallments(input.totalAmountCents, input.installments)
  const today = new Date().toISOString().slice(0, 10)
  await db.insert(schema.transactions).values(
    amounts.map((amountCents, index) => {
      const date = addMonthsToDate(input.firstDate, index)
      return {
        id: uuid(),
        userId: uid,
        type: 'expense' as const,
        description: `${input.description} ${index + 1}/${input.installments}`,
        amountCents,
        date,
        month: monthOf(date),
        categoryId: input.categoryId ?? null,
        status: date < today ? ('paid' as const) : ('pending' as const),
        account: input.account ?? null,
        installmentPlanId: planId,
        installmentNumber: index + 1,
        installmentCount: input.installments,
      }
    }),
  )
  const plans = await listInstallments(db, uid)
  return c.json(plans.find((plan) => plan.id === planId), 201)
})

apiRoutes.delete('/installments/:id', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const id = c.req.param('id')
  const [plan] = await db
    .select()
    .from(schema.installmentPlans)
    .where(and(eq(schema.installmentPlans.id, id), eq(schema.installmentPlans.userId, uid)))
    .limit(1)
  if (!plan) throw new HttpError(404, 'not_found', 'Parcelamento não encontrado.')
  await db
    .delete(schema.transactions)
    .where(
      and(
        eq(schema.transactions.userId, uid),
        eq(schema.transactions.installmentPlanId, id),
        eq(schema.transactions.status, 'pending'),
      ),
    )
  await db.delete(schema.installmentPlans).where(eq(schema.installmentPlans.id, id))
  return c.body(null, 204)
})

apiRoutes.post('/categories', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const input = parseBody(
    z.object({
      name: z.string().trim().min(1).max(40),
      kind: z.enum(['income', 'expense']),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      icon: z.string().trim().max(30).default('Ellipsis'),
    }),
    await c.req.json(),
  )
  const id = uuid()
  try {
    await db.insert(schema.categories).values({ id, userId: uid, ...input, isDefault: false })
  } catch {
    throw new HttpError(409, 'category_exists', 'Já existe uma categoria com esse nome.')
  }
  return c.json({ id, ...input, isDefault: false }, 201)
})

apiRoutes.patch('/categories/:id', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const input = parseBody(
    z.object({
      name: z.string().trim().min(1).max(40).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      icon: z.string().trim().max(30).optional(),
    }),
    await c.req.json(),
  )
  const [row] = await db
    .update(schema.categories)
    .set(input)
    .where(and(eq(schema.categories.id, c.req.param('id')), eq(schema.categories.userId, uid)))
    .returning()
  if (!row) throw new HttpError(404, 'not_found', 'Categoria não encontrada.')
  return c.json(row)
})

apiRoutes.delete('/categories/:id', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const id = c.req.param('id')
  const used = await db
    .select({ id: schema.transactions.id })
    .from(schema.transactions)
    .where(and(eq(schema.transactions.userId, uid), eq(schema.transactions.categoryId, id)))
    .limit(1)
  if (used.length) throw new HttpError(409, 'category_in_use', 'Essa categoria já tem lançamentos. Renomeie-a ou mantenha-a.')
  const result = await db
    .delete(schema.categories)
    .where(and(eq(schema.categories.id, id), eq(schema.categories.userId, uid)))
    .returning({ id: schema.categories.id })
  if (!result.length) throw new HttpError(404, 'not_found', 'Categoria não encontrada.')
  return c.body(null, 204)
})

apiRoutes.get('/export', async (c) => {
  const db = createDb(c.env)
  const uid = c.get('uid')
  const format = c.req.query('format') === 'csv' ? 'csv' : 'json'
  const month = c.req.query('mes') ?? ''
  if (format === 'csv') {
    if (!isMonth(month)) throw new HttpError(400, 'invalid_month', 'Informe um mês válido.')
    const rows = await transactionSelect(db, uid)
      .where(and(eq(schema.transactions.userId, uid), eq(schema.transactions.month, month)))
      .orderBy(asc(schema.transactions.date))
    const header = 'Data;Descrição;Categoria;Tipo;Status;Valor\n'
    const body = rows.map((row) => [
      row.date.split('-').reverse().join('/'),
      row.description.replaceAll(';', ','),
      row.categoryName ?? '',
      row.type === 'income' ? 'Receita' : 'Despesa',
      row.status === 'paid' ? 'Pago' : 'Em aberto',
      (row.amountCents / 100).toFixed(2).replace('.', ','),
    ].join(';')).join('\n')
    return new Response(`\uFEFF${header}${body}`, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="controle-total-${month}.csv"`,
      },
    })
  }
  const [categories, transactions, budgets, goals, contributions, investments, rules, plans, user] = await Promise.all([
    db.select().from(schema.categories).where(eq(schema.categories.userId, uid)),
    db.select().from(schema.transactions).where(eq(schema.transactions.userId, uid)),
    db.select().from(schema.budgets).where(eq(schema.budgets.userId, uid)),
    db.select().from(schema.goals).where(eq(schema.goals.userId, uid)),
    db.select().from(schema.goalContributions).where(eq(schema.goalContributions.userId, uid)),
    db.select().from(schema.investments).where(eq(schema.investments.userId, uid)),
    db.select().from(schema.recurringRules).where(eq(schema.recurringRules.userId, uid)),
    db.select().from(schema.installmentPlans).where(eq(schema.installmentPlans.userId, uid)),
    db.select().from(schema.users).where(eq(schema.users.id, uid)),
  ])
  return new Response(
    JSON.stringify({ exportedAt: new Date().toISOString(), user, categories, transactions, budgets, goals, contributions, investments, rules, plans }, null, 2),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="controle-total-backup.json"`,
      },
    },
  )
})

apiRoutes.delete('/account', async (c) => {
  const db = createDb(c.env)
  await db.delete(schema.users).where(eq(schema.users.id, c.get('uid')))
  return c.body(null, 204)
})

apiRoutes.onError((error, c) => {
  if (error instanceof HttpError) {
    return c.json({ error: { code: error.code, message: error.message } }, error.status as 400)
  }
  if (error instanceof z.ZodError) {
    return c.json({ error: { code: 'validation_error', message: error.issues[0]?.message ?? 'Dados inválidos.' } }, 400)
  }
  console.error('API error', error)
  return c.json({ error: { code: 'internal_error', message: 'Não foi possível concluir a operação.' } }, 500)
})
