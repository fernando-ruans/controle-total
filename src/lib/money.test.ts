import { describe, expect, it } from 'vitest'
import { centsFromDigits, formatCurrency, formatPercent, parseAmountToCents } from './money'

describe('money helpers', () => {
  it('formats BRL from integer cents', () => {
    expect(formatCurrency(123456)).toContain('1.234,56')
    expect(formatCurrency(0)).toContain('0,00')
  })

  it('parses both Brazilian and dotted decimal input', () => {
    expect(parseAmountToCents('1.234,56')).toBe(123456)
    expect(parseAmountToCents('1234.56')).toBe(123456)
    expect(parseAmountToCents('R$ 80')).toBe(8000)
  })

  it('keeps only digits for the masked input', () => {
    expect(centsFromDigits('R$ 12a34')).toBe(1234)
    expect(centsFromDigits('')).toBe(0)
  })

  it('formats ratios as percentages', () => {
    expect(formatPercent(0.156)).toContain('16%')
  })
})
