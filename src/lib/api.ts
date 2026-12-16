import { demoApi } from './demo'
import { isDemoMode, isLocalMode } from './env'
import { localAssistantApi } from './localAssistant'
import { firebaseAuth } from './firebase'
import type {
  BootstrapData,
  BudgetRow,
  Category,
  DashboardData,
  Goal,
  GoalInput,
  CategoryInput,
  InstallmentInput,
  InstallmentPlan,
  Investment,
  InvestmentInput,
  OverviewData,
  RecurringInput,
  RecurringRule,
  Transaction,
  TransactionFilters,
  TransactionInput,
  TransactionStatus,
} from './types'

class ApiError extends Error {
  status: number
  code: string

  constructor(message: string, status = 500, code = 'request_failed') {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await firebaseAuth?.currentUser?.getIdToken()
  const headers = new Headers(init?.headers)
  if (init?.body) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(path, { ...init, headers })
  if (!response.ok) {
    let error: { error?: { code?: string; message?: string } } = {}
    try {
      error = await response.json()
    } catch {
      // Empty bodies are still represented by the status code.
    }
    throw new ApiError(error.error?.message ?? 'Não foi possível concluir a operação.', response.status, error.error?.code)
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

function queryString(values: Record<string, string | undefined>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) {
    if (value) params.set(key, value)
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

export const api = {
  async getBootstrap(): Promise<BootstrapData> {
    if (isDemoMode || isLocalMode) return demoApi.getBootstrap()
    return request('/api/me')
  },

  async getDashboard(month: string): Promise<DashboardData> {
    if (isDemoMode || isLocalMode) return demoApi.getDashboard(month)
    return request(`/api/dashboard${queryString({ mes: month })}`)
  },

  async getOverview(year: number | 'all'): Promise<OverviewData> {
    if (isDemoMode || isLocalMode) return demoApi.getOverview(year)
    return request(`/api/overview${queryString({ ano: year === 'all' ? 'all' : String(year) })}`)
  },

  async getTransactions(month: string, filters: TransactionFilters = {}): Promise<Transaction[]> {
    if (isDemoMode || isLocalMode) return demoApi.getTransactions(month, filters)
    return request(
      `/api/transactions${queryString({
        mes: month,
        tipo: filters.type,
        status: filters.status,
        categoria: filters.categoryId,
        busca: filters.query,
      })}`,
    )
  },

  async createTransaction(input: TransactionInput): Promise<Transaction> {
    if (isDemoMode || isLocalMode) return demoApi.createTransaction(input)
    return request('/api/transactions', { method: 'POST', body: JSON.stringify(input) })
  },

  async updateTransaction(
    id: string,
    input: Partial<TransactionInput> & { status?: TransactionStatus },
  ): Promise<Transaction> {
    if (isDemoMode || isLocalMode) return demoApi.updateTransaction(id, input)
    return request(`/api/transactions/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
  },

  async deleteTransaction(id: string): Promise<void> {
    if (isDemoMode || isLocalMode) return demoApi.deleteTransaction(id)
    await request(`/api/transactions/${id}`, { method: 'DELETE' })
  },

  async getBudgets(month: string): Promise<{ rows: BudgetRow[]; month: string }> {
    if (isDemoMode || isLocalMode) return demoApi.getBudgets(month)
    return request(`/api/budgets${queryString({ mes: month })}`)
  },

  async setBudget(categoryId: string, month: string, limitCents: number): Promise<void> {
    if (isDemoMode || isLocalMode) return demoApi.setBudget(categoryId, month, limitCents)
    await request(`/api/budgets/${categoryId}${queryString({ mes: month })}`, {
      method: 'PUT',
      body: JSON.stringify({ limitCents }),
    })
  },

  async getGoals(): Promise<Goal[]> {
    if (isDemoMode || isLocalMode) return demoApi.getGoals()
    return request('/api/goals')
  },

  async createGoal(input: GoalInput): Promise<Goal> {
    if (isDemoMode || isLocalMode) return demoApi.createGoal(input)
    return request('/api/goals', { method: 'POST', body: JSON.stringify(input) })
  },

  async updateGoal(id: string, input: Partial<GoalInput> & { status?: 'active' | 'completed' | 'archived' }): Promise<Goal> {
    if (isDemoMode || isLocalMode) return demoApi.updateGoal(id, input)
    return request(`/api/goals/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
  },

  async addContribution(goalId: string, amountCents: number, date: string, note?: string | null): Promise<Goal> {
    if (isDemoMode || isLocalMode) return demoApi.addContribution(goalId, amountCents, date, note)
    return request(`/api/goals/${goalId}/contributions`, {
      method: 'POST',
      body: JSON.stringify({ amountCents, date, note }),
    })
  },

  async archiveGoal(id: string): Promise<void> {
    if (isDemoMode || isLocalMode) return demoApi.archiveGoal(id)
    await request(`/api/goals/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'archived' }) })
  },

  async getInvestments(): Promise<Investment[]> {
    if (isDemoMode || isLocalMode) return demoApi.getInvestments()
    return request('/api/investments')
  },

  async createInvestment(input: InvestmentInput): Promise<Investment> {
    if (isDemoMode || isLocalMode) return demoApi.createInvestment(input)
    return request('/api/investments', { method: 'POST', body: JSON.stringify(input) })
  },

  async updateInvestment(id: string, input: Partial<InvestmentInput>): Promise<Investment> {
    if (isDemoMode || isLocalMode) return demoApi.updateInvestment(id, input)
    return request(`/api/investments/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
  },

  async deleteInvestment(id: string): Promise<void> {
    if (isDemoMode || isLocalMode) return demoApi.deleteInvestment(id)
    await request(`/api/investments/${id}`, { method: 'DELETE' })
  },

  async getRules(): Promise<RecurringRule[]> {
    if (isDemoMode || isLocalMode) return demoApi.getRules()
    return request('/api/recurring-rules')
  },

  async createRule(input: RecurringInput): Promise<RecurringRule> {
    if (isDemoMode || isLocalMode) return demoApi.createRule(input)
    return request('/api/recurring-rules', { method: 'POST', body: JSON.stringify(input) })
  },

  async updateRule(id: string, input: Partial<RecurringInput>): Promise<RecurringRule> {
    if (isDemoMode || isLocalMode) return demoApi.updateRule(id, input)
    return request(`/api/recurring-rules/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
  },

  async deleteRule(id: string): Promise<void> {
    if (isDemoMode || isLocalMode) return demoApi.deleteRule(id)
    await request(`/api/recurring-rules/${id}`, { method: 'DELETE' })
  },

  async ensureMonth(month: string): Promise<{ created: number }> {
    if (isDemoMode || isLocalMode) return demoApi.ensureMonth(month)
    return request('/api/months/ensure', { method: 'POST', body: JSON.stringify({ month }) })
  },

  async getInstallments(): Promise<InstallmentPlan[]> {
    if (isDemoMode || isLocalMode) return demoApi.getInstallments()
    return request('/api/installments')
  },

  async createInstallments(input: InstallmentInput): Promise<InstallmentPlan> {
    if (isDemoMode || isLocalMode) return demoApi.createInstallments(input)
    return request('/api/installments', { method: 'POST', body: JSON.stringify(input) })
  },

  async deleteInstallments(id: string): Promise<void> {
    if (isDemoMode || isLocalMode) return demoApi.deleteInstallments(id)
    await request(`/api/installments/${id}`, { method: 'DELETE' })
  },

  async exportData(format: 'json' | 'csv', month: string): Promise<Blob> {
    if (isDemoMode || isLocalMode) return demoApi.exportData(format, month)
    const token = await firebaseAuth?.currentUser?.getIdToken()
    const response = await fetch(`/api/export${queryString({ format, mes: month })}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!response.ok) throw new ApiError('Não foi possível exportar seus dados.', response.status)
    return response.blob()
  },

  async deleteAccount(): Promise<void> {
    if (isDemoMode || isLocalMode) return demoApi.deleteAccount()
    await request('/api/account', { method: 'DELETE' })
  },

  async createCategory(input: CategoryInput): Promise<Category> {
    if (isDemoMode || isLocalMode) return demoApi.createCategory(input)
    return request('/api/categories', { method: 'POST', body: JSON.stringify(input) })
  },

  async updateCategory(id: string, input: Partial<CategoryInput>): Promise<Category> {
    if (isDemoMode || isLocalMode) return demoApi.updateCategory(id, input)
    return request(`/api/categories/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
  },

  async deleteCategory(id: string): Promise<void> {
    if (isDemoMode || isLocalMode) return demoApi.deleteCategory(id)
    await request(`/api/categories/${id}`, { method: 'DELETE' })
  },

  async resetDemo(): Promise<void> {
    if (isDemoMode || isLocalMode) return demoApi.resetDemo()
  },
}

export { ApiError }

// ---- Assistant ----

export type AssistantAttachmentKind = 'image' | 'pdf' | 'text'

export interface AssistantAttachment {
  id?: string
  name: string
  mimeType: string
  kind?: AssistantAttachmentKind
  sizeBytes?: number
  dataBase64?: string
  text?: string
  thumbnail?: string
}

export interface AssistantAction {
  tool: string
  summary: string
  ok: boolean
}

export interface AssistantMessage {
  id?: string
  role: 'user' | 'assistant'
  text: string
  attachments?: AssistantAttachment[]
  actions?: AssistantAction[]
  provider?: string | null
  model?: string | null
  createdAt?: string
  isError?: boolean
}

export interface AssistantChatResponse {
  conversationId: string
  title: string
  reply: {
    text: string
    actions: AssistantAction[]
    provider: string | null
    model: string | null
  }
}

export interface AssistantConversationSummary {
  id: string
  title: string
  preview: string
  messageCount: number
  createdAt: string
  updatedAt: string
}

export interface AssistantConversationDetail extends AssistantConversationSummary {
  messages: AssistantMessage[]
}

export interface AssistantErrorPayload {
  conversationId?: string
  title?: string
  actions?: AssistantAction[]
  error?: { code?: string; message?: string }
}

async function assistantRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await firebaseAuth?.currentUser?.getIdToken()
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(init.headers ?? {}),
    },
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    const message = data?.error?.message ?? (typeof data?.error === 'string' ? data.error : null) ?? 'Falha na comunicação com o assistente.'
    const error = new ApiError(message, response.status)
    Object.assign(error, { payload: data })
    throw error
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

async function localCall<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof ApiError) throw error
    const status = typeof (error as { status?: unknown })?.status === 'number' ? (error as { status: number }).status : 500
    const apiError = new ApiError(error instanceof Error ? error.message : 'Falha no assistente.', status)
    const payload = (error as { payload?: unknown })?.payload
    if (payload !== undefined) Object.assign(apiError, { payload })
    throw apiError
  }
}

export const assistantApi = {
  async chat(input: {
    conversationId?: string | null
    message?: { text: string; attachments?: AssistantAttachment[] }
    retry?: boolean
  }): Promise<AssistantChatResponse> {
    if (isLocalMode) return localCall(() => localAssistantApi.chat(input))
    return assistantRequest('/api/assistant/chat', { method: 'POST', body: JSON.stringify(input) })
  },
  async listConversations(): Promise<AssistantConversationSummary[]> {
    if (isLocalMode) return localCall(() => localAssistantApi.listConversations())
    const data = await assistantRequest<{ conversations: AssistantConversationSummary[] }>('/api/assistant/conversations')
    return data.conversations
  },
  async getConversation(id: string): Promise<AssistantConversationDetail> {
    if (isLocalMode) return localCall(() => localAssistantApi.getConversation(id))
    return assistantRequest('/api/assistant/conversations/' + id)
  },
  async renameConversation(id: string, title: string): Promise<void> {
    if (isLocalMode) return localCall(() => localAssistantApi.renameConversation(id, title))
    await assistantRequest('/api/assistant/conversations/' + id, { method: 'PATCH', body: JSON.stringify({ title }) })
  },
  async deleteConversation(id: string): Promise<void> {
    if (isLocalMode) return localCall(() => localAssistantApi.deleteConversation(id))
    await assistantRequest('/api/assistant/conversations/' + id, { method: 'DELETE' })
  },
}
