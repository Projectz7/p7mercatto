import { supabase } from './supabase'
import { ssoHashLogin } from './sso'
import { lerSessao, limparSessao } from './session'

export type Acesso = {
  empresaId: string
  nome: string
  isGerente: boolean
  origem: 'auth' | 'token'
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Dono/gerente: sessão Supabase recebida por hash da P7Store.
 * Funcionário: token por app validado em /access/:token.
 * Nunca abre tela de login — sem acesso, o chamador mostra aviso inline.
 */
export async function resolverAcesso(): Promise<Acesso | null> {
  await ssoHashLogin()

  try {
    const { data } = await supabase.auth.getSession()
    if (data.session) {
      const { data: empresaId, error } = await supabase.rpc('p7mercatto_admin_empresa' as any)
      if (!error && typeof empresaId === 'string' && UUID.test(empresaId)) {
        return {
          empresaId,
          nome: data.session.user.email || 'Gestor',
          isGerente: true,
          origem: 'auth',
        }
      }
    }
  } catch {
    // cai para a sessão por token
  }

  const s = lerSessao()
  if (!s) return null
  return {
    empresaId: s.empresaId,
    nome: s.nome || 'Colaborador',
    isGerente: s.isGerente,
    origem: 'token',
  }
}

export async function sair(): Promise<void> {
  limparSessao()
  try {
    await supabase.auth.signOut()
  } catch {
    // ignore
  }
  window.location.href = 'https://p7store.vercel.app/auth'
}
