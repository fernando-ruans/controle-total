import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Archive, ArrowUpRight, PencilLine, Plus, Target } from 'lucide-react'
import { api } from '../lib/api'
import { useGoals } from '../lib/query'
import { currentMonth, formatLongDate, monthsBetween } from '../lib/dates'
import { formatCurrency, formatPercent } from '../lib/money'
import type { Goal } from '../lib/types'
import { Button, ConfirmDialog, EmptyState, ErrorState, PageHeading, ProgressBar, Skeleton, useToast } from '../components/ui'
import { ContributionDrawer, GoalDrawer } from '../components/GoalDrawer'

export function GoalsPage() {
  const { data, isLoading, isError, refetch } = useGoals()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [drawer, setDrawer] = useState<{ open: boolean; goal: Goal | null }>({ open: false, goal: null })
  const [contribution, setContribution] = useState<Goal | null>(null)
  const [archive, setArchive] = useState<Goal | null>(null)
  const active = (data ?? []).filter((goal) => goal.status !== 'archived')
  const totalSaved = active.reduce((sum, goal) => sum + goal.savedCents, 0)
  const totalTarget = active.reduce((sum, goal) => sum + goal.targetCents, 0)

  const archiveGoal = useMutation({
    mutationFn: (goal: Goal) => api.archiveGoal(goal.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['goals'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      setArchive(null)
      toast('Meta arquivada.')
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Não foi possível arquivar.', 'error'),
  })

  return (
    <div className="goals-page">
      <PageHeading title="Metas" description="O que você está construindo, um aporte de cada vez." actions={<Button variant="primary" onClick={() => setDrawer({ open: true, goal: null })}><Plus size={16} /> Nova meta</Button>} />

      <section className="goals-summary" aria-label="Resumo das metas">
        <div><span>Guardado</span><strong>{formatCurrency(totalSaved)}</strong></div>
        <div><span>Objetivo total</span><strong>{formatCurrency(totalTarget)}</strong></div>
        <div><span>Progresso</span><strong>{formatPercent(totalTarget ? totalSaved / totalTarget : 0)}</strong></div>
        <p><Target size={17} aria-hidden="true" /> {active.length} {active.length === 1 ? 'meta no plano' : 'metas no plano'}</p>
      </section>

      {isLoading ? <div className="skeleton-stack"><Skeleton className="skeleton--sheet" /><Skeleton className="skeleton--sheet" /></div> : isError ? <ErrorState message="Não foi possível carregar as metas." onRetry={() => void refetch()} /> : active.length ? (
        <section className="goal-list" aria-label="Metas">
          {active.map((goal) => {
            const progress = goal.targetCents ? goal.savedCents / goal.targetCents : 0
            const remaining = Math.max(0, goal.targetCents - goal.savedCents)
            const months = goal.targetDate ? Math.max(1, monthsBetween(currentMonth(), goal.targetDate.slice(0, 7)) + 1) : null
            return (
              <article key={goal.id} className={`goal-row ${goal.status === 'completed' ? 'is-complete' : ''}`}>
                <div className="goal-row__top">
                  <div className="goal-row__title"><i style={{ background: goal.color }} /><div><h2>{goal.name}</h2><p>{goal.status === 'completed' ? 'Meta concluída' : goal.targetDate ? `Prazo em ${formatLongDate(goal.targetDate)}` : 'Sem prazo definido'}</p></div></div>
                  <div className="goal-row__actions">
                    <Button variant="secondary" size="sm" onClick={() => setContribution(goal)} disabled={goal.status === 'completed'}><ArrowUpRight size={15} /> Aporte</Button>
                    <button className="icon-button icon-button--quiet" onClick={() => setDrawer({ open: true, goal })} aria-label={`Editar ${goal.name}`}><PencilLine size={16} /></button>
                    <button className="icon-button icon-button--quiet" onClick={() => setArchive(goal)} aria-label={`Arquivar ${goal.name}`}><Archive size={16} /></button>
                  </div>
                </div>
                <div className="goal-row__bar"><ProgressBar value={progress} tone={goal.status === 'completed' ? 'positive' : 'primary'} label={`Progresso de ${goal.name}`} /></div>
                <div className="goal-row__numbers">
                  <div><span>Guardado</span><strong>{formatCurrency(goal.savedCents)}</strong></div>
                  <div><span>Falta</span><strong>{formatCurrency(remaining)}</strong></div>
                  <div><span>Alvo</span><strong>{formatCurrency(goal.targetCents)}</strong></div>
                  <div className="goal-row__percent"><strong>{formatPercent(progress)}</strong><span>{months ? `${formatCurrency(remaining / months)} por mês` : 'sem projeção mensal'}</span></div>
                </div>
                {goal.contributions.length ? <p className="goal-row__last">Último aporte: {formatCurrency(goal.contributions[0].amountCents)} em {formatLongDate(goal.contributions[0].date)}</p> : null}
              </article>
            )
          })}
        </section>
      ) : (
        <EmptyState title="Nenhuma meta ainda" description="Comece por uma reserva de emergência ou um objetivo com data para acontecer." action={<Button variant="primary" onClick={() => setDrawer({ open: true, goal: null })}>Criar primeira meta</Button>} />
      )}

      <GoalDrawer open={drawer.open} onClose={() => setDrawer({ open: false, goal: null })} goal={drawer.goal} />
      <ContributionDrawer open={Boolean(contribution)} onClose={() => setContribution(null)} goal={contribution} />
      <ConfirmDialog open={Boolean(archive)} title="Arquivar meta?" description={archive ? `“${archive.name}” deixará de aparecer nas metas ativas, mas o histórico fica guardado.` : ''} confirmLabel="Arquivar meta" onClose={() => setArchive(null)} onConfirm={() => archive && archiveGoal.mutate(archive)} busy={archiveGoal.isPending} />
      <p className="table-hint">O aporte mensal é calculado pelo tempo que resta até o prazo de cada meta.</p>
    </div>
  )
}
