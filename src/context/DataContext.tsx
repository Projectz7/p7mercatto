import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from './AuthContext'
import { api } from '../lib/data'
import { VAZIO, type Dados } from '../types'

type DataCtx = {
  dados: Dados
  carregando: boolean
  erro: string
  recarregar: () => Promise<void>
  executar: (fn: () => Promise<unknown>, mensagem?: string) => Promise<boolean>
}

const Ctx = createContext<DataCtx>({
  dados: VAZIO,
  carregando: true,
  erro: '',
  recarregar: async () => {},
  executar: async () => false,
})

export function DataProvider({ children }: { children: ReactNode }) {
  const { acesso } = useAuth()
  const empresaId = acesso?.empresaId || ''
  const [dados, setDados] = useState<Dados>(VAZIO)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  const recarregar = useCallback(async () => {
    if (!empresaId) {
      setDados(VAZIO)
      setCarregando(false)
      return
    }
    setCarregando(true)
    setErro('')
    try {
      setDados(await api.carregar(empresaId))
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar os dados.')
    } finally {
      setCarregando(false)
    }
  }, [empresaId])

  useEffect(() => {
    void recarregar()
  }, [recarregar])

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
    () => ({ dados, carregando, erro, recarregar, executar }),
    [dados, carregando, erro, recarregar, executar],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useDados(): DataCtx {
  return useContext(Ctx)
}
