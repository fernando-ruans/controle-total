import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import type { Investment } from '../lib/types'
import { Button, ConfirmDialog, Field, MoneyInput, Sheet, useToast } from './ui'

const classes = ['Renda fixa', 'Ações', 'FIIs', 'Fundos', 'Cripto', 'Outros']

export function InvestmentDrawer({ open, onClose, investment }: { open: boolean; onClose: () => void; investment?: Investment | null }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [assetClass, setAssetClass] = useState('Renda fixa')
  const [institution, setInstitution] = useState('')
  const [invested, setInvested] = useState(0)
  const [current, setCurrent] = useState(0)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(investment?.name ?? '')
    setAssetClass(investment?.assetClass ?? 'Renda fixa')
    setInstitution(investment?.institution ?? '')
    setInvested(investment?.investedCents ?? 0)
    setCurrent(investment?.currentValueCents ?? 0)
  }, [investment, open])

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['investments'] })
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  }

  const save = async () => {
    if (!name.trim()) {
      toast('Informe o nome do investimento.', 'error')
      return
    }
    setBusy(true)
    try {
      const payload = { name: name.trim(), assetClass, institution: institution || null, investedCents: invested, currentValueCents: current }
      if (investment) await api.updateInvestment(investment.id, payload)
      else await api.createInvestment(payload)
      refresh()
      toast(investment ? 'Investimento atualizado.' : 'Investimento adicionado.')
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
        title={investment ? 'Editar investimento' : 'Novo investimento'}
        description="Valores informados por você, sem cotação automática."
        footer={<>{investment ? <Button variant="ghost" className="footer-delete" onClick={() => setConfirm(true)}><Trash2 size={16} /> Excluir</Button> : null}<span className="footer-spacer" /><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={() => void save()} disabled={busy}>{busy ? 'Salvando…' : 'Salvar investimento'}</Button></>}
      >
        <div className="form-grid">
          <Field label="Nome do ativo" className="form-grid__full" htmlFor="inv-name"><input id="inv-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Tesouro Selic 2029, IVVB11" autoFocus /></Field>
          <Field label="Classe" htmlFor="inv-class"><select id="inv-class" value={assetClass} onChange={(event) => setAssetClass(event.target.value)}>{classes.map((item) => <option key={item} value={item}>{item}</option>)}</select></Field>
          <Field label="Instituição" htmlFor="inv-institution" hint="Opcional"><input id="inv-institution" value={institution} onChange={(event) => setInstitution(event.target.value)} placeholder="Nubank, Inter, corretora…" /></Field>
          <Field label="Valor investido" className="form-grid__full"><MoneyInput value={invested} onChange={setInvested} label="Valor investido" /></Field>
          <Field label="Valor atual" className="form-grid__full"><MoneyInput value={current} onChange={setCurrent} label="Valor atual" /></Field>
        </div>
      </Sheet>
      <ConfirmDialog open={confirm} title="Excluir investimento?" description={investment ? `“${investment.name}” sairá do seu portfólio.` : ''} confirmLabel="Excluir investimento" onClose={() => setConfirm(false)} onConfirm={() => {
        if (!investment) return
        setBusy(true)
        void api.deleteInvestment(investment.id).then(() => { refresh(); setConfirm(false); onClose(); toast('Investimento excluído.') }).catch((error: unknown) => toast(error instanceof Error ? error.message : 'Não foi possível excluir.', 'error')).finally(() => setBusy(false))
      }} busy={busy} />
    </>
  )
}
