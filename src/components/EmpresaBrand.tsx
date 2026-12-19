import { useEffect } from 'react'
import { useDados } from '../context/DataContext'
import { cn } from '../lib/utils'
import { BrandHeader } from './BrandHeader'

/** Logo da empresa (cadastro da P7Store). Só aceita https. */
export function logoEmpresa(empresa: Record<string, any> | null | undefined): string {
  const url = empresa?.logo_url
  return typeof url === 'string' && /^https:\/\//.test(url) ? url : ''
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean)
  return ((partes[0]?.[0] || '') + (partes[1]?.[0] || '')).toUpperCase() || 'M'
}

export function EmpresaMark({ className }: { className?: string }) {
  const { dados } = useDados()
  const nome = String(dados.empresa?.nome || '')
  const logo = logoEmpresa(dados.empresa)
  if (logo) {
    return <img src={logo} alt="" className={cn('h-11 w-11 shrink-0 rounded-xl bg-white object-cover', className)} />
  }
  return (
    <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-amber-400 text-base font-extrabold text-black shadow-glow', className)}>
      {iniciais(nome)}
    </div>
  )
}

/** Dentro do app predomina a marca da empresa; sem empresa carregada, mostra a marca P7Mercatto. */
export function EmpresaBrand() {
  const { dados } = useDados()
  const nome = String(dados.empresa?.nome || '').trim()
  const subtitulo = String(dados.empresa?.subtitle || '').trim()

  const logo = logoEmpresa(dados.empresa)
  useEffect(() => {
    if (nome) document.title = `${nome} — PDV e Estoque`
    if (logo) {
      const icone = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
      if (icone) { icone.removeAttribute('type'); icone.href = logo }
    }
  }, [nome, logo])

  if (!nome) return <BrandHeader />
  return (
    <div className="flex items-center gap-3">
      <EmpresaMark />
      <div className="min-w-0">
        <div className="truncate text-lg font-extrabold leading-tight tracking-tight text-white" title={nome}>{nome}</div>
        <div className="mt-0.5 truncate text-[10px] font-medium uppercase tracking-[.18em] text-slate-500">
          {subtitulo || <>Estoque <span className="text-brand-500">|</span> Vendas <span className="text-brand-500">|</span> Controle</>}
        </div>
      </div>
    </div>
  )
}
