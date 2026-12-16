import { addMonths, addMonthsToDate, currentMonth, dateForMonthDay, monthLabel, monthOf, todayIso } from './dates'
import { isLocalMode } from './env'
import { kvGet, kvRemove, kvSet, scopedKey } from './localDb'
import { getActiveLocalProfile } from './localAuth'
import type {
  BootstrapData,
  BudgetRow,
  Category,
  CategoryInput,
  DashboardData,
  Goal,
  GoalInput,
  InstallmentInput,
  InstallmentPlan,
  Investment,
  InvestmentInput,
  OverviewData,
  OverviewMonth,
  OverviewPoint,
  RecurringInput,
  RecurringRule,
  Transaction,
  TransactionFilters,
  TransactionInput,
  TransactionStatus,
  UserProfile,
} from './types'

const STORAGE_KEY = 'controle-total-demo-v3'
const CATEGORY_KEY = 'controle-total-demo-categories-v3'
let loadedCategoryScope: string | null = null

interface DemoStore {
  transactions: Transaction[]
  rules: RecurringRule[]
  plans: InstallmentPlan[]
  budgets: Record<string, number>
  goals: Goal[]
  investments: Investment[]
}

const user: UserProfile = {
  id: 'demo-user',
  name: 'Fernando',
  email: 'demo@controletotal.app',
  photoUrl: null,
}

const defaultCategories: Category[] = [
  { id: 'cat-home', name: 'Moradia', kind: 'expense', color: '#42695A', icon: 'House', isDefault: true },
  { id: 'cat-food', name: 'Alimentação', kind: 'expense', color: '#9A6A47', icon: 'Utensils', isDefault: true },
  { id: 'cat-transport', name: 'Transporte', kind: 'expense', color: '#607B91', icon: 'Car', isDefault: true },
  { id: 'cat-health', name: 'Saúde', kind: 'expense', color: '#8D5F71', icon: 'HeartPulse', isDefault: true },
  { id: 'cat-education', name: 'Educação', kind: 'expense', color: '#716A9B', icon: 'BookOpen', isDefault: true },
  { id: 'cat-leisure', name: 'Lazer', kind: 'expense', color: '#A47A3E', icon: 'Coffee', isDefault: true },
  { id: 'cat-subscriptions', name: 'Assinaturas', kind: 'expense', color: '#5F7D73', icon: 'Repeat', isDefault: true },
  { id: 'cat-card', name: 'Cartão', kind: 'expense', color: '#8E584F', icon: 'CreditCard', isDefault: true },
  { id: 'cat-other', name: 'Outros', kind: 'expense', color: '#7B7D76', icon: 'Ellipsis', isDefault: true },
  { id: 'cat-salary', name: 'Salário', kind: 'income', color: '#2F6A47', icon: 'Briefcase', isDefault: true },
  { id: 'cat-freelance', name: 'Freelance', kind: 'income', color: '#507B5D', icon: 'Laptop', isDefault: true },
  { id: 'cat-yield', name: 'Rendimentos', kind: 'income', color: '#6A7E48', icon: 'Sprout', isDefault: true },
  { id: 'cat-income-other', name: 'Outros', kind: 'income', color: '#708272', icon: 'Ellipsis', isDefault: true },
]

const categories: Category[] = defaultCategories.map((item) => ({ ...item }))

function category(id: string | null) {
  return categories.find((item) => item.id === id) ?? null
}

function storageGet(key: string): string | null {
  if (isLocalMode) return kvGet(scopedKey(key))
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function storageSet(key: string, value: string): void {
  if (isLocalMode) {
    kvSet(scopedKey(key), value)
    return
  }
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage unavailable: demo keeps working in memory.
  }
}

function storageRemove(key: string): void {
  if (isLocalMode) {
    kvRemove(scopedKey(key))
    return
  }
  try {
    localStorage.removeItem(key)
  } catch {
    // ignore
  }
}

function restoreCustomCategories() {
  const scope = isLocalMode ? (getActiveLocalProfile()?.id ?? 'anon') : 'demo'
  if (loadedCategoryScope === scope) return
  loadedCategoryScope = scope
  categories.length = 0
  categories.push(...defaultCategories.map((item) => ({ ...item })))
  try {
    const raw = storageGet(CATEGORY_KEY)
    if (!raw) return
    const custom = JSON.parse(raw) as Category[]
    for (const item of custom) {
      if (!categories.some((existing) => existing.id === item.id || (existing.name === item.name && existing.kind === item.kind))) {
        categories.push(item)
      }
    }
  } catch {
    // A malformed demo category list should fall back to the defaults.
  }
}

function persistCustomCategories() {
  storageSet(CATEGORY_KEY, JSON.stringify(categories.filter((item) => !item.isDefault)))
}

function makeTransaction(
  input: TransactionInput & { id?: string; recurringRuleId?: string | null; installmentPlanId?: string | null; installmentNumber?: number | null; installmentCount?: number | null },
): Transaction {
  const cat = category(input.categoryId)
  return {
    id: input.id ?? crypto.randomUUID(),
    type: input.type,
    description: input.description,
    amountCents: input.amountCents,
    date: input.date,
    month: monthOf(input.date),
    categoryId: cat?.id ?? null,
    categoryName: cat?.name ?? null,
    categoryColor: cat?.color ?? null,
    status: input.status,
    account: input.account ?? null,
    notes: input.notes ?? null,
    recurringRuleId: input.recurringRuleId ?? null,
    installmentPlanId: input.installmentPlanId ?? null,
    installmentNumber: input.installmentNumber ?? null,
    installmentCount: input.installmentCount ?? null,
    createdAt: new Date().toISOString(),
  }
}

function monthDate(month: string, day: number): string {
  return dateForMonthDay(month, day)
}

function createSeed(): DemoStore {
  const thisMonth = currentMonth()
  const transactions: Transaction[] = []
  const monthly = [
    { day: 5, description: 'Salário', amountCents: 620000, categoryId: 'cat-salary', type: 'income' as const, status: 'paid' as const },
    { day: 6, description: 'Aluguel', amountCents: 185000, categoryId: 'cat-home', type: 'expense' as const, status: 'paid' as const, account: 'Nubank' },
    { day: 8, description: 'Mercado do mês', amountCents: 72430, categoryId: 'cat-food', type: 'expense' as const, status: 'paid' as const, account: 'Inter' },
    { day: 10, description: 'Energia elétrica', amountCents: 18470, categoryId: 'cat-home', type: 'expense' as const, status: 'paid' as const },
    { day: 11, description: 'Internet fibra', amountCents: 11990, categoryId: 'cat-subscriptions', type: 'expense' as const, status: 'paid' as const },
    { day: 12, description: 'Celular', amountCents: 5990, categoryId: 'cat-subscriptions', type: 'expense' as const, status: 'paid' as const },
    { day: 14, description: 'Academia', amountCents: 12900, categoryId: 'cat-health', type: 'expense' as const, status: 'pending' as const },
    { day: 15, description: 'Combustível', amountCents: 21000, categoryId: 'cat-transport', type: 'expense' as const, status: 'paid' as const, account: 'Next' },
    { day: 17, description: 'Curso de inglês', amountCents: 38000, categoryId: 'cat-education', type: 'expense' as const, status: 'paid' as const },
    { day: 19, description: 'Jantar com amigos', amountCents: 18640, categoryId: 'cat-food', type: 'expense' as const, status: 'paid' as const },
    { day: 20, description: 'Farmácia', amountCents: 8930, categoryId: 'cat-health', type: 'expense' as const, status: 'pending' as const },
    { day: 22, description: 'Cinema e café', amountCents: 9600, categoryId: 'cat-leisure', type: 'expense' as const, status: 'paid' as const },
    { day: 23, description: 'Streaming', amountCents: 3990, categoryId: 'cat-subscriptions', type: 'expense' as const, status: 'paid' as const },
    { day: 25, description: 'Fatura Nubank', amountCents: 94000, categoryId: 'cat-card', type: 'expense' as const, status: 'pending' as const, account: 'Nubank' },
  ]

  for (let offset = -6; offset <= 0; offset += 1) {
    const month = addMonths(thisMonth, offset)
    for (const item of monthly) {
      const status: TransactionStatus = month === thisMonth ? item.status : 'paid'
      const day = item.description === 'Fatura Nubank' && month === thisMonth ? 27 : item.day
      transactions.push(
        makeTransaction({
          type: item.type,
          description: item.description,
          amountCents: Math.round(item.amountCents * (1 + (offset % 3) * 0.012)),
          date: monthDate(month, day),
          categoryId: item.categoryId,
          status,
          account: item.account ?? 'Carteira',
          recurringRuleId:
            item.description === 'Aluguel'
              ? 'rule-rent'
              : item.description === 'Internet fibra'
                ? 'rule-internet'
                : item.description === 'Academia'
                  ? 'rule-gym'
                  : null,
        }),
      )
    }
    if (offset === 0 || offset === -2 || offset === -5) {
      transactions.push(
        makeTransaction({
          type: 'income',
          description: 'Projeto freelance',
          amountCents: offset === 0 ? 140000 : 90000,
          date: monthDate(month, 18),
          categoryId: 'cat-freelance',
          status: 'paid',
          account: 'Inter',
        }),
      )
    }
    if (offset === 0) {
      transactions.push(
        makeTransaction({
          type: 'income',
          description: 'Rendimento do Tesouro Selic',
          amountCents: 1840,
          date: monthDate(month, 21),
          categoryId: 'cat-yield',
          status: 'paid',
        }),
        makeTransaction({
          type: 'expense',
          description: 'Presente de aniversário',
          amountCents: 16000,
          date: monthDate(month, 28),
          categoryId: 'cat-leisure',
          status: 'pending',
        }),
      )
    }
  }

  const planId = 'demo-plan-notebook'
  const planTotal = 720000
  const installment = Math.round(planTotal / 6)
  for (let index = 0; index < 6; index += 1) {
    const date = addMonthsToDate(`${addMonths(thisMonth, -3)}-12`, index)
    transactions.push(
      makeTransaction({
        type: 'expense',
        description: `Notebook Dell ${index + 1}/6`,
        amountCents: installment,
        date,
        categoryId: 'cat-other',
        status: date < `${thisMonth}-01` ? 'paid' : 'pending',
        account: 'Nubank',
        installmentPlanId: planId,
        installmentNumber: index + 1,
        installmentCount: 6,
      }),
    )
  }

  const rules: RecurringRule[] = [
    {
      id: 'rule-rent',
      type: 'expense',
      description: 'Aluguel',
      amountCents: 185000,
      categoryId: 'cat-home',
      categoryName: 'Moradia',
      categoryColor: '#42695A',
      dayOfMonth: 6,
      startMonth: addMonths(thisMonth, -9),
      endMonth: null,
      active: true,
      account: 'Nubank',
    },
    {
      id: 'rule-internet',
      type: 'expense',
      description: 'Internet fibra',
      amountCents: 11990,
      categoryId: 'cat-subscriptions',
      categoryName: 'Assinaturas',
      categoryColor: '#5F7D73',
      dayOfMonth: 11,
      startMonth: addMonths(thisMonth, -9),
      endMonth: null,
      active: true,
      account: 'Inter',
    },
    {
      id: 'rule-gym',
      type: 'expense',
      description: 'Academia',
      amountCents: 12900,
      categoryId: 'cat-health',
      categoryName: 'Saúde',
      categoryColor: '#8D5F71',
      dayOfMonth: 14,
      startMonth: addMonths(thisMonth, -5),
      endMonth: null,
      active: true,
      account: 'Next',
    },
  ]

  const plans: InstallmentPlan[] = [
    {
      id: planId,
      description: 'Notebook Dell',
      totalAmountCents: planTotal,
      installments: 6,
      firstDate: `${addMonths(thisMonth, -3)}-12`,
      categoryId: 'cat-other',
      categoryName: 'Outros',
      categoryColor: '#7B7D76',
      account: 'Nubank',
      paidCount: 3,
      pendingCount: 3,
      pendingCents: installment * 3,
      createdAt: new Date().toISOString(),
    },
  ]

  const goals: Goal[] = [
    {
      id: 'goal-emergency',
      name: 'Reserva de emergência',
      targetCents: 1800000,
      targetDate: `${addMonths(thisMonth, 9)}-01`,
      color: '#1F5138',
      status: 'active',
      savedCents: 720000,
      contributions: [
        { id: 'gc-1', goalId: 'goal-emergency', amountCents: 420000, date: `${addMonths(thisMonth, -5)}-10`, note: 'Primeiro aporte' },
        { id: 'gc-2', goalId: 'goal-emergency', amountCents: 300000, date: `${addMonths(thisMonth, -2)}-10`, note: null },
      ],
      createdAt: new Date().toISOString(),
    },
    {
      id: 'goal-trip',
      name: 'Viagem para o Nordeste',
      targetCents: 800000,
      targetDate: `${addMonths(thisMonth, 7)}-15`,
      color: '#9A6A47',
      status: 'active',
      savedCents: 260000,
      contributions: [
        { id: 'gc-3', goalId: 'goal-trip', amountCents: 260000, date: `${addMonths(thisMonth, -1)}-05`, note: null },
      ],
      createdAt: new Date().toISOString(),
    },
    {
      id: 'goal-course',
      name: 'Certificação profissional',
      targetCents: 420000,
      targetDate: `${addMonths(thisMonth, 4)}-20`,
      color: '#607B91',
      status: 'active',
      savedCents: 95000,
      contributions: [
        { id: 'gc-4', goalId: 'goal-course', amountCents: 95000, date: `${addMonths(thisMonth, -3)}-20`, note: null },
      ],
      createdAt: new Date().toISOString(),
    },
  ]

  const investments: Investment[] = [
    { id: 'inv-tesouro', name: 'Tesouro Selic 2029', assetClass: 'Renda fixa', institution: 'Tesouro Direto', investedCents: 850000, currentValueCents: 912400, updatedAt: todayIso() },
    { id: 'inv-etf', name: 'IVVB11', assetClass: 'Ações', institution: 'Inter', investedCents: 500000, currentValueCents: 574200, updatedAt: todayIso() },
    { id: 'inv-cdb', name: 'CDB 112% CDI', assetClass: 'Renda fixa', institution: 'Nubank', investedCents: 1200000, currentValueCents: 1263900, updatedAt: todayIso() },
  ]

  return {
    transactions,
    rules,
    plans,
    budgets: {
      'cat-home': 230000,
      'cat-food': 90000,
      'cat-transport': 45000,
      'cat-health': 35000,
      'cat-education': 40000,
      'cat-leisure': 30000,
      'cat-subscriptions': 22000,
      'cat-card': 100000,
      'cat-other': 30000,
    },
    goals,
    investments,
  }
}

function createEmptyStore(): DemoStore {
  return { transactions: [], rules: [], plans: [], budgets: {}, goals: [], investments: [] }
}

function loadStore(): DemoStore {
  try {
    const raw = storageGet(STORAGE_KEY)
    if (raw) return JSON.parse(raw) as DemoStore
  } catch {
    // A corrupted store should recover to a clean state.
  }
  if (isLocalMode) return createEmptyStore()
  const seed = createSeed()
  storageSet(STORAGE_KEY, JSON.stringify(seed))
  return seed
}

function saveStore(store: DemoStore) {
  storageSet(STORAGE_KEY, JSON.stringify(store))
}

function summarize(transactions: Transaction[]) {
  let income = 0
  let expense = 0
  let paidIncome = 0
  let paidExpense = 0
  let pendingExpense = 0
  let pendingCount = 0
  for (const item of transactions) {
    if (item.type === 'income') {
      income += item.amountCents
      if (item.status === 'paid') paidIncome += item.amountCents
    } else {
      expense += item.amountCents
      if (item.status === 'paid') paidExpense += item.amountCents
      else {
        pendingExpense += item.amountCents
        pendingCount += 1
      }
    }
  }
  return {
    incomeCents: income,
    expenseCents: expense,
    paidIncomeCents: paidIncome,
    paidExpenseCents: paidExpense,
    pendingExpenseCents: pendingExpense,
    pendingCount,
    balanceCents: income - expense,
    realizedBalanceCents: paidIncome - paidExpense,
    savingsRate: income > 0 ? (income - expense) / income : 0,
  }
}

function buildDashboard(store: DemoStore, month: string): DashboardData {
  const monthTx = store.transactions.filter((item) => item.month === month)
  const summary = summarize(monthTx)
  const series = Array.from({ length: 6 }, (_, index) => {
    const key = addMonths(month, index - 5)
    const rows = store.transactions.filter((item) => item.month === key)
    return {
      month: key,
      incomeCents: rows.filter((item) => item.type === 'income').reduce((sum, item) => sum + item.amountCents, 0),
      expenseCents: rows.filter((item) => item.type === 'expense').reduce((sum, item) => sum + item.amountCents, 0),
    }
  })
  const totals = new Map<string, { name: string; color: string; amountCents: number }>()
  for (const item of monthTx) {
    if (item.type !== 'expense') continue
    const key = item.categoryId ?? 'none'
    const row = totals.get(key) ?? { name: item.categoryName ?? 'Sem categoria', color: item.categoryColor ?? '#7B7D76', amountCents: 0 }
    row.amountCents += item.amountCents
    totals.set(key, row)
  }
  const categorySpend = [...totals.entries()]
    .map(([categoryId, row]) => ({ categoryId, ...row, share: summary.expenseCents ? row.amountCents / summary.expenseCents : 0 }))
    .sort((a, b) => b.amountCents - a.amountCents)
  const budgetRows = buildBudgets(store, month)
  const activeGoals = store.goals.filter((goal) => goal.status === 'active')
  return {
    month,
    summary,
    series,
    categories: categorySpend,
    pending: monthTx
      .filter((item) => item.type === 'expense' && item.status === 'pending')
      .sort((a, b) => a.date.localeCompare(b.date)),
    budget: {
      budgetedCents: budgetRows.reduce((sum, row) => sum + row.limitCents, 0),
      spentCents: budgetRows.reduce((sum, row) => sum + row.spentCents, 0),
    },
    goals: {
      totalTargetCents: activeGoals.reduce((sum, goal) => sum + goal.targetCents, 0),
      totalSavedCents: activeGoals.reduce((sum, goal) => sum + goal.savedCents, 0),
      activeCount: activeGoals.length,
      top: activeGoals.slice(0, 3),
    },
    investments: {
      investedCents: store.investments.reduce((sum, item) => sum + item.investedCents, 0),
      currentCents: store.investments.reduce((sum, item) => sum + item.currentValueCents, 0),
      resultCents: store.investments.reduce((sum, item) => sum + item.currentValueCents - item.investedCents, 0),
    },
  }
}

function buildOverview(store: DemoStore, year: number | 'all'): OverviewData {
  const availableYears = [...new Set(store.transactions.map((item) => Number(item.month.slice(0, 4))))].sort((a, b) => b - a)
  const currentYear = Number(currentMonth().slice(0, 4))
  if (!availableYears.includes(currentYear)) availableYears.unshift(currentYear)
  const selectedYear = year === 'all' ? null : year
  const rows = selectedYear
    ? store.transactions.filter((item) => item.month.startsWith(`${selectedYear}-`))
    : store.transactions
  const summary = summarize(rows)
  const categories = new Map<string, { name: string; color: string; amountCents: number }>()
  for (const item of rows) {
    if (item.type !== 'expense') continue
    const key = item.categoryId ?? 'none'
    const row = categories.get(key) ?? { name: item.categoryName ?? 'Sem categoria', color: item.categoryColor ?? '#7B7D76', amountCents: 0 }
    row.amountCents += item.amountCents
    categories.set(key, row)
  }
  const categorySpend = [...categories.entries()]
    .map(([categoryId, row]) => ({ categoryId, ...row, share: summary.expenseCents ? row.amountCents / summary.expenseCents : 0 }))
    .sort((a, b) => b.amountCents - a.amountCents)

  let series: OverviewPoint[] = []
  let months: OverviewMonth[] = []
  if (selectedYear) {
    series = Array.from({ length: 12 }, (_, index) => {
      const key = `${selectedYear}-${String(index + 1).padStart(2, '0')}`
      const monthRows = rows.filter((item) => item.month === key)
      const monthSummary = summarize(monthRows)
      return {
        key,
        label: monthLabel(key, 'short').replace(' de ', ' '),
        incomeCents: monthSummary.incomeCents,
        expenseCents: monthSummary.expenseCents,
      }
    })
    months = series.map((point) => {
      const monthSummary = summarize(rows.filter((item) => item.month === point.key))
      return {
        ...point,
        month: point.key,
        balanceCents: monthSummary.balanceCents,
        savingsRate: monthSummary.savingsRate,
        hasData: rows.some((item) => item.month === point.key),
      }
    })
  } else {
    const years = [...new Set(rows.map((item) => Number(item.month.slice(0, 4))))].sort((a, b) => a - b)
    series = years.map((itemYear) => {
      const yearRows = rows.filter((item) => item.month.startsWith(`${itemYear}-`))
      return {
        key: String(itemYear),
        label: String(itemYear),
        incomeCents: yearRows.filter((item) => item.type === 'income').reduce((sum, item) => sum + item.amountCents, 0),
        expenseCents: yearRows.filter((item) => item.type === 'expense').reduce((sum, item) => sum + item.amountCents, 0),
      }
    })
  }

  let previousYear: OverviewData['previousYear'] = null
  if (selectedYear) {
    const previousRows = store.transactions.filter((item) => item.month.startsWith(`${selectedYear - 1}-`))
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

  return {
    scope: selectedYear ? 'year' : 'all',
    year: selectedYear,
    availableYears,
    summary,
    series,
    categories: categorySpend,
    months,
    previousYear,
  }
}

function buildBudgets(store: DemoStore, month: string): BudgetRow[] {
  const spent = new Map<string, number>()
  for (const item of store.transactions) {
    if (item.month !== month || item.type !== 'expense' || !item.categoryId) continue
    spent.set(item.categoryId, (spent.get(item.categoryId) ?? 0) + item.amountCents)
  }
  return categories
    .filter((item) => item.kind === 'expense')
    .map((item) => ({
      categoryId: item.id,
      categoryName: item.name,
      categoryColor: item.color,
      categoryIcon: item.icon,
      limitCents: store.budgets[item.id] ?? 0,
      spentCents: spent.get(item.id) ?? 0,
    }))
}

function transactionWithPlan(item: Transaction, store: DemoStore): Transaction {
  if (!item.installmentPlanId) return item
  const plan = store.plans.find((row) => row.id === item.installmentPlanId)
  return { ...item, installmentCount: plan?.installments ?? item.installmentCount }
}

export const demoApi = {
  async getBootstrap(): Promise<BootstrapData> {
    restoreCustomCategories()
    const profile = isLocalMode ? (getActiveLocalProfile() ?? user) : user
    return { user: profile, categories }
  },

  async getDashboard(month: string): Promise<DashboardData> {
    return buildDashboard(loadStore(), month)
  },

  async getOverview(year: number | 'all'): Promise<OverviewData> {
    return buildOverview(loadStore(), year)
  },

  async getTransactions(month: string, filters: TransactionFilters = {}): Promise<Transaction[]> {
    const store = loadStore()
    const query = filters.query?.trim().toLocaleLowerCase('pt-BR') ?? ''
    return store.transactions
      .filter((item) => item.month === month)
      .filter((item) => !filters.type || filters.type === 'all' || item.type === filters.type)
      .filter((item) => !filters.status || filters.status === 'all' || item.status === filters.status)
      .filter((item) => !filters.categoryId || item.categoryId === filters.categoryId)
      .filter((item) => !query || `${item.description} ${item.categoryName ?? ''} ${item.account ?? ''}`.toLocaleLowerCase('pt-BR').includes(query))
      .map((item) => transactionWithPlan(item, store))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  },

  async createTransaction(input: TransactionInput): Promise<Transaction> {
    const store = loadStore()
    const transaction = makeTransaction(input)
    store.transactions.push(transaction)
    saveStore(store)
    return transaction
  },

  async updateTransaction(id: string, input: Partial<TransactionInput> & { status?: TransactionStatus }): Promise<Transaction> {
    const store = loadStore()
    const current = store.transactions.find((item) => item.id === id)
    if (!current) throw new Error('Lançamento não encontrado.')
    const categoryId = input.categoryId !== undefined ? input.categoryId : current.categoryId
    const cat = category(categoryId)
    Object.assign(current, input, {
      categoryId: cat?.id ?? null,
      categoryName: cat?.name ?? null,
      categoryColor: cat?.color ?? null,
      date: input.date ?? current.date,
    })
    current.month = monthOf(current.date)
    saveStore(store)
    return current
  },

  async findTransaction(id: string): Promise<Transaction | null> {
    return loadStore().transactions.find((item) => item.id === id) ?? null
  },

  async deleteTransaction(id: string): Promise<void> {
    const store = loadStore()
    store.transactions = store.transactions.filter((item) => item.id !== id)
    saveStore(store)
  },

  async getBudgets(month: string): Promise<{ rows: BudgetRow[]; month: string }> {
    return { rows: buildBudgets(loadStore(), month), month }
  },

  async setBudget(categoryId: string, month: string, limitCents: number): Promise<void> {
    void month
    const store = loadStore()
    if (limitCents > 0) store.budgets[categoryId] = limitCents
    else delete store.budgets[categoryId]
    saveStore(store)
  },

  async getGoals(): Promise<Goal[]> {
    return loadStore().goals
  },

  async createGoal(input: GoalInput): Promise<Goal> {
    const store = loadStore()
    const id = crypto.randomUUID()
    const contributions = input.initialCents
      ? [{ id: crypto.randomUUID(), goalId: id, amountCents: input.initialCents, date: todayIso(), note: 'Valor inicial' }]
      : []
    const goal: Goal = {
      id,
      name: input.name,
      targetCents: input.targetCents,
      targetDate: input.targetDate ?? null,
      color: input.color ?? '#1F5138',
      status: (input.initialCents ?? 0) >= input.targetCents ? 'completed' : 'active',
      savedCents: input.initialCents ?? 0,
      contributions,
      createdAt: new Date().toISOString(),
    }
    store.goals.push(goal)
    saveStore(store)
    return goal
  },

  async updateGoal(id: string, input: Partial<GoalInput> & { status?: 'active' | 'completed' | 'archived' }): Promise<Goal> {
    const store = loadStore()
    const goal = store.goals.find((item) => item.id === id)
    if (!goal) throw new Error('Meta não encontrada.')
    Object.assign(goal, input)
    saveStore(store)
    return goal
  },

  async addContribution(goalId: string, amountCents: number, date: string, note?: string | null): Promise<Goal> {
    const store = loadStore()
    const goal = store.goals.find((item) => item.id === goalId)
    if (!goal) throw new Error('Meta não encontrada.')
    goal.contributions.push({ id: crypto.randomUUID(), goalId, amountCents, date, note: note ?? null })
    goal.savedCents += amountCents
    if (goal.savedCents >= goal.targetCents) goal.status = 'completed'
    saveStore(store)
    return goal
  },

  async archiveGoal(id: string): Promise<void> {
    const store = loadStore()
    const goal = store.goals.find((item) => item.id === id)
    if (goal) goal.status = 'archived'
    saveStore(store)
  },

  async deleteGoal(id: string): Promise<void> {
    const store = loadStore()
    store.goals = store.goals.filter((item) => item.id !== id)
    saveStore(store)
  },

  async getInvestments(): Promise<Investment[]> {
    return loadStore().investments
  },

  async createInvestment(input: InvestmentInput): Promise<Investment> {
    const store = loadStore()
    const investment: Investment = { ...input, institution: input.institution ?? null, id: crypto.randomUUID(), updatedAt: todayIso() }
    store.investments.push(investment)
    saveStore(store)
    return investment
  },

  async updateInvestment(id: string, input: Partial<InvestmentInput>): Promise<Investment> {
    const store = loadStore()
    const investment = store.investments.find((item) => item.id === id)
    if (!investment) throw new Error('Investimento não encontrado.')
    Object.assign(investment, input, { updatedAt: todayIso() })
    saveStore(store)
    return investment
  },

  async deleteInvestment(id: string): Promise<void> {
    const store = loadStore()
    store.investments = store.investments.filter((item) => item.id !== id)
    saveStore(store)
  },

  async getRules(): Promise<RecurringRule[]> {
    return loadStore().rules
  },

  async createRule(input: RecurringInput): Promise<RecurringRule> {
    const store = loadStore()
    const cat = category(input.categoryId)
    const rule: RecurringRule = {
      ...input,
      id: crypto.randomUUID(),
      endMonth: input.endMonth ?? null,
      account: input.account ?? null,
      active: input.active ?? true,
      categoryName: cat?.name ?? null,
      categoryColor: cat?.color ?? null,
    }
    store.rules.push(rule)
    saveStore(store)
    return rule
  },

  async updateRule(id: string, input: Partial<RecurringInput>): Promise<RecurringRule> {
    const store = loadStore()
    const rule = store.rules.find((item) => item.id === id)
    if (!rule) throw new Error('Conta fixa não encontrada.')
    const cat = category(input.categoryId !== undefined ? input.categoryId : rule.categoryId)
    Object.assign(rule, input, {
      categoryId: cat?.id ?? null,
      categoryName: cat?.name ?? null,
      categoryColor: cat?.color ?? null,
    })
    saveStore(store)
    return rule
  },

  async deleteRule(id: string): Promise<void> {
    const store = loadStore()
    store.rules = store.rules.filter((item) => item.id !== id)
    saveStore(store)
  },

  async ensureMonth(month: string): Promise<{ created: number }> {
    const store = loadStore()
    let created = 0
    for (const rule of store.rules) {
      if (!rule.active || rule.startMonth > month || (rule.endMonth && rule.endMonth < month)) continue
      if (store.transactions.some((item) => item.recurringRuleId === rule.id && item.month === month)) continue
      store.transactions.push(
        makeTransaction({
          type: rule.type,
          description: rule.description,
          amountCents: rule.amountCents,
          date: dateForMonthDay(month, rule.dayOfMonth),
          categoryId: rule.categoryId,
          status: 'pending',
          account: rule.account,
          recurringRuleId: rule.id,
        }),
      )
      created += 1
    }
    if (created) saveStore(store)
    return { created }
  },

  async getInstallments(): Promise<InstallmentPlan[]> {
    return loadStore().plans
  },

  async createInstallments(input: InstallmentInput): Promise<InstallmentPlan> {
    const store = loadStore()
    const id = crypto.randomUUID()
    const cat = category(input.categoryId)
    const installment = Math.floor(input.totalAmountCents / input.installments)
    const remainder = input.totalAmountCents - installment * input.installments
    for (let index = 0; index < input.installments; index += 1) {
      const date = addMonthsToDate(input.firstDate, index)
      store.transactions.push(
        makeTransaction({
          type: 'expense',
          description: `${input.description} ${index + 1}/${input.installments}`,
          amountCents: installment + (index === 0 ? remainder : 0),
          date,
          categoryId: input.categoryId,
          status: date < todayIso() ? 'paid' : 'pending',
          account: input.account ?? null,
          installmentPlanId: id,
          installmentNumber: index + 1,
          installmentCount: input.installments,
        }),
      )
    }
    const plan: InstallmentPlan = {
      id,
      description: input.description,
      totalAmountCents: input.totalAmountCents,
      installments: input.installments,
      firstDate: input.firstDate,
      categoryId: input.categoryId,
      categoryName: cat?.name ?? null,
      categoryColor: cat?.color ?? null,
      account: input.account ?? null,
      paidCount: 0,
      pendingCount: input.installments,
      pendingCents: input.totalAmountCents,
      createdAt: new Date().toISOString(),
    }
    store.plans.push(plan)
    saveStore(store)
    return plan
  },

  async deleteInstallments(id: string): Promise<void> {
    const store = loadStore()
    store.transactions = store.transactions.filter((item) => !(item.installmentPlanId === id && item.status === 'pending'))
    store.transactions = store.transactions.map((item) => (item.installmentPlanId === id ? { ...item, installmentPlanId: null } : item))
    store.plans = store.plans.filter((item) => item.id !== id)
    saveStore(store)
  },

  async exportData(format: 'json' | 'csv', month: string): Promise<Blob> {
    const store = loadStore()
    if (format === 'json') {
      const payload = { exportedAt: new Date().toISOString(), ...store, categories }
      return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    }
    const rows = store.transactions.filter((item) => item.month === month)
    const header = 'Data;Descrição;Categoria;Tipo;Status;Valor\n'
    const body = rows
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((item) => [
        item.date.split('-').reverse().join('/'),
        item.description.replaceAll(';', ','),
        item.categoryName ?? '',
        item.type === 'income' ? 'Receita' : 'Despesa',
        item.status === 'paid' ? 'Pago' : 'Em aberto',
        (item.amountCents / 100).toFixed(2).replace('.', ','),
      ].join(';'))
      .join('\n')
    return new Blob([`\uFEFF${header}${body}`], { type: 'text/csv;charset=utf-8' })
  },

  async deleteAccount(): Promise<void> {
    storageRemove(STORAGE_KEY)
    storageRemove(CATEGORY_KEY)
  },

  async resetDemo(): Promise<void> {
    storageRemove(STORAGE_KEY)
    storageRemove(CATEGORY_KEY)
  },

  async createCategory(input: CategoryInput): Promise<Category> {
    const category: Category = { id: crypto.randomUUID(), name: input.name, kind: input.kind, color: input.color, icon: input.icon ?? 'Ellipsis', isDefault: false }
    categories.push(category)
    persistCustomCategories()
    return category
  },

  async updateCategory(id: string, input: Partial<CategoryInput>): Promise<Category> {
    const current = categories.find((item) => item.id === id)
    if (!current) throw new Error('Categoria não encontrada.')
    Object.assign(current, input)
    persistCustomCategories()
    return current
  },

  async deleteCategory(id: string): Promise<void> {
    const store = loadStore()
    if (store.transactions.some((item) => item.categoryId === id)) throw new Error('Essa categoria já tem lançamentos. Renomeie-a ou mantenha-a.')
    const index = categories.findIndex((item) => item.id === id)
    if (index >= 0) categories.splice(index, 1)
    persistCustomCategories()
  },
}

export { categories as demoCategories }
