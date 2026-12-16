import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { isDemoMode, isLocalMode } from '../lib/env'
import { Button, Field } from './ui'

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.205c0-.638-.057-1.252-.164-1.841H9v3.482h4.844a4.14 4.14 0 0 1-1.797 2.716v2.258h2.909c1.702-1.567 2.684-3.874 2.684-6.615Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.909-2.258c-.806.54-1.835.86-3.047.86-2.344 0-4.328-1.585-5.037-3.714H.956v2.332A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.963 10.708A5.41 5.41 0 0 1 3.681 9c0-.593.102-1.17.282-1.708V4.96H.956A9 9 0 0 0 0 9c0 1.452.347 2.827.956 4.04l3.007-2.332Z" />
      <path fill="#EA4335" d="M9 3.578c1.322 0 2.508.454 3.441 1.346l2.581-2.581C13.463.892 11.426 0 9 0A9 9 0 0 0 .956 4.96l3.007 2.332C4.672 5.163 6.656 3.578 9 3.578Z" />
    </svg>
  )
}

function LocalLoginForm() {
  const { status, register, loginWithPassword, authError } = useAuth()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      if (mode === 'register') await register(name, email, password)
      else await loginWithPassword(email, password)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="local-auth-form" onSubmit={(event) => void submit(event)}>
      <div className="local-auth-tabs" role="tablist" aria-label="Acesso local">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          className={mode === 'login' ? 'is-active' : ''}
          onClick={() => setMode('login')}
        >
          Entrar
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          className={mode === 'register' ? 'is-active' : ''}
          onClick={() => setMode('register')}
        >
          Criar conta
        </button>
      </div>
      {mode === 'register' ? (
        <Field label="Nome" htmlFor="local-name">
          <input id="local-name" value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" placeholder="Seu nome" required />
        </Field>
      ) : null}
      <Field label="E-mail" htmlFor="local-email">
        <input id="local-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="voce@exemplo.com" required />
      </Field>
      <Field label="Senha" htmlFor="local-password" hint={mode === 'register' ? 'Mínimo de 6 caracteres' : undefined}>
        <input
          id="local-password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
          minLength={6}
          required
        />
      </Field>
      <Button variant="primary" type="submit" className="local-auth-submit" disabled={busy || status === 'loading'}>
        {busy ? 'Aguarde…' : mode === 'register' ? 'Criar conta local' : 'Entrar'}
      </Button>
      {authError ? <p className="form-error" role="alert">{authError}</p> : null}
      <p className="login-card__privacy">Seus dados ficam somente neste aparelho, em um banco SQLite local.</p>
    </form>
  )
}

export function LoginPage() {
  const { status, login, authError } = useAuth()
  if (status === 'signed-in') return <Navigate to="/" replace />

  return (
    <main className="login-page">
      <section className="login-story" aria-label="Controle Total">
        <div className="login-story__brand">
          <img className="login-story__logo" src="/brand/logo-reverse.png" alt="Controle Total — Finanças pessoais" />
        </div>
        <div className="login-story__copy">
          <p className="login-story__lede">Suas finanças, mês a mês.</p>
          <h1>Um mês claro começa com números no lugar.</h1>
        </div>
        <div className="login-ledger" aria-hidden="true">
          <div><span>Receita</span><strong>6.200,00</strong></div>
          <div><span>Despesas</span><strong>4.180,00</strong></div>
          <div><span>Saldo</span><strong>2.020,00</strong></div>
          <div className="login-ledger__pending"><span>Em aberto</span><strong>3 contas</strong></div>
        </div>
        <p className="login-story__foot">Receitas, despesas, metas e investimentos. Tudo no mesmo lugar.</p>
      </section>

      <section className="login-panel">
        <div className="login-card">
          <span className="login-card__rule" aria-hidden="true" />
          <p className="login-card__small">Controle Total</p>
          <h2>{isLocalMode ? 'Bem-vindo' : 'Entre para continuar'}</h2>
          <p className="login-card__text">
            {isLocalMode
              ? 'Entre ou crie sua conta local. Seus dados ficam somente neste aparelho.'
              : isDemoMode
                ? 'Nesta demonstração, os dados ficam apenas neste navegador.'
                : 'Seu histórico fica ligado somente à sua conta Google.'}
          </p>
          {isLocalMode ? (
            <LocalLoginForm />
          ) : status === 'unconfigured' ? (
            <div className="setup-note" role="status">
              <strong>Configuração pendente</strong>
              <p>As variáveis do Firebase e do Neon precisam ser ligadas neste ambiente. O modo de demonstração continua disponível no desenvolvimento.</p>
            </div>
          ) : (
            <Button variant="primary" className="google-button" onClick={() => void login()} disabled={status === 'loading'}>
              {isDemoMode ? null : <GoogleMark />}
              {status === 'loading' ? 'Verificando sessão…' : isDemoMode ? 'Entrar na demonstração' : 'Continuar com Google'}
            </Button>
          )}
          {!isLocalMode && authError ? <p className="form-error" role="alert">{authError}</p> : null}
          <p className="login-card__privacy">Sem sincronização bancária. Você informa o que aconteceu.</p>
          {isDemoMode ? <p className="demo-note">Modo demonstração local — os dados ficam neste navegador.</p> : null}
        </div>
      </section>
    </main>
  )
}
