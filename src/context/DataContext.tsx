import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from './AuthContext'
import { api } from '../lib/data'
import { definirFilialAtiva, gravarFilialMaquina, lerFilialMaquina, TODAS } from '../lib/filial'
import { VAZIO, type Dados, type Filial } from '../types'

type EstoqueFilial = Array<{ filial_id: string; sku_id: string; quantidade: number }>

type DataCtx = {
  /** Dados da filial desta máquina (ou da empresa toda, se não há filiais ou o gerente escolheu "todas"). */
  dados: Dados
  /** Dados da empresa inteira, sem filtro de filial (fiado, cadastros). */
  dadosEmpresa: Dados
  filiais: Filial[]
  /** Filiais ativas em que quem está usando pode trabalhar. */
  filiaisDoUsuario: Filial[]
  /** Filial escolhida nesta máquina: id, TODAS ou vazio (ainda não escolheu). */
  filialId: string
  filialNome: string
  escolherFilial: (id: string) => void
  /** Quantidade de cada produto em cada filial. */
  estoqueFilial: EstoqueFilial
  carregando: boolean
  erro: string
  recarregar: () => Promise<void>
  executar: (fn: () => Promise<unknown>, mensagem?: string) => Promise<boolean>
}

const Ctx = createContext<DataCtx>({
  dados: VAZIO,
  dadosEmpresa: VAZIO,
  filiais: [],
  filiaisDoUsuario: [],
  filialId: '',
  filialNome: '',
  escolherFilial: () => {},
  estoqueFilial: [],
  carregando: true,
  erro: '',
  recarregar: async () => {},
  executar: async () => false,
})

/** Recorta os dados da empresa para uma filial: estoque da filial e movimentos dela. */
function daFilial(d: Dados, filialId: string, estoque: EstoqueFilial): Dados {
  const qtd = new Map<string, number>()
  for (const e of estoque) if (e.filial_id === filialId) qtd.set(e.sku_id, e.quantidade)
  const daqui = (x: { filial_id?: string | null }) => x.filial_id === filialId
  return {
    ...d,
    produtos: d.produtos.map((p) => ({ ...p, quantidade_total: p.quantidade_sistema, quantidade_sistema: qtd.get(p.id) ?? 0 })),
    entradas: d.entradas.filter(daqui),
    saidas: d.saidas.filter(daqui),
    vendas: d.vendas.filter(daqui),
    lancamentos: d.lancamentos.filter(daqui),
  }
}

export function DataProvider({ children }: { children: ReactNode }) {
  const { acesso } = useAuth()
  const empresaId = acesso?.empresaId || ''
  const [dadosEmpresa, setDadosEmpresa] = useState<Dados>(VAZIO)
  const [filiais, setFiliais] = useState<Filial[]>([])
  const [estoqueFilial, setEstoqueFilial] = useState<EstoqueFilial>([])
  const [permitidas, setPermitidas] = useState<string[] | null>(null)
  const [filialEscolhida, setFilialEscolhida] = useState('')
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  useEffect(() => { setFilialEscolhida(lerFilialMaquina(empresaId)) }, [empresaId])

  // Filiais em que quem está usando pode trabalhar (o gerente pode limitar cada funcionário).
  const ativas = useMemo(
    () => filiais.filter((f) => f.ativo && (!permitidas || permitidas.includes(f.id))),
    [filiais, permitidas],
  )

  // Filial válida desta máquina. Operador comum não pode ficar em "todas".
  const filialId = useMemo(() => {
    if (!ativas.length) return ''
    if (filialEscolhida === TODAS) return acesso?.isGerente ? TODAS : ''
    if (ativas.some((f) => f.id === filialEscolhida)) return filialEscolhida
    // Liberado numa loja só: já entra nela.
    return permitidas && ativas.length === 1 ? ativas[0].id : ''
  }, [ativas, filialEscolhida, acesso?.isGerente, permitidas])

  // O cabeçalho x-filial-id precisa estar certo antes de qualquer chamada de escrita.
  definirFilialAtiva(filiais.some((f) => f.ativo), filialId)

  const recarregar = useCallback(async () => {
    if (!empresaId) {
      setDadosEmpresa(VAZIO)
      setFiliais([])
      setEstoqueFilial([])
      setPermitidas(null)
      setCarregando(false)
      return
    }
    setCarregando(true)
    setErro('')
    try {
      const [d, f] = await Promise.all([api.carregar(empresaId), api.carregarFiliais(empresaId)])
      setDadosEmpresa(d)
      setFiliais(f.filiais)
      setEstoqueFilial(f.estoque)
      setPermitidas(f.permitidas)
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar os dados.')
    } finally {
      setCarregando(false)
    }
  }, [empresaId])

  useEffect(() => {
    void recarregar()
  }, [recarregar])

  const escolherFilial = useCallback((id: string) => {
    gravarFilialMaquina(empresaId, id)
    setFilialEscolhida(id)
  }, [empresaId])

  const dados = useMemo(
    () => (filialId && filialId !== TODAS ? daFilial(dadosEmpresa, filialId, estoqueFilial) : dadosEmpresa),
    [dadosEmpresa, filialId, estoqueFilial],
  )

  const filialNome = filialId === TODAS ? 'Todas as filiais' : (ativas.find((f) => f.id === filialId)?.nome || '')
  const filiaisDoUsuario = ativas

  const executar = useCallback(
    async (fn: () => Promise<unknown>) => {
      try {
        await fn()
        await recarregar()
        return true
      } catch (e: any) {
        setErro(e?.message || 'Falha na operação.')
        return false
      }
    },
    [recarregar],
  )

  const value = useMemo(
    () => ({ dados, dadosEmpresa, filiais, filiaisDoUsuario, filialId, filialNome, escolherFilial, estoqueFilial, carregando, erro, recarregar, executar }),
    [dados, dadosEmpresa, filiais, filiaisDoUsuario, filialId, filialNome, escolherFilial, estoqueFilial, carregando, erro, recarregar, executar],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useDados(): DataCtx {
  return useContext(Ctx)
}
