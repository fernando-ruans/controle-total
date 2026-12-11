export type TransactionType = 'income' | 'expense'
export type TransactionStatus = 'paid' | 'pending'
export type CategoryKind = TransactionType
export type GoalStatus = 'active' | 'completed' | 'archived'

export interface UserProfile {
  id: string
  name: string | null
  email: string
  photoUrl: string | null
}

export interface Category {
  id: string
  name: string
  kind: CategoryKind
  color: string
  icon: string
  isDefault: boolean
}

export interface Transaction {
  id: string
  type: TransactionType
  description: string
  amountCents: number
  date: string
  month: string
  categoryId: string | null
  categoryName: string | null
  categoryColor: string | null
  status: TransactionStatus
  account: string | null
  notes: string | null
  recurringRuleId: string | null
  installmentPlanId: string | null
  installmentNumber: number | null
  installmentCount: number | null
  createdAt: string
}

export interface BudgetRow {
  categoryId: string
  categoryName: string
  categoryColor: string
  categoryIcon: string
  limitCents: number
  spentCents: number
}

export interface RecurringRule {
  id: string
  type: TransactionType
  description: string
  amountCents: number
  categoryId: string | null
  categoryName: string | null
  categoryColor: string | null
  dayOfMonth: number
  startMonth: string
  endMonth: string | null
  active: boolean
  account: string | null
}

export interface InstallmentPlan {
  id: string
  description: string
  totalAmountCents: number
  installments: number
  firstDate: string
  categoryId: string | null
  categoryName: string | null
  categoryColor: string | null
  account: string | null
  paidCount: number
  pendingCount: number
  pendingCents: number
  createdAt: string
}

export interface GoalContribution {
  id: string
  goalId: string
  amountCents: number
  date: string
  note: string | null
}

export interface Goal {
  id: string
  name: string
  targetCents: number
  targetDate: string | null
  color: string
  status: GoalStatus
  savedCents: number
  contributions: GoalContribution[]
  createdAt: string
}

export interface Investment {
  id: string
  name: string
  assetClass: string
  institution: string | null
  investedCents: number
  currentValueCents: number
  updatedAt: string
}

export interface MonthSummary {
  incomeCents: number
  expenseCents: number
  paidIncomeCents: number
  paidExpenseCents: number
  pendingExpenseCents: number
  pendingCount: number
  balanceCents: number
  realizedBalanceCents: number
  savingsRate: number
}

export interface SeriesPoint {
  month: string
  incomeCents: number
  expenseCents: number
}

export interface CategorySpend {
  categoryId: string | null
  name: string
  color: string
  amountCents: number
  share: number
}

export interface DashboardData {
  month: string
  summary: MonthSummary
  series: SeriesPoint[]
  categories: CategorySpend[]
  pending: Transaction[]
  budget: { budgetedCents: number; spentCents: number }
  goals: { totalTargetCents: number; totalSavedCents: number; activeCount: number; top: Goal[] }
  investments: { investedCents: number; currentCents: number; resultCents: number }
}

export interface OverviewPoint {
  key: string
  label: string
  incomeCents: number
  expenseCents: number
}

export interface OverviewMonth extends OverviewPoint {
  month: string
  balanceCents: number
  savingsRate: number
  hasData: boolean
}

export interface OverviewPreviousYear {
  year: number
  incomeCents: number
  expenseCents: number
  balanceCents: number
  savingsRate: number
  hasData: boolean
}

export interface OverviewData {
  scope: 'year' | 'all'
  year: number | null
  availableYears: number[]
  summary: MonthSummary
  series: OverviewPoint[]
  categories: CategorySpend[]
  months: OverviewMonth[]
  previousYear: OverviewPreviousYear | null
}

export interface TransactionFilters {
  type?: TransactionType | 'all'
  status?: TransactionStatus | 'all'
  categoryId?: string
  query?: string
}

export interface TransactionInput {
  type: TransactionType
  description: string
  amountCents: number
  date: string
  categoryId: string | null
  status: TransactionStatus
  account?: string | null
  notes?: string | null
}

export interface RecurringInput {
  type: TransactionType
  description: string
  amountCents: number
  categoryId: string | null
  dayOfMonth: number
  startMonth: string
  endMonth?: string | null
  account?: string | null
  active?: boolean
}

export interface InstallmentInput {
  description: string
  totalAmountCents: number
  installments: number
  firstDate: string
  categoryId: string | null
  account?: string | null
}

export interface GoalInput {
  name: string
  targetCents: number
  targetDate?: string | null
  initialCents?: number
  color?: string
}

export interface CategoryInput {
  name: string
  kind: CategoryKind
  color: string
  icon?: string
}

export interface InvestmentInput {
  name: string
  assetClass: string
  institution?: string | null
  investedCents: number
  currentValueCents: number
}

export interface BootstrapData {
  user: UserProfile
  categories: Category[]
}
