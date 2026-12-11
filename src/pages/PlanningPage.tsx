import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, CreditCard, PencilLine, Plus, Repeat2, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { useBootstrap, useBudgets, useInstallments, useMonth, useRules } from '../lib/query'
import { addMonths, addMonthsToDate, monthLabel } from '../lib/dates'
import { formatCurrency, formatPercent } from '../lib/money'
import type { InstallmentPlan, RecurringRule } from '../lib/types'
import { Button, ConfirmDialog, EmptyState, ErrorState, MoneyInput, PageHeading, ProgressBar, Segmented, Skeleton, useToast } from '../components/ui'
import { InstallmentDrawer, RuleDrawer } from '../components/PlanningDrawers'

type Tab = 'budgets' | 'fixed' | 'installments'

function BudgetLimitInput({ value, label, onSave }: { value: number; label: string; onSave: (cents: number) => void }) {
  const [cents, setCents] = useState(value)
  useEffect(() => setCents(value), [value])
  return (
    <div className="budget-limit" onBlur={() => { if (cents !== value) onSave(cents) }} onKeyDown={(event) => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur() }}>
      <MoneyInput value={cents} onChange={setCents} label={`Limite de ${label}`} />
    </div>
  )
}

export function PlanningPage() {
  const { month } = useMonth()
  const { data: bootstrap } = useBootstrap()
  const budgets = useBudgets(month)
  const rules = useRules()
  const plans = useInstallments()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Tab>('budgets')
  const [ruleDrawer, setRuleDrawer] = useState<{ open: boolean; rule: RecurringRule | null }>({ open: false, rule: null })
  const [planDrawer, setPlanDrawer] = useState(false)
  const [deletePlan, setDeletePlan] = useState<InstallmentPlan | null>(null)

  const budgetRows = budgets.data?.rows ?? []
  const budgetTotal = budgetRows.reduce((sum, row) => sum + row.limitCents, 0)
  const spentTotal = budgetRows.reduce((sum, row) => sum + row.spentCents, 0)
  const fixedTotal = (rules.data ?? []).filter((rule) => rule.active && rule.type === 'expense').reduce((sum, rule) => sum + rule.amountCents, 0)
  const openInstallments = (plans.data ?? []).reduce((sum, plan) => sum + plan.pendingCents, 0)

  const saveBudget = useMutation({
    mutationFn: ({ categoryId, cents }: { categoryId: string; cents: number }) => api.setBudget(categoryId, month, cents),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['budgets'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Não foi possível salvar o orçamento.', 'error'),
  })

  const copyPrevious = useMutation({
    mutationFn: async () => {
      const previous = await api.getBudgets(addMonths(month, -1))
      for (const row of previous.rows) {
        if (row.limitCents > 0) await api.setBudget(row.categoryId, month, row.limitCents)
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['budgets'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast('Orçamento do mês anterior copiado.')
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Não foi possível copiar.', 'error'),
  })

  const toggleRule = useMutation({
    mutationFn: (rule: RecurringRule) => api.updateRule(rule.id, { active: !rule.active }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['rules'] })
      toast('Conta fixa atualizada.')
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Não foi possível atualizar.', 'error'),
  })

  const removePlan = useMutation({
    mutationFn: (plan: InstallmentPlan) => api.deleteInstallments(plan.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['installments'] })
      void queryClient.invalidateQueries({ queryKey: ['transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      setDeletePlan(null)
      toast('Parcelamento removido.')
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Não foi possível remover.', 'error'),
  })

  const actions = tab === 'budgets'
    ? <Button variant="secondary" onClick={() => copyPrevious.mutate()} disabled={copyPrevious.isPending}>Copiar mês anterior</Button>
    : tab === 'fixed'
      ? <Button variant="primary" onClick={() => setRuleDrawer({ open: true, rule: null })}><Plus size={16} /> Conta fixa</Button>
      : <Button variant="primary" onClick={() => setPlanDrawer(true)}><Plus size={16} /> Parcelamento</Button>

  return (
    <div className="planning-page">
      <PageHeading title="Planejamento" description={`O que já está previsto para ${monthLabel(month)} e para os próximos meses.`} actions={actions} />
      <Segmented
        value={tab}
        ariaLabel="Áreas do planejamento"
        options={[
          { value: 'budgets', label: 'Orçamentos' },
          { value: 'fixed', label: 'Contas fixas' },
          { value: 'installments', label: 'Parcelamentos' },
        ]}
        onChange={setTab}
      />

      {tab === 'budgets' ? (
        <section className="ledger-sheet planning-sheet" aria-labelledby="budget-heading">
          <header className="sheet-heading sheet-heading--padded">
            <div><h2 id="budget-heading">Limites por categoria</h2><p>O gasto inclui as despesas pagas e as que ainda estão em aberto.</p></div>
            <div className="planning-total"><span>Gasto no mês</span><strong>{formatCurrency(spentTotal)}</strong><small>de {formatCurrency(budgetTotal)}</small></div>
          </header>
          {budgetTotal ? <div className="budget-overall"><ProgressBar value={spentTotal / budgetTotal} tone={spentTotal > budgetTotal ? 'negative' : spentTotal / budgetTotal > 0.8 ? 'warning' : 'positive'} label="Orçamento total" /><span>{formatPercent(budgetTotal ? spentTotal / budgetTotal : 0)} usado</span></div> : null}
          {budgets.isLoading ? (
            <div className="tx-loading"><Skeleton /><Skeleton /><Skeleton /></div>
          ) : budgets.isError ? (
            <ErrorState message="Não foi possível carregar os orçamentos." onRetry={() => void budgets.refetch()} />
          ) : (
            <ul className="budget-list">
              {budgetRows.map((row) => {
                const ratio = row.limitCents ? row.spentCents / row.limitCents : 0
                return (
                  <li key={row.categoryId} className="budget-row">
                    <div className="budget-row__name"><i style={{ background: row.categoryColor }} /><span><strong>{row.categoryName}</strong><small>{row.limitCents ? `${formatPercent(ratio)} do limite` : 'Sem limite definido'}</small></span></div>
                    <div className="budget-row__progress">
                      <ProgressBar value={row.limitCents ? Math.min(1, ratio) : 0} tone={!row.limitCents ? 'primary' : ratio > 1 ? 'negative' : ratio >= 0.8 ? 'warning' : 'positive'} label={`Orçamento de ${row.categoryName}`} />
                      <span>{formatCurrency(row.spentCents)}{row.limitCents ? ` de ${formatCurrency(row.limitCents)}` : ' gasto'}</span>
                    </div>
                    <BudgetLimitInput value={row.limitCents} label={row.categoryName} onSave={(cents) => saveBudget.mutate({ categoryId: row.categoryId, cents })} />
                  </li>
                )
              })}
            </ul>
          )}
          <p className="sheet-note">Pressione Enter ou saia do campo para salvar o limite.</p>
        </section>
      ) : null}

      {tab === 'fixed' ? (
        <section className="ledger-sheet planning-sheet" aria-labelledby="fixed-heading">
          <header className="sheet-heading sheet-heading--padded">
            <div><h2 id="fixed-heading">Contas que se repetem</h2><p>Ao abrir um mês, as contas ativas são criadas em aberto. Nada é duplicado.</p></div>
            <div className="planning-total"><span>Previsto por mês</span><strong>{formatCurrency(fixedTotal)}</strong></div>
          </header>
          {rules.isLoading ? <div className="tx-loading"><Skeleton /><Skeleton /></div> : rules.isError ? <ErrorState message="Não foi possível carregar as contas fixas." onRetry={() => void rules.refetch()} /> : rules.data?.length ? (
            <ul className="fixed-list">
              {rules.data.map((rule) => (
                <li key={rule.id} className={`fixed-row ${!rule.active ? 'is-inactive' : ''}`}>
                  <span className="fixed-row__icon"><Repeat2 size={17} aria-hidden="true" /></span>
                  <span className="fixed-row__desc"><strong>{rule.description}</strong><small>Dia {rule.dayOfMonth} · {rule.categoryName ?? 'Sem categoria'}{rule.account ? ` · ${rule.account}` : ''}</small></span>
                  <span className="fixed-row__period">{rule.endMonth ? `até ${monthLabel(rule.endMonth, 'short')}` : 'sem fim'}</span>
                  <span className="fixed-row__amount">{formatCurrency(rule.amountCents)}</span>
                  <button className={`switch ${rule.active ? 'is-on' : ''}`} role="switch" aria-checked={rule.active} aria-label={`${rule.active ? 'Desativar' : 'Ativar'} ${rule.description}`} onClick={() => toggleRule.mutate(rule)}><span /></button>
                  <button className="icon-button icon-button--quiet" onClick={() => setRuleDrawer({ open: true, rule })} aria-label={`Editar ${rule.description}`}><PencilLine size={16} /></button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Nenhuma conta fixa" description="Aluguel, internet e assinaturas podem entrar sozinhos todos os meses." action={<Button variant="primary" onClick={() => setRuleDrawer({ open: true, rule: null })}>Criar conta fixa</Button>} />
          )}
        </section>
      ) : null}

      {tab === 'installments' ? (
        <section className="ledger-sheet planning-sheet" aria-labelledby="installment-heading">
          <header className="sheet-heading sheet-heading--padded">
            <div><h2 id="installment-heading">Compras parceladas</h2><p>Veja o que ainda falta pagar e quando o compromisso termina.</p></div>
            <div className="planning-total"><span>Ainda a pagar</span><strong>{formatCurrency(openInstallments)}</strong></div>
          </header>
          {plans.isLoading ? <div className="tx-loading"><Skeleton /><Skeleton /></div> : plans.isError ? <ErrorState message="Não foi possível carregar os parcelamentos." onRetry={() => void plans.refetch()} /> : plans.data?.length ? (
            <ul className="installment-list">
              {plans.data.map((plan) => {
                const endDate = addMonthsToDate(plan.firstDate, plan.installments - 1)
                const progress = plan.paidCount / plan.installments
                return (
                  <li key={plan.id} className="installment-row">
                    <span className="fixed-row__icon"><CreditCard size={17} aria-hidden="true" /></span>
                    <div className="installment-row__desc"><strong>{plan.description}</strong><small>{plan.categoryName ?? 'Sem categoria'} · {plan.installments}x · termina em {monthLabel(endDate.slice(0, 7), 'short')}</small><ProgressBar value={progress} tone="primary" label={`Progresso de ${plan.description}`} /></div>
                    <div className="installment-row__numbers"><strong>{formatCurrency(plan.totalAmountCents)}</strong><span>{plan.paidCount} de {plan.installments} pagas</span></div>
                    <div className="installment-row__pending"><span>Ainda a pagar</span><strong>{formatCurrency(plan.pendingCents)}</strong></div>
                    <button className="icon-button icon-button--quiet" onClick={() => setDeletePlan(plan)} aria-label={`Excluir ${plan.description}`}><Trash2 size={16} /></button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <EmptyState title="Nenhum parcelamento" description="Registre uma compra e o app distribui as parcelas pelos próximos meses." action={<Button variant="primary" onClick={() => setPlanDrawer(true)}>Criar parcelamento</Button>} />
          )}
          <p className="sheet-note"><CalendarClock size={14} aria-hidden="true" /> Ao excluir, apenas as parcelas em aberto são removidas. O histórico pago permanece.</p>
        </section>
      ) : null}

      <RuleDrawer open={ruleDrawer.open} onClose={() => setRuleDrawer({ open: false, rule: null })} month={month} categories={bootstrap?.categories ?? []} rule={ruleDrawer.rule} />
      <InstallmentDrawer open={planDrawer} onClose={() => setPlanDrawer(false)} month={month} categories={bootstrap?.categories ?? []} />
      <ConfirmDialog
        open={Boolean(deletePlan)}
        title="Excluir parcelamento?"
        description={deletePlan ? `As parcelas em aberto de “${deletePlan.description}” serão removidas.` : ''}
        confirmLabel="Remover parcelas futuras"
        onClose={() => setDeletePlan(null)}
        onConfirm={() => deletePlan && removePlan.mutate(deletePlan)}
        busy={removePlan.isPending}
      />
    </div>
  )
}
