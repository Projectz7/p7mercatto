import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Badge, Button, Card, CardBody, CardHeader, Empty, Kpi, PageHeader, Select } from '../components/ui'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { lucroVenda, porDia, rankingProdutos, totalPorForma } from '../lib/calc'
import { baixarCSV, baixarXLSX } from '../lib/export'
import { api } from '../lib/data'
import { dataHoraBR, money, qtd } from '../lib/utils'

export function RelatoriosPage() {
  const { dados, executar } = useDados()
  const { acesso } = useAuth()
  const [periodo, setPeriodo] = useState('7')

  const vendas = useMemo(() => {
    const todas = dados.vendas.filter((v) => v.status !== 'cancelada')
    if (periodo === 'todos') return todas
    const limite = Date.now() - Number(periodo) * 86400000
    return todas.filter((v) => new Date(v.created_at).getTime() >= limite)
  }, [dados.vendas, periodo])

  const faturamento = vendas.reduce((s, v) => s + v.total, 0)
  const lucro = vendas.reduce((s, v) => s + lucroVenda(v), 0)
  const ticket = vendas.length ? faturamento / vendas.length : 0
  const serie = porDia(vendas, Math.min(Number(periodo) || 7, 30))
  const ranking = rankingProdutos(dados)

  function exportarVendas() {
    baixarCSV('p7mercatto-vendas', [
      ['Cupom', 'Data', 'Cliente', 'Subtotal', 'Desconto', 'Total', 'Custo', 'Lucro', 'Pagamento', 'Status'],
      ...vendas.map((v) => [v.cupom, v.created_at, v.cliente_nome, v.subtotal, v.desconto, v.total, v.custo_total, lucroVenda(v), v.forma_pagamento, v.status]),
    ])
  }

  function exportarEstoque() {
    void baixarXLSX('p7mercatto-relatorio', [
      { nome: 'Vendas', linhas: [
        ['Cupom', 'Data', 'Total', 'Lucro'],
        ...vendas.map((v) => [v.cupom, v.created_at, v.total, lucroVenda(v)]),
      ] },
      { nome: 'Estoque', linhas: [
        ['Produto', 'Código', 'Categoria', 'Saldo', 'Unidade', 'Preço', 'Custo médio', 'Valor total'],
        ...dados.produtos.map((p) => [p.nome, p.codigo_barras || p.codigo, p.categoria, p.quantidade_sistema, p.unidade_venda, p.preco_venda, p.custo_medio, p.quantidade_sistema * p.custo_medio]),
      ] },
      { nome: 'Mais vendidos', linhas: [
        ['Produto', 'Quantidade', 'Receita'],
        ...ranking.map((r) => [r.nome, r.qtd, r.receita]),
      ] },
    ])
  }

  async function cancelar(cupom: string, id: string) {
    if (!window.confirm(`Cancelar a venda ${cupom}? O estoque será devolvido.`)) return
    await executar(() => api.cancelarVenda(acesso!.empresaId, id))
  }

  return (
    <>
      <PageHeader titulo="Relatórios" sub="Faturamento, lucro, estoque e exportação" acao={
        <div className="flex flex-wrap gap-2">
          <Select className="w-40" value={periodo} onChange={(e) => setPeriodo(e.target.value)}>
            <option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="todos">Todo o período</option>
          </Select>
          <Button onClick={exportarVendas}>Exportar CSV</Button>
          <Button variant="primary" onClick={exportarEstoque}>Exportar Excel</Button>
        </div>
      } />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi titulo="Faturamento" valor={money(faturamento)} icone={<span className="text-lg">R$</span>} detalhe={`${vendas.length} vendas`} />
        <Kpi titulo="Lucro bruto" valor={money(lucro)} icone={<span className="text-lg">%</span>} detalhe={faturamento ? `${(lucro / faturamento * 100).toFixed(1)}% de margem` : '—'} tom="green" />
        <Kpi titulo="Ticket médio" valor={money(ticket)} icone={<span className="text-lg">Ø</span>} tom="blue" />
        <Kpi titulo="Pix / Cartão" valor={money(totalPorForma(vendas, 'pix') + totalPorForma(vendas, 'credito') + totalPorForma(vendas, 'debito'))} icone={<span className="text-lg">◆</span>} detalhe={`Dinheiro: ${money(totalPorForma(vendas, 'dinheiro'))}`} tom="amber" />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <Card>
          <CardHeader titulo="Vendas por dia" sub="Faturamento no período selecionado" />
          <CardBody>
            <div className="h-72 w-full">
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

        <Card>
          <CardHeader titulo="Mais vendidos" sub="Por quantidade de itens" />
          <CardBody className="space-y-3">
            {ranking.length === 0 ? <p className="text-sm text-slate-500">Sem vendas no período.</p> : ranking.map((r, i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-xs font-bold text-brand-400">{i + 1}</span>
                <div className="min-w-0 flex-1"><p className="truncate text-sm text-white">{r.nome}</p><div className="mt-1 h-1.5 rounded-full bg-white/10"><div className="h-full rounded-full bg-brand-500" style={{ width: `${ranking[0].qtd ? Math.max(4, r.qtd / ranking[0].qtd * 100) : 0}%` }} /></div></div>
                <div className="text-right"><p className="text-xs font-semibold text-white">{qtd(r.qtd)}</p><p className="text-[10px] text-slate-500">{money(r.receita)}</p></div>
              </div>
            ))}
          </CardBody>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader titulo="Vendas do período" sub={`${vendas.length} cupons · cancelamento devolve o estoque`} />
        <CardBody className="p-0">
          {vendas.length === 0 ? <Empty titulo="Nenhuma venda no período" /> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Cupom</th><th>Data</th><th>Cliente</th><th>Total</th><th>Lucro</th><th>Pagamento</th>{acesso?.isGerente && <th className="text-right">Ações</th>}</tr></thead>
              <tbody>{vendas.slice(0, 100).map((v) => (
                <tr key={v.id}>
                  <td className="font-mono text-xs text-brand-300">{v.cupom}</td>
                  <td className="text-xs text-slate-400">{dataHoraBR(v.created_at)}</td>
                  <td>{v.cliente_nome || 'Consumidor'}</td>
                  <td className="money text-white">{money(v.total)}</td>
                  <td className="money text-emerald-400">{money(lucroVenda(v))}</td>
                  <td><Badge>{v.forma_pagamento}</Badge></td>
                  {acesso?.isGerente && <td className="text-right"><button className="text-[11px] text-red-300 hover:underline" onClick={() => void cancelar(v.cupom, v.id)}>Cancelar</button></td>}
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </CardBody>
      </Card>
    </>
  )
}
