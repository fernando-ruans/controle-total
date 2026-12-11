import { describe, expect, it } from 'vitest'
import { addMonths, addMonthsToDate, dateForMonthDay, monthBounds, monthOf, monthsBetween } from './dates'

describe('month and date helpers', () => {
  it('moves across year boundaries', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2026-01', -1)).toBe('2025-12')
  })

  it('clamps dates to the end of short months', () => {
    expect(dateForMonthDay('2026-02', 31)).toBe('2026-02-28')
    expect(addMonthsToDate('2026-01-31', 1)).toBe('2026-02-28')
  })

  it('provides inclusive month ranges and distances', () => {
    expect(monthBounds('2026-12')).toEqual({ start: '2026-12-01', end: '2027-01-01' })
    expect(monthsBetween('2026-01', '2026-12')).toBe(11)
    expect(monthOf('2026-12-10')).toBe('2026-12')
  })
})
