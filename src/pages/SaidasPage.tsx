import { useMemo, useState } from 'react'
import { ArrowUpRight, Plus, Trash2 } from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { dataBR, hojeISO, money, num, qtd } from '../lib/utils'
import type { Saida } from '../types'
import { Badge, Button, Card, CardBody, CardHeader, Empty, Input, Label, Modal, PageHeader, Select } from '../components/ui'

type Item = { id: string; nome: string; quantidade: string }

export function SaidasPage() {
  const { dados, executar } = useDados()
  const { acesso } = useAuth()
  const [aberto, setAberto] = useState(false)
  const [tipo, setTipo] = useState('perda')
  const [destino, setDestino] = useState('')
  const [data, setData] = useState(hojeISO())
  const [observacao, setObservacao] = useState('')
  const [itens, setItens] = useState<Item[]>([])
  const [produtoId, setProdutoId] = useState('')
  const [filtro, setFiltro] = useState('todos')
  const [salvando, setSalvando] = useState(false)

  const saidas = useMemo(() => [...dados.saidas]
    .filter((s) => filtro === 'todos' || s.tipo_saida === filtro)
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))), [dados.saidas, filtro])

  const total = saidas.reduce((s, x) => s + num(x.custo_total), 0)

  function abrir() { setTipo('perda'); setDestino(''); setData(hojeISO()); setObservacao(''); setItens([]); setProdutoId(''); setAberto(true) }

  function adicionar() {
    const p = dados.produtos.find((x) => x.id === produtoId)
    if (!p) return
    setItens([...itens, { id: p.id, nome: p.nome, quantidade: '1' }]); setProdutoId('')
  }

  async function salvar() {
    setSalvando(true)
    const ok = await executar(() => api.saida(
      acesso!.empresaId,
      itens.map((i) => ({ id: i.id, quantidade: i.quantidade })),
      { destino, tipo, data, observacao },
    ))
    setSalvando(false)
    if (ok) setAberto(false)
  }

  return (
    <>
      <PageHeader titulo="Saídas de mercadoria" sub={`${saidas.length} movimentações · ${money(total)} em custo`} acao={<Button variant="primary" onClick={abrir}><ArrowUpRight className="h-4 w-4" /> Nova saída</Button>} />
      <Card>
        <CardHeader titulo="Histórico de saídas" sub="Perdas, doações, transferências e baixas" acao={
          <Select className="w-48" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
            <option value="todos">Todos os tipos</option><option value="perda">Perda</option><option value="doacao">Doação</option>
            <option value="transferencia">Transferência</option><option value="uso_interno">Uso interno</option><option value="ajuste">Ajuste</option><option value="venda">Venda</option>
          </Select>
        } />
        <CardBody className="p-0">
          {saidas.length === 0 ? <Empty titulo="Nenhuma saída registrada" /> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Data</th><th>Produto</th><th>Qtd.</th><th>Custo</th><th>Destino</th><th>Observação</th><th>Tipo</th></tr></thead>
              <tbody>{saidas.map((s: Saida) => {
                const p = dados.produtos.find((x) => x.id === s.sku_id)
                return <tr key={s.id}>
                  <td className="text-xs">{dataBR(s.data_saida || s.created_at)}</td>
                  <td className="font-medium text-white">{p?.nome || 'Produto removido'}</td>
                  <td>{qtd(s.quantidade)}</td><td>{money(s.custo_total)}</td>
                  <td>{s.destino || '—'}</td><td className="text-xs text-slate-400">{s.observacao || '—'}</td>
                  <td><Badge tone={s.tipo_saida === 'venda' ? 'blue' : 'amber'}>{s.tipo_saida || 'saída'}</Badge></td>
                </tr>
              })}</tbody>
            </table></div>
          )}
        </CardBody>
      </Card>

      <Modal aberto={aberto} titulo="Nova saída de mercadoria" onFechar={() => setAberto(false)} largura="max-w-2xl">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>Tipo de saída</Label><Select value={tipo} onChange={(e) => setTipo(e.target.value)}><option value="perda">Perda / avaria</option><option value="doacao">Doação</option><option value="transferencia">Transferência</option><option value="uso_interno">Uso interno</option></Select></div>
          <div><Label>Data</Label><Input type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
          <div className="sm:col-span-2"><Label>Destino</Label><Input value={destino} onChange={(e) => setDestino(e.target.value)} placeholder="Ex.: Doação — Associação younger" /></div>
          <div className="sm:col-span-2"><Label>Observação</Label><Input value={observacao} onChange={(e) => setObservacao(e.target.value)} /></div>
        </div>
        <div className="mt-5 border-t border-white/10 pt-4">
          <Label>Itens</Label>
          <div className="flex gap-2">
            <Select className="flex-1" value={produtoId} onChange={(e) => setProdutoId(e.target.value)}><option value="">Selecione o produto...</option>{dados.produtos.map((p) => <option key={p.id} value={p.id}>{p.nome} (saldo {qtd(p.quantidade_sistema)})</option>)}</Select>
            <Button onClick={adicionar} disabled={!produtoId}><Plus className="h-4 w-4" /> Adicionar</Button>
          </div>
          <div className="mt-3 max-h-60 space-y-1 overflow-y-auto">
            {itens.length === 0 && <p className="py-4 text-center text-xs text-slate-500">Nenhum item adicionado.</p>}
            {itens.map((i, idx) => (
              <div key={`${i.id}-${idx}`} className="grid grid-cols-[1fr_100px_32px] items-center gap-2 rounded-lg bg-white/[.03] p-2 text-xs">
                <span className="truncate text-white">{i.nome}</span>
                <Input type="number" step="0.001" value={i.quantidade} onChange={(e) => setItens(itens.map((x, n) => n === idx ? { ...x, quantidade: e.target.value } : x))} />
                <button className="text-slate-500 hover:text-red-400" onClick={() => setItens(itens.filter((_, n) => n !== idx))}><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2 border-t border-white/10 pt-4"><Button onClick={() => setAberto(false)}>Cancelar</Button><Button variant="primary" disabled={salvando || itens.length === 0} onClick={() => void salvar()}>{salvando ? 'Registrando...' : 'Registrar saída'}</Button></div>
      </Modal>
    </>
  )
}
