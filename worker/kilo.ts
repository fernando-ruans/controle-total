const KILO_BASE_URL = 'https://ai-gateway.kilo.ai/api/v1'
export const KILO_AUTO_FREE_MODEL = 'kilo-auto/free'

const CACHE_TTL_MS = 30 * 60 * 1000
let modelsCache: { available: boolean; fetchedAt: number } | null = null

export class KiloError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/**
 * Checks the Kilo gateway model list (cached) to make sure the Auto Free
 * router is still offered before routing requests through it. If the list
 * endpoint is unreachable the caller can still attempt a request; the chat
 * call itself will fail and the assistant falls back to Gemini.
 */
export async function kiloAutoFreeAvailable(key: string, forceRefresh = false): Promise<boolean> {
  if (!forceRefresh && modelsCache && Date.now() - modelsCache.fetchedAt < CACHE_TTL_MS) {
    return modelsCache.available
  }
  const response = await fetch(`${KILO_BASE_URL}/models`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    throw new KiloError(response.status, 'Não foi possível consultar os modelos do Kilo.')
  }
  const data = await response.json() as { data?: Array<{ id?: string; name?: string }>; models?: Array<{ id?: string; name?: string }> }
  const list: Array<{ id?: string; name?: string }> = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : []
  const available = list.some((model) => (model.id ?? model.name) === KILO_AUTO_FREE_MODEL)
  modelsCache = { available, fetchedAt: Date.now() }
  return available
}

export function invalidateKiloCache(): void {
  modelsCache = null
}

export interface KiloChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content?: string | null | Array<Record<string, unknown>>
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: { name: string; arguments: string }
  }>
  tool_call_id?: string
  reasoning_details?: unknown
}

export interface KiloToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export interface KiloAssistantMessage {
  role: 'assistant'
  content?: string | null
  tool_calls?: Array<{
    id?: string
    type?: string
    function?: { name?: string; arguments?: string }
  }>
  reasoning_details?: unknown
}

export async function callKilo(
  key: string,
  messages: KiloChatMessage[],
  tools: KiloToolDefinition[],
): Promise<{ message: KiloAssistantMessage; model: string }> {
  let response: Response
  try {
    response = await fetch(`${KILO_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ model: KILO_AUTO_FREE_MODEL, messages, tools }),
      signal: AbortSignal.timeout(60_000),
    })
  } catch (error) {
    throw new KiloError(503, error instanceof Error ? error.message : 'Falha de conexão com o Kilo.')
  }
  const data = await response.json().catch(() => null) as any
  if (!response.ok) {
    const message = String(data?.error?.message ?? data?.message ?? 'Falha no gateway Kilo.')
    if (response.status === 404) invalidateKiloCache()
    throw new KiloError(response.status, message)
  }
  const message = data?.choices?.[0]?.message as KiloAssistantMessage | undefined
  if (!message) throw new KiloError(502, 'Resposta vazia do Kilo.')
  return { message, model: String(data?.model ?? KILO_AUTO_FREE_MODEL) }
}
