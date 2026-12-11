import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, PencilLine, Search, SlidersHorizontal, X } from 'lucide-react'
import { api } from '../lib/api'
import { useBootstrap, useMonth, useTransactions } from '../lib/query'
import { formatCurrency } from '../lib/money'
import { formatDate, monthLabel } from '../lib/dates'
import type { Transaction, TransactionStatus, TransactionType } from '../lib/types'
import { Button, EmptyState, ErrorState, PageHeading, Segmented, Skeleton, StatusBadge, useToast } from '../components/ui'
import { useAppUi } from '../components/AppUi'

function useDebounced<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(id)
  }, [delay, value])
  return debounced
}

function summarize(rows: Transaction[]) {
  const income = rows.filter((row) => row.type === 'income').reduce((sum, row) => sum + row.amountCents, 0)
  const expense = rows.filter((row) => row.type === 'expense').reduce((sum, row) => sum + row.amountCents, 0)
  const pending = rows.filter((row) => row.type === 'expense' && row.status === 'pending').reduce((sum, row) => sum + row.amountCents, 0)
  return { income, expense, pending, balance: income - expense }
}

export function TransactionsPage() {
  const { month } = useMonth()
  const { data: bootstrap } = useBootstrap()
  const { openTransaction } = useAppUi()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [type, setType] = useState<TransactionType | 'all'>('all')
  const [status, setStatus] = useState<TransactionStatus | 'all'>('all')
  const [categoryId, setCategoryId] = useState('')
  const [query, setQuery] = useState('')
  const debouncedQuery = useDebounced(query)
  const filters = useMemo(() => ({ type, status, categoryId: categoryId || undefined, query: debouncedQuery || undefined }), [categoryId, debouncedQuery, status, type])
  const { data, isLoading, isError, refetch } = useTransactions(month, filters)
  const summary = summarize(data ?? [])
  const hasFilters = type !== 'all' || status !== 'all' || Boolean(categoryId) || Boolean(query)
  const categories = bootstrap?.categories ?? []

  const toggle = useMutation({
    mutationFn: (row: Transaction) => api.updateTransaction(row.id, { status: row.status === 'paid' ? 'pending' : 'paid' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast('Status atualizado.')
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Não foi possível atualizar.', 'error'),
  })

  return (
    <div className="transactions-page">
      <PageHeading
        title="Lançamentos"
        description={`Tudo o que entrou e saiu em ${monthLabel(month)}.`}
      />

      <section className="month-totals" aria-label="Totais do mês">
        <div><span>Receitas</span><strong className="is-positive">{formatCurrency(summary.income)}</strong></div>
        <div><span>Despesas</span><strong className="is-negative">{formatCurrency(summary.expense)}</strong></div>
        <div><span>Em aberto</span><strong className="is-warning">{formatCurrency(summary.pending)}</strong></div>
        <div><span>Saldo</span><strong className={summary.balance < 0 ? 'is-negative' : ''}>{formatCurrency(summary.balance)}</strong></div>
      </section>

      <section className="ledger-sheet" aria-label="Tabela de lançamentos">
        <div className="ledger-toolbar">
          <Segmented
            value={type}
            ariaLabel="Filtrar por tipo"
            options={[{ value: 'all', label: 'Tudo' }, { value: 'income', label: 'Receitas' }, { value: 'expense', label: 'Despesas' }]}
            onChange={(value) => { setType(value); if (value !== 'all') { const current = categories.find((item) => item.id === categoryId); if (current && current.kind !== value) setCategoryId('') } }}
          />
          <div className="ledger-toolbar__right">
            <label className="search-field">
              <Search size={16} aria-hidden="true" />
              <span className="sr-only">Buscar lançamento</span>
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar descrição…" />
            </label>
            <select className="compact-select" value={status} onChange={(event) => setStatus(event.target.value as TransactionStatus | 'all')} aria-label="Filtrar por status">
              <option value="all">Todos os status</option>
              <option value="pending">Em aberto</option>
              <option value="paid">Pagos</option>
            </select>
            <select className="compact-select" value={categoryId} onChange={(event) => setCategoryId(event.target.value)} aria-label="Filtrar por categoria">
              <option value="">Todas as categorias</option>
              {categories.filter((item) => type === 'all' || item.kind === type).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.kind === 'income' ? 'receita' : 'despesa'}</option>)}
            </select>
            {hasFilters ? (
              <button className="clear-filters" onClick={() => { setType('all'); setStatus('all'); setCategoryId(''); setQuery('') }}>
                <X size={15} aria-hidden="true" /> Limpar
              </button>
            ) : null}
          </div>
        </div>

        <div className="tx-table" role="table" aria-label="Lançamentos do mês">
          <div className="tx-table__head" role="row">
            <span role="columnheader">Data</span>
            <span role="columnheader">Descrição</span>
            <span role="columnheader">Categoria</span>
            <span role="columnheader" className="align-right">Valor</span>
            <span role="columnheader">Status</span>
            <span role="columnheader"><span className="sr-only">Ações</span></span>
          </div>
          {isLoading ? (
            <div className="tx-loading"><Skeleton /><Skeleton /><Skeleton /><Skeleton /></div>
          ) : isError ? (
            <ErrorState message="Não foi possível carregar os lançamentos." onRetry={() => void refetch()} />
          ) : data?.length ? (
            <ul className="tx-rows">
              {data.map((row) => (
                <li key={row.id} className={`tx-row ${row.type === 'income' ? 'tx-row--income' : ''}`} role="row">
                  <span className="tx-date" role="cell">{formatDate(row.date)}</span>
                  <button className="tx-desc" role="cell" onClick={() => openTransaction(row)}>
                    <strong>{row.description}</strong>
                    <small>{row.type === 'income' ? 'Receita' : 'Despesa'}{row.installmentNumber ? ` · parcela ${row.installmentNumber}/${row.installmentCount}` : ''}{row.recurringRuleId ? ' · conta fixa' : ''}{row.account ? ` · ${row.account}` : ''}</small>
                  </button>
                  <span className="tx-category" role="cell"><i style={{ background: row.categoryColor ?? 'var(--muted)' }} />{row.categoryName ?? 'Sem categoria'}</span>
                  <span className={`tx-amount ${row.type === 'income' ? 'is-positive' : ''}`} role="cell">{row.type === 'income' ? '+' : ''}{formatCurrency(row.amountCents)}</span>
                  <span className="tx-status" role="cell">
                    <button className="status-button" onClick={() => toggle.mutate(row)} disabled={toggle.isPending} title={row.status === 'paid' ? 'Marcar como em aberto' : 'Marcar como pago'}>
                      <StatusBadge status={row.status} date={row.date} />
                    </button>
                  </span>
                  <span className="tx-action" role="cell">
                    <button className="icon-button icon-button--quiet" onClick={() => openTransaction(row)} aria-label={`Editar ${row.description}`}>
                      <PencilLine size={16} aria-hidden="true" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title={hasFilters ? 'Nenhum lançamento com esses filtros' : 'Seu mês ainda está em branco'}
              description={hasFilters ? 'Ajuste os filtros para encontrar o que procura.' : 'Registre a primeira entrada ou saída deste mês.'}
              action={hasFilters ? <Button variant="secondary" onClick={() => { setType('all'); setStatus('all'); setCategoryId(''); setQuery('') }}>Limpar filtros</Button> : <Button variant="primary" onClick={() => openTransaction()}>Adicionar lançamento</Button>}
            />
          )}
        </div>

        {data?.length ? (
          <footer className="tx-footer">
            <span>{data.length} {data.length === 1 ? 'lançamento' : 'lançamentos'} · {data.filter((row) => row.status === 'pending').length} em aberto</span>
            <span><Check size={15} aria-hidden="true" /> Saldo do filtro: <strong className={summary.balance < 0 ? 'is-negative' : ''}>{formatCurrency(summary.balance)}</strong></span>
          </footer>
        ) : null}
      </section>

      <p className="table-hint"><SlidersHorizontal size={14} aria-hidden="true" /> Use os filtros para revisar apenas as pendências ou uma categoria específica.</p>
    </div>
  )
}
