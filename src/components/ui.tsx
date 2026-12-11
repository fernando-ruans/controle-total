import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { formatCurrency } from '../lib/money'
import { isOverdue } from '../lib/dates'
import type { TransactionStatus } from '../lib/types'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: 'sm' | 'md' }) {
  return (
    <button className={`button button--${variant} button--${size} ${className}`} {...props}>
      {children}
    </button>
  )
}

export function PageHeading({
  title,
  description,
  actions,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="page-heading">
      <div>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="page-heading__actions">{actions}</div> : null}
    </header>
  )
}

export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    const handleClose = () => closeRef.current()
    dialog.addEventListener('close', handleClose)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const frame = window.requestAnimationFrame(() => {
      const target = dialog.querySelector<HTMLElement>('[data-autofocus]') ?? dialog.querySelector<HTMLElement>('input:not([type="hidden"]), select, textarea')
      target?.focus()
    })
    return () => {
      window.cancelAnimationFrame(frame)
      dialog.removeEventListener('close', handleClose)
      document.body.style.overflow = previousOverflow
      if (dialog.open) dialog.close()
    }
  }, [open])

  if (!open) return null

  return createPortal(
    <dialog
      ref={dialogRef}
      className={`modal-sheet ${wide ? 'modal-sheet--wide' : ''}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        dialogRef.current?.close()
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) dialogRef.current?.close()
      }}
    >
      <div className="modal-sheet__panel" onClick={(event) => event.stopPropagation()}>
        <header className="modal-sheet__header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description ? <p>{description}</p> : null}
          </div>
          <button className="icon-button" onClick={() => dialogRef.current?.close()} aria-label="Fechar">
            <X size={19} aria-hidden="true" />
          </button>
        </header>
        <div className="modal-sheet__body">{children}</div>
        {footer ? <footer className="modal-sheet__footer">{footer}</footer> : null}
      </div>
    </dialog>,
    document.body,
  )
}

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
  className = '',
}: {
  label: string
  hint?: string
  error?: string
  children: ReactNode
  htmlFor?: string
  className?: string
}) {
  return (
    <div className={`field ${className}`}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? <span className="field__error" role="alert">{error}</span> : hint ? <span className="field__hint">{hint}</span> : null}
    </div>
  )
}

function inputMoney(cents: number): string {
  if (!cents) return ''
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100)
}

export function MoneyInput({
  value,
  onChange,
  id,
  label = 'Valor',
  autoFocus = false,
}: {
  value: number
  onChange: (cents: number) => void
  id?: string
  label?: string
  autoFocus?: boolean
}) {
  const [text, setText] = useState(() => inputMoney(value))
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (document.activeElement !== inputRef.current) setText(inputMoney(value))
  }, [value])

  return (
    <div className="money-input">
      <span aria-hidden="true">R$</span>
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        autoFocus={autoFocus}
        data-autofocus={autoFocus ? true : undefined}
        value={text}
        placeholder="0,00"
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, '').slice(0, 12)
          const cents = digits ? Number(digits) : 0
          setText(inputMoney(cents))
          onChange(cents)
        }}
      />
    </div>
  )
}

export function ProgressBar({
  value,
  tone = 'primary',
  label,
}: {
  value: number
  tone?: 'primary' | 'positive' | 'warning' | 'negative'
  label: string
}) {
  const pct = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0
  return (
    <div className={`progress progress--${tone}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)}>
      <span style={{ transform: `scaleX(${pct})` }} />
    </div>
  )
}

export function StatusBadge({ status, date }: { status: TransactionStatus; date: string }) {
  const late = isOverdue({ status, date })
  return (
    <span className={`status ${status === 'paid' ? 'status--paid' : late ? 'status--late' : 'status--pending'}`}>
      <span className="status__dot" aria-hidden="true" />
      {status === 'paid' ? 'Pago' : late ? 'Atrasado' : 'Em aberto'}
    </span>
  )
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
  ariaLabel: string
}) {
  return (
    <div className="segmented" role="tablist" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          role="tab"
          aria-selected={value === option.value}
          className={value === option.value ? 'is-active' : ''}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
  busy = false,
}: {
  open: boolean
  title: string
  description: string
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
  busy?: boolean
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button variant="danger" onClick={onConfirm} disabled={busy}>{busy ? 'Excluindo…' : confirmLabel}</Button>
        </>
      }
    >
      <p className="confirm-copy">Essa ação não pode ser desfeita.</p>
    </Sheet>
  )
}

interface ToastItem {
  id: number
  message: string
  tone: 'success' | 'error'
}

const ToastContext = createContext<{ toast: (message: string, tone?: 'success' | 'error') => void } | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const toast = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now() + Math.random()
    setItems((current) => [...current, { id, message, tone }])
    window.setTimeout(() => setItems((current) => current.filter((item) => item.id !== id)), 4200)
  }, [])
  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="toast-viewport" aria-live="polite" aria-atomic="false">
        {items.map((item) => (
          <div key={item.id} className={`toast toast--${item.tone}`}>{item.message}</div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const value = useContext(ToastContext)
  if (!value) throw new Error('useToast deve ser usado dentro de ToastProvider.')
  return value
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-state" role="alert">
      <p>{message}</p>
      {onRetry ? <Button variant="secondary" size="sm" onClick={onRetry}>Tentar novamente</Button> : null}
    </div>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <span className={`skeleton ${className}`} aria-hidden="true" />
}

export function Amount({ cents, tone = 'default' }: { cents: number; tone?: 'default' | 'positive' | 'negative' | 'muted' }) {
  return <span className={`amount amount--${tone}`}>{formatCurrency(cents)}</span>
}
