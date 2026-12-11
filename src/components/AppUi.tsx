import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import type { Category, Transaction } from '../lib/types'
import { useMonth } from '../lib/query'
import { TransactionDrawer } from './TransactionDrawer'

interface AppUiValue {
  openTransaction: (transaction?: Transaction) => void
  closeTransaction: () => void
}

const AppUiContext = createContext<AppUiValue | null>(null)

export function AppUiProvider({ children, categories }: { children: ReactNode; categories: Category[] }) {
  const { month } = useMonth()
  const [drawer, setDrawer] = useState<{ open: boolean; transaction: Transaction | null }>({ open: false, transaction: null })
  const value = useMemo<AppUiValue>(() => ({
    openTransaction: (transaction) => setDrawer({ open: true, transaction: transaction ?? null }),
    closeTransaction: () => setDrawer({ open: false, transaction: null }),
  }), [])

  return (
    <AppUiContext.Provider value={value}>
      {children}
      <TransactionDrawer
        open={drawer.open}
        onClose={() => setDrawer({ open: false, transaction: null })}
        categories={categories}
        month={month}
        existing={drawer.transaction}
      />
    </AppUiContext.Provider>
  )
}

export function useAppUi() {
  const value = useContext(AppUiContext)
  if (!value) throw new Error('useAppUi deve ser usado dentro de AppUiProvider.')
  return value
}
