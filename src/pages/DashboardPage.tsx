import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, PackagePlus, ShoppingCart, TriangleAlert } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useDados } from '../context/DataContext'
import { estoqueBaixo, lucroVenda, porDia, saldoCaixa, venceEmBreve } from '../lib/calc'
import { dataHoraBR, money, qtd } from '../lib/utils'
import { Badge, Button, Card, CardBody, CardHeader, Empty, Kpi, PageHeader } from '../components/ui'

export function DashboardPage() {
  const { dados, carregando } = useDados()
  const hoje = new Date().toISOString().slice(0, 10)
  const vendasHoje = dados.vendas.filter((v) => v.status !== 'cancelada' && String(v.created_at).slice(0, 10) === hoje)
  const faturamento = vendasHoje.reduce((s, v) => s + v.total, 0)
  const lucro = vendasHoje.reduce((s, v) => s + lucroVenda(v), 0)
  const baixos = dados.produtos.filter(estoqueBaixo)
  const vencendo = dados.produtos.filter((p) => venceEmBreve(p))
  const lancamentosHoje = dados.lancamentos.filter((l) => String(l.created_at).slice(0, 10) === hoje)
  const serie = porDia(dados.vendas.filter((v) => v.status !== 'cancelada'), 7)

  return (
    <>
      <PageHeader titulo="Painel" sub="Visão do mercado em tempo real" acao={<Link to="/pdv" className="btn-primary"><ShoppingCart className="h-4 w-4" /> Abrir PDV</Link>} />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi titulo="Faturamento hoje" valor={money(faturamento)} icone={<span className="text-lg">R$</span>} detalhe={`${vendasHoje.length} vendas`} />
        <Kpi titulo="Lucro bruto hoje" valor={money(lucro)} icone={<ArrowUpRight className="h-5 w-5" />} detalhe={faturamento ? `${(lucro / faturamento * 100).toFixed(1)}% de margem` : '—'} tom="green" />
        <Kpi titulo="Saldo do caixa" valor={money(saldoCaixa(lancamentosHoje))} icone={<span className="text-lg">R$</span>} detalhe={`${lancamentosHoje.length} movimentações`} tom="blue" />
        <Kpi titulo="Estoque baixo" valor={String(baixos.length)} icone={<TriangleAlert className="h-5 w-5" />} detalhe={`${vencendo.length} vencendo em 7 dias`} tom="amber" />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader titulo="Vendas dos últimos 7 dias" sub="Faturamento diário" />
          <CardBody>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={serie} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#ffffff12" vertical={false} />
                  <XAxis dataKey="dia" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} width={62} tickFormatter={(v) => `${Number(v) / 1000}k`} />
                  <Tooltip cursor={{ fill: '#ffffff08' }} contentStyle={{ background: '#12151d', border: '1px solid #ffffff20', borderRadius: 12, color: '#e2e8f0' }} formatter={(v) => [money(v), 'Faturamento']} />
                  <Bar dataKey="total" fill="#f97316" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardBody>
        </Card>

        <Card className="self-start">
          <CardHeader titulo="Atenção" sub="Alertas do estoque" />
          <CardBody className="space-y-3">
            {baixos.length === 0 && vencendo.length === 0 && <p className="text-sm text-emerald-400">Tudo em ordem por aqui.</p>}
            {baixos.slice(0, 5).map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl bg-amber-500/10 px-3 py-2 text-xs">
                <span className="truncate text-amber-200">{p.nome}</span>
                <span className="shrink-0 font-semibold text-amber-300">{qtd(p.quantidade_sistema)} {p.unidade_venda}</span>
              </div>
            ))}
            {vencendo.slice(0, 3).map((p) => (
              <div key={`v-${p.id}`} className="flex items-center justify-between gap-3 rounded-xl bg-red-500/10 px-3 py-2 text-xs">
                <span className="truncate text-red-200">{p.nome}</span>
                <span className="shrink-0 text-red-300">{p.validade}</span>
              </div>
            ))}
            {(baixos.length > 0 || vencendo.length > 0) && <Link to="/estoque" className="btn-ghost mt-1 !py-2 text-xs">Ver estoque <ArrowRight className="h-3 w-3" /></Link>}
          </CardBody>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader titulo="Últimas vendas" sub="Cupons recentes do PDV" acao={<Link to="/relatorios" className="text-xs text-brand-400 hover:underline">Ver relatórios</Link>} />
          <CardBody className="p-0">
            {dados.vendas.length === 0 ? <Empty titulo="Nenhuma venda ainda" mensagem="Abra o PDV para registrar a primeira." /> : (
              <div className="table-wrap"><table className="table">
                <thead><tr><th>Cupom</th><th>Data</th><th>Total</th><th>Status</th></tr></thead>
                <tbody>{[...dados.vendas].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 6).map((v) => (
                  <tr key={v.id}><td className="font-mono text-xs text-brand-300">{v.cupom}</td><td className="text-xs">{dataHoraBR(v.created_at)}</td><td className="money text-white">{money(v.total)}</td><td><Badge tone={v.status === 'cancelada' ? 'red' : 'green'}>{v.status}</Badge></td></tr>
                ))}</tbody>
              </table></div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader titulo="Atalhos" sub="Operações do dia a dia" />
          <CardBody className="grid gap-2 sm:grid-cols-2">
            <Link to="/pdv" className="btn-ghost !justify-start"><ShoppingCart className="h-4 w-4 text-brand-400" /> Fazer venda</Link>
            <Link to="/entradas" className="btn-ghost !justify-start"><PackagePlus className="h-4 w-4 text-emerald-400" /> Registrar entrada</Link>
            <Link to="/produtos" className="btn-ghost !justify-start"><ShoppingCart className="h-4 w-4 text-sky-400" /> Cadastrar produto</Link>
            <Link to="/caixa" className="btn-ghost !justify-start"><ArrowUpRight className="h-4 w-4 text-amber-400" /> Ver caixa</Link>
          </CardBody>
        </Card>
      </div>
      {carregando && <p className="mt-4 text-center text-xs text-slate-600">Atualizando dados...</p>}
    </>
  )
}
