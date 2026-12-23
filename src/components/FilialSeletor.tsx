import { useState } from 'react'
import { Check, LoaderCircle, MapPin, Plus, Store } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useDados } from '../context/DataContext'
import { api } from '../lib/data'
import { TODAS } from '../lib/filial'
import { Button, Input, Modal } from './ui'

/**
 * Escolha da filial desta máquina, num lugar só: o funcionário toca, escolhe a loja
 * e tudo o que vender ou adicionar fica nela. O gerente cria uma loja aqui mesmo, só com o nome.
 */
export function EscolhaFilial({ aoEscolher }: { aoEscolher?: () => void }) {
  const { acesso } = useAuth()
  const { filiaisDoUsuario, filialId, escolherFilial, recarregar } = useDados()
  const [nome, setNome] = useState('')
  const [criando, setCriando] = useState(false)
  const [erro, setErro] = useState('')
  const ativas = filiaisDoUsuario
  const gerente = acesso?.isGerente === true

  function escolher(id: string) {
    escolherFilial(id)
    aoEscolher?.()
  }

  async function criar() {
    if (!nome.trim() || !acesso) return
    setCriando(true)
    setErro('')
    try {
      const r: any = await api.salvarFilial(acesso.empresaId, { nome: nome.trim() })
      await recarregar()
      setNome('')
      if (r?.id) escolher(String(r.id))
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível criar a filial.')
    } finally {
      setCriando(false)
    }
  }

  return (
    <div className="space-y-3 text-left">
      {ativas.length === 0 && (
        <p className="text-sm text-slate-400">Esta empresa ainda é uma loja só. Para separar estoque, vendas e caixa por loja, crie a primeira filial: o estoque atual passa para ela.</p>
      )}
      <div className="grid gap-2">
        {ativas.map((f) => (
          <button key={f.id} onClick={() => escolher(f.id)}
            className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition ${filialId === f.id ? 'border-brand-500/60 bg-brand-500/15' : 'border-white/10 bg-white/[.03] hover:bg-white/[.06]'}`}>
            <Store className="h-5 w-5 shrink-0 text-brand-400" />
            <span className="min-w-0 flex-1"><span className="block font-semibold text-white">{f.nome}</span>{f.endereco && <span className="block truncate text-xs text-slate-500">{f.endereco}</span>}</span>
            {filialId === f.id && <Check className="h-4 w-4 text-brand-300" />}
          </button>
        ))}
        {gerente && ativas.length > 1 && (
          <button onClick={() => escolher(TODAS)} className={`rounded-xl border px-4 py-2 text-xs ${filialId === TODAS ? 'border-blue-500/50 bg-blue-500/10 text-blue-200' : 'border-white/10 text-slate-400 hover:text-white'}`}>
            Ver todas as filiais juntas (só consulta)
          </button>
        )}
      </div>
      {gerente && (
        <div className="flex gap-2 border-t border-white/10 pt-3">
          <Input value={nome} onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void criar() }} placeholder="Nome da nova filial (ex.: Loja Centro)" />
          <Button variant="primary" disabled={criando || !nome.trim()} onClick={() => void criar()}>
            {criando ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Criar
          </Button>
        </div>
      )}
      {erro && <p className="text-xs text-red-300">{erro}</p>}
    </div>
  )
}

/** Botão "Filial" no topo da tela. Aparece quando há filiais, ou para o gerente criar a primeira. */
export function BotaoFilial() {
  const { acesso } = useAuth()
  const { filiais, filialNome } = useDados()
  const [aberto, setAberto] = useState(false)
  const temFiliais = filiais.some((f) => f.ativo)
  if (!temFiliais && !acesso?.isGerente) return null
  return (
    <>
      <button onClick={() => setAberto(true)} title="Filial desta máquina"
        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold ${temFiliais ? 'border-brand-500/40 bg-brand-500/10 text-brand-200 hover:bg-brand-500/20' : 'border-white/10 text-slate-400 hover:text-white'}`}>
        <MapPin className="h-4 w-4" />
        <span className="max-w-[160px] truncate">{temFiliais ? (filialNome || 'Escolher filial') : 'Filial'}</span>
      </button>
      <Modal aberto={aberto} titulo="Filial desta máquina" onFechar={() => setAberto(false)}>
        <EscolhaFilial aoEscolher={() => setAberto(false)} />
      </Modal>
    </>
  )
}
