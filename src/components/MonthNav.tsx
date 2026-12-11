import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addMonths, monthLabel } from '../lib/dates'
import { useMonth } from '../lib/query'

export function MonthNav({ compact = false }: { compact?: boolean }) {
  const { month, setMonth } = useMonth()
  return (
    <div className={`month-nav ${compact ? 'month-nav--compact' : ''}`}>
      <button className="icon-button" onClick={() => setMonth(addMonths(month, -1))} aria-label="Mês anterior">
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      <label className="month-nav__label">
        <span>{monthLabel(month)}</span>
        <input type="month" value={month} onChange={(event) => event.target.value && setMonth(event.target.value)} aria-label="Escolher mês" />
      </label>
      <button className="icon-button" onClick={() => setMonth(addMonths(month, 1))} aria-label="Próximo mês">
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </div>
  )
}
