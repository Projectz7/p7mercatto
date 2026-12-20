import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileUp, PackagePlus, Plus, Trash2 } from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { dataBR, hojeISO, money, num, qtd } from '../lib/utils'
import type { Entrada } from '../types'
import { Badge, Button, Card, CardBody, CardHeader, Empty, Input, Label, Modal, PageHeader, Select } from '../components/ui'

type Item = { id: string; nome: string; quantidade: string; custo_unitario: string; validade: string }

export function EntradasPage() {
  const { dados, executar } = useDados()
  const { acesso } = useAuth()
  const [aberto, setAberto] = useState(false)
  const [fornecedor, setFornecedor] = useState('')
  const [nota, setNota] = useState('')
  const [data, setData] = useState(hojeISO())
  const [observacao, setObservacao] = useState('')
  const [itens, setItens] = useState<Item[]>([])
  const [produtoId, setProdutoId] = useState('')
  const [salvando, setSalvando] = useState(false)

  const total = itens.reduce((s, i) => s + num(i.quantidade) * num(i.custo_unitario), 0)

  const entradas = useMemo(() => [...dados.entradas].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))), [dados.entradas])
  const totalComprado = entradas.filter((e) => e.tipo_entrada !== 'ajuste').reduce((s, e) => s + num(e.custo_total), 0)

  function abrir() {
    setFornecedor(''); setNota(''); setData(hojeISO()); setObservacao(''); setItens([]); setProdutoId(''); setAberto(true)
  }

  function adicionar() {
    const p = dados.produtos.find((x) => x.id === produtoId)
    if (!p) return
    setItens([...itens, { id: p.id, nome: p.nome, quantidade: '1', custo_unitario: String(p.custo_medio || p.preco_custo || 0), validade: '' }])
    setProdutoId('')
  }

  async function salvar() {
    setSalvando(true)
    const ok = await executar(() => api.entrada(
      acesso!.empresaId,
      itens.map((i) => ({ id: i.id, quantidade: i.quantidade, custo_unitario: i.custo_unitario, validade: i.validade })),
      { fornecedor, nota, data, observacao },
    ))
    setSalvando(false)
    if (ok) setAberto(false)
  }

  return (
    <>
      <PageHeader titulo="Entradas de mercadoria" sub={`${entradas.length} movimentações · ${money(totalComprado)} em compras`} acao={<div className="flex flex-wrap gap-2">
        {acesso?.isGerente && <Link to="/entradas/importar" className="btn-ghost"><FileUp className="h-4 w-4" /> Importar nota</Link>}
        <Button variant="primary" onClick={abrir}><PackagePlus className="h-4 w-4" /> Nova entrada</Button>
      </div>} />
      <Card>
        <CardHeader titulo="Histórico de entradas" sub="Nota fiscal, fornecedor e atualização de custo médio" />
        <CardBody className="p-0">
          {entradas.length === 0 ? <Empty titulo="Nenhuma entrada registrada" mensagem="Registre a compra de mercadorias para atualizar o estoque." /> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Data</th><th>Produto</th><th>Qtd.</th><th>Custo unit.</th><th>Total</th><th>Fornecedor</th><th>Nota</th><th>Tipo</th></tr></thead>
              <tbody>{entradas.map((e: Entrada) => {
                const p = dados.produtos.find((x) => x.id === e.sku_id)
                return <tr key={e.id}>
                  <td className="text-xs">{dataBR(e.data_entrada || e.created_at)}</td>
                  <td className="font-medium text-white">{p?.nome || 'Produto removido'}</td>
                  <td>{qtd(e.quantidade)}</td><td>{money(e.custo_unitario)}</td><td className="money">{money(e.custo_total)}</td>
                  <td>{e.fornecedor || '—'}</td><td className="font-mono text-xs">{e.nota_fiscal || '—'}</td>
                  <td><Badge tone={e.tipo_entrada === 'ajuste' ? 'amber' : 'green'}>{e.tipo_entrada || 'compra'}</Badge></td>
                </tr>
              })}</tbody>
            </table></div>
          )}
        </CardBody>
      </Card>

      <Modal aberto={aberto} titulo="Nova entrada de mercadoria" onFechar={() => setAberto(false)} largura="max-w-3xl">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label>Fornecedor</Label><Input value={fornecedor} onChange={(e) => setFornecedor(e.target.value)} list="forns" placeholder="Nome do fornecedor" /><datalist id="forns">{dados.fornecedores.map((f) => <option key={f.id} value={f.nome} />)}</datalist></div>
          <div><Label>Número da nota fiscal</Label><Input value={nota} onChange={(e) => setNota(e.target.value)} /></div>
          <div><Label>Data da entrada</Label><Input type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
          <div className="sm:col-span-2"><Label>Observação</Label><Input value={observacao} onChange={(e) => setObservacao(e.target.value)} /></div>
        </div>

        <div className="mt-5 border-t border-white/10 pt-4">
          <Label>Itens da entrada</Label>
          <div className="flex gap-2">
            <Select className="flex-1" value={produtoId} onChange={(e) => setProdutoId(e.target.value)}>
              <option value="">Selecione o produto...</option>
              {dados.produtos.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </Select>
            <Button onClick={adicionar} disabled={!produtoId}><Plus className="h-4 w-4" /> Adicionar</Button>
          </div>

          <div className="mt-3 max-h-64 space-y-1 overflow-y-auto">
            {itens.length === 0 && <p className="py-4 text-center text-xs text-slate-500">Nenhum item adicionado.</p>}
            {itens.map((i, idx) => (
              <div key={`${i.id}-${idx}`} className="grid grid-cols-[1fr_90px_110px_130px_32px] items-center gap-2 rounded-lg bg-white/[.03] p-2 text-xs">
                <span className="truncate text-white">{i.nome}</span>
                <Input type="number" step="0.001" value={i.quantidade} onChange={(e) => setItens(itens.map((x, n) => n === idx ? { ...x, quantidade: e.target.value } : x))} />
                <Input type="number" step="0.01" value={i.custo_unitario} onChange={(e) => setItens(itens.map((x, n) => n === idx ? { ...x, custo_unitario: e.target.value } : x))} />
                <Input type="date" value={i.validade} onChange={(e) => setItens(itens.map((x, n) => n === idx ? { ...x, validade: e.target.value } : x))} />
                <button className="text-slate-500 hover:text-red-400" onClick={() => setItens(itens.filter((_, n) => n !== idx))}><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex justify-between text-sm"><span className="text-slate-400">Total da entrada</span><span className="money text-brand-400">{money(total)}</span></div>
        </div>

        <div className="mt-5 flex justify-end gap-2 border-t border-white/10 pt-4"><Button onClick={() => setAberto(false)}>Cancelar</Button><Button variant="primary" disabled={salvando || itens.length === 0} onClick={() => void salvar()}>{salvando ? 'Registrando...' : 'Registrar entrada'}</Button></div>
      </Modal>
    </>
  )
}
