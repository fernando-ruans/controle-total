const brl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

const compact = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1,
})

export function formatCurrency(cents: number): string {
  return brl.format((cents || 0) / 100)
}

export function formatCompactCurrency(cents: number): string {
  return compact.format((cents || 0) / 100)
}

export function formatPercent(value: number, digits = 0): string {
  const safe = Math.abs(value) < 0.0005 ? 0 : value
  const formatted = new Intl.NumberFormat('pt-BR', {
    style: 'percent',
    maximumFractionDigits: digits,
  }).format(Number.isFinite(safe) ? safe : 0)
  return digits === 0 ? formatted.replace(/^-0%$/, '0%') : formatted
}

export function centsFromDigits(digits: string): number {
  const onlyDigits = digits.replace(/\D/g, '').slice(0, 12)
  return onlyDigits ? Number(onlyDigits) : 0
}

export function currencyDigits(cents: number): string {
  if (!cents) return ''
  return (cents / 100).toFixed(2).replace('.', ',')
}

export function parseAmountToCents(value: string): number {
  const normalized = value.trim().replace(/\s/g, '').replace(/R\$/g, '')
  if (!normalized) return 0
  const lastComma = normalized.lastIndexOf(',')
  const lastDot = normalized.lastIndexOf('.')
  let decimal = ','
  if (lastDot > lastComma) decimal = '.'
  const parts = normalized.split(decimal)
  const integer = parts[0].replace(/\D/g, '') || '0'
  const fraction = (parts[1] || '').replace(/\D/g, '').padEnd(2, '0').slice(0, 2)
  return Number(integer) * 100 + Number(fraction)
}
