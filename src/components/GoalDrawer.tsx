import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { Goal } from '../lib/types'
import { todayIso } from '../lib/dates'
import { Button, Field, MoneyInput, Sheet, useToast } from './ui'

export function GoalDrawer({ open, onClose, goal }: { open: boolean; onClose: () => void; goal?: Goal | null }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [target, setTarget] = useState(0)
  const [date, setDate] = useState('')
  const [initial, setInitial] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(goal?.name ?? '')
    setTarget(goal?.targetCents ?? 0)
    setDate(goal?.targetDate ?? '')
    setInitial(0)
  }, [goal, open])

  const save = async () => {
    if (!name.trim() || target <= 0) {
      toast('Dê um nome e informe o valor-alvo.', 'error')
      return
    }
    setBusy(true)
    try {
      if (goal) {
        await api.updateGoal(goal.id, { name: name.trim(), targetCents: target, targetDate: date || null })
        toast('Meta atualizada.')
      } else {
        await api.createGoal({ name: name.trim(), targetCents: target, targetDate: date || null, initialCents: initial || undefined })
        toast('Meta criada.')
      }
      void queryClient.invalidateQueries({ queryKey: ['goals'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      onClose()
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Não foi possível salvar.', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={goal ? 'Editar meta' : 'Nova meta'}
      description="Uma meta clara transforma o que sobra em um plano."
      footer={<><span className="footer-spacer" /><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={() => void save()} disabled={busy}>{busy ? 'Salvando…' : goal ? 'Salvar meta' : 'Criar meta'}</Button></>}
    >
      <div className="form-grid">
        <Field label="Nome da meta" className="form-grid__full" htmlFor="goal-name"><input id="goal-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Reserva de emergência" autoFocus /></Field>
        <Field label="Valor-alvo" className="form-grid__full"><MoneyInput value={target} onChange={setTarget} label="Valor-alvo" /></Field>
        <Field label="Prazo" htmlFor="goal-date" hint="Opcional"><input id="goal-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
        {!goal ? <Field label="Já guardado" htmlFor="goal-initial" hint="Opcional"><div className="field-money"><MoneyInput value={initial} onChange={setInitial} label="Valor já guardado" /></div></Field> : null}
      </div>
    </Sheet>
  )
}

export function ContributionDrawer({ open, onClose, goal }: { open: boolean; onClose: () => void; goal: Goal | null }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState(0)
  const [date, setDate] = useState(todayIso())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setAmount(0)
      setDate(todayIso())
      setNote('')
    }
  }, [open])

  const save = async () => {
    if (!goal || amount <= 0) {
      toast('Informe um valor para o aporte.', 'error')
      return
    }
    setBusy(true)
    try {
      await api.addContribution(goal.id, amount, date, note || null)
      void queryClient.invalidateQueries({ queryKey: ['goals'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast('Aporte registrado.')
      onClose()
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Não foi possível registrar.', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Registrar aporte"
      description={goal ? `Some no progresso de “${goal.name}”.` : ''}
      footer={<><span className="footer-spacer" /><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={() => void save()} disabled={busy}>{busy ? 'Salvando…' : 'Registrar aporte'}</Button></>}
    >
      <div className="form-grid">
        <Field label="Valor do aporte" className="form-grid__full"><MoneyInput value={amount} onChange={setAmount} autoFocus label="Valor do aporte" /></Field>
        <Field label="Data" htmlFor="contribution-date"><input id="contribution-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
        <Field label="Observação" htmlFor="contribution-note" hint="Opcional"><input id="contribution-note" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ex.: 13º salário" /></Field>
      </div>
    </Sheet>
  )
}
