import { afterEach, describe, expect, it, vi } from 'vitest'
import { callKilo, invalidateKiloCache, kiloAutoFreeAvailable, KiloError } from './kilo'

afterEach(() => {
  vi.unstubAllGlobals()
  invalidateKiloCache()
})

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('kiloAutoFreeAvailable', () => {
  it('consulta a lista de modelos e cacheia o resultado', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(200, { data: [{ id: 'kilo-auto/free' }, { id: 'kilo-auto/efficient' }] }),
    )
    vi.stubGlobal('fetch', fetchMock)
    expect(await kiloAutoFreeAvailable('k')).toBe(true)
    expect(await kiloAutoFreeAvailable('k')).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://ai-gateway.kilo.ai/api/v1/models')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer k')
  })

  it('retorna false quando o roteador não está no catálogo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { data: [{ id: 'outro/modelo' }] })))
    expect(await kiloAutoFreeAvailable('k')).toBe(false)
  })
})

describe('callKilo', () => {
  it('envia model kilo-auto/free com Bearer e interpreta tool_calls', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, {
      model: 'meta/muse-ember-1.1:free',
      choices: [{
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'list_goals', arguments: '{}' } }],
        },
      }],
    }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await callKilo('k', [{ role: 'user', content: 'oi' }], [])
    expect(result.model).toBe('meta/muse-ember-1.1:free')
    expect(result.message.tool_calls?.[0].function?.name).toBe('list_goals')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://ai-gateway.kilo.ai/api/v1/chat/completions')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer k')
    const body = JSON.parse(String(init.body))
    expect(body.model).toBe('kilo-auto/free')
  })

  it('lança KiloError em resposta não-OK', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(429, { error: { message: 'rate limited' } })))
    await expect(callKilo('k', [], [])).rejects.toBeInstanceOf(KiloError)
  })
})
