import { useCallback, useEffect, useState } from 'react'
import { ArrowUpRight, LoaderCircle, Lock, MapPin, ShieldCheck, UserRound } from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { Badge, Card, CardBody, CardHeader, Empty, PageHeader } from '../components/ui'

type Func = { id: string; nome: string; is_gerente: boolean; ativo: boolean; filiais: string[] }

const FUNCIONARIOS_P7STORE_URL = 'https://p7store.vercel.app/settings'

/**
 * Lojas de cada funcionário. Por padrão o funcionário trabalha em todas;
 * o gerente pode limitar a uma ou mais filiais. O cadastro do funcionário continua na P7Store.
 */
export function FuncionariosPage() {
  const { filiais } = useDados()
  const { acesso } = useAuth()
  const [lista, setLista] = useState<Func[]>([])
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState('')
  const [erro, setErro] = useState('')
  const ativas = filiais.filter((f) => f.ativo)

  const carregar = useCallback(async () => {
    if (!acesso?.isGerente) return
    setCarregando(true)
    setErro('')
    try {
      const r = await api.listarFuncionarios(acesso.empresaId)
      setLista((r || []).map((f) => ({ ...f, filiais: (f.filiais || []).map(String) })))
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar os funcionários.')
    } finally {
      setCarregando(false)
    }
  }, [acesso?.isGerente, acesso?.empresaId])

  useEffect(() => { void carregar() }, [carregar])

  if (!acesso?.isGerente) {
    return (
      <>
        <PageHeader titulo="Funcionários" />
        <Card><CardBody className="flex flex-col items-center gap-3 py-14 text-center">
          <Lock className="h-8 w-8 text-slate-500" />
          <p className="text-sm text-slate-300">Só o dono ou um gerente pode ver esta tela.</p>
        </CardBody></Card>
      </>
    )
  }

  async function alternar(f: Func, filialId: string | null) {
    // null = "Todas as lojas"
    const nova = filialId == null ? [] : f.filiais.includes(filialId) ? f.filiais.filter((x) => x !== filialId) : [...f.filiais, filialId]
    setSalvando(f.id)
    setErro('')
    try {
      await api.salvarFuncionarioFiliais(acesso!.empresaId, f.id, nova)
      setLista((l) => l.map((x) => (x.id === f.id ? { ...x, filiais: nova } : x)))
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível salvar.')
    } finally {
      setSalvando('')
    }
  }

  return (
    <>
      <PageHeader titulo="Funcionários" sub="Em quais lojas cada funcionário pode trabalhar" acao={
        <a className="btn-ghost" href={FUNCIONARIOS_P7STORE_URL} target="_blank" rel="noreferrer">Cadastrar na P7Store <ArrowUpRight className="h-4 w-4" /></a>
      } />
      {erro && <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{erro}</div>}

      <Card>
        <CardHeader titulo="Lojas liberadas" sub="Sem nenhuma loja marcada, o funcionário trabalha em todas" />
        <CardBody className="space-y-2">
          {ativas.length === 0 && <p className="text-sm text-slate-400">Cadastre as filiais em Configurações para poder limitar os funcionários a lojas específicas.</p>}
          {carregando ? <p className="flex items-center gap-2 text-sm text-slate-400"><LoaderCircle className="h-4 w-4 animate-spin" /> Carregando...</p>
            : lista.length === 0 ? <Empty titulo="Nenhum funcionário cadastrado" mensagem="Os funcionários são cadastrados na P7Store e recebem o link de acesso ao Mercatto por lá." />
            : lista.map((f) => (
              <div key={f.id} className={`flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[.03] p-3 ${f.ativo ? '' : 'opacity-50'}`}>
                <UserRound className="h-4 w-4 text-slate-400" />
                <div className="min-w-40 flex-1">
                  <p className="font-semibold text-white">{f.nome}</p>
                  <div className="mt-0.5 flex gap-1">
                    {f.is_gerente ? <Badge tone="brand"><ShieldCheck className="mr-1 inline h-3 w-3" />Gerente</Badge> : <Badge>Caixa</Badge>}
                    {!f.ativo && <Badge tone="amber">Inativo</Badge>}
                  </div>
                </div>
                {ativas.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button disabled={salvando === f.id} onClick={() => void alternar(f, null)}
                      className={`rounded-lg border px-2.5 py-1 text-xs ${f.filiais.length === 0 ? 'border-brand-500/50 bg-brand-500/15 text-brand-200' : 'border-white/10 text-slate-400 hover:text-white'}`}>
                      Todas as lojas
                    </button>
                    {ativas.map((l) => (
                      <button key={l.id} disabled={salvando === f.id} onClick={() => void alternar(f, l.id)}
                        className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs ${f.filiais.includes(l.id) ? 'border-brand-500/50 bg-brand-500/15 text-brand-200' : 'border-white/10 text-slate-400 hover:text-white'}`}>
                        <MapPin className="h-3 w-3" />{l.nome}
                      </button>
                    ))}
                    {salvando === f.id && <LoaderCircle className="h-4 w-4 animate-spin text-slate-400" />}
                  </div>
                )}
              </div>
            ))}
          <p className="pt-2 text-[11px] leading-relaxed text-slate-500">Quem não é gerente usa o Mercatto como caixa: vê o PDV, o próprio caixa do dia e o estoque, mas não vê o painel de faturamento, os relatórios nem as configurações. Para tornar alguém gerente, marque "gerente" no cadastro do funcionário na P7Store.</p>
        </CardBody>
      </Card>
    </>
  )
}
