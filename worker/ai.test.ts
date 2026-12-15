import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateWithFallback, invalidateModelCache, listAvailableModels, orderModels } from './ai'

const KEY = 'test-key'

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const OK_DATA = { candidates: [{ content: { parts: [{ text: 'pronto' }] } }] }

afterEach(() => {
  vi.unstubAllGlobals()
  invalidateModelCache()
})

describe('listAvailableModels', () => {
  it('filtra modelos não usáveis e cacheia a listagem', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(200, {
        models: [
          { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-tts', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/gemma-3-27b-it', supportedGenerationMethods: ['generateContent'] },
        ],
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const first = await listAvailableModels(KEY)
    const second = await listAvailableModels(KEY)
    expect(first.map((model) => model.name)).toEqual(['gemini-2.5-flash'])
    expect(second).toBe(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('orderModels', () => {
  it('prioriza a lista curada e depois os demais', () => {
    const ordered = orderModels([
      { name: 'gemini-2.5-pro', displayName: '', inputTokenLimit: 0 },
      { name: 'gemini-flash-latest', displayName: '', inputTokenLimit: 0 },
      { name: 'gemini-9.9-flash-x', displayName: '', inputTokenLimit: 0 },
    ])
    expect(ordered[0].name).toBe('gemini-flash-latest')
  })
})

describe('generateWithFallback', () => {
  it('cai para o próximo modelo quando o escolhido não existe mais', async () => {
    let call = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const href = String(url)
      if (href.includes('/models?')) {
        call += 1
        // After the invalidation, discovery no longer advertises the dead model.
        return jsonResponse(200, {
          models: call >= 2
            ? [{ name: 'models/gemini-flash-lite-latest', supportedGenerationMethods: ['generateContent'] }]
            : [{ name: 'models/gemini-flash-latest', supportedGenerationMethods: ['generateContent'] }],
        })
      }
      if (href.includes('gemini-flash-latest:generateContent')) {
        return jsonResponse(404, { error: { message: 'This model is no longer available.' } })
      }
      return jsonResponse(200, OK_DATA)
    }))
    const result = await generateWithFallback({
      key: KEY,
      systemInstruction: 's',
      contents: [{ role: 'user', parts: [{ text: 'oi' }] }],
    })
    expect(result.model).toBe('gemini-flash-lite-latest')
    expect((result.data as typeof OK_DATA).candidates[0].content.parts[0].text).toBe('pronto')
  })

  it('cai para o próximo modelo em 429 de quota', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const href = String(url)
      if (href.includes('/models?')) {
        return jsonResponse(200, {
          models: [
            { name: 'models/gemini-flash-latest', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-flash-lite-latest', supportedGenerationMethods: ['generateContent'] },
          ],
        })
      }
      if (href.includes('gemini-flash-latest:generateContent')) {
        return jsonResponse(429, { error: { message: 'Resource exhausted.' } })
      }
      return jsonResponse(200, OK_DATA)
    }))
    const result = await generateWithFallback({
      key: KEY,
      systemInstruction: 's',
      contents: [{ role: 'user', parts: [{ text: 'oi' }] }],
    })
    expect(result.model).toBe('gemini-flash-lite-latest')
  })

  it('não entra em loop quando um modelo retorna erro 400 mencionando model', async () => {
    let generateCalls = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const href = String(url)
      if (href.includes('/models?')) {
        return jsonResponse(200, {
          models: [{ name: 'models/gemini-flash-latest', supportedGenerationMethods: ['generateContent'] }],
        })
      }
      generateCalls += 1
      return jsonResponse(400, { error: { message: 'Invalid model parameter in request.' } })
    }))
    await expect(generateWithFallback({
      key: KEY,
      systemInstruction: 's',
      contents: [{ role: 'user', parts: [{ text: 'oi' }] }],
    })).rejects.toThrow()
    expect(generateCalls).toBe(1)
    expect(generateCalls).toBeLessThan(5)
  })
})
