import { Link } from 'react-router-dom'
import { ArrowRight, CircleCheck, Clock3 } from 'lucide-react'
import { useDashboard, useMonth, pathWithMonth } from '../lib/query'
import { formatCurrency, formatPercent } from '../lib/money'
import { formatDate, monthLabel, monthName } from '../lib/dates'
import { CategorySpending, MonthlyBars } from '../components/charts'
import { Button, ErrorState, ProgressBar, Skeleton, StatusBadge } from '../components/ui'
import { useAppUi } from '../components/AppUi'

export function DashboardPage() {
  const { month } = useMonth()
  const { data, isLoading, isError, refetch } = useDashboard(month)
  const { openTransaction } = useAppUi()

  if (isLoading) {
    return (
      <div className="dashboard-loading">
        <Skeleton className="skeleton--title" />
        <Skeleton className="skeleton--balance" />
        <div className="two-sheets"><Skeleton className="skeleton--sheet" /><Skeleton className="skeleton--sheet" /></div>
      </div>
    )
  }
  if (isError || !data) return <ErrorState message="Não foi possível carregar este mês." onRetry={() => void refetch()} />

  const { summary, series, categories, pending, budget, goals, investments } = data
  const hasMovement = summary.incomeCents > 0 || summary.expenseCents > 0
  const budgetRatio = budget.budgetedCents ? budget.spentCents / budget.budgetedCents : 0
  const investmentResult = investments.currentCents - investments.investedCents
  const investmentRate = investments.investedCents ? investmentResult / investments.investedCents : 0

  return (
    <div className="dashboard-page">
      <header className="dashboard-heading">
        <div>
          <p className="page-kicker">{monthName(month)}, {monthLabel(month).split(' ').at(-1)}</p>
          <h1>{hasMovement ? 'Seu mês em uma página.' : 'Seu mês começa aqui.'}</h1>
        </div>
        <div className="dashboard-heading__aside">
          <span>Visão de {monthLabel(month)}</span>
          <Link to={`/panorama?ano=${month.slice(0, 4)}`} className="text-link">Panorama do ano <ArrowRight size={14} /></Link>
        </div>
      </header>

      {!hasMovement ? (
        <section className="onboard-sheet">
          <div>
            <h2>Registre a primeira entrada do mês</h2>
            <p>Comece pela renda. Depois, acrescente as contas que já aconteceram e as que ainda vão vencer.</p>
          </div>
          <Button variant="primary" onClick={() => openTransaction()}>Adicionar primeiro lançamento</Button>
          <ol className="onboard-steps">
            <li><span>1</span> Registre a renda</li>
            <li><span>2</span> Lance as despesas</li>
            <li><span>3</span> Defina um orçamento</li>
          </ol>
        </section>
      ) : (
        <>
          <section className="dashboard-hero" aria-label="Resumo do mês">
            <div className="balance-block">
              <p className="label">Saldo previsto</p>
              <p className={`balance ${summary.balanceCents < 0 ? 'is-negative' : ''}`}>{formatCurrency(summary.balanceCents)}</p>
              <p className="balance-note">
                {summary.realizedBalanceCents >= 0 ? 'Já realizado' : 'Realizado até agora'}: <strong>{formatCurrency(summary.realizedBalanceCents)}</strong>
              </p>
            </div>
            <dl className="metric-strip">
              <div><dt>Receitas</dt><dd>{formatCurrency(summary.incomeCents)}</dd></div>
              <div><dt>Despesas</dt><dd>{formatCurrency(summary.expenseCents)}</dd></div>
              <div><dt>Em aberto</dt><dd className={summary.pendingCount ? 'is-warning' : ''}>{formatCurrency(summary.pendingExpenseCents)} <small>{summary.pendingCount} {summary.pendingCount === 1 ? 'conta' : 'contas'}</small></dd></div>
              <div><dt>Economia</dt><dd className={summary.savingsRate < 0 ? 'is-negative' : ''}>{formatPercent(summary.savingsRate)}</dd></div>
            </dl>
          </section>

          <div className="dashboard-main-grid">
            <section className="sheet sheet--wide" aria-labelledby="rhythm-title">
              <header className="sheet-heading">
                <div><h2 id="rhythm-title">Ritmo dos últimos meses</h2><p>Receitas e despesas, sem esconder os meses difíceis.</p></div>
              </header>
              <MonthlyBars data={series} />
            </section>
            <section className="sheet" aria-labelledby="categories-title">
              <header className="sheet-heading">
                <div><h2 id="categories-title">Para onde foi o dinheiro</h2><p>Maiores despesas de {monthLabel(month)}.</p></div>
              </header>
              <CategorySpending data={categories} />
            </section>
          </div>

          <div className="dashboard-lower-grid">
            <section className="sheet pending-sheet" aria-labelledby="pending-title">
              <header className="sheet-heading">
                <div><h2 id="pending-title">Ainda em aberto</h2><p>O que pede atenção antes do mês fechar.</p></div>
                <Link to={pathWithMonth('/lancamentos', month)} className="text-link">Ver lançamentos <ArrowRight size={15} /></Link>
              </header>
              {pending.length ? (
                <ul className="ledger-list ledger-list--compact">
                  {pending.slice(0, 5).map((item) => (
                    <li key={item.id}>
                      <button className="ledger-list__row" onClick={() => openTransaction(item)}>
                        <span className="ledger-list__date">{formatDate(item.date)}</span>
                        <span className="ledger-list__desc"><strong>{item.description}</strong><small>{item.categoryName ?? 'Sem categoria'}</small></span>
                        <span className="ledger-list__amount">{formatCurrency(item.amountCents)}</span>
                        <StatusBadge status={item.status} date={item.date} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="all-clear"><CircleCheck size={20} aria-hidden="true" /><span>Nada em aberto. O mês está quitado.</span></div>
              )}
            </section>

            <div className="read-column">
              <section className="read-block" aria-labelledby="budget-title">
                <div className="read-block__heading">
                  <h2 id="budget-title">Orçamento</h2>
                  <Link to={pathWithMonth('/planejamento', month)} className="text-link">Ajustar <ArrowRight size={14} /></Link>
                </div>
                {budget.budgetedCents ? (
                  <>
                    <div className="read-block__numbers"><strong>{formatCurrency(budget.spentCents)}</strong><span>de {formatCurrency(budget.budgetedCents)}</span></div>
                    <ProgressBar value={budgetRatio} tone={budgetRatio > 1 ? 'negative' : budgetRatio >= 0.8 ? 'warning' : 'positive'} label="Uso do orçamento" />
                    <p className="read-block__note">{budgetRatio > 1 ? `${formatPercent(budgetRatio - 1)} acima do limite.` : `${formatPercent(1 - budgetRatio)} ainda disponível.`}</p>
                  </>
                ) : (
                  <p className="muted-copy">Defina limites por categoria para ver o mês com mais previsibilidade.</p>
                )}
              </section>

              <section className="read-block" aria-labelledby="goals-title">
                <div className="read-block__heading">
                  <h2 id="goals-title">Metas</h2>
                  <Link to={pathWithMonth('/metas', month)} className="text-link">Ver todas <ArrowRight size={14} /></Link>
                </div>
                {goals.top.length ? (
                  <ul className="mini-goals">
                    {goals.top.map((goal) => (
                      <li key={goal.id}>
                        <span>{goal.name}</span>
                        <strong>{formatPercent(Math.min(1, goal.savedCents / goal.targetCents))}</strong>
                        <ProgressBar value={goal.savedCents / goal.targetCents} tone="primary" label={`Progresso de ${goal.name}`} />
                      </li>
                    ))}
                  </ul>
                ) : <p className="muted-copy">Nenhuma meta ativa.</p>}
              </section>

              <section className="read-block read-block--last" aria-labelledby="investments-title">
                <div className="read-block__heading">
                  <h2 id="investments-title">Investimentos</h2>
                  <Link to={pathWithMonth('/investimentos', month)} className="text-link">Abrir <ArrowRight size={14} /></Link>
                </div>
                {investments.currentCents ? (
                  <div className="investment-read">
                    <strong>{formatCurrency(investments.currentCents)}</strong>
                    <span className={investmentResult >= 0 ? 'is-positive' : 'is-negative'}>{investmentResult >= 0 ? '+' : ''}{formatCurrency(investmentResult)} <em>{formatPercent(investmentRate, 1)}</em></span>
                  </div>
                ) : <p className="muted-copy">Cadastre seus aportes para acompanhar o total.</p>}
              </section>
            </div>
          </div>
        </>
      )}

      <section className="month-footnote">
        <Clock3 size={15} aria-hidden="true" />
        <span>Saldo previsto inclui lançamentos em aberto. Saldo realizado considera apenas os pagos.</span>
      </section>
    </div>
  )
}
