const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta'

export interface ModelInfo {
  name: string
  displayName: string
  inputTokenLimit: number
}

interface CacheEntry {
  models: ModelInfo[]
  fetchedAt: number
}

const CACHE_TTL_MS = 30 * 60 * 1000
let cache: CacheEntry | null = null

/**
 * Preferred models, in order. Any model listed here that is also available for
 * the key wins over the next one. The list may become stale over time; that is
 * fine because unknown entries are simply skipped during matching.
 */
const PREFERRED = [
  'gemini-flash-latest',
  'gemini-2.5-flash',
  'gemini-flash-lite-latest',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-pro-latest',
  'gemini-2.5-pro',
] as const

function shortName(fullName: string): string {
  return fullName.replace(/^models\//, '')
}

function usable(model: any): model is ModelInfo {
  const name = typeof model?.name === 'string' ? shortName(model.name) : ''
  if (!name.startsWith('gemini')) return false
  // Exclude output-only audio/preview variants that do not support text chat.
  if (name.includes('tts') || name.includes('image') || name.includes('audio')) return false
  const methods: unknown = model?.supportedGenerationMethods
  if (!Array.isArray(methods) || !methods.includes('generateContent')) return false
  return true
}

export class GeminiError extends Error {
  status: number
  retryable: boolean

  constructor(status: number, message: string, retryable: boolean) {
    super(message)
    this.status = status
    this.retryable = retryable
  }
}

async function fetchModels(key: string): Promise<ModelInfo[]> {
  const response = await fetch(`${API_ROOT}/models?key=${encodeURIComponent(key)}&pageSize=1000`)
  if (!response.ok) {
    throw new GeminiError(response.status, `Falha ao listar modelos do Gemini (${response.status}).`, response.status !== 401 && response.status !== 403)
  }
  const data = await response.json() as { models?: unknown[] }
  const models = Array.isArray(data.models) ? data.models.filter(usable) : []
  return models.map((model) => ({
    name: shortName(String((model as any).name)),
    displayName: String((model as any).displayName ?? ''),
    inputTokenLimit: Number((model as any).inputTokenLimit ?? 0),
  }))
}

/**
 * Returns the available Gemini text models. The list is refreshed from the
 * ListModels endpoint at most once per TTL, so a deprecated or removed model
 * never breaks the assistant: discovery always reflects what the key can use.
 */
export async function listAvailableModels(key: string, forceRefresh = false): Promise<ModelInfo[]> {
  if (!forceRefresh && cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache.models
  const models = await fetchModels(key)
  if (!models.length) throw new GeminiError(502, 'Nenhum modelo de texto do Gemini está disponível para esta chave.', false)
  cache = { models, fetchedAt: Date.now() }
  return models
}

export function invalidateModelCache(): void {
  cache = null
}

/** Orders available models by preference: curated list first, newest flash family next. */
export function orderModels(models: ModelInfo[]): ModelInfo[] {
  const scored = models.map((model) => {
    const preferredIndex = PREFERRED.indexOf(model.name as (typeof PREFERRED)[number])
    if (preferredIndex >= 0) return { model, rank: preferredIndex }
    return { model, rank: 100 + (model.name.includes('pro') ? 10 : 0) + (model.name.includes('lite') ? 5 : 0) }
  })
  return scored.sort((a, b) => a.rank - b.rank).map((entry) => entry.model)
}

interface GenerateOptions {
  key: string
  systemInstruction: string
  contents: unknown[]
  tools?: unknown
}

async function callGenerate(model: string, options: GenerateOptions): Promise<{ response: any; status: number }> {
  const body: Record<string, unknown> = {
    contents: options.contents,
    systemInstruction: { parts: [{ text: options.systemInstruction }] },
  }
  if (options.tools) body.tools = options.tools
  const response = await fetch(
    `${API_ROOT}/models/${model}:generateContent?key=${encodeURIComponent(options.key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    },
  )
  return { response: await response.json(), status: response.status }
}

function isModelProblem(status: number, data: any): boolean {
  if (status === 404) return true
  const message = String(data?.error?.message ?? '')
  return status === 400 && /model/i.test(message)
}

/**
 * Runs generateContent with automatic model selection. On each attempt it uses
 * the best available model; if that model is gone (404/invalid) or throttled
 * (429/5xx), it transparently falls through to the next one and refreshes the
 * discovery cache so deprecations self-heal.
 */
export async function generateWithFallback(options: GenerateOptions): Promise<{ data: any; model: string }> {
  let models = orderModels(await listAvailableModels(options.key))
  const tried = new Set<string>()
  let refreshed = false
  let lastError: GeminiError | null = null
  for (let attempts = 0; attempts < 4; attempts += 1) {
    const model = models.find((candidate) => !tried.has(candidate.name))
    if (!model) break
    tried.add(model.name)
    const { response: data, status } = await callGenerate(model.name, options)
    if (status >= 200 && status < 300) return { data, model: model.name }
    console.warn('gemini attempt failed', model.name, status, String(data?.error?.message ?? '').slice(0, 200))
    if (isModelProblem(status, data)) {
      // The cached list mentioned a model the API no longer serves: refresh.
      if (!refreshed) {
        refreshed = true
        invalidateModelCache()
        try {
          models = orderModels(await listAvailableModels(options.key, true))
        } catch {
          // Keep the current list; the tried set prevents repeating the bad model.
        }
      }
      lastError = new GeminiError(status, String(data?.error?.message ?? 'Modelo indisponível.'), true)
      continue
    }
    lastError = new GeminiError(status, String(data?.error?.message ?? 'Falha no Gemini.'), true)
    if (status === 429 || status >= 500) continue
    break
  }
  throw lastError ?? new GeminiError(502, 'Nenhum modelo do Gemini respondeu.', true)
}
