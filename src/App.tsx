import { lazy, Suspense, useEffect, useRef } from 'react'
import { Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from './lib/auth'
import { AppShell } from './components/AppShell'
import { LoginPage } from './components/LoginPage'
import { Button, Skeleton } from './components/ui'

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((module) => ({ default: module.DashboardPage })))
const PanoramaPage = lazy(() => import('./pages/PanoramaPage').then((module) => ({ default: module.PanoramaPage })))
const TransactionsPage = lazy(() => import('./pages/TransactionsPage').then((module) => ({ default: module.TransactionsPage })))
const PlanningPage = lazy(() => import('./pages/PlanningPage').then((module) => ({ default: module.PlanningPage })))
const GoalsPage = lazy(() => import('./pages/GoalsPage').then((module) => ({ default: module.GoalsPage })))
const InvestmentsPage = lazy(() => import('./pages/InvestmentsPage').then((module) => ({ default: module.InvestmentsPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((module) => ({ default: module.SettingsPage })))

function Splash() {
  return (
    <div className="splash" role="status" aria-label="Carregando seu controle">
      <img className="splash-logo" src="/brand/logo-icon.png" alt="" aria-hidden="true" />
      <p>Organizando o seu mês.</p>
    </div>
  )
}

function NotFound() {
  return (
    <div className="not-found">
      <p className="page-kicker">Página não encontrada</p>
      <h1>Esse caminho não existe.</h1>
      <p>Volte para a visão geral e continue de onde parou.</p>
      <Button variant="primary" onClick={() => { window.location.href = '/' }}>Ir para a visão geral</Button>
    </div>
  )
}

function PageLoading() {
  return (
    <div className="page-loading" role="status" aria-label="Carregando a página">
      <Skeleton className="skeleton--title" />
      <Skeleton className="skeleton--balance" />
      <Skeleton className="skeleton--sheet" />
    </div>
  )
}

function ProtectedShell() {
  const { user, status } = useAuth()
  if (status === 'loading') return <Splash />
  if (!user) return <LoginPage />
  return (
    <AppShell>
      <Suspense fallback={<PageLoading />}>
        <Outlet />
      </Suspense>
    </AppShell>
  )
}

export default function App() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const previousUser = useRef<string | null>(null)
  useEffect(() => {
    const id = user?.id ?? null
    if (previousUser.current && previousUser.current !== id) queryClient.clear()
    previousUser.current = id
  }, [queryClient, user?.id])

  return (
    <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<ProtectedShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="panorama" element={<PanoramaPage />} />
          <Route path="lancamentos" element={<TransactionsPage />} />
          <Route path="planejamento" element={<PlanningPage />} />
          <Route path="metas" element={<GoalsPage />} />
          <Route path="investimentos" element={<InvestmentsPage />} />
          <Route path="ajustes" element={<SettingsPage />} />
          <Route path="404" element={<NotFound />} />
        </Route>
        <Route path="*" element={<Navigate to="/404" replace />} />
    </Routes>
  )
}
