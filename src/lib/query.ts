import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import { currentMonth, isMonth } from './dates'
import type { TransactionFilters } from './types'

export const queryKeys = {
  bootstrap: ['bootstrap'] as const,
  dashboard: (month: string) => ['dashboard', month] as const,
  overview: (period: number | 'all') => ['overview', period] as const,
  transactions: (month: string, filters?: TransactionFilters) => ['transactions', month, filters ?? {}] as const,
  budgets: (month: string) => ['budgets', month] as const,
  goals: ['goals'] as const,
  investments: ['investments'] as const,
  rules: ['rules'] as const,
  installments: ['installments'] as const,
}

export function useMonth() {
  const [params, setParams] = useSearchParams()
  const candidate = params.get('mes')
  const month = isMonth(candidate) ? candidate : currentMonth()
  useEffect(() => {
    if (candidate !== month) {
      const next = new URLSearchParams(params)
      next.set('mes', month)
      setParams(next, { replace: true })
    }
  }, [candidate, month, params, setParams])
  const setMonth = (nextMonth: string) => {
    const next = new URLSearchParams(params)
    next.set('mes', nextMonth)
    setParams(next, { replace: true })
  }
  return { month, setMonth }
}

export function pathWithMonth(path: string, month: string): string {
  return `${path}?mes=${month}`
}

export function useBootstrap() {
  return useQuery({
    queryKey: queryKeys.bootstrap,
    queryFn: api.getBootstrap,
    staleTime: Infinity,
  })
}

export function useDashboard(month: string) {
  return useQuery({
    queryKey: queryKeys.dashboard(month),
    queryFn: () => api.getDashboard(month),
  })
}

export function useOverview(period: number | 'all') {
  return useQuery({
    queryKey: queryKeys.overview(period),
    queryFn: () => api.getOverview(period),
  })
}

export function useTransactions(month: string, filters: TransactionFilters = {}) {
  return useQuery({
    queryKey: queryKeys.transactions(month, filters),
    queryFn: () => api.getTransactions(month, filters),
  })
}

export function useBudgets(month: string) {
  return useQuery({
    queryKey: queryKeys.budgets(month),
    queryFn: () => api.getBudgets(month),
  })
}

export function useGoals() {
  return useQuery({ queryKey: queryKeys.goals, queryFn: api.getGoals })
}

export function useInvestments() {
  return useQuery({ queryKey: queryKeys.investments, queryFn: api.getInvestments })
}

export function useRules() {
  return useQuery({ queryKey: queryKeys.rules, queryFn: api.getRules })
}

export function useInstallments() {
  return useQuery({ queryKey: queryKeys.installments, queryFn: api.getInstallments })
}
