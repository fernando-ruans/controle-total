import { describe, expect, it } from 'vitest'
import { AttachmentError, deriveConversationTitle, sanitizeAttachments } from './assistantStore'

const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

describe('sanitizeAttachments', () => {
  it('aceita imagem, PDF e documento de texto', () => {
    const result = sanitizeAttachments([
      { name: 'foto.png', mimeType: 'image/png', dataBase64: tinyPng, thumbnail: 'data:image/jpeg;base64,AA==' },
      { name: 'conta.pdf', mimeType: 'application/pdf', dataBase64: tinyPng },
      { name: 'notas.csv', mimeType: 'text/csv', text: 'a;b\n1;2' },
    ])
    expect(result.map((item) => item.kind)).toEqual(['image', 'pdf', 'text'])
    expect(result[0].thumbnail).toBe('data:image/jpeg;base64,AA==')
    expect(result[2].text).toContain('1;2')
  })

  it('rejeita formato não suportado e mais de 3 anexos', () => {
    expect(() => sanitizeAttachments([{ name: 'virus.exe', mimeType: 'application/x-msdownload' }])).toThrow(AttachmentError)
    const many = Array.from({ length: 4 }, (_, index) => ({ name: 'n' + index + '.txt', mimeType: 'text/plain', text: 'ok' }))
    expect(() => sanitizeAttachments(many)).toThrow(/no máximo 3/)
  })

  it('rejeita imagem grande demais', () => {
    const huge = 'A'.repeat(7_000_000)
    expect(() => sanitizeAttachments([{ name: 'grande.png', mimeType: 'image/png', dataBase64: huge }])).toThrow(/4 MB/)
  })
})

describe('deriveConversationTitle', () => {
  it('usa o texto da primeira mensagem ou o nome do primeiro anexo', () => {
    expect(deriveConversationTitle('  Como está   meu mês?  ', [])).toBe('Como está meu mês?')
    const attachment = sanitizeAttachments([{ name: 'extrato.pdf', mimeType: 'application/pdf', dataBase64: tinyPng }])[0]
    expect(deriveConversationTitle('', [attachment])).toBe('extrato.pdf')
    expect(deriveConversationTitle('', [])).toBe('Nova conversa')
  })
})
