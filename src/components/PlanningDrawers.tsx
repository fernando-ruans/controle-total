import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import type { Category, RecurringRule } from '../lib/types'
import { dateForMonthDay, monthLabel, todayIso } from '../lib/dates'
import { Button, ConfirmDialog, Field, MoneyInput, Segmented, Sheet, useToast } from './ui'

export function RuleDrawer({
  open,
  onClose,
  month,
  categories,
  rule,
}: {
  open: boolean
  onClose: () => void
  month: string
  categories: Category[]
  rule?: RecurringRule | null
}) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [type, setType] = useState<'income' | 'expense'>('expense')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState(0)
  const [categoryId, setCategoryId] = useState('')
  const [day, setDay] = useState(5)
  const [startMonth, setStartMonth] = useState(month)
  const [endMonth, setEndMonth] = useState('')
  const [account, setAccount] = useState('')
  const [active, setActive] = useState(true)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)

  useEffect(() => {
    if (!open) return
    if (rule) {
      setType(rule.type)
      setDescription(rule.description)
      setAmount(rule.amountCents)
      setCategoryId(rule.categoryId ?? '')
      setDay(rule.dayOfMonth)
      setStartMonth(rule.startMonth)
      setEndMonth(rule.endMonth ?? '')
      setAccount(rule.account ?? '')
      setActive(rule.active)
    } else {
      setType('expense')
      setDescription('')
      setAmount(0)
      setCategoryId('')
      setDay(5)
      setStartMonth(month)
      setEndMonth('')
      setAccount('')
      setActive(true)
    }
  }, [month, open, rule])

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['rules'] })
    void queryClient.invalidateQueries({ queryKey: ['transactions'] })
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  }

  const save = async () => {
    if (!description.trim() || amount <= 0) {
      toast('Preencha descrição e valor.', 'error')
      return
    }
    setBusy(true)
    try {
      const payload = { type, description: description.trim(), amountCents: amount, categoryId: categoryId || null, dayOfMonth: day, startMonth, endMonth: endMonth || null, account: account || null, active }
      if (rule) await api.updateRule(rule.id, payload)
      else await api.createRule(payload)
      await api.ensureMonth(month)
      refresh()
      toast(rule ? 'Conta fixa atualizada.' : 'Conta fixa criada.')
      onClose()
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Não foi possível salvar.', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={rule ? 'Editar conta fixa' : 'Nova conta fixa'}
        description="Contas que se repetem todo mês entram automaticamente em aberto."
        footer={
          <>
            {rule ? <Button variant="ghost" className="footer-delete" onClick={() => setConfirm(true)}><Trash2 size={16} /> Excluir</Button> : null}
            <span className="footer-spacer" />
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button variant="primary" onClick={() => void save()} disabled={busy}>{busy ? 'Salvando…' : 'Salvar conta fixa'}</Button>
          </>
        }
      >
        <div className="form-grid">
          <div className="form-grid__full">
            <Segmented value={type} options={[{ value: 'expense', label: 'Despesa' }, { value: 'income', label: 'Receita' }]} onChange={(value) => { setType(value); const current = categories.find((item) => item.id === categoryId); if (current && current.kind !== value) setCategoryId('') }} ariaLabel="Tipo da conta fixa" />
          </div>
          <Field label="Valor" className="form-grid__full"><MoneyInput value={amount} onChange={setAmount} autoFocus label="Valor da conta fixa" /></Field>
          <Field label="Descrição" className="form-grid__full" htmlFor="rule-description"><input id="rule-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Ex.: Aluguel, academia, internet" /></Field>
          <Field label="Categoria" htmlFor="rule-category"><select id="rule-category" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">Sem categoria</option>{categories.filter((item) => item.kind === type).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
          <Field label="Dia do mês" htmlFor="rule-day"><input id="rule-day" type="number" min={1} max={31} value={day} onChange={(event) => setDay(Number(event.target.value))} /></Field>
          <Field label="Começa em" htmlFor="rule-start"><input id="rule-start" type="month" value={startMonth} onChange={(event) => setStartMonth(event.target.value)} /></Field>
          <Field label="Termina em" htmlFor="rule-end" hint="Opcional"><input id="rule-end" type="month" value={endMonth} onChange={(event) => setEndMonth(event.target.value)} /></Field>
          <Field label="Conta ou cartão" htmlFor="rule-account" hint="Opcional"><input id="rule-account" value={account} onChange={(event) => setAccount(event.target.value)} placeholder="Nubank, Inter…" /></Field>
          <label className="switch-field form-grid__full"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /><span>Conta ativa</span><small>Desative para parar os próximos meses sem apagar o histórico.</small></label>
        </div>
      </Sheet>
      <ConfirmDialog
        open={confirm}
        title="Excluir conta fixa?"
        description={`“${rule?.description ?? ''}” deixará de ser criada nos próximos meses.`}
        confirmLabel="Excluir conta fixa"
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          if (!rule) return
          setBusy(true)
          void api.deleteRule(rule.id).then(() => {
            refresh()
            setConfirm(false)
            onClose()
            toast('Conta fixa excluída.')
          }).catch((error: unknown) => toast(error instanceof Error ? error.message : 'Não foi possível excluir.', 'error')).finally(() => setBusy(false))
        }}
        busy={busy}
      />
    </>
  )
}

export function InstallmentDrawer({
  open,
  onClose,
  month,
  categories,
}: {
  open: boolean
  onClose: () => void
  month: string
  categories: Category[]
}) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState(0)
  const [count, setCount] = useState(2)
  const [firstDate, setFirstDate] = useState(() => (month === todayIso().slice(0, 7) ? todayIso() : dateForMonthDay(month, 1)))
  const [categoryId, setCategoryId] = useState('')
  const [account, setAccount] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setDescription('')
      setAmount(0)
      setCount(2)
      setFirstDate(month === todayIso().slice(0, 7) ? todayIso() : dateForMonthDay(month, 1))
      setCategoryId('')
      setAccount('')
    }
  }, [month, open])

  const save = async () => {
    if (!description.trim() || amount <= 0) {
      toast('Preencha descrição e valor total.', 'error')
      return
    }
    setBusy(true)
    try {
      await api.createInstallments({ description: description.trim(), totalAmountCents: amount, installments: count, firstDate, categoryId: categoryId || null, account: account || null })
      void queryClient.invalidateQueries({ queryKey: ['installments'] })
      void queryClient.invalidateQueries({ queryKey: ['transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast('Parcelamento criado.')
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
      title="Nova compra parcelada"
      description={`As parcelas entram nos próximos meses a partir de ${monthLabel(month)}.`}
      footer={<><span className="footer-spacer" /><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={() => void save()} disabled={busy}>{busy ? 'Salvando…' : 'Criar parcelamento'}</Button></>}
    >
      <div className="form-grid">
        <Field label="Valor total da compra" className="form-grid__full"><MoneyInput value={amount} onChange={setAmount} autoFocus label="Valor total da compra" /></Field>
        <Field label="Descrição" htmlFor="plan-description" className="form-grid__full"><input id="plan-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Ex.: Notebook, geladeira…" /></Field>
        <Field label="Parcelas" htmlFor="plan-count"><input id="plan-count" type="number" min={2} max={60} value={count} onChange={(event) => setCount(Number(event.target.value))} /></Field>
        <Field label="Primeira parcela" htmlFor="plan-date"><input id="plan-date" type="date" value={firstDate} onChange={(event) => setFirstDate(event.target.value)} /></Field>
        <Field label="Categoria" htmlFor="plan-category"><select id="plan-category" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">Sem categoria</option>{categories.filter((item) => item.kind === 'expense').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label="Conta ou cartão" htmlFor="plan-account" hint="Opcional"><input id="plan-account" value={account} onChange={(event) => setAccount(event.target.value)} /></Field>
      </div>
    </Sheet>
  )
}
