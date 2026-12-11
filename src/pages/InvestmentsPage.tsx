import { useState } from 'react'
import { ArrowDownRight, ArrowUpRight, PencilLine, Plus, TrendingUp } from 'lucide-react'
import { useInvestments } from '../lib/query'
import { formatCurrency, formatPercent } from '../lib/money'
import type { Investment } from '../lib/types'
import { Button, EmptyState, ErrorState, PageHeading, Skeleton } from '../components/ui'
import { InvestmentDrawer } from '../components/InvestmentDrawer'

const classColors: Record<string, string> = {
  'Renda fixa': '#42695A',
  Ações: '#9A6A47',
  FIIs: '#716A9B',
  Fundos: '#607B91',
  Cripto: '#A47A3E',
  Outros: '#7B7D76',
}

export function InvestmentsPage() {
  const { data, isLoading, isError, refetch } = useInvestments()
  const [drawer, setDrawer] = useState<{ open: boolean; investment: Investment | null }>({ open: false, investment: null })
  const invested = (data ?? []).reduce((sum, item) => sum + item.investedCents, 0)
  const current = (data ?? []).reduce((sum, item) => sum + item.currentValueCents, 0)
  const result = current - invested
  const rate = invested ? result / invested : 0
  const classes = [...new Set((data ?? []).map((item) => item.assetClass))]
  const allocation = classes.map((name) => ({ name, value: (data ?? []).filter((item) => item.assetClass === name).reduce((sum, item) => sum + item.currentValueCents, 0) })).filter((item) => item.value > 0)

  return (
    <div className="investments-page">
      <PageHeading title="Investimentos" description="O que você já construiu, com valores atualizados por você." actions={<Button variant="primary" onClick={() => setDrawer({ open: true, investment: null })}><Plus size={16} /> Novo investimento</Button>} />

      <section className="investment-summary" aria-label="Resumo do portfólio">
        <div className="investment-summary__main"><span>Valor atual</span><strong>{formatCurrency(current)}</strong><p>Investido {formatCurrency(invested)}</p></div>
        <div className="investment-summary__result"><span>Resultado</span><strong className={result >= 0 ? 'is-positive' : 'is-negative'}>{result >= 0 ? '+' : ''}{formatCurrency(result)}</strong><p>{result >= 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />} {formatPercent(rate, 1)}</p></div>
        <div className="investment-summary__classes">
          <span>Distribuição</span>
          <div className="allocation-bar">{allocation.map((item) => <i key={item.name} style={{ width: `${current ? item.value / current * 100 : 0}%`, background: classColors[item.name] ?? '#7B7D76' }} title={`${item.name}: ${formatCurrency(item.value)}`} />)}</div>
          <div className="allocation-legend">{allocation.map((item) => <span key={item.name}><i style={{ background: classColors[item.name] ?? '#7B7D76' }} />{item.name}</span>)}</div>
        </div>
      </section>

      {isLoading ? <div className="skeleton-stack"><Skeleton className="skeleton--sheet" /><Skeleton className="skeleton--sheet" /></div> : isError ? <ErrorState message="Não foi possível carregar os investimentos." onRetry={() => void refetch()} /> : data?.length ? (
        <section className="ledger-sheet investment-sheet" aria-labelledby="portfolio-heading">
          <header className="sheet-heading sheet-heading--padded"><div><h2 id="portfolio-heading">Seu portfólio</h2><p>Atualize o valor atual quando quiser.</p></div><TrendingUp size={20} aria-hidden="true" /></header>
          <div className="investment-table">
            <div className="investment-table__head"><span>Ativo</span><span>Classe</span><span>Investido</span><span>Atual</span><span>Resultado</span><span /></div>
            {data.map((item) => {
              const itemResult = item.currentValueCents - item.investedCents
              return (
                <div className="investment-row" key={item.id}>
                  <div className="investment-row__name"><strong>{item.name}</strong><small>{item.institution ?? 'Sem instituição'}</small></div>
                  <span className="investment-row__class"><i style={{ background: classColors[item.assetClass] ?? '#7B7D76' }} />{item.assetClass}</span>
                  <span className="investment-row__money investment-row__money--invested" data-label="Investido">{formatCurrency(item.investedCents)}</span>
                  <span className="investment-row__money investment-row__money--current" data-label="Atual">{formatCurrency(item.currentValueCents)}</span>
                  <span className={`investment-row__result ${itemResult >= 0 ? 'is-positive' : 'is-negative'}`} data-label="Resultado">{itemResult >= 0 ? '+' : ''}{formatCurrency(itemResult)}<small>{formatPercent(item.investedCents ? itemResult / item.investedCents : 0, 1)}</small></span>
                  <button className="icon-button icon-button--quiet" onClick={() => setDrawer({ open: true, investment: item })} aria-label={`Editar ${item.name}`}><PencilLine size={16} /></button>
                </div>
              )
            })}
          </div>
        </section>
      ) : (
        <EmptyState title="Seu portfólio começa com um ativo" description="Registre o valor investido e o valor atual para acompanhar o resultado." action={<Button variant="primary" onClick={() => setDrawer({ open: true, investment: null })}>Adicionar investimento</Button>} />
      )}

      <InvestmentDrawer open={drawer.open} onClose={() => setDrawer({ open: false, investment: null })} investment={drawer.investment} />
      <p className="table-hint">Os investimentos não alteram o saldo mensal. Eles são um retrato separado do seu patrimônio.</p>
    </div>
  )
}
