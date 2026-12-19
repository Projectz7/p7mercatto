import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { LoaderCircle, ShieldX, ShoppingBasket } from 'lucide-react'
import { supabase, setEmpresaToken } from '../lib/supabase'
import { salvarSessao } from '../lib/session'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Única entrada de funcionários: link gerado pela P7Store. Sem formulário de login. */
export function AccessPage() {
  const { token } = useParams()
  const [erro, setErro] = useState('')

  useEffect(() => {
    if (!token) {
      setErro('Link de acesso inválido.')
      return
    }
    let ativo = true
    ;(async () => {
      try {
        const { data, error } = await supabase.rpc('validar_app_token' as any, {
          p_token: token,
          p_app_id: 'p7mercatto',
        })
        if (!ativo) return
        const row: any = typeof data === 'string' ? JSON.parse(data) : data
        if (error || !row || row.error) {
          setErro(row?.error || 'Não foi possível validar o acesso.')
          return
        }
        const empresaId = String(row.empresa_id || '')
        if (!UUID.test(empresaId)) {
          setErro('Empresa inválida no link.')
          return
        }
        // Máquina compartilhada: quem entrou por último é o operador. Encerra a sessão de gestor deste navegador.
        try { await supabase.auth.signOut({ scope: 'local' }) } catch { /* ignore */ }
        salvarSessao({
          id: String(row.id || ''),
          nome: String(row.nome || ''),
          isGerente: row.is_gerente === true,
          empresaId,
          token,
        })
        setEmpresaToken(token)
        window.location.replace('/')
      } catch {
        if (ativo) setErro('Falha ao validar o acesso. Tente novamente.')
      }
    })()
    return () => {
      ativo = false
    }
  }, [token])

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-500/15 text-brand-400 shadow-glow">
        <ShoppingBasket className="h-8 w-8" />
      </div>
      {erro ? (
        <>
          <ShieldX className="h-10 w-10 text-red-400" />
          <h1 className="text-xl font-bold text-white">Acesso não autorizado</h1>
          <p className="max-w-md text-sm text-slate-400">{erro}</p>
          <a className="btn-ghost mt-2" href="https://p7store.vercel.app/auth">
            Abrir pela P7Store
          </a>
        </>
      ) : (
        <>
          <LoaderCircle className="h-8 w-8 animate-spin text-brand-400" />
          <p className="text-sm text-slate-400">Validando acesso ao P7Mercatto...</p>
        </>
      )}
    </div>
  )
}
