import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeftRight, ArrowUpRight, ClipboardCheck, PackagePlus, Search, Trash2, TriangleAlert } from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { estoqueBaixo, venceEmBreve } from '../lib/calc'
import { dataBR, money, num, qtd } from '../lib/utils'
import { TODAS } from '../lib/filial'
import type { Produto } from '../types'
import { Badge, Button, Card, CardBody, CardHeader, Empty, Input, Label, Modal, PageHeader, Select } from '../components/ui'

export function EstoquePage() {
  const { dados, executar, filiais, filialId, filialNome, estoqueFilial } = useDados()
  const ativas = filiais.filter((f) => f.ativo)
  const [transf, setTransf] = useState<{ origem: string; destino: string; produto: string; itens: Array<{ id: string; quantidade: string }> } | null>(null)
  const saldoEm = (filial: string, sku: string) => estoqueFilial.find((e) => e.filial_id === filial && e.sku_id === sku)?.quantidade ?? 0
  const { acesso } = useAuth()
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState('todos')
  const [contagem, setContagem] = useState<Record<string, string>>({})
  const [abrindo, setAbrindo] = useState(false)
  const [observacao, setObservacao] = useState('')
  const [salvando, setSalvando] = useState(false)

  const valorTotal = dados.produtos.reduce((s, p) => s + p.quantidade_sistema * p.custo_medio, 0)
  const baixos = dados.produtos.filter(estoqueBaixo)
  const vencendo = dados.produtos.filter((p) => venceEmBreve(p))

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase()
    return dados.produtos.filter((p) => {
      const okTermo = !t || p.nome.toLowerCase().includes(t) || p.codigo.toLowerCase().includes(t)
      if (!okTermo) return false
      if (filtro === 'baixo') return estoqueBaixo(p)
      if (filtro === 'vencendo') return venceEmBreve(p)
      return true
    })
  }, [dados.produtos, busca, filtro])

  const alterados = Object.entries(contagem).filter(([id, v]) => {
    const p = dados.produtos.find((x) => x.id === id)
    return p && v !== '' && Math.abs(num(v) - p.quantidade_sistema) > 0.0001
  })

  async function salvarTransferencia() {
    if (!transf) return
    setSalvando(true)
    const ok = await executar(() => api.transferir(acesso!.empresaId, transf.origem, transf.destino,
      transf.itens.filter((i) => num(i.quantidade) > 0).map((i) => ({ id: i.id, quantidade: num(i.quantidade) }))))
    setSalvando(false)
    if (ok) setTransf(null)
  }

  async function salvarInventario() {
    setSalvando(true)
    const ok = await executar(() => api.inventario(acesso!.empresaId, alterados.map(([id, quantidade]) => ({ id, quantidade })), observacao))
    setSalvando(false)
    if (ok) { setContagem({}); setObservacao(''); setAbrindo(false) }
  }

  return (
    <>
      <PageHeader titulo="Estoque" sub={filialNome ? `Saldo da filial: ${filialNome}` : "Saldo por produto, alertas e inventário"} acao={
        <div className="flex flex-wrap gap-2">
          <Link to="/entradas" className="btn-ghost"><PackagePlus className="h-4 w-4" /> Entrada</Link>
          <Link to="/saidas" className="btn-ghost"><ArrowUpRight className="h-4 w-4" /> Saída</Link>
          {acesso?.isGerente && ativas.length > 1 && <Button onClick={() => setTransf({ origem: filialId !== TODAS ? filialId : ativas[0].id, destino: ativas.find((f) => f.id !== (filialId !== TODAS ? filialId : ativas[0].id))?.id || '', produto: '', itens: [] })}><ArrowLeftRight className="h-4 w-4" /> Transferir entre filiais</Button>}
          {acesso?.isGerente && filialId !== TODAS && <Button variant="primary" onClick={() => setAbrindo(true)}><ClipboardCheck className="h-4 w-4" /> Contar estoque</Button>}
        </div>
      } />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4"><p className="text-xs text-slate-400">Itens em estoque</p><p className="mt-1 text-2xl font-semibold text-white">{dados.produtos.length}</p></Card>
        <Card className="p-4"><p className="text-xs text-slate-400">Valor total</p><p className="money mt-1 text-2xl text-brand-400">{money(valorTotal)}</p></Card>
        <Card className="p-4"><p className="text-xs text-slate-400">Estoque baixo</p><p className="mt-1 text-2xl font-semibold text-amber-400">{baixos.length}</p></Card>
        <Card className="p-4"><p className="text-xs text-slate-400">Vencendo em 7 dias</p><p className="mt-1 text-2xl font-semibold text-red-400">{vencendo.length}</p></Card>
      </div>

      {(baixos.length > 0 || vencendo.length > 0) && (
        <Card className="mb-5 border-amber-500/20 bg-amber-500/[.04] p-4">
          <div className="flex items-start gap-3">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div className="text-sm">
              <p className="font-semibold text-amber-200">Atenção ao estoque</p>
              <p className="mt-1 text-xs text-slate-400">
                {baixos.length > 0 && `${baixos.length} produto(s) abaixo do mínimo. `}
                {vencendo.length > 0 && `${vencendo.length} com validade próxima.`}
              </p>
            </div>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader titulo="Saldo de estoque" sub="Atualizado automaticamente pelas vendas, entradas e saídas" acao={
          <div className="flex flex-wrap gap-2">
            <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" /><Input className="w-56 pl-9" placeholder="Buscar produto..." value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
            <Select className="w-44" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
              <option value="todos">Todos</option><option value="baixo">Estoque baixo</option><option value="vencendo">Vencendo</option>
            </Select>
          </div>
        } />
        <CardBody className="p-0">
          {lista.length === 0 ? <Empty titulo="Nenhum produto no estoque" /> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Produto</th><th>Saldo</th><th>Mínimo</th><th>Custo médio</th><th>Valor total</th><th>Validade</th><th>Status</th></tr></thead>
              <tbody>{lista.map((p: Produto) => (
                <tr key={p.id}>
                  <td><div className="font-medium text-white">{p.nome}</div><div className="text-[11px] text-slate-500">{p.categoria} · {p.unidade_venda}</div></td>
                  <td className={estoqueBaixo(p) ? 'font-semibold text-amber-400' : 'font-semibold text-slate-100'}>{qtd(p.quantidade_sistema)}{p.quantidade_total != null && <div className="text-[10px] font-normal text-slate-500">empresa: {qtd(p.quantidade_total)}</div>}</td>
                  <td className="text-slate-400">{qtd(p.estoque_minimo)}</td>
                  <td>{money(p.custo_medio)}</td>
                  <td className="money">{money(p.quantidade_sistema * p.custo_medio)}</td>
                  <td className="text-xs">{p.validade ? dataBR(p.validade) : '—'}</td>
                  <td>{estoqueBaixo(p) ? <Badge tone="amber">Baixo</Badge> : venceEmBreve(p) ? <Badge tone="red">Vence em breve</Badge> : <Badge tone="green">OK</Badge>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </CardBody>
      </Card>

      <Modal aberto={!!transf} titulo="Transferir mercadoria entre filiais" onFechar={() => setTransf(null)} largura="max-w-2xl">
        {transf && <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Sai da filial</Label><Select value={transf.origem} onChange={(e) => setTransf({ ...transf, origem: e.target.value })}>{ativas.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}</Select></div>
            <div><Label>Vai para a filial</Label><Select value={transf.destino} onChange={(e) => setTransf({ ...transf, destino: e.target.value })}>{ativas.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}</Select></div>
          </div>
          <div className="flex gap-2">
            <Select className="flex-1" value={transf.produto} onChange={(e) => setTransf({ ...transf, produto: e.target.value })}>
              <option value="">Selecione o produto...</option>
              {dados.produtos.map((p) => <option key={p.id} value={p.id}>{p.nome} (na origem: {qtd(saldoEm(transf.origem, p.id))})</option>)}
            </Select>
            <Button disabled={!transf.produto || transf.itens.some((i) => i.id === transf.produto)} onClick={() => setTransf({ ...transf, produto: '', itens: [...transf.itens, { id: transf.produto, quantidade: '1' }] })}>Adicionar</Button>
          </div>
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {transf.itens.length === 0 && <p className="py-4 text-center text-xs text-slate-500">Nenhum item.</p>}
            {transf.itens.map((i, idx) => {
              const p = dados.produtos.find((x) => x.id === i.id)
              return <div key={i.id} className="grid grid-cols-[1fr_110px_32px] items-center gap-2 rounded-lg bg-white/[.03] p-2 text-xs">
                <span className="truncate text-white">{p?.nome}</span>
                <Input type="number" step="0.001" value={i.quantidade} onChange={(e) => setTransf({ ...transf, itens: transf.itens.map((x, n) => n === idx ? { ...x, quantidade: e.target.value } : x) })} />
                <button className="text-slate-500 hover:text-red-400" onClick={() => setTransf({ ...transf, itens: transf.itens.filter((_, n) => n !== idx) })}><Trash2 className="h-4 w-4" /></button>
              </div>
            })}
          </div>
          <p className="text-[11px] text-slate-500">Sai de uma filial e entra na outra. O estoque total da empresa não muda.</p>
          <div className="flex justify-end gap-2 border-t border-white/10 pt-4">
            <Button onClick={() => setTransf(null)}>Cancelar</Button>
            <Button variant="primary" disabled={salvando || !transf.destino || transf.origem === transf.destino || !transf.itens.some((i) => num(i.quantidade) > 0)} onClick={() => void salvarTransferencia()}>{salvando ? 'Transferindo...' : 'Transferir'}</Button>
          </div>
        </div>}
      </Modal>

      <Modal aberto={abrindo} titulo="Inventário — contagem de estoque" onFechar={() => setAbrindo(false)} largura="max-w-2xl">
        <p className="mb-4 text-xs text-slate-400">Informe a quantidade contada. A diferença será registrada como entrada ou saída de ajuste.</p>
        <div className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
          {dados.produtos.map((p) => {
            const atual = contagem[p.id] ?? ''
            const diff = atual === '' ? 0 : num(atual) - p.quantidade_sistema
            return (
              <div key={p.id} className="grid grid-cols-[1fr_120px_90px] items-center gap-3 rounded-xl border border-white/10 bg-white/[.02] p-3">
                <div className="min-w-0"><div className="truncate text-sm font-medium text-white">{p.nome}</div><div className="text-[11px] text-slate-500">Saldo: {qtd(p.quantidade_sistema)} {p.unidade_venda}</div></div>
                <Input type="number" step="0.001" placeholder="Contado" value={atual} onChange={(e) => setContagem({ ...contagem, [p.id]: e.target.value })} />
                <span className={`text-right text-xs font-semibold ${diff > 0 ? 'text-emerald-400' : diff < 0 ? 'text-red-400' : 'text-slate-600'}`}>
                  {diff === 0 ? '—' : `${diff > 0 ? '+' : ''}${qtd(diff)}`}
                </span>
              </div>
            )
          })}
        </div>
        <div className="mt-4"><Label>Observação</Label><Input value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="Ex.: contagem mensal" /></div>
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/10 pt-4">
          <span className="text-xs text-slate-400">{alterados.length} produto(s) com divergência</span>
          <div className="flex gap-2"><Button onClick={() => setAbrindo(false)}>Cancelar</Button><Button variant="primary" disabled={salvando || alterados.length === 0} onClick={() => void salvarInventario()}>{salvando ? 'Ajustando...' : 'Aplicar ajustes'}</Button></div>
        </div>
      </Modal>
    </>
  )
}
