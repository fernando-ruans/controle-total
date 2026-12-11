import { describe, expect, it } from 'vitest'
import { addMonthsToDate, dateForMonthDay, splitInstallments } from './util'

describe('worker calculations', () => {
  it('puts the rounding difference in the first installment', () => {
    expect(splitInstallments(10000, 3)).toEqual([3334, 3333, 3333])
    expect(splitInstallments(10000, 3).reduce((sum, value) => sum + value, 0)).toBe(10000)
  })

  it('keeps monthly installment dates valid', () => {
    expect(addMonthsToDate('2026-01-31', 1)).toBe('2026-02-28')
    expect(dateForMonthDay('2026-04', 31)).toBe('2026-04-30')
  })
})
