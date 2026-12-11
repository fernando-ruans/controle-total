import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import type { Category, Transaction } from '../lib/types'
import { currentMonth, dateForMonthDay, monthLabel, todayIso } from '../lib/dates'
import { Button, ConfirmDialog, Field, MoneyInput, Segmented, Sheet, useToast } from './ui'

const formSchema = z.object({
  type: z.enum(['income', 'expense']),
  description: z.string().trim().min(1, 'Informe uma descrição.'),
  amountCents: z.number().int().positive('Informe um valor maior que zero.'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe uma data.'),
  categoryId: z.string(),
  status: z.enum(['paid', 'pending']),
  account: z.string().max(60),
  notes: z.string().max(500),
  schedule: z.enum(['once', 'fixed', 'installment']),
  installments: z.number().int().min(2).max(60),
  dayOfMonth: z.number().int().min(1).max(31),
  startMonth: z.string(),
  endMonth: z.string(),
})

type FormValues = z.infer<typeof formSchema>

function defaultDate(month: string): string {
  if (month === currentMonth()) return todayIso()
  return dateForMonthDay(month, 1)
}

export function TransactionDrawer({
  open,
  onClose,
  categories,
  month,
  existing,
}: {
  open: boolean
  onClose: () => void
  categories: Category[]
  month: string
  existing?: Transaction | null
}) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      type: 'expense',
      description: '',
      amountCents: 0,
      date: defaultDate(month),
      categoryId: '',
      status: 'paid',
      account: '',
      notes: '',
      schedule: 'once',
      installments: 2,
      dayOfMonth: Math.min(Number(defaultDate(month).slice(8, 10)), 28),
      startMonth: month,
      endMonth: '',
    },
  })

  const type = form.watch('type')
  const amountCents = form.watch('amountCents')
  const schedule = form.watch('schedule')
  const categoryId = form.watch('categoryId')

  useEffect(() => {
    if (!open) return
    if (existing) {
      form.reset({
        type: existing.type,
        description: existing.description,
        amountCents: existing.amountCents,
        date: existing.date,
        categoryId: existing.categoryId ?? '',
        status: existing.status,
        account: existing.account ?? '',
        notes: existing.notes ?? '',
        schedule: 'once',
        installments: existing.installmentCount ?? 2,
        dayOfMonth: Math.min(Number(existing.date.slice(8, 10)), 28),
        startMonth: existing.month,
        endMonth: '',
      })
    } else {
      form.reset({
        type: 'expense',
        description: '',
        amountCents: 0,
        date: defaultDate(month),
        categoryId: '',
        status: 'paid',
        account: '',
        notes: '',
        schedule: 'once',
        installments: 2,
        dayOfMonth: Math.min(Number(defaultDate(month).slice(8, 10)), 28),
        startMonth: month,
        endMonth: '',
      })
    }
  }, [existing, form, month, open])

  const categoryOptions = categories.filter((item) => item.kind === type)

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['transactions'] })
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    void queryClient.invalidateQueries({ queryKey: ['budgets'] })
    void queryClient.invalidateQueries({ queryKey: ['rules'] })
    void queryClient.invalidateQueries({ queryKey: ['installments'] })
  }

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      if (existing) {
        await api.updateTransaction(existing.id, {
          type: values.type,
          description: values.description,
          amountCents: values.amountCents,
          date: values.date,
          categoryId: values.categoryId || null,
          status: values.status,
          account: values.account || null,
          notes: values.notes || null,
        })
        toast('Lançamento atualizado.')
      } else if (values.schedule === 'fixed') {
        await api.createRule({
          type: values.type,
          description: values.description,
          amountCents: values.amountCents,
          categoryId: values.categoryId || null,
          dayOfMonth: values.dayOfMonth,
          startMonth: values.startMonth,
          endMonth: values.endMonth || null,
          account: values.account || null,
        })
        await api.ensureMonth(month)
        toast('Conta fixa criada. Os próximos meses serão preenchidos.')
      } else if (values.schedule === 'installment') {
        await api.createInstallments({
          description: values.description,
          totalAmountCents: values.amountCents,
          installments: values.installments,
          firstDate: values.date,
          categoryId: values.categoryId || null,
          account: values.account || null,
        })
        toast('Compra parcelada criada.')
      } else {
        await api.createTransaction({
          type: values.type,
          description: values.description,
          amountCents: values.amountCents,
          date: values.date,
          categoryId: values.categoryId || null,
          status: values.status,
          account: values.account || null,
          notes: values.notes || null,
        })
        toast('Lançamento adicionado.')
      }
      refresh()
      onClose()
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Não foi possível salvar.', 'error')
    }
  })

  const handleDelete = async () => {
    if (!existing) return
    setDeleting(true)
    try {
      await api.deleteTransaction(existing.id)
      refresh()
      setConfirmDelete(false)
      onClose()
      toast('Lançamento excluído.')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Não foi possível excluir.', 'error')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={existing ? 'Editar lançamento' : 'Novo lançamento'}
        description={existing ? 'Ajuste os dados deste movimento.' : 'Registre uma entrada ou saída do seu mês.'}
        wide
        footer={
          <>
            {existing ? (
              <Button variant="ghost" className="footer-delete" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={16} aria-hidden="true" /> Excluir
              </Button>
            ) : null}
            <span className="footer-spacer" />
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button variant="primary" onClick={() => void onSubmit()} disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? 'Salvando…' : existing ? 'Salvar alterações' : 'Adicionar lançamento'}
            </Button>
          </>
        }
      >
        <form className="form-grid" onSubmit={(event) => event.preventDefault()}>
          <div className="form-grid__full">
            <Segmented
              value={type}
              ariaLabel="Tipo de lançamento"
              options={[
                { value: 'expense', label: 'Despesa' },
                { value: 'income', label: 'Receita' },
              ]}
              onChange={(value) => {
                form.setValue('type', value)
                const current = categories.find((item) => item.id === categoryId)
                if (current && current.kind !== value) form.setValue('categoryId', '')
              }}
            />
          </div>

          <Field label="Valor" htmlFor="tx-amount" error={form.formState.errors.amountCents?.message} className="form-grid__full">
            <MoneyInput id="tx-amount" value={amountCents} onChange={(value) => form.setValue('amountCents', value, { shouldValidate: true })} autoFocus label="Valor do lançamento" />
          </Field>

          <Field label="Descrição" htmlFor="tx-description" error={form.formState.errors.description?.message} className="form-grid__full">
            <input id="tx-description" placeholder={type === 'expense' ? 'Ex.: Mercado, aluguel, farmácia' : 'Ex.: Salário, projeto, rendimento'} {...form.register('description')} />
          </Field>

          <Field label="Data" htmlFor="tx-date" error={form.formState.errors.date?.message}>
            <input id="tx-date" type="date" {...form.register('date')} />
          </Field>

          <Field label="Categoria" htmlFor="tx-category">
            <select id="tx-category" {...form.register('categoryId')}>
              <option value="">Sem categoria</option>
              {categoryOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </Field>

          <Field label="Status" htmlFor="tx-status">
            <select id="tx-status" {...form.register('status')}>
              <option value="paid">Pago</option>
              <option value="pending">Em aberto</option>
            </select>
          </Field>

          <Field label="Conta ou cartão" htmlFor="tx-account" hint="Opcional">
            <input id="tx-account" list="accounts-list" placeholder="Carteira, Nubank, Inter…" {...form.register('account')} />
            <datalist id="accounts-list">
              <option value="Carteira" />
              <option value="Nubank" />
              <option value="Inter" />
              <option value="Next" />
            </datalist>
          </Field>

          <Field label="Observação" htmlFor="tx-notes" hint="Opcional" className="form-grid__full">
            <textarea id="tx-notes" rows={2} placeholder="Algum detalhe que você queira guardar" {...form.register('notes')} />
          </Field>

          {!existing ? (
            <fieldset className="schedule-block form-grid__full">
              <legend>Repetição</legend>
              <Segmented
                value={schedule}
                ariaLabel="Repetição do lançamento"
                options={[
                  { value: 'once', label: 'Única' },
                  { value: 'fixed', label: 'Todo mês' },
                  { value: 'installment', label: 'Parcelada' },
                ]}
                onChange={(value) => form.setValue('schedule', value)}
              />
              {schedule === 'fixed' ? (
                <div className="form-grid form-grid--inner">
                  <Field label="Dia do mês" htmlFor="tx-day" error={form.formState.errors.dayOfMonth?.message}>
                    <input id="tx-day" type="number" min={1} max={31} {...form.register('dayOfMonth', { valueAsNumber: true })} />
                  </Field>
                  <Field label="A partir de" htmlFor="tx-start-month">
                    <input id="tx-start-month" type="month" {...form.register('startMonth')} />
                  </Field>
                  <Field label="Até" htmlFor="tx-end-month" hint="Opcional">
                    <input id="tx-end-month" type="month" {...form.register('endMonth')} />
                  </Field>
                  <p className="form-note form-grid__full">A conta será criada em aberto nos meses seguintes. Você pode marcá-la como paga por aqui.</p>
                </div>
              ) : null}
              {schedule === 'installment' ? (
                <div className="form-grid form-grid--inner">
                  <Field label="Número de parcelas" htmlFor="tx-installments" error={form.formState.errors.installments?.message}>
                    <input id="tx-installments" type="number" min={2} max={60} {...form.register('installments', { valueAsNumber: true })} />
                  </Field>
                  <p className="form-note form-grid__full">O valor acima é o total da compra. A primeira parcela absorve a diferença de centavos.</p>
                </div>
              ) : null}
              {schedule !== 'once' ? <p className="form-note form-grid__full">Mês base: {monthLabel(month)}.</p> : null}
            </fieldset>
          ) : null}
        </form>
      </Sheet>

      <ConfirmDialog
        open={confirmDelete}
        title="Excluir lançamento?"
        description={existing ? `“${existing.description}” sairá do seu histórico.` : ''}
        confirmLabel="Excluir lançamento"
        onConfirm={() => void handleDelete()}
        onClose={() => setConfirmDelete(false)}
        busy={deleting}
      />
    </>
  )
}
