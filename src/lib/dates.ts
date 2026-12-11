const TZ = 'America/Sao_Paulo'

export function currentMonth(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
  }).format(new Date())
}

export function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

export function isMonth(value: string | null | undefined): value is string {
  return Boolean(value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value))
}

export function addMonths(month: string, amount: number): string {
  const [year, mon] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year, mon - 1 + amount, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(month: string, style: 'short' | 'long' = 'long'): string {
  const [year, mon] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year, mon - 1, 1))
  return new Intl.DateTimeFormat('pt-BR', {
    month: style,
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

export function monthName(month: string): string {
  const [year, mon] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year, mon - 1, 1))
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(date)
}

export function monthOf(dateIso: string): string {
  return dateIso.slice(0, 7)
}

export function monthBounds(month: string): { start: string; end: string } {
  const next = addMonths(month, 1)
  return { start: `${month}-01`, end: `${next}-01` }
}

export function clampDay(year: number, monthIndex: number, day: number): number {
  return Math.min(day, new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate())
}

export function dateForMonthDay(month: string, day: number): string {
  const [year, mon] = month.split('-').map(Number)
  const safeDay = clampDay(year, mon - 1, day)
  return `${month}-${String(safeDay).padStart(2, '0')}`
}

export function addMonthsToDate(dateIso: string, amount: number): string {
  const month = addMonths(dateIso.slice(0, 7), amount)
  const day = Number(dateIso.slice(8, 10))
  return dateForMonthDay(month, day)
}

export function formatDate(dateIso: string): string {
  const date = new Date(`${dateIso}T12:00:00Z`)
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(date).replace('.', '')
}

export function formatLongDate(dateIso: string): string {
  const date = new Date(`${dateIso}T12:00:00Z`)
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

export function monthsBetween(fromMonth: string, toMonth: string): number {
  const [fy, fm] = fromMonth.split('-').map(Number)
  const [ty, tm] = toMonth.split('-').map(Number)
  return Math.max(0, (ty - fy) * 12 + (tm - fm))
}

export function isOverdue(transaction: { date: string; status: string }): boolean {
  return transaction.status === 'pending' && transaction.date < todayIso()
}
