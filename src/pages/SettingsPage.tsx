import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Download, FileJson, PencilLine, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useBootstrap, useMonth } from '../lib/query'
import { monthLabel } from '../lib/dates'
import type { Category } from '../lib/types'
import { Button, ConfirmDialog, PageHeading, useToast } from '../components/ui'
import { Field } from '../components/ui'
import { isLocalMode } from '../lib/env'
import { getAiConfig, setAiConfig } from '../lib/localAssistant'
import { CategoryDrawer } from '../components/CategoryDrawer'

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export function SettingsPage() {
  const { month } = useMonth()
  const { data } = useBootstrap()
  const { user, isDemo, logout } = useAuth()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [categoryDrawer, setCategoryDrawer] = useState<{ open: boolean; category: Category | null }>({ open: false, category: null })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [aiBaseUrl, setAiBaseUrl] = useState(() => getAiConfig().baseUrl)
  const [aiModel, setAiModel] = useState(() => getAiConfig().model)
  const [aiKey, setAiKey] = useState(() => getAiConfig().apiKey)

  const saveAiConfig = () => {
    setAiConfig({ baseUrl: aiBaseUrl, model: aiModel, apiKey: aiKey })
    toast('Configurações de IA salvas.')
  }
  const categories = data?.categories ?? []

  const exportData = async (format: 'csv' | 'json') => {
    try {
      const blob = await api.exportData(format, month)
      download(blob, format === 'csv' ? `controle-total-${month}.csv` : 'controle-total-backup.json')
      toast(format === 'csv' ? 'CSV do mês exportado.' : 'Backup JSON exportado.')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Não foi possível exportar.', 'error')
    }
  }

  const deleteAccount = async () => {
    setBusy(true)
    try {
      await api.deleteAccount()
      queryClient.clear()
      if (isDemo) {
        window.location.reload()
        return
      }
      await logout()
      toast('Seus dados financeiros foram apagados.')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Não foi possível apagar os dados.', 'error')
    } finally {
      setBusy(false)
      setConfirmDelete(false)
    }
  }

  return (
    <div className="settings-page">
      <PageHeading title="Ajustes" description="Categorias, dados da conta e uma saída limpa quando precisar." />

      <section className="settings-section" aria-labelledby="account-heading">
        <div className="settings-section__header"><div><h2 id="account-heading">Conta</h2><p>Você está conectado como {user?.email}.</p></div><span className="account-chip">{isDemo ? 'Demonstração' : isLocalMode ? 'Local' : 'Google'}</span></div>
        <div className="settings-row"><div><strong>Controle Total</strong><span>Seus dados financeiros ficam ligados somente a esta conta.</span></div><button className="text-button" onClick={() => void logout()}>Sair</button></div>
      </section>

      {isLocalMode ? (
        <section className="settings-section" aria-labelledby="ai-heading">
          <div className="settings-section__header"><div><h2 id="ai-heading">Assistente de IA</h2><p>Seus dados ficam no aparelho; só o assistente usa este endpoint compatível com OpenAI (chat/completions).</p></div></div>
          <div className="ai-config-form">
            <Field label="Endpoint (base URL)" htmlFor="ai-base-url"><input id="ai-base-url" value={aiBaseUrl} onChange={(event) => setAiBaseUrl(event.target.value)} placeholder="https://ai-gateway.kilo.ai/api/v1" autoComplete="off" /></Field>
            <Field label="Modelo" htmlFor="ai-model"><input id="ai-model" value={aiModel} onChange={(event) => setAiModel(event.target.value)} placeholder="kilo-auto/free" autoComplete="off" /></Field>
            <Field label="Chave da API" htmlFor="ai-key" hint="Opcional, conforme o endpoint"><input id="ai-key" type="password" value={aiKey} onChange={(event) => setAiKey(event.target.value)} placeholder="Deixe vazio se não for exigida" autoComplete="off" /></Field>
            <div className="ai-config-form__action"><Button variant="primary" onClick={saveAiConfig}>Salvar IA</Button></div>
          </div>
          <p className="table-hint">Exemplo: Kilo Gateway — https://ai-gateway.kilo.ai/api/v1 · modelo kilo-auto/free. O assistente executa as ações diretamente nos dados locais do aparelho.</p>
        </section>
      ) : null}

      <section className="settings-section" aria-labelledby="categories-heading">
        <div className="settings-section__header"><div><h2 id="categories-heading">Categorias</h2><p>Organize as despesas e receitas do seu jeito.</p></div><Button variant="secondary" size="sm" onClick={() => setCategoryDrawer({ open: true, category: null })}><Plus size={15} /> Nova categoria</Button></div>
        <div className="category-columns">
          {(['expense', 'income'] as const).map((kind) => (
            <div key={kind} className="category-group">
              <h3>{kind === 'expense' ? 'Despesas' : 'Receitas'}</h3>
              <ul>
                {categories.filter((item) => item.kind === kind).map((item) => (
                  <li key={item.id}><i style={{ background: item.color }} /><span>{item.name}</span><button className="icon-button icon-button--quiet" onClick={() => setCategoryDrawer({ open: true, category: item })} aria-label={`Editar ${item.name}`}><PencilLine size={15} /></button></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="settings-section" aria-labelledby="export-heading">
        <div className="settings-section__header"><div><h2 id="export-heading">Seus dados</h2><p>Leve uma cópia para onde quiser.</p></div></div>
        <div className="settings-actions">
          <button className="export-card" onClick={() => void exportData('csv')}><Download size={18} /><span><strong>CSV de {monthLabel(month)}</strong><small>Uma linha por lançamento</small></span></button>
          <button className="export-card" onClick={() => void exportData('json')}><FileJson size={18} /><span><strong>Backup completo</strong><small>JSON com histórico, metas e investimentos</small></span></button>
          {isDemo ? <button className="export-card" onClick={() => { void api.resetDemo().then(() => window.location.reload()) }}><RotateCcw size={18} /><span><strong>Restaurar demonstração</strong><small>Volta aos dados de exemplo</small></span></button> : null}
        </div>
      </section>

      <section className="settings-section settings-section--danger" aria-labelledby="danger-heading">
        <div className="settings-section__header"><div><h2 id="danger-heading">Apagar meus dados</h2><p>Remove lançamentos, orçamentos, metas e investimentos desta conta.</p></div></div>
        <div className="settings-row"><div><strong>Excluir dados financeiros</strong><span>A conta continua existindo; somente os dados financeiros deste app são apagados.</span></div><button className="text-button text-button--danger" onClick={() => setConfirmDelete(true)}><Trash2 size={15} /> Apagar dados</button></div>
      </section>

      <CategoryDrawer open={categoryDrawer.open} onClose={() => setCategoryDrawer({ open: false, category: null })} category={categoryDrawer.category} />
      <ConfirmDialog open={confirmDelete} title="Apagar todos os dados?" description="Essa ação remove seu histórico financeiro do Controle Total de forma permanente." confirmLabel="Apagar dados" onClose={() => setConfirmDelete(false)} onConfirm={() => void deleteAccount()} busy={busy} />
    </div>
  )
}
