import { useMemo, useState } from 'react'
import { HandCoins, Pencil, Search, UserPlus, Users } from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { Button, Card, CardBody, CardHeader, Empty, Input, Label, Modal, PageHeader, Select, Textarea } from '../components/ui'
import { fiadoPorCliente } from '../lib/calc'
import { money, num } from '../lib/utils'
import type { Cliente } from '../types'

const vazio = (): Record<string, any> => ({ nome: '', telefone: '', email: '', cnpj: '', endereco: '', cidade: '', estado: '', cep: '', observacoes: '' })

export function ClientesPage() {
  const { dados, dadosEmpresa, executar } = useDados()
  const { acesso } = useAuth()
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<Record<string, any> | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [soDevedores, setSoDevedores] = useState(false)
  const [recebendo, setRecebendo] = useState<{ cliente: Cliente; saldo: number; valor: string; forma: string } | null>(null)

  const fiado = useMemo(() => fiadoPorCliente(dadosEmpresa), [dadosEmpresa])
  const totalAberto = useMemo(() => [...fiado.values()].reduce((s, r) => s + r.saldo, 0), [fiado])

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase()
    return dados.clientes
      .filter((c) => !t || [c.nome, c.telefone, c.email, c.cnpj].some((v) => String(v || '').toLowerCase().includes(t)))
      .filter((c) => !soDevedores || (fiado.get(c.id)?.saldo || 0) > 0)
  }, [dados.clientes, busca, soDevedores, fiado])

  async function receber() {
    if (!recebendo) return
    const valor = num(recebendo.valor)
    if (valor <= 0) return
    setSalvando(true)
    const ok = await executar(() => api.receberFiado(acesso!.empresaId, recebendo.cliente.id, valor, recebendo.forma, acesso!.nome))
    setSalvando(false)
    if (ok) setRecebendo(null)
  }

  async function salvar() {
    if (!editando) return
    setSalvando(true)
    const ok = await executar(() => api.salvarCliente(acesso!.empresaId, editando))
    setSalvando(false)
    if (ok) setEditando(null)
  }

  return (
    <>
      <PageHeader titulo="Clientes" sub={`${dados.clientes.length} cadastrados · ${money(totalAberto)} em fiado a receber`} acao={<Button variant="primary" onClick={() => setEditando(vazio())}><UserPlus className="h-4 w-4" /> Novo cliente</Button>} />
      <Card>
        <CardHeader titulo="Lista de clientes" sub="Use o cliente no PDV para vincular a venda" acao={
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-400"><input type="checkbox" className="h-4 w-4 accent-orange-500" checked={soDevedores} onChange={(e) => setSoDevedores(e.target.checked)} /> Só com fiado em aberto</label>
            <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" /><Input className="w-60 pl-9" placeholder="Buscar nome, telefone ou CPF..." value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
          </div>
        } />
        <CardBody className="p-0">
          {lista.length === 0 ? <Empty titulo="Nenhum cliente encontrado" mensagem="Cadastre clientes para agilizar o PDV." /> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Nome</th><th>Telefone</th><th>CPF / CNPJ</th><th>Cidade</th><th>Fiado em aberto</th><th className="text-right">Ações</th></tr></thead>
              <tbody>{lista.map((c) => (
                <tr key={c.id}>
                  <td className="font-medium text-white">{c.nome}</td>
                  <td>{c.telefone || '—'}</td><td className="font-mono text-xs">{c.cnpj || '—'}</td>
                  <td>{c.cidade || '—'}</td>
                  <td className={`money ${(fiado.get(c.id)?.saldo || 0) > 0 ? 'text-amber-300' : 'text-slate-500'}`}>{money(fiado.get(c.id)?.saldo || 0)}</td>
                  <td className="whitespace-nowrap text-right">
                    {(fiado.get(c.id)?.saldo || 0) > 0 && <button className="mr-1 rounded-lg bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25" onClick={() => { const saldo = fiado.get(c.id)?.saldo || 0; setRecebendo({ cliente: c, saldo, valor: saldo.toFixed(2), forma: 'dinheiro' }) }}>Receber</button>}
                    <button className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white" onClick={() => setEditando({ ...c })}><Pencil className="h-4 w-4" /></button>
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </CardBody>
      </Card>

      <Modal aberto={!!recebendo} titulo="Receber fiado" onFechar={() => setRecebendo(null)}>
        {recebendo && <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[.03] p-3">
            <HandCoins className="h-6 w-6 text-amber-300" />
            <div><p className="font-semibold text-white">{recebendo.cliente.nome}</p><p className="text-xs text-slate-400">Em aberto: <span className="money text-amber-300">{money(recebendo.saldo)}</span></p></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Valor recebido (R$)</Label><Input type="number" step="0.01" autoFocus value={recebendo.valor} onChange={(e) => setRecebendo({ ...recebendo, valor: e.target.value })} /></div>
            <div><Label>Forma</Label><Select value={recebendo.forma} onChange={(e) => setRecebendo({ ...recebendo, forma: e.target.value })}>
              <option value="dinheiro">Dinheiro</option><option value="pix">Pix</option><option value="credito">Cartão crédito</option><option value="debito">Cartão débito</option>
            </Select></div>
          </div>
          {num(recebendo.valor) > recebendo.saldo + 0.004 && <p className="text-xs text-amber-300">O valor é maior que o fiado em aberto.</p>}
          <p className="text-[11px] text-slate-500">O valor entra no caixa de hoje e no fluxo de caixa do DiGest.</p>
          <div className="flex justify-end gap-2 border-t border-white/10 pt-4"><Button onClick={() => setRecebendo(null)}>Cancelar</Button><Button variant="primary" disabled={salvando || num(recebendo.valor) <= 0 || num(recebendo.valor) > recebendo.saldo + 0.004} onClick={() => void receber()}>{salvando ? 'Registrando...' : 'Registrar recebimento'}</Button></div>
        </div>}
      </Modal>

      <Modal aberto={!!editando} titulo={editando?.id ? 'Editar cliente' : 'Novo cliente'} onFechar={() => setEditando(null)}>
        {editando && <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><Label>Nome *</Label><Input value={editando.nome || ''} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} /></div>
            <div><Label>Telefone</Label><Input value={editando.telefone || ''} onChange={(e) => setEditando({ ...editando, telefone: e.target.value })} /></div>
            <div><Label>CPF / CNPJ</Label><Input value={editando.cnpj || ''} onChange={(e) => setEditando({ ...editando, cnpj: e.target.value })} /></div>
            <div><Label>Email</Label><Input value={editando.email || ''} onChange={(e) => setEditando({ ...editando, email: e.target.value })} /></div>
            <div><Label>Cidade</Label><Input value={editando.cidade || ''} onChange={(e) => setEditando({ ...editando, cidade: e.target.value })} /></div>
            <div><Label>UF</Label><Input value={editando.estado || ''} onChange={(e) => setEditando({ ...editando, estado: e.target.value })} maxLength={2} /></div>
            <div><Label>CEP</Label><Input value={editando.cep || ''} onChange={(e) => setEditando({ ...editando, cep: e.target.value })} /></div>
            <div className="sm:col-span-2"><Label>Endereço</Label><Input value={editando.endereco || ''} onChange={(e) => setEditando({ ...editando, endereco: e.target.value })} /></div>
          </div>
          <div><Label>Observações</Label><Textarea value={editando.observacoes || ''} onChange={(e) => setEditando({ ...editando, observacoes: e.target.value })} /></div>
          <div className="flex justify-end gap-2 border-t border-white/10 pt-4"><Button onClick={() => setEditando(null)}>Cancelar</Button><Button variant="primary" disabled={salvando || !editando.nome?.trim()} onClick={() => void salvar()}>{salvando ? 'Salvando...' : 'Salvar'}</Button></div>
        </div>}
      </Modal>
    </>
  )
}

export function FornecedoresPage() {
  const { dados, executar } = useDados()
  const { acesso } = useAuth()
  const [editando, setEditando] = useState<Record<string, any> | null>(null)
  const [salvando, setSalvando] = useState(false)

  async function salvar() {
    if (!editando) return
    setSalvando(true)
    const ok = await executar(() => api.salvarFornecedor(acesso!.empresaId, editando))
    setSalvando(false)
    if (ok) setEditando(null)
  }

  return (
    <>
      <PageHeader titulo="Fornecedores" sub={`${dados.fornecedores.length} cadastrados · use nas entradas de mercadoria`} acao={<Button variant="primary" onClick={() => setEditando({ nome: '', cnpj: '', telefone: '', email: '', endereco: '', cidade: '', observacoes: '', ativo: true })}><UserPlus className="h-4 w-4" /> Novo fornecedor</Button>} />
      <Card>
        <CardHeader titulo="Cadastro de fornecedores" sub="Distribuidoras, produtores e representantes" />
        <CardBody className="p-0">
          {dados.fornecedores.length === 0 ? <Empty titulo="Nenhum fornecedor cadastrado" mensagem="Cadastre para controlar as entradas por fornecedor." /> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Fornecedor</th><th>CNPJ</th><th>Telefone</th><th>Cidade</th><th>Email</th><th className="text-right">Ações</th></tr></thead>
              <tbody>{dados.fornecedores.map((f) => (
                <tr key={f.id}>
                  <td className="flex items-center gap-2 font-medium text-white"><Users className="h-4 w-4 text-brand-400" />{f.nome}</td>
                  <td className="font-mono text-xs">{f.cnpj || '—'}</td><td>{f.telefone || '—'}</td><td>{f.cidade || '—'}</td><td className="text-xs">{f.email || '—'}</td>
                  <td><div className="flex justify-end gap-1">
                    <button className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white" onClick={() => setEditando({ ...f })}><Pencil className="h-4 w-4" /></button>
                    <button className="rounded-lg p-2 text-slate-500 hover:bg-red-500/10 hover:text-red-300" onClick={() => void executar(() => api.excluirFornecedor(acesso!.empresaId, f.id))}>×</button>
                  </div></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </CardBody>
      </Card>

      <Modal aberto={!!editando} titulo={editando?.id ? 'Editar fornecedor' : 'Novo fornecedor'} onFechar={() => setEditando(null)}>
        {editando && <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><Label>Nome *</Label><Input value={editando.nome || ''} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} /></div>
            <div><Label>CNPJ</Label><Input value={editando.cnpj || ''} onChange={(e) => setEditando({ ...editando, cnpj: e.target.value })} /></div>
            <div><Label>Telefone</Label><Input value={editando.telefone || ''} onChange={(e) => setEditando({ ...editando, telefone: e.target.value })} /></div>
            <div><Label>Email</Label><Input value={editando.email || ''} onChange={(e) => setEditando({ ...editando, email: e.target.value })} /></div>
            <div><Label>Cidade</Label><Input value={editando.cidade || ''} onChange={(e) => setEditando({ ...editando, cidade: e.target.value })} /></div>
            <div className="sm:col-span-2"><Label>Endereço</Label><Input value={editando.endereco || ''} onChange={(e) => setEditando({ ...editando, endereco: e.target.value })} /></div>
          </div>
          <div><Label>Observações</Label><Textarea value={editando.observacoes || ''} onChange={(e) => setEditando({ ...editando, observacoes: e.target.value })} /></div>
          <div className="flex justify-end gap-2 border-t border-white/10 pt-4"><Button onClick={() => setEditando(null)}>Cancelar</Button><Button variant="primary" disabled={salvando || !editando.nome?.trim()} onClick={() => void salvar()}>{salvando ? 'Salvando...' : 'Salvar'}</Button></div>
        </div>}
      </Modal>
    </>
  )
}
