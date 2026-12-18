import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { resolverAcesso, sair, type Acesso } from '../lib/auth'

type AuthCtx = {
  acesso: Acesso | null
  carregando: boolean
  recarregar: () => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthCtx>({
  acesso: null,
  carregando: true,
  recarregar: async () => {},
  signOut: async () => {},
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [acesso, setAcesso] = useState<Acesso | null>(null)
  const [carregando, setCarregando] = useState(true)

  const recarregar = useCallback(async () => {
    setCarregando(true)
    const a = await resolverAcesso()
    setAcesso(a)
    setCarregando(false)
  }, [])

  useEffect(() => {
    void recarregar()
  }, [recarregar])

  const value = useMemo(
    () => ({ acesso, carregando, recarregar, signOut: sair }),
    [acesso, carregando, recarregar],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth(): AuthCtx {
  return useContext(Ctx)
}

export function useEmpresaId(): string {
  return useAuth().acesso?.empresaId || ''
}
