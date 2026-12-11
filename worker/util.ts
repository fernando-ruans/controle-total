import { addMonths } from '../src/lib/dates'

export function uuid(): string {
  return crypto.randomUUID()
}

export function monthOf(date: string): string {
  return date.slice(0, 7)
}

export function addMonthsToDate(date: string, amount: number): string {
  const targetMonth = addMonths(date.slice(0, 7), amount)
  const [year, month] = targetMonth.split('-').map(Number)
  const day = Math.min(Number(date.slice(8, 10)), new Date(Date.UTC(year, month, 0)).getUTCDate())
  return `${targetMonth}-${String(day).padStart(2, '0')}`
}

export function dateForMonthDay(month: string, day: number): string {
  const [year, mon] = month.split('-').map(Number)
  const safeDay = Math.min(day, new Date(Date.UTC(year, mon, 0)).getUTCDate())
  return `${month}-${String(safeDay).padStart(2, '0')}`
}

export function isMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

export function splitInstallments(totalCents: number, count: number): number[] {
  const base = Math.floor(totalCents / count)
  const remainder = totalCents - base * count
  return Array.from({ length: count }, (_, index) => base + (index === 0 ? remainder : 0))
}

export function startOfMonth(month: string): string {
  return `${month}-01`
}

export function nextMonth(month: string): string {
  return addMonths(month, 1)
}
