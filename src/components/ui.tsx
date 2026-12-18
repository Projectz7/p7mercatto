import { LoaderCircle, X } from 'lucide-react'
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cn } from '../lib/utils'

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost' | 'danger'
  sm?: boolean
}

export function Button({ variant = 'ghost', sm, className, ...props }: BtnProps) {
  return (
    <button
      className={cn(
        variant === 'primary' && 'btn-primary',
        variant === 'ghost' && 'btn-ghost',
        variant === 'danger' && 'btn-danger',
        sm && '!px-3 !py-1.5 !text-xs',
        className,
      )}
      {...props}
    />
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('card', className)}>{children}</div>
}

export function CardHeader({ titulo, acao, sub }: { titulo: string; sub?: string; acao?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
      <div>
        <h2 className="text-base font-semibold text-white">{titulo}</h2>
        {sub && <p className="mt-0.5 text-xs text-slate-400">{sub}</p>}
      </div>
      {acao}
    </div>
  )
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('p-5', className)}>{children}</div>
}

export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return <label className={cn('label', className)}>{children}</label>
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(props, ref) {
  return <input ref={ref} {...props} className={cn('input', props.className)} />
})

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn('input min-h-20 resize-y', props.className)} />
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn('input cursor-pointer', props.className)} />
}

export function Badge({
  children,
  tone = 'slate',
}: {
  children: ReactNode
  tone?: 'slate' | 'green' | 'amber' | 'red' | 'blue' | 'brand'
}) {
  const tones: Record<string, string> = {
    slate: 'bg-white/10 text-slate-300',
    green: 'bg-emerald-500/15 text-emerald-300',
    amber: 'bg-amber-500/15 text-amber-300',
    red: 'bg-red-500/15 text-red-300',
    blue: 'bg-sky-500/15 text-sky-300',
    brand: 'bg-brand-500/15 text-brand-300',
  }
  return <span className={cn('badge', tones[tone])}>{children}</span>
}

export function Modal({
  aberto,
  titulo,
  onFechar,
  children,
  largura = 'max-w-lg',
}: {
  aberto: boolean
  titulo: string
  onFechar: () => void
  children: ReactNode
  largura?: string
}) {
  if (!aberto) return null
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 py-10 backdrop-blur-sm">
      <div className={cn('card w-full animate-fade-up', largura)}>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <h3 className="font-semibold text-white">{titulo}</h3>
          <button onClick={onFechar} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

export function Kpi({
  titulo,
  valor,
  icone,
  detalhe,
  tom = 'brand',
}: {
  titulo: string
  valor: string
  icone: ReactNode
  detalhe?: string
  tom?: 'brand' | 'green' | 'blue' | 'amber'
}) {
  const tons = {
    brand: 'text-brand-400 bg-brand-500/10',
    green: 'text-emerald-400 bg-emerald-500/10',
    blue: 'text-sky-400 bg-sky-500/10',
    amber: 'text-amber-400 bg-amber-500/10',
  }
  return (
    <Card className="animate-fade-up p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">{titulo}</p>
          <p className="money mt-2 truncate text-2xl text-white">{valor}</p>
          {detalhe && <p className="mt-1 truncate text-xs text-slate-500">{detalhe}</p>}
        </div>
        <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', tons[tom])}>{icone}</div>
      </div>
    </Card>
  )
}

export function Empty({ titulo, mensagem, acao }: { titulo: string; mensagem?: string; acao?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
      <div className="text-base font-semibold text-slate-200">{titulo}</div>
      {mensagem && <p className="max-w-md text-sm text-slate-500">{mensagem}</p>}
      {acao && <div className="mt-3">{acao}</div>}
    </div>
  )
}

export function Loader({ msg = 'Carregando...' }: { msg?: string }) {
  return (
    <div className="flex min-h-60 flex-col items-center justify-center gap-3 text-slate-400">
      <LoaderCircle className="h-8 w-8 animate-spin text-brand-400" />
      <p className="text-sm">{msg}</p>
    </div>
  )
}

export function PageHeader({
  titulo,
  sub,
  acao,
}: {
  titulo: string
  sub?: string
  acao?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="animate-fade-up">
        <h1 className="title">{titulo}</h1>
        {sub && <p className="subtitle">{sub}</p>}
      </div>
      {acao}
    </div>
  )
}

export function ErroBanner({ mensagem }: { mensagem: string }) {
  if (!mensagem) return null
  return (
    <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
      {mensagem}
    </div>
  )
}
