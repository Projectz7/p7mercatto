import { useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  ArrowUpRight, BarChart3, Boxes, ClipboardList, CreditCard, LayoutDashboard,
  ListChecks, LogOut, MapPin, Menu, UserCog, PackagePlus, ShoppingCart, Store, Truck, Users, Wallet, X,
} from 'lucide-react'
import { AuthProvider, useAuth } from '../context/AuthContext'
import { DataProvider, useDados } from '../context/DataContext'
import { BrandMark } from './BrandHeader'
import { EmpresaBrand, EmpresaMark } from './EmpresaBrand'
import { Loader } from './ui'
import { SUPABASE_CONFIGURADO } from '../lib/supabase'
import { cn } from '../lib/utils'
import { TODAS } from '../lib/filial'

const NAV = [
  { grupo: 'Operação', itens: [
    { to: '/', label: 'Painel', icon: LayoutDashboard, end: true },
    { to: '/pdv', label: 'PDV — Caixa Registradora', icon: ShoppingCart },
    { to: '/caixa', label: 'Caixa', icon: Wallet },
  ] },
  { grupo: 'Mercadorias', itens: [
    { to: '/produtos', label: 'Produtos', icon: Boxes },
    { to: '/estoque', label: 'Estoque', icon: ClipboardList },
    { to: '/entradas', label: 'Entradas', icon: PackagePlus },
    { to: '/saidas', label: 'Saídas', icon: ArrowUpRight },
  ] },
  { grupo: 'Cadastros', itens: [
    { to: '/clientes', label: 'Clientes', icon: Users },
    { to: '/fornecedores', label: 'Fornecedores', icon: Truck },
    { to: '/funcionarios', label: 'Funcionários', icon: UserCog },
  ] },
  { grupo: 'Gestão', itens: [
    { to: '/relatorios', label: 'Relatórios', icon: BarChart3 },
    { to: '/configuracoes', label: 'Configurações', icon: ListChecks },
  ] },
]

// Perfil caixa (quem não é gerente) não vê faturamento nem gestão: só o PDV, o próprio caixa do dia e o operacional.
const SO_GERENTE = new Set(['/', '/relatorios', '/configuracoes', '/funcionarios'])

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { acesso } = useAuth()
  const podeVer = (to: string) => acesso?.isGerente === true || !SO_GERENTE.has(to)
  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto px-4 py-5">
      <div className="px-2"><EmpresaBrand /></div>
      <nav className="flex flex-col gap-5">
        {NAV.map((g) => (
          <div key={g.grupo}>
            <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[.18em] text-slate-600">{g.grupo}</p>
            <div className="flex flex-col gap-1">
              {g.itens.filter((i) => podeVer(i.to)).map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all',
                      isActive
                        ? 'bg-brand-500/15 text-brand-300 shadow-[inset_2px_0_0_#f97316]'
                        : 'text-slate-400 hover:bg-white/5 hover:text-slate-100',
                    )
                  }
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span className="truncate">{label}</span>
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="mt-auto rounded-xl border border-white/10 bg-white/[.03] p-3">
        <p className="text-[11px] leading-relaxed text-slate-500">
          Todos os dados são compartilhados com o ecossistema <span className="text-brand-400">P7Store</span>.
        </p>
        <p className="mt-1 text-[10px] uppercase tracking-[.16em] text-slate-600">Sistema P7Mercatto</p>
      </div>
    </div>
  )
}

function Conteudo() {
  const { acesso, carregando, signOut } = useAuth()
  const { dados, erro, filiais, filialId, filialNome, escolherFilial } = useDados()
  const filiaisAtivas = filiais.filter((f) => f.ativo)
  const [menu, setMenu] = useState(false)
  const location = useLocation()

  if (carregando) return <Loader msg="Validando seu acesso..." />

  if (!acesso) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <BrandMark className="h-16 w-16" />
        <h1 className="text-2xl font-bold text-white">P7Mercatto</h1>
        <p className="max-w-md text-sm text-slate-400">
          Este aplicativo não tem tela de login. Acesse pela P7Store para entrar com sua conta ou pelo link enviado pelo gestor.
        </p>
        <a className="btn-primary mt-2" href="https://p7store.vercel.app/auth">
          Abrir P7Store <ArrowUpRight className="h-4 w-4" />
        </a>
      </div>
    )
  }

  if (dados.assinatura && !dados.assinatura.liberado) {
    const venceu = dados.assinatura.ativo && !!dados.assinatura.expira_em
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <EmpresaMark className="h-16 w-16 text-xl" />
        <h1 className="text-2xl font-bold text-white">P7Mercatto bloqueado</h1>
        <p className="max-w-md text-sm text-slate-400">
          {venceu
            ? `A liberação do P7Mercatto para ${String(dados.empresa?.nome || 'esta empresa')} venceu em ${new Date(String(dados.assinatura.expira_em)).toLocaleDateString('pt-BR')}.`
            : `O P7Mercatto ainda não foi liberado para ${String(dados.empresa?.nome || 'esta empresa')}.`}
          {' '}Os dados continuam guardados. Fale com o administrador da P7Store para liberar.
        </p>
        <a className="btn-primary mt-2" href="https://p7store.vercel.app/upgrade">Ver planos na P7Store <ArrowUpRight className="h-4 w-4" /></a>
        <button className="text-xs text-slate-500 hover:underline" onClick={() => void signOut()}>Sair</button>
      </div>
    )
  }

  const diasRestantes = dados.assinatura?.expira_em
    ? Math.ceil((new Date(dados.assinatura.expira_em).getTime() - Date.now()) / 86400000)
    : null

  // Empresa com filiais: a máquina precisa dizer em qual loja está antes de operar.
  if (filiaisAtivas.length > 0 && !filialId) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-5 p-6 text-center">
        <EmpresaMark className="h-16 w-16 text-xl" />
        <div>
          <h1 className="text-2xl font-bold text-white">Em qual filial está esta máquina?</h1>
          <p className="mt-2 max-w-md text-sm text-slate-400">Escolha uma vez neste aparelho. As vendas, entradas e o caixa feitos aqui ficam nessa filial. Você pode trocar depois no topo da tela.</p>
        </div>
        <div className="grid w-full max-w-md gap-2">
          {filiaisAtivas.map((f) => (
            <button key={f.id} className="btn-ghost justify-start !py-3 text-left" onClick={() => escolherFilial(f.id)}>
              <Store className="h-4 w-4 text-brand-400" />
              <span className="min-w-0"><span className="block font-semibold text-white">{f.nome}</span>{f.endereco && <span className="block truncate text-xs text-slate-500">{f.endereco}</span>}</span>
            </button>
          ))}
          {acesso.isGerente && <button className="text-xs text-slate-500 hover:underline" onClick={() => escolherFilial(TODAS)}>Ver todas as filiais (só consulta)</button>}
        </div>
        <button className="text-xs text-slate-500 hover:underline" onClick={() => void signOut()}>Sair</button>
      </div>
    )
  }

  if (!acesso.isGerente && SO_GERENTE.has(location.pathname)) return <Navigate to="/pdv" replace />

  const atual = NAV.flatMap((g) => g.itens).find((i) => i.to === location.pathname)
  const titulo = atual?.label || 'P7Mercatto'

  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden w-[268px] shrink-0 border-r border-white/10 bg-[#0c0f15]/80 lg:block">
        <div className="sticky top-0 h-screen"><Sidebar /></div>
      </aside>

      {menu && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/70" onClick={() => setMenu(false)} />
          <div className="absolute left-0 top-0 h-full w-[280px] border-r border-white/10 bg-[#0c0f15]">
            <button className="absolute right-3 top-4 z-10 rounded-lg p-2 text-slate-400" onClick={() => setMenu(false)}>
              <X className="h-5 w-5" />
            </button>
            <Sidebar onNavigate={() => setMenu(false)} />
          </div>
        </div>
      )}

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-white/10 bg-[#090b10]/90 px-4 py-3 backdrop-blur-xl sm:px-6">
          <button className="rounded-xl p-2 text-slate-300 hover:bg-white/10 lg:hidden" onClick={() => setMenu(true)}>
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <EmpresaMark className="h-6 w-6 rounded-md text-[10px] shadow-none" />
              <span className="truncate text-sm font-semibold text-white">{titulo}</span>
            </div>
            <p className="truncate text-[11px] text-slate-500">
              {dados.empresa?.nome ? String(dados.empresa.nome) : 'Estoque | Vendas | Controle'}
              {' · '}{acesso.nome}
            </p>
          </div>
          {filiaisAtivas.length > 0 && (
            <label className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[.03] px-2 py-1 text-xs text-slate-300" title="Filial desta máquina">
              <MapPin className="h-3.5 w-3.5 text-brand-400" />
              <select className="max-w-[160px] cursor-pointer bg-transparent outline-none" value={filialId} onChange={(e) => escolherFilial(e.target.value)}>
                {filiaisAtivas.map((f) => <option key={f.id} value={f.id} className="bg-[#0c0f15]">{f.nome}</option>)}
                {acesso.isGerente && <option value={TODAS} className="bg-[#0c0f15]">Todas (consulta)</option>}
              </select>
            </label>
          )}
          {!SUPABASE_CONFIGURADO && (
            <span className="hidden rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-300 sm:block">
              Configure as variáveis do Supabase
            </span>
          )}
          <NavLink to="/pdv" className="btn-primary hidden sm:inline-flex">
            <CreditCard className="h-4 w-4" /> Abrir o PDV
          </NavLink>
          <button onClick={() => void signOut()} className="rounded-xl border border-white/10 p-2 text-slate-400 hover:bg-white/10 hover:text-white" title="Sair">
            <LogOut className="h-4 w-4" />
          </button>
        </header>

        {diasRestantes != null && diasRestantes <= 5 && acesso.isGerente && (
          <div className="mx-4 mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 sm:mx-6">
            A liberação do P7Mercatto vence em {diasRestantes <= 1 ? 'menos de 1 dia' : `${diasRestantes} dias`}. Renove na <a className="underline" href="https://p7store.vercel.app/upgrade">P7Store</a> para não parar o caixa.
          </div>
        )}

        {filialId === TODAS && (
          <div className="mx-4 mt-4 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-2.5 text-xs text-blue-200 sm:mx-6">
            Você está vendo {filialNome.toLowerCase()} juntas. Para vender, dar entrada ou mexer no caixa, escolha uma filial no topo.
          </div>
        )}

        {erro && (
          <div className="mx-4 mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200 sm:mx-6">
            {erro}
          </div>
        )}

        <main className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

/** Envolve todo o app: autenticação sem login + dados compartilhados do P7Store. */
export function MainLayout() {
  return (
    <AuthProvider>
      <DataProvider>
        <Conteudo />
      </DataProvider>
    </AuthProvider>
  )
}
