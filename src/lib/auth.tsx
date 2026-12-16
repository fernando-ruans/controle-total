import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth'
import { isDemoMode, isLocalMode } from './env'
import { firebaseAuth } from './firebase'
import { loginLocalUser, logoutLocalUser, registerLocalUser, restoreLocalSession } from './localAuth'

export interface AuthUser {
  id: string
  name: string | null
  email: string
  photoUrl: string | null
}

type AuthStatus = 'loading' | 'signed-in' | 'signed-out' | 'unconfigured'

interface AuthContextValue {
  user: AuthUser | null
  status: AuthStatus
  isDemo: boolean
  login: () => Promise<void>
  register: (name: string, email: string, password: string) => Promise<void>
  loginWithPassword: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  authError: string | null
}

const demoUser: AuthUser = {
  id: 'demo-user',
  name: 'Fernando',
  email: 'demo@controletotal.app',
  photoUrl: null,
}

const AuthContext = createContext<AuthContextValue | null>(null)

function fromFirebase(user: FirebaseUser): AuthUser {
  return {
    id: user.uid,
    name: user.displayName,
    email: user.email ?? '',
    photoUrl: user.photoURL,
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => (isLocalMode ? null : isDemoMode ? demoUser : null))
  const [status, setStatus] = useState<AuthStatus>(() => (isLocalMode ? 'loading' : isDemoMode ? 'signed-in' : 'loading'))
  const [authError, setAuthError] = useState<string | null>(null)

  useEffect(() => {
    if (isLocalMode) {
      const profile = restoreLocalSession()
      if (profile) {
        setUser(profile)
        setStatus('signed-in')
      } else {
        setUser(null)
        setStatus('signed-out')
      }
      return
    }
    if (isDemoMode) return
    if (!firebaseAuth) {
      setStatus('unconfigured')
      return
    }
    let alive = true
    void getRedirectResult(firebaseAuth).catch(() => {
      if (alive) setAuthError('O login com Google não foi concluído. Tente novamente.')
    })
    const unsubscribe = onAuthStateChanged(
      firebaseAuth,
      (nextUser) => {
        if (!alive) return
        if (nextUser) {
          setUser(fromFirebase(nextUser))
          setStatus('signed-in')
        } else {
          setUser(null)
          setStatus('signed-out')
        }
      },
      () => {
        if (alive) {
          setStatus('signed-out')
          setAuthError('Não foi possível verificar sua sessão.')
        }
      },
    )
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  const login = async () => {
    setAuthError(null)
    if (isLocalMode) return
    if (isDemoMode) {
      setUser(demoUser)
      setStatus('signed-in')
      return
    }
    if (!firebaseAuth) {
      setAuthError('O Firebase ainda não foi configurado neste ambiente.')
      return
    }
    const provider = new GoogleAuthProvider()
    provider.setCustomParameters({ prompt: 'select_account' })
    try {
      if (window.matchMedia('(max-width: 640px)').matches) {
        await signInWithRedirect(firebaseAuth, provider)
      } else {
        await signInWithPopup(firebaseAuth, provider)
      }
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? String(error.code) : ''
      if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) return
      setAuthError('Não foi possível entrar com o Google. Verifique a configuração do app e tente novamente.')
    }
  }

  const loginWithPassword = async (email: string, password: string) => {
    setAuthError(null)
    try {
      const profile = await loginLocalUser(email, password)
      setUser(profile)
      setStatus('signed-in')
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Não foi possível entrar.')
    }
  }

  const register = async (name: string, email: string, password: string) => {
    setAuthError(null)
    try {
      const profile = await registerLocalUser(name, email, password)
      setUser(profile)
      setStatus('signed-in')
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Não foi possível criar a conta.')
    }
  }

  const logout = async () => {
    if (isLocalMode) {
      logoutLocalUser()
      setUser(null)
      setStatus('signed-out')
      return
    }
    if (firebaseAuth) await signOut(firebaseAuth)
    setUser(null)
    setStatus('signed-out')
  }

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, isDemo: isDemoMode, login, register, loginWithPassword, logout, authError }),
    [user, status, authError],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth deve ser usado dentro de AuthProvider.')
  return value
}
