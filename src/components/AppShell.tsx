import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  ChartNoAxesColumnIncreasing,
  ChartNoAxesCombined,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Plus,
  ReceiptText,
  Settings2,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useMonth, pathWithMonth } from '../lib/query'
import { api } from '../lib/api'
import { useBootstrap } from '../lib/query'
import { MonthNav } from './MonthNav'
import { AppUiProvider, useAppUi } from './AppUi'
import { AssistantChat } from './AssistantChat'
import { Button, ErrorState, Skeleton } from './ui'

const nav = [
  { to: '/', label: 'Visão geral', icon: LayoutDashboard, end: true },
  { to: '/panorama', label: 'Panorama', icon: ChartNoAxesCombined },
  { to: '/lancamentos', label: 'Lançamentos', icon: ReceiptText },
  { to: '/planejamento', label: 'Planejamento', icon: ChartNoAxesColumnIncreasing },
  { to: '/metas', label: 'Metas', icon: Target },
  { to: '/investimentos', label: 'Investimentos', icon: TrendingUp },
]

function BrandMark() {
  return <img className="brand-logo" src="/brand/logo-icon.png" alt="" aria-hidden="true" />
}

function MonthRecurringSync() {
  const { month } = useMonth()
  const queryClient = useQueryClient()
  const done = useRef(new Set<string>())
  useEffect(() => {
    if (done.current.has(month)) return
    done.current.add(month)
    api.ensureMonth(month).then((result) => {
      if (result.created > 0) {
        void queryClient.invalidateQueries({ queryKey: ['transactions'] })
        void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      }
    }).catch(() => {
      done.current.delete(month)
    })
  }, [month, queryClient])
  return null
}

function ProfileMenu() {
  const { user, logout, isDemo } = useAuth()
  const queryClient = useQueryClient()
  const { month } = useMonth()
  const [busy, setBusy] = useState(false)
  const initials = (user?.name || user?.email || 'CT').slice(0, 2).toUpperCase()
  return (
    <details className="profile-menu">
      <summary aria-label="Abrir menu da conta">
        <span className="avatar">{initials}</span>
        <span className="profile-menu__name">{user?.name || 'Minha conta'}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div className="profile-menu__panel">
        <div className="profile-menu__identity">
          <strong>{user?.name || 'Minha conta'}</strong>
          <span>{user?.email}</span>
          {isDemo ? <em>Demonstração local</em> : null}
        </div>
        <NavLink to={`/panorama?ano=${month.slice(0, 4)}`} className="profile-menu__link" onClick={(event: React.MouseEvent<HTMLAnchorElement>) => (event.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open')}>
          <ChartNoAxesCombined size={16} aria-hidden="true" /> Panorama do ano
        </NavLink>
        <NavLink to={pathWithMonth('/ajustes', month)} className="profile-menu__link" onClick={(event: React.MouseEvent<HTMLAnchorElement>) => (event.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open')}>
          <Settings2 size={16} aria-hidden="true" /> Ajustes e categorias
        </NavLink>
        <button
          className="profile-menu__link profile-menu__logout"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            queryClient.clear()
            await logout()
          }}
        >
          <LogOut size={16} aria-hidden="true" /> {busy ? 'Saindo…' : 'Sair'}
        </button>
      </div>
    </details>
  )
}

function AddButton({ compact = false }: { compact?: boolean }) {
  const { openTransaction } = useAppUi()
  return (
    <Button variant="primary" size={compact ? 'sm' : 'md'} onClick={() => openTransaction()} className={compact ? 'add-button--compact' : ''}>
      <Plus size={17} aria-hidden="true" />
      {compact ? <span className="sr-only">Novo lançamento</span> : 'Novo lançamento'}
    </Button>
  )
}

function MobileAddButton() {
  const { openTransaction } = useAppUi()
  return (
    <button className="mobile-nav__add" onClick={() => openTransaction()} aria-label="Novo lançamento">
      <Plus size={20} aria-hidden="true" />
    </button>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const { month } = useMonth()
  const { data, isLoading, isError, refetch } = useBootstrap()
  const [assistantOpen, setAssistantOpen] = useState(false)
  if (isLoading) {
    return (
      <div className="app-loading">
        <div className="app-loading__rail"><Skeleton className="skeleton--brand" /><Skeleton /><Skeleton /><Skeleton /></div>
        <div className="app-loading__body"><Skeleton className="skeleton--title" /><Skeleton /><Skeleton className="skeleton--sheet" /></div>
      </div>
    )
  }
  if (isError || !data) {
    return <div className="app-error"><ErrorState message="Não foi possível carregar sua conta." onRetry={() => void refetch()} /></div>
  }

  return (
    <AppUiProvider categories={data.categories}>
      <MonthRecurringSync />
      <div className="app-frame">
        <aside className="sidebar">
          <div className="sidebar__brand">
            <BrandMark />
            <span>Controle Total</span>
          </div>
          <nav className="sidebar__nav" aria-label="Navegação principal">
            {nav.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={pathWithMonth(to, month)} end={end} aria-label={label} className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}>
                <Icon size={18} strokeWidth={1.6} aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="sidebar__bottom">
            <NavLink to={pathWithMonth('/ajustes', month)} aria-label="Ajustes" className={({ isActive }) => `nav-link nav-link--quiet ${isActive ? 'is-active' : ''}`}>
              <Settings2 size={17} strokeWidth={1.6} aria-hidden="true" />
              <span>Ajustes</span>
            </NavLink>
            <ProfileMenu />
          </div>
        </aside>

        <main className="app-main">
          <header className="topbar">
            <div className="topbar__mobile-brand"><BrandMark /><span>Controle Total</span></div>
            <MonthNav />
            <div className="topbar__actions">
              <AddButton />
              <div className="topbar__mobile-profile"><ProfileMenu /></div>
            </div>
          </header>
          <div className="mobile-month-bar"><MonthNav compact /></div>
          <div className="page-wrap">{children}</div>
        </main>

        <nav className="mobile-nav" aria-label="Navegação principal">
          {nav.filter((item) => item.to !== '/panorama').slice(0, 2).map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={pathWithMonth(to, month)} end={end} className={({ isActive }) => `mobile-nav__link ${isActive ? 'is-active' : ''}`}>
              <Icon size={19} strokeWidth={1.6} aria-hidden="true" /><span>{label === 'Visão geral' ? 'Início' : label === 'Investimentos' ? 'Investir' : label}</span>
            </NavLink>
          ))}
          <MobileAddButton />
          {nav.filter((item) => item.to !== '/panorama').slice(2).map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={pathWithMonth(to, month)} className={({ isActive }) => `mobile-nav__link ${isActive ? 'is-active' : ''}`}>
              <Icon size={19} strokeWidth={1.6} aria-hidden="true" /><span>{label === 'Investimentos' ? 'Investir' : label}</span>
            </NavLink>
          ))}
        </nav>

        <button
          className="assistant-fab"
          onClick={() => setAssistantOpen(true)}
          aria-label="Abrir assistente"
        >
          <Sparkles size={20} aria-hidden="true" />
          <span className="assistant-fab__label">Assistente</span>
        </button>
        <AssistantChat open={assistantOpen} onClose={() => setAssistantOpen(false)} />
      </div>
    </AppUiProvider>
  )
}
