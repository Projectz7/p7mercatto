import { useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, CreditCard, LockKeyhole, Plus, Wallet } from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { doPDV, saldoCaixa } from '../lib/calc'
import { dataHoraBR, diaLocal, hojeISO, money, num } from '../lib/utils'
import { Badge, Button, Card, CardBody, CardHeader, Empty, Input, Kpi, Label, Modal, PageHeader, Select } from '../components/ui'

const FORMAS = ['dinheiro', 'pix', 'credito', 'debito', 'fiado', 'banco']

export function CaixaPage() {
  const { dados, executar } = useDados()
  const { acesso } = useAuth()
  const [modal, setModal] = useState<'entrada' | 'saida' | null>(null)
  const [valor, setValor] = useState('')
  const [forma, setForma] = useState('dinheiro')
  const [descricao, setDescricao] = useState('')
  const [salvando, setSalvando] = useState(false)

  const hoje = hojeISO()
  const gerente = acesso?.isGerente === true
  const eu = acesso?.nome || ''
  // Operador comum vê o próprio caixa; dono/gerente escolhe um operador ou vê todos.
  const [operador, setOperador] = useState('')
  const filtroOperador = gerente ? operador : eu
  const doOperador = (nome: string) => !filtroOperador || nome === filtroOperador
  const operadores = useMemo(
    () => [...new Set(dados.lancamentos.filter((l) => doPDV(l) && diaLocal(l.created_at) === hoje).map((l) => l.operador).filter(Boolean))].sort(),
    [dados.lancamentos, hoje],
  )
  const lancamentos = useMemo(
    () => [...dados.lancamentos].filter((l) => doPDV(l) && diaLocal(l.created_at) === hoje && doOperador(l.operador)).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dados.lancamentos, hoje, filtroOperador],
  )

  const entradas = lancamentos.filter((l) => num(l.valor) > 0 && l.tipo_movimento !== 'fechamento').reduce((s, l) => s + num(l.valor), 0)
  const saidas = lancamentos.filter((l) => num(l.valor) < 0).reduce((s, l) => s + Math.abs(num(l.valor)), 0)
  const vendasHoje = dados.vendas.filter((v) => v.status !== 'cancelada' && diaLocal(v.created_at) === hoje && doOperador(v.operador))
  const recebidoVendas = vendasHoje.reduce((s, v) => s + v.total, 0)
  const ticket = vendasHoje.length ? recebidoVendas / vendasHoje.length : 0

  function abrir(tipo: 'entrada' | 'saida') {
    setModal(tipo); setValor(''); setForma('dinheiro'); setDescricao(tipo === 'entrada' ? 'Suprimento de caixa' : 'Sangria de caixa')
  }

  async function salvar() {
    if (!modal) return
    setSalvando(true)
    const v = num(valor)
    const ok = await executar(() => api.movimentoCaixa(
      acesso!.empresaId,
      modal === 'entrada' ? 'Suprimento' : 'Sangria',
      modal === 'entrada' ? v : -v,
      forma,
      descricao,
      acesso!.nome,
    ))
    setSalvando(false)
    if (ok) setModal(null)
  }

  const porForma = FORMAS.map((f) => ({ forma: f, total: vendasHoje.filter((v) => v.forma_pagamento === f).reduce((s, v) => s + v.total, 0) })).filter((x) => x.total > 0)

  return (
    <>
      <PageHeader titulo="Caixa" sub={`Movimentações do PDV em ${new Date().toLocaleDateString('pt-BR')} · saldo em tempo real`} acao={
        <div className="flex flex-wrap gap-2">
          {gerente ? (
            <Select className="w-48" value={operador} onChange={(e) => setOperador(e.target.value)}>
              <option value="">Todos os operadores</option>
              {operadores.map((o) => <option key={o} value={o}>{o}</option>)}
            </Select>
          ) : <Badge tone="blue">Operador: {eu}</Badge>}
          <Button onClick={() => abrir('entrada')}><Plus className="h-4 w-4" /> Suprimento</Button>
          <Button onClick={() => abrir('saida')}><ArrowUpRight className="h-4 w-4" /> Sangria</Button>
          <Button variant="primary" onClick={() => void executar(() => api.fecharCaixa(acesso!.empresaId, acesso!.nome))}><LockKeyhole className="h-4 w-4" /> {gerente ? 'Fechar caixa' : 'Fechar meu caixa'}</Button>
        </div>
      } />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi titulo="Saldo do caixa" valor={money(saldoCaixa(lancamentos))} icone={<Wallet className="h-5 w-5" />} detalhe={`${lancamentos.length} movimentações hoje`} />
        <Kpi titulo="Vendas do dia" valor={money(recebidoVendas)} icone={<CreditCard className="h-5 w-5" />} detalhe={`${vendasHoje.length} vendas`} tom="green" />
        <Kpi titulo="Ticket médio" valor={money(ticket)} icone={<ArrowUpRight className="h-5 w-5" />} tom="blue" />
        <Kpi titulo="Saídas / sangrias" valor={money(saidas)} icone={<ArrowDownLeft className="h-5 w-5" />} detalhe={`${money(entradas)} em entradas`} tom="amber" />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader titulo="Movimentações" sub="Entradas, vendas, sangrias e fechamentos" />
          <CardBody className="p-0">
            {lancamentos.length === 0 ? <Empty titulo="Caixa sem movimentações hoje" mensagem="As vendas do PDV aparecem aqui automaticamente." /> : (
              <div className="table-wrap"><table className="table">
                <thead><tr><th>Hora</th><th>Categoria</th><th>Descrição</th><th>Forma</th><th>Valor</th></tr></thead>
                <tbody>{lancamentos.map((l) => (
                  <tr key={l.id}>
                    <td className="text-xs text-slate-400">{dataHoraBR(l.created_at).split(' ')[1] || '—'}</td>
                    <td><Badge tone={num(l.valor) >= 0 ? 'green' : 'amber'}>{l.categoria}</Badge></td>
                    <td className="text-xs">{l.descricao}</td>
                    <td className="text-xs text-slate-400">{l.forma_pagamento || l.meio_transacao || '—'}</td>
                    <td className={`money ${num(l.valor) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{num(l.valor) >= 0 ? '+' : ''}{money(l.valor)}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </CardBody>
        </Card>

        <Card className="self-start">
          <CardHeader titulo="Recebimento por forma" sub="Vendas concluídas de hoje" />
          <CardBody className="space-y-3">
            {porForma.length === 0 ? <p className="text-sm text-slate-500">Nenhuma venda hoje.</p> : porForma.map((x) => (
              <div key={x.forma}>
                <div className="flex justify-between text-xs"><span className="capitalize text-slate-400">{x.forma}</span><span className="money text-white">{money(x.total)}</span></div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-amber-400" style={{ width: `${recebidoVendas ? Math.round(x.total / recebidoVendas * 100) : 0}%` }} />
                </div>
              </div>
            ))}
          </CardBody>
        </Card>
      </div>

      <Modal aberto={!!modal} titulo={modal === 'entrada' ? 'Suprimento de caixa' : 'Sangria de caixa'} onFechar={() => setModal(null)}>
        <div className="space-y-3">
          <div><Label>Valor (R$)</Label><Input type="number" step="0.01" autoFocus value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" /></div>
          <div><Label>Forma</Label><Select value={forma} onChange={(e) => setForma(e.target.value)}>{FORMAS.map((f) => <option key={f} value={f}>{f}</option>)}</Select></div>
          <div><Label>Descrição</Label><Input value={descricao} onChange={(e) => setDescricao(e.target.value)} /></div>
          <div className="flex justify-end gap-2 border-t border-white/10 pt-4"><Button onClick={() => setModal(null)}>Cancelar</Button><Button variant="primary" disabled={salvando || num(valor) <= 0} onClick={() => void salvar()}>{salvando ? 'Registrando...' : 'Registrar'}</Button></div>
        </div>
      </Modal>
    </>
  )
}
