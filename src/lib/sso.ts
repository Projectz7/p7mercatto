import { setEmpresaToken, supabase } from './supabase'
import { limparSessao } from './session'

/** Login por hash recebido da P7Store — este app nunca abre tela de login. */
export async function ssoHashLogin(): Promise<void> {
  const hash = window.location.hash
  if (!hash || !hash.includes('access_token=')) return
  const params = new URLSearchParams(hash.slice(1))
  const accessToken = params.get('access_token')
  if (!accessToken) return
  const refreshToken = params.get('refresh_token') || ''
  // Gestor entrou agora pela P7Store: descarta o acesso de funcionário que estava neste navegador.
  limparSessao()
  setEmpresaToken(null)
  const expiresIn = Number(params.get('expires_in')) || 3600
  try {
    await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: 'bearer',
      expires_in: expiresIn,
      expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    } as any)
  } catch {
    // hash inválido: mantém a sessão por token, se houver
  }
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
}
