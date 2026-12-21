import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { lerSessao } from './session'
import { filialDoCabecalho } from './filial'

/** Mesmo projeto do P7Store — nenhum banco novo. */
export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://pnijzmqygibhwbcnkklm.supabase.co'
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'public-anon-key'
export const SUPABASE_CONFIGURADO = Boolean(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY,
)

// Funcionário: token por app enviado como header; as RLS/RPCs leem esse contexto.
let empresaToken: string | null = lerSessao()?.token || null

const customFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers || {})
  if (empresaToken) headers.set('x-empresa-token', empresaToken)
  const filial = filialDoCabecalho()
  if (filial) headers.set('x-filial-id', filial)
  return fetch(input, { ...init, headers })
}

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { fetch: customFetch as any },
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
})

export function setEmpresaToken(token: string | null): void {
  empresaToken = token ?? null
}

export function getEmpresaToken(): string | null {
  return empresaToken
}
