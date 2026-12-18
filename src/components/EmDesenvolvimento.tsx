import { Rocket } from 'lucide-react'

/** Padrão do ecossistema: área que depende de outro app nunca quebra o restante da página. */
export function EmDesenvolvimento({
  app,
  descricao = 'Esta área reúne dados de outro aplicativo do ecossistema.',
}: {
  app: string
  descricao?: string
}) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-brand-500/30 bg-gradient-to-br from-brand-500/10 via-[#12151d] to-sky-500/5">
      <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-400">
          <Rocket className="h-7 w-7" />
        </div>
        <div className="text-sm font-medium text-brand-400">Em breve</div>
        <div className="text-lg font-semibold text-white">Integração com outro App — Em desenvolvimento</div>
        <div className="text-sm text-slate-400">Conectando ao {app}</div>
        <p className="mt-2 max-w-md text-xs text-slate-500">{descricao}</p>
        <p className="mt-1 text-[11px] text-slate-500">O restante do painel segue funcionando normalmente.</p>
      </div>
    </div>
  )
}
