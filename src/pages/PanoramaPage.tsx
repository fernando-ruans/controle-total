import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react'
import { currentMonth, monthName } from '../lib/dates'
import { formatCurrency, formatPercent } from '../lib/money'
import { useMonth, useOverview } from '../lib/query'
import type { OverviewData } from '../lib/types'
import { CategorySpending, OverviewBars } from '../components/charts'
import { ErrorState, PageHeading, Skeleton } from '../components/ui'

function delta(value: number, previous: number): number {
  if (!previous) return 0
  return (value - previous) / Math.abs(previous)
}

function DeltaLine({ value, previous, invert = false }: { value: number; previous: number; invert?: boolean }) {
  const difference = value - previous
  const positive = invert ? difference <= 0 : difference >= 0
  return (
    <span className={positive ? 'is-positive' : 'is-negative'}>
      {positive ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
      {difference >= 0 ? '+' : ''}{formatCurrency(difference)}
      {previous ? <em>{formatPercent(delta(value, previous), 1)}</em> : <em>sem base</em>}
    </span>
  )
}

function ComparisonCard({ data }: { data: OverviewData }) {
  const previous = data.previousYear
  if (!previous || !previous.hasData) {
    return (
      <div className="comparison comparison--empty">
        <h2>Comparação anual</h2>
        <p>Assim que houver lançamentos de {data.year ? data.year - 1 : 'outro ano'}, a comparação aparece aqui.</p>
      </div>
    )
  }
  return (
    <section className="comparison" aria-labelledby="comparison-title">
      <div className="read-block__heading"><h2 id="comparison-title">Comparado a {previous.year}</h2><span className="comparison__base">base do ano anterior</span></div>
      <ul className="comparison__list">
        <li><span>Receitas</span><strong>{formatCurrency(data.summary.incomeCents)}</strong><DeltaLine value={data.summary.incomeCents} previous={previous.incomeCents} /></li>
        <li><span>Despesas</span><strong>{formatCurrency(data.summary.expenseCents)}</strong><DeltaLine value={data.summary.expenseCents} previous={previous.expenseCents} invert /></li>
        <li><span>Saldo</span><strong>{formatCurrency(data.summary.balanceCents)}</strong><DeltaLine value={data.summary.balanceCents} previous={previous.balanceCents} /></li>
      </ul>
      <p className="comparison__note">Em {previous.year}: {formatCurrency(previous.balanceCents)} de saldo e {formatPercent(previous.savingsRate)} de economia.</p>
    </section>
  )
}

export function PanoramaPage() {
  const { month } = useMonth()
  const [params, setParams] = useSearchParams()
  const yearParam = params.get('ano')
  const currentYear = Number(currentMonth().slice(0, 4))
  const initialPeriod = yearParam === 'all' ? 'all' : Number(yearParam) || currentYear
  const [period, setPeriod] = useState<number | 'all'>(initialPeriod)
  const { data, isLoading, isError, refetch } = useOverview(period)
  const years = useMemo(() => {
    const list = data?.availableYears ?? [currentYear]
    return list.includes(currentYear) ? list : [currentYear, ...list]
  }, [currentYear, data?.availableYears])

  const changePeriod = (value: string) => {
    const next: number | 'all' = value === 'all' ? 'all' : Number(value)
    setPeriod(next)
    const nextParams = new URLSearchParams(params)
    nextParams.set('ano', String(next))
    setParams(nextParams, { replace: true })
  }

  if (isLoading) {
    return <div className="panorama-loading"><Skeleton className="skeleton--title" /><Skeleton className="skeleton--balance" /><div className="two-sheets"><Skeleton className="skeleton--sheet" /><Skeleton className="skeleton--sheet" /></div></div>
  }
  if (isError || !data) return <ErrorState message="Não foi possível carregar o panorama." onRetry={() => void refetch()} />

  const periodLabel = data.scope === 'all' ? 'Todo o período' : String(data.year)
  const hasData = data.summary.incomeCents > 0 || data.summary.expenseCents > 0

  return (
    <div className="panorama-page">
      <PageHeading
        title="Panorama"
        description="A visão larga do que entrou, saiu e sobrou ao longo do tempo."
        actions={<label className="period-select"><span>Período</span><select value={String(period)} onChange={(event) => changePeriod(event.target.value)} aria-label="Período do panorama"><option value="all">Todo o período</option>{years.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>}
      />

      <section className="panorama-summary" aria-label={`Resumo de ${periodLabel}`}>
        <div className="panorama-summary__balance"><span>Saldo do período</span><strong className={data.summary.balanceCents < 0 ? 'is-negative' : ''}>{formatCurrency(data.summary.balanceCents)}</strong><p>{periodLabel} · {hasData ? 'com dados lançados' : 'sem lançamentos'}</p></div>
        <div><span>Receitas</span><strong>{formatCurrency(data.summary.incomeCents)}</strong></div>
        <div><span>Despesas</span><strong>{formatCurrency(data.summary.expenseCents)}</strong></div>
        <div><span>Economia</span><strong className={data.summary.savingsRate < 0 ? 'is-negative' : ''}>{formatPercent(data.summary.savingsRate)}</strong></div>
        <div><span>Em aberto</span><strong className={data.summary.pendingCount ? 'is-warning' : ''}>{formatCurrency(data.summary.pendingExpenseCents)}</strong><small>{data.summary.pendingCount} {data.summary.pendingCount === 1 ? 'conta' : 'contas'}</small></div>
      </section>

      {!hasData ? (
        <section className="panorama-empty-sheet">
          <h2>Esse período ainda está em branco</h2>
          <p>Adicione lançamentos no mês para o panorama começar a mostrar o ano inteiro.</p>
          <Link to={`/?mes=${month}`} className="button button--primary">Ir para o mês <ArrowRight size={16} /></Link>
        </section>
      ) : (
        <>
          <div className="panorama-main-grid">
            <section className="sheet panorama-chart-sheet">
              <header className="sheet-heading"><div><h2>{data.scope === 'all' ? 'Ano a ano' : `Ritmo de ${data.year}`}</h2><p>Receitas e despesas em cada {data.scope === 'all' ? 'ano' : 'mês'} do período.</p></div><span className="chart-total">Saldo {formatCurrency(data.summary.balanceCents)}</span></header>
              <OverviewBars data={data.series} />
            </section>
            <section className="sheet panorama-category-sheet">
              <header className="sheet-heading"><div><h2>Onde o dinheiro foi</h2><p>Despesas por categoria em {periodLabel}.</p></div></header>
              <CategorySpending data={data.categories} />
            </section>
          </div>

          <div className="panorama-lower-grid">
            <section className="ledger-sheet panorama-months">
              <header className="sheet-heading sheet-heading--padded"><div><h2>{data.scope === 'all' ? 'Resumo por ano' : 'Os doze meses'}</h2><p>{data.scope === 'all' ? 'Clique em um ano para abrir o detalhe.' : 'Clique em um mês para voltar ao controle mensal.'}</p></div></header>
              <div className="overview-table">
                <div className="overview-table__head"><span>{data.scope === 'all' ? 'Ano' : 'Mês'}</span><span>Receitas</span><span>Despesas</span><span>Saldo</span><span>Economia</span></div>
                {data.scope === 'all' ? data.series.slice().reverse().map((point) => {
                  const balance = point.incomeCents - point.expenseCents
                  return <button key={point.key} className="overview-row" onClick={() => changePeriod(point.label)}><span className="overview-row__label">{point.label}</span><span className="overview-row__income" data-label="Receitas">{formatCurrency(point.incomeCents)}</span><span className="overview-row__expense" data-label="Despesas">{formatCurrency(point.expenseCents)}</span><strong className={`overview-row__balance ${balance < 0 ? 'is-negative' : ''}`} data-label="Saldo">{formatCurrency(balance)}</strong><span className="overview-row__rate" data-label="Economia">{formatPercent(point.incomeCents ? balance / point.incomeCents : 0)}</span></button>
                }) : data.months.map((item) => (
                  <Link key={item.month} to={`/?mes=${item.month}`} className={`overview-row ${!item.hasData ? 'is-empty' : ''}`}>
                    <span className="overview-row__label">{monthName(item.month)}</span><span className="overview-row__income" data-label="Receitas">{formatCurrency(item.incomeCents)}</span><span className="overview-row__expense" data-label="Despesas">{formatCurrency(item.expenseCents)}</span><strong className={`overview-row__balance ${item.balanceCents < 0 ? 'is-negative' : ''}`} data-label="Saldo">{item.hasData ? formatCurrency(item.balanceCents) : '—'}</strong><span className="overview-row__rate" data-label="Economia">{item.hasData ? formatPercent(item.savingsRate) : '—'}</span>
                  </Link>
                ))}
              </div>
            </section>
            <div className="panorama-side">
              {data.scope === 'year' ? <ComparisonCard data={data} /> : null}
              <section className="read-block panorama-note-block">
                <div className="read-block__heading"><h2>Como ler este panorama</h2></div>
                <p className="muted-copy">O saldo do período usa as despesas em aberto. A economia é o saldo dividido pelas receitas do período.</p>
                <Link to={`/?mes=${month}`} className="text-link">Voltar ao mês <ArrowRight size={14} /></Link>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
