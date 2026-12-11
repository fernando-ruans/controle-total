import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import type { Category, CategoryKind } from '../lib/types'
import { Button, ConfirmDialog, Field, Segmented, Sheet, useToast } from './ui'

const palette = ['#42695A', '#9A6A47', '#607B91', '#8D5F71', '#716A9B', '#A47A3E', '#5F7D73', '#8E584F', '#2F6A47', '#7B7D76']

export function CategoryDrawer({ open, onClose, category }: { open: boolean; onClose: () => void; category?: Category | null }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<CategoryKind>('expense')
  const [color, setColor] = useState(palette[0])
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(category?.name ?? '')
    setKind(category?.kind ?? 'expense')
    setColor(category?.color ?? palette[0])
  }, [category, open])

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['bootstrap'] })
    void queryClient.invalidateQueries({ queryKey: ['transactions'] })
    void queryClient.invalidateQueries({ queryKey: ['budgets'] })
  }

  const save = async () => {
    if (!name.trim()) {
      toast('Dê um nome à categoria.', 'error')
      return
    }
    setBusy(true)
    try {
      if (category) await api.updateCategory(category.id, { name: name.trim(), color })
      else await api.createCategory({ name: name.trim(), kind, color })
      refresh()
      toast(category ? 'Categoria atualizada.' : 'Categoria criada.')
      onClose()
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Não foi possível salvar.', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={category ? 'Editar categoria' : 'Nova categoria'}
        description="Categorias organizam orçamentos e relatórios."
        footer={<>{category ? <Button variant="ghost" className="footer-delete" onClick={() => setConfirm(true)}><Trash2 size={16} /> Excluir</Button> : null}<span className="footer-spacer" /><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={() => void save()} disabled={busy}>{busy ? 'Salvando…' : 'Salvar categoria'}</Button></>}
      >
        <div className="form-grid">
          <Field label="Nome" className="form-grid__full" htmlFor="cat-name"><input id="cat-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Pets, Casa, Viagens" autoFocus /></Field>
          {!category ? <div className="form-grid__full"><Segmented value={kind} options={[{ value: 'expense', label: 'Despesa' }, { value: 'income', label: 'Receita' }]} onChange={setKind} ariaLabel="Tipo da categoria" /></div> : null}
          <div className="field form-grid__full">
            <span className="field__label">Cor</span>
            <div className="color-palette" role="radiogroup" aria-label="Cor da categoria">
              {palette.map((item) => (
                <button key={item} role="radio" aria-checked={color === item} aria-label={`Cor ${item}`} style={{ background: item }} className={color === item ? 'is-selected' : ''} onClick={() => setColor(item)} />
              ))}
            </div>
          </div>
        </div>
      </Sheet>
      <ConfirmDialog open={confirm} title="Excluir categoria?" description={category ? `“${category.name}” será removida. Categorias com lançamentos não podem ser excluídas.` : ''} confirmLabel="Excluir categoria" onClose={() => setConfirm(false)} onConfirm={() => {
        if (!category) return
        setBusy(true)
        void api.deleteCategory(category.id).then(() => { refresh(); setConfirm(false); onClose(); toast('Categoria excluída.') }).catch((error: unknown) => toast(error instanceof Error ? error.message : 'Não foi possível excluir.', 'error')).finally(() => setBusy(false))
      }} busy={busy} />
    </>
  )
}
