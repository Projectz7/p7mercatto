export type SessaoToken = {
  id: string
  nome: string
  isGerente: boolean
  empresaId: string
  token: string
}

const KEY = 'p7mercatto_session'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Só persiste sessões com empresa e token válidos — nada de objeto cru de outro app. */
export function salvarSessao(s: SessaoToken): void {
  if (!UUID.test(s.empresaId) || !s.token) return
  const limpo: SessaoToken = {
    id: String(s.id || '').slice(0, 80),
    nome: String(s.nome || '').slice(0, 120),
    isGerente: s.isGerente === true,
    empresaId: s.empresaId,
    token: s.token,
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(limpo))
  } catch {
    // storage indisponível: segue sem persistência
  }
}

/** Normaliza/sanitiza qualquer cache antes de ir para o render. */
export function lerSessao(): SessaoToken | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const o: any = JSON.parse(raw)
    if (!o || typeof o !== 'object') return null
    const empresaId = typeof o.empresaId === 'string' ? o.empresaId : typeof o.empresa_id === 'string' ? o.empresa_id : ''
    const token = typeof o.token === 'string' ? o.token : ''
    if (!UUID.test(empresaId) || !token) return null
    return {
      id: typeof o.id === 'string' ? o.id.slice(0, 80) : '',
      nome: typeof o.nome === 'string' ? o.nome.slice(0, 120) : '',
      isGerente: o.isGerente === true || o.is_gerente === true,
      empresaId,
      token,
    }
  } catch {
    return null
  }
}

export function limparSessao(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // ignore
  }
}
