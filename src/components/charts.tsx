import { formatCurrency, formatPercent } from '../lib/money'
import { monthLabel } from '../lib/dates'
import type { CategorySpend, OverviewPoint, SeriesPoint } from '../lib/types'

export function MonthlyBars({ data }: { data: SeriesPoint[] }) {
  const max = Math.max(1, ...data.flatMap((point) => [point.incomeCents, point.expenseCents]))
  return (
    <div className="bar-chart" role="img" aria-label="Receitas e despesas dos últimos seis meses">
      <div className="bar-chart__grid" aria-hidden="true"><span /><span /><span /><span /></div>
      <div className="bar-chart__groups">
        {data.map((point) => (
          <div className="bar-chart__group" key={point.month}>
            <div className="bar-chart__bars">
              <span
                className="bar-chart__bar bar-chart__bar--income"
                style={{ transform: `scaleY(${Math.max(0.015, point.incomeCents / max)})` }}
                title={`${monthLabel(point.month)}: receitas ${formatCurrency(point.incomeCents)}`}
              />
              <span
                className="bar-chart__bar bar-chart__bar--expense"
                style={{ transform: `scaleY(${Math.max(0.015, point.expenseCents / max)})` }}
                title={`${monthLabel(point.month)}: despesas ${formatCurrency(point.expenseCents)}`}
              />
            </div>
            <span className="bar-chart__label">{monthLabel(point.month, 'short').replace(' de ', ' ')}</span>
          </div>
        ))}
      </div>
      <div className="chart-legend">
        <span><i className="chart-dot chart-dot--income" /> Receitas</span>
        <span><i className="chart-dot chart-dot--expense" /> Despesas</span>
      </div>
    </div>
  )
}

export function CategorySpending({ data }: { data: CategorySpend[] }) {
  const top = data.slice(0, 6)
  if (!top.length) return <p className="muted-copy">Ainda não há despesas neste mês.</p>
  return (
    <ul className="category-bars">
      {top.map((row) => (
        <li key={row.categoryId ?? row.name}>
          <div className="category-bars__line">
            <span className="category-bars__name"><i style={{ background: row.color }} />{row.name}</span>
            <span className="category-bars__value">{formatCurrency(row.amountCents)} <em>{formatPercent(row.share)}</em></span>
          </div>
          <div className="category-bars__track"><span style={{ width: `${Math.max(2, row.share * 100)}%`, background: row.color }} /></div>
        </li>
      ))}
    </ul>
  )
}

export function OverviewBars({ data }: { data: OverviewPoint[] }) {
  const max = Math.max(1, ...data.flatMap((point) => [point.incomeCents, point.expenseCents]))
  return (
    <div className="bar-chart overview-chart" role="img" aria-label="Receitas e despesas do período selecionado">
      <div className="bar-chart__grid" aria-hidden="true"><span /><span /><span /><span /></div>
      <div className="bar-chart__groups" style={{ gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))` }}>
        {data.map((point) => (
          <div className="bar-chart__group" key={point.key}>
            <div className="bar-chart__bars">
              <span
                className="bar-chart__bar bar-chart__bar--income"
                style={{ transform: `scaleY(${point.incomeCents ? point.incomeCents / max : 0})` }}
                title={`${point.label}: receitas ${formatCurrency(point.incomeCents)}`}
              />
              <span
                className="bar-chart__bar bar-chart__bar--expense"
                style={{ transform: `scaleY(${point.expenseCents ? point.expenseCents / max : 0})` }}
                title={`${point.label}: despesas ${formatCurrency(point.expenseCents)}`}
              />
            </div>
            <span className="bar-chart__label">{point.label}</span>
          </div>
        ))}
      </div>
      <div className="chart-legend">
        <span><i className="chart-dot chart-dot--income" /> Receitas</span>
        <span><i className="chart-dot chart-dot--expense" /> Despesas</span>
      </div>
    </div>
  )
}
