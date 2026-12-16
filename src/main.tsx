import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '@fontsource-variable/fraunces'
import '@fontsource-variable/manrope'
import './styles.css'
import App from './App'
import { AuthProvider } from './lib/auth'
import { ToastProvider } from './components/ui'
import { isLocalMode } from './lib/env'
import { initLocalDb } from './lib/localDb'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 15_000,
    },
    mutations: { retry: 0 },
  },
})

async function start() {
  if (isLocalMode) {
    try {
      await initLocalDb()
    } catch (error) {
      console.error('Falha ao abrir o banco local', error)
      const root = document.getElementById('root')
      if (root) {
        root.innerHTML = '<main style="padding:32px;font-family:sans-serif"><h1>Não foi possível abrir o banco local</h1><p>Feche e abra o app novamente. Se o problema continuar, reinstale o aplicativo.</p></main>'
      }
      return
    }
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <ToastProvider>
              <App />
            </ToastProvider>
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  )
}

void start()
