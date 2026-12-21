import { useMemo, useState } from 'react'
import { Barcode, Boxes, PackagePlus, Pencil, Search, Trash2, TriangleAlert } from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { estoqueBaixo, margem, normProduto } from '../lib/calc'
import { money, num, qtd } from '../lib/utils'
import type { Produto } from '../types'
import { Badge, Button, Card, CardBody, CardHeader, Empty, Input, Label, Modal, PageHeader, Select, Textarea } from '../components/ui'

const vazio = (): Record<string, any> => ({
  nome: '', codigo: '', codigo_barras: '', categoria: 'Geral', unidade: 'UN', unidade_venda: 'UN',
  pesavel: false, preco_custo: 0, preco_venda: 0, estoque_minimo: 0, quantidade_sistema: 0,
  validade: '', fornecedor: '', ativo: true, localizacao: '', descricao: '',
})

export function ProdutosPage() {
  const { dados, executar, carregando, filiais } = useDados()
  // Com filiais, o saldo muda só por entrada, saída, venda ou contagem (assim cada loja fica certa).
  const comFiliais = filiais.some((f) => f.ativo)
  const { acesso } = useAuth()
  const [busca, setBusca] = useState('')
  const [categoria, setCategoria] = useState('')
  const [editando, setEditando] = useState<Record<string, any> | null>(null)
  const [salvando, setSalvando] = useState(false)

  const categorias = useMemo(
    () => [...new Set(dados.produtos.map((p) => p.categoria).filter(Boolean))].sort(),
    [dados.produtos],
  )

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return dados.produtos.filter((p) => {
      const okTermo = !termo || [p.nome, p.codigo, p.codigo_barras, p.fornecedor].some((v) => v.toLowerCase().includes(termo))
      const okCat = !categoria || p.categoria === categoria
      return okTermo && okCat
    })
  }, [dados.produtos, busca, categoria])

  const totalEstoque = dados.produtos.reduce((s, p) => s + p.quantidade_sistema * p.custo_medio, 0)
  const baixos = dados.produtos.filter(estoqueBaixo).length

  async function salvar() {
    if (!editando) return
    setSalvando(true)
    const payload: Record<string, any> = { ...editando, pesavel: !!editando.pesavel, ativo: editando.ativo !== false }
    delete payload.quantidade_total
    if (comFiliais) delete payload.quantidade_sistema
    const ok = await executar(() => api.salvarProduto(acesso!.empresaId, payload))
    setSalvando(false)
    if (ok) setEditando(null)
  }

  async function excluir(p: Produto) {
    if (!window.confirm(`Desativar "${p.nome}"? O histórico de vendas será preservado.`)) return
    await executar(() => api.excluirProduto(acesso!.empresaId, p.id))
  }

  return (
    <>
      <PageHeader
        titulo="Produtos"
        sub={`${dados.produtos.length} itens cadastrados · ${baixos} com estoque baixo`}
        acao={<Button variant="primary" onClick={() => setEditando(vazio())}><PackagePlus className="h-4 w-4" /> Novo produto</Button>}
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <Card className="p-4"><div className="flex items-center gap-3"><Boxes className="h-5 w-5 text-brand-400" /><div><p className="text-xs text-slate-400">Itens ativos</p><p className="text-xl font-semibold text-white">{dados.produtos.length}</p></div></div></Card>
        <Card className="p-4"><div className="flex items-center gap-3"><TriangleAlert className="h-5 w-5 text-amber-400" /><div><p className="text-xs text-slate-400">Estoque baixo</p><p className="text-xl font-semibold text-white">{baixos}</p></div></div></Card>
        <Card className="p-4"><div className="flex items-center gap-3"><Barcode className="h-5 w-5 text-emerald-400" /><div><p className="text-xs text-slate-400">Valor em estoque</p><p className="text-xl font-semibold text-white">{money(totalEstoque)}</p></div></div></Card>
      </div>

      <Card>
        <CardHeader
          titulo="Catálogo"
          sub="Preços, código de barras, unidade de venda e saldo"
          acao={
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <Input className="w-56 pl-9" placeholder="Buscar produto ou código..." value={busca} onChange={(e) => setBusca(e.target.value)} />
              </div>
              <Select className="w-40" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
                <option value="">Todas categorias</option>
                {categorias.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </div>
          }
        />
        <CardBody className="p-0">
          {carregando ? (
            <div className="p-6 text-sm text-slate-400">Carregando catálogo...</div>
          ) : lista.length === 0 ? (
            <Empty titulo="Nenhum produto encontrado" mensagem="Cadastre seus produtos para começar a vender." acao={<Button variant="primary" onClick={() => setEditando(vazio())}>Novo produto</Button>} />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Produto</th><th>Código</th><th>Categoria</th><th>Preço</th><th>Margem</th><th>Estoque</th><th className="text-right">Ações</th></tr></thead>
                <tbody>
                  {lista.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div className="font-medium text-white">{p.nome}</div>
                        <div className="text-[11px] text-slate-500">{p.unidade_venda}{p.pesavel ? ' · pesável' : ''}{p.fornecedor ? ` · ${p.fornecedor}` : ''}</div>
                      </td>
                      <td className="font-mono text-xs text-slate-400">{p.codigo_barras || p.codigo || '—'}</td>
                      <td><Badge>{p.categoria}</Badge></td>
                      <td className="money">{money(p.preco_venda)}</td>
                      <td className={margem(p) >= 20 ? 'text-emerald-400' : 'text-amber-400'}>{margem(p).toFixed(0)}%</td>
                      <td>
                        <span className={estoqueBaixo(p) ? 'font-semibold text-amber-400' : 'text-slate-300'}>
                          {qtd(p.quantidade_sistema)} {p.unidade_venda}
                        </span>
                        {estoqueBaixo(p) && <div className="text-[10px] text-amber-500">mín. {qtd(p.estoque_minimo)}</div>}
                      </td>
                      <td>
                        <div className="flex justify-end gap-1">
                          <button className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white" onClick={() => setEditando({ ...p })} title="Editar"><Pencil className="h-4 w-4" /></button>
                          <button className="rounded-lg p-2 text-slate-500 hover:bg-red-500/10 hover:text-red-300" onClick={() => void excluir(p)} title="Desativar"><Trash2 className="h-4 w-4" /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      <Modal aberto={!!editando} titulo={editando?.id ? 'Editar produto' : 'Novo produto'} onFechar={() => setEditando(null)} largura="max-w-2xl">
        {editando && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2"><Label>Nome *</Label><Input value={editando.nome || ''} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} placeholder="Ex.: Refrigerante 2L" /></div>
              <div><Label>Código interno</Label><Input value={editando.codigo || ''} onChange={(e) => setEditando({ ...editando, codigo: e.target.value })} /></div>
              <div><Label>Código de barras</Label><Input value={editando.codigo_barras || ''} onChange={(e) => setEditando({ ...editando, codigo_barras: e.target.value })} placeholder="789..." /></div>
              <div><Label>Categoria</Label><Input value={editando.categoria || ''} onChange={(e) => setEditando({ ...editando, categoria: e.target.value })} list="cats-prod" /><datalist id="cats-prod">{categorias.map((c) => <option key={c} value={c} />)}</datalist></div>
              <div><Label>Fornecedor</Label><Input value={editando.fornecedor || ''} onChange={(e) => setEditando({ ...editando, fornecedor: e.target.value })} /></div>
              <div><Label>Unidade</Label><Select value={editando.unidade || 'UN'} onChange={(e) => setEditando({ ...editando, unidade: e.target.value, unidade_venda: e.target.value })}><option>UN</option><option>KG</option><option>L</option><option>CX</option><option>PC</option></Select></div>
              <div><Label>Validade</Label><Input type="date" value={editando.validade || ''} onChange={(e) => setEditando({ ...editando, validade: e.target.value })} /></div>
              <div><Label>Preço de custo (R$)</Label><Input type="number" step="0.01" value={num(editando.preco_custo)} onChange={(e) => setEditando({ ...editando, preco_custo: e.target.value })} /></div>
              <div><Label>Preço de venda (R$)</Label><Input type="number" step="0.01" value={num(editando.preco_venda)} onChange={(e) => setEditando({ ...editando, preco_venda: e.target.value })} /></div>
              <div><Label>Estoque inicial / saldo</Label>{comFiliais
                ? <p className="pt-2 text-xs text-slate-400">Com filiais, o saldo entra por Entradas ou pela contagem no Estoque.</p>
                : <Input type="number" step="0.001" value={num(editando.quantidade_sistema)} onChange={(e) => setEditando({ ...editando, quantidade_sistema: e.target.value })} />}</div>
              <div><Label>Estoque mínimo</Label><Input type="number" step="0.001" value={num(editando.estoque_minimo)} onChange={(e) => setEditando({ ...editando, estoque_minimo: e.target.value })} /></div>
              <div><Label>Localização</Label><Input value={editando.localizacao || ''} onChange={(e) => setEditando({ ...editando, localizacao: e.target.value })} placeholder="Ex.: Prateleira 3" /></div>
              <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-300">
                <input type="checkbox" className="h-4 w-4 accent-orange-500" checked={!!editando.pesavel} onChange={(e) => setEditando({ ...editando, pesavel: e.target.checked })} />
                Produto pesável (balança)
              </label>
            </div>
            <div><Label>Observações</Label><Textarea value={editando.descricao || ''} onChange={(e) => setEditando({ ...editando, descricao: e.target.value })} /></div>
            <div className="flex justify-end gap-2 border-t border-white/10 pt-4">
              <Button onClick={() => setEditando(null)}>Cancelar</Button>
              <Button variant="primary" disabled={salvando || !editando.nome?.trim()} onClick={() => void salvar()}>{salvando ? 'Salvando...' : 'Salvar produto'}</Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}
