import { ShoppingBasket } from 'lucide-react'
import { cn } from '../lib/utils'

export function BrandMark({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-amber-400 text-black shadow-glow',
        className,
      )}
    >
      <ShoppingBasket className="h-6 w-6" strokeWidth={2.4} />
    </div>
  )
}

export function BrandHeader({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <BrandMark className={compact ? 'h-9 w-9' : ''} />
      <div className="min-w-0">
        <div className="truncate text-lg font-extrabold leading-none tracking-tight text-white">
          P7<span className="text-brand-400">Mercatto</span>
        </div>
        {!compact && (
          <div className="mt-1 truncate text-[10px] font-medium uppercase tracking-[.18em] text-slate-500">
            Estoque <span className="text-brand-500">|</span> Vendas <span className="text-brand-500">|</span> Controle
          </div>
        )}
      </div>
    </div>
  )
}
