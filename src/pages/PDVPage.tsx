import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  Banknote, CreditCard, Delete, HandCoins, LoaderCircle, Printer, QrCode, Search,
  ShoppingBasket, Smartphone, Trash2, Weight, X,
} from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { itemCarrinho, totalCarrinho } from '../lib/calc'
import { conectarBalanca, desconectarBalanca, serialDisponivel } from '../lib/balanca'
import { baixarTxt, empresaDoCupom, gerarEscPos, imprimirBluetooth, imprimirNavegador, imprimirWebUSB, type CupomDados } from '../lib/cupom'
import { lerEtiqueta, mesmoCodigo } from '../lib/etiqueta'
import { emitirCupomFiscal, fiscalConfigurada, type ResultadoFiscal } from '../lib/fiscal'
import { dataHoraBR, money, num, qtd } from '../lib/utils'
import type { ItemCarrinho, Pagamento, Venda } from '../types'
import { Badge, Button, Card, CardBody, CardHeader, Input, Label, Modal, PageHeader, Select } from '../components/ui'

const FORMAS = [
  { id: 'dinheiro', label: 'Dinheiro', icon: Banknote },
  { id: 'pix', label: 'Pix', icon: QrCode },
  { id: 'credito', label: 'Cartão crédito', icon: CreditCard },
  { id: 'debito', label: 'Cartão débito', icon: CreditCard },
  { id: 'fiado', label: 'Fiado', icon: HandCoins },
]

type Ultima = (Venda & { itens: ItemCarrinho[]; recebido: Pagamento[]; troco: number }) | null

/** Tira o troco do valor lançado no caixa: primeiro do dinheiro, depois da última forma. */
function pagamentosParaCaixa(lista: Pagamento[], total: number): Pagamento[] {
  const copia = lista.map((p) => ({ forma: p.forma, valor: num(p.valor) })).filter((p) => p.valor > 0)
  let sobra = copia.reduce((s, p) => s + p.valor, 0) - total
  const ordem = [...copia.keys()].sort((a, b) => Number(copia[b].forma === 'dinheiro') - Number(copia[a].forma === 'dinheiro') || b - a)
  for (const i of ordem) {
    if (sobra <= 0.004) break
    const tira = Math.min(copia[i].valor, sobra)
    copia[i].valor = Number((copia[i].valor - tira).toFixed(2))
    sobra = Number((sobra - tira).toFixed(2))
  }
  return copia.filter((p) => p.valor > 0)
}

export function PDVPage() {
  const { dados, executar, carregando } = useDados()
  const { acesso } = useAuth()
  const buscaRef = useRef<HTMLInputElement>(null)
  const [busca, setBusca] = useState('')
  const [itens, setItens] = useState<ItemCarrinho[]>([])
  const [desconto, setDesconto] = useState('0')
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([])
  const [clienteId, setClienteId] = useState('')
  const [clienteNome, setClienteNome] = useState('')
  const [peso, setPeso] = useState<number | null>(null)
  const [serialOk, setSerialOk] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [ultima, setUltima] = useState<Ultima>(null)
  const [erroImpressao, setErroImpressao] = useState('')
  const [resultadoFiscal, setResultadoFiscal] = useState<ResultadoFiscal | null>(null)

  const cfg = dados.config || {}
  const tipoImpressora = String(cfg.impressora || 'navegador')
  const mensagem = String(cfg.mensagem_cupom || 'Obrigado pela preferência!')
  const abrirGaveta = cfg.abrir_gaveta === true

  useEffect(() => () => { void desconectarBalanca() }, [])

  const produtos = useMemo(() => {
    const t = busca.trim().toLowerCase()
    if (!t) return dados.produtos.slice(0, 40)
    return dados.produtos.filter((p) =>
      [p.nome, p.codigo, p.codigo_barras, p.categoria].some((v) => String(v || '').toLowerCase().includes(t)),
    ).slice(0, 40)
  }, [dados.produtos, busca])

  const subtotal = totalCarrinho(itens)
  const total = Math.max(0, subtotal - num(desconto))
  const pago = pagamentos.reduce((s, p) => s + num(p.valor), 0)
  const troco = pago - total

  function adicionar(id: string, quantidade?: number) {
    const p = dados.produtos.find((x) => x.id === id)
    if (!p) return
    let q = quantidade ?? (p.pesavel && peso != null && peso > 0 ? peso : 1)
    if (q <= 0) q = 1
    if (p.quantidade_sistema < q) {
      window.alert(`Estoque insuficiente: ${p.nome} (saldo ${qtd(p.quantidade_sistema)}).`)
      return
    }
    setItens((anteriores) => {
      const idx = anteriores.findIndex((i) => i.id === p.id)
      if (idx >= 0) {
        const copia = [...anteriores]
        copia[idx] = itemCarrinho(p, copia[idx].quantidade + q)
        return copia
      }
      return [...anteriores, itemCarrinho(p, q)]
    })
    setBusca('')
    buscaRef.current?.focus()
  }

  function aoDigitarCodigo(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const t = busca.trim().toLowerCase()
    const exato = dados.produtos.find((p) =>
      [p.codigo_barras, p.codigo].some((c) => c && c.toLowerCase() === t),
    )
    if (exato) { adicionar(exato.id); return }
    const etiqueta = lerEtiqueta(busca, cfg)
    if (etiqueta) {
      const candidatos = dados.produtos.filter((p) => mesmoCodigo(p.codigo, etiqueta.codigo) || mesmoCodigo(p.codigo_barras, etiqueta.codigo))
      const p = candidatos.find((x) => x.pesavel) || candidatos[0]
      if (!p) { window.alert(`Etiqueta de balança: produto de código ${etiqueta.codigo} não encontrado.`); return }
      if (etiqueta.tipo === 'peso') { adicionar(p.id, etiqueta.valor); return }
      if (!p.preco_venda) { window.alert(`${p.nome} está sem preço de venda.`); return }
      adicionar(p.id, Number((etiqueta.valor / p.preco_venda).toFixed(3)))
      return
    }
    if (produtos.length === 1) adicionar(produtos[0].id)
  }

  function alterarQtd(idx: number, valor: string) {
    const p = dados.produtos.find((x) => x.id === itens[idx].id)
    if (!p) return
    const q = num(valor)
    if (q > p.quantidade_sistema) {
      window.alert(`Saldo disponível: ${qtd(p.quantidade_sistema)} ${p.unidade_venda}.`)
      return
    }
    setItens(itens.map((i, n) => n === idx ? itemCarrinho(p, q, i.preco_unitario) : i))
  }

  function addPagamento(forma: string) {
    const restante = Math.max(0, total - pago)
    setPagamentos([...pagamentos, { forma, valor: restante > 0 ? Number(restante.toFixed(2)) : 0 }])
  }

  async function finalizar() {
    if (itens.length === 0) { window.alert('Adicione itens ao carrinho.'); return }
    if (total <= 0) { window.alert('Total inválido.'); return }
    if (pagamentos.length > 0 && pago + 0.004 < total) { window.alert(`Falta receber ${money(total - pago)}.`); return }
    const recebido = pagamentos.length ? pagamentos.map((p) => ({ forma: p.forma, valor: num(p.valor) })) : [{ forma: 'dinheiro', valor: total }]
    const paraCaixa = pagamentosParaCaixa(recebido, total)
    const trocoVenda = Math.max(0, Number((recebido.reduce((s, p) => s + p.valor, 0) - total).toFixed(2)))
    setSalvando(true)
    setResultadoFiscal(null)
    const carrinho = itens.map((i) => ({
      id: i.id, quantidade: i.quantidade, preco_unitario: i.preco_unitario,
      unidade: i.unidade, peso: i.pesavel ? i.quantidade : null,
    }))
    let resultado: { id: string; cupom: string; total: number; subtotal: number; desconto: number } | null = null
    const ok = await executar(async () => {
      resultado = await api.finalizarVenda(acesso!.empresaId, carrinho, paraCaixa, {
        clienteId, clienteNome, desconto: num(desconto), operador: acesso!.nome,
      })
    })
    setSalvando(false)
    if (!ok || !resultado) return
    // Usa a venda devolvida pelo banco (nunca "adivinha" pela lista).
    const r = resultado as { id: string; cupom: string; total: number; subtotal: number; desconto: number }
    const vendaFinal: NonNullable<Ultima> = {
      id: r.id, cupom: r.cupom, cliente_id: clienteId || null, cliente_nome: clienteNome,
      subtotal: num(r.subtotal), desconto: num(r.desconto), total: num(r.total), custo_total: 0,
      forma_pagamento: paraCaixa[0]?.forma || 'dinheiro', pagamentos: paraCaixa, status: 'concluida',
      operador: acesso!.nome, created_at: new Date().toISOString(),
      itens: [...itens], recebido, troco: trocoVenda,
    }
    setUltima(vendaFinal)
    setItens([]); setPagamentos([]); setDesconto('0'); setClienteId(''); setClienteNome(''); setBusca('')

    if (vendaFinal && fiscalConfigurada(cfg)) {
      const dadosFiscais = dadosCupom(vendaFinal)
      const r = await emitirCupomFiscal(cfg, dadosFiscais)
      setResultadoFiscal(r)
    }
  }

  function dadosCupom(v: NonNullable<Ultima>): CupomDados {
    return {
      cupom: v.cupom,
      data: dataHoraBR(v.created_at || new Date().toISOString()),
      empresa: empresaDoCupom(dados.empresa, cfg),
      cliente: v.cliente_nome || undefined,
      operador: v.operador || undefined,
      itens: v.itens.map((i) => ({ nome: i.nome, quantidade: i.quantidade, unidade: i.unidade, precoUnitario: i.preco_unitario, subtotal: i.subtotal })),
      subtotal: v.subtotal, desconto: v.desconto, total: v.total,
      pagamentos: v.recebido?.length ? v.recebido : v.pagamentos.length ? v.pagamentos : [{ forma: v.forma_pagamento, valor: v.total }],
      troco: v.troco || 0,
      mensagem,
    }
  }

  async function imprimir(v: NonNullable<Ultima>) {
    setErroImpressao('')
    const cupom = dadosCupom(v)
    try {
      if (tipoImpressora === 'webusb') {
        const vid = parseInt(String(cfg.vendor_id || ''), 16)
        const pid = parseInt(String(cfg.product_id || ''), 16)
        await imprimirWebUSB(gerarEscPos(cupom, { abrirGaveta }), Number.isFinite(vid) ? vid : undefined, Number.isFinite(pid) ? pid : undefined)
      } else if (tipoImpressora === 'bluetooth') {
        await imprimirBluetooth(gerarEscPos(cupom, { abrirGaveta }))
      } else if (tipoImpressora === 'txt') {
        baixarTxt(cupom)
      } else {
        imprimirNavegador(cupom)
      }
    } catch (e: any) {
      setErroImpressao(e?.message || 'Falha ao imprimir.')
    }
  }

  async function imprimirBluetoothCupom(v: NonNullable<Ultima>) {
    setErroImpressao('')
    try {
      await imprimirBluetooth(gerarEscPos(dadosCupom(v), { abrirGaveta }))
    } catch (e: any) {
      setErroImpressao(e?.message || 'Falha na impressão Bluetooth.')
    }
  }

  async function emitirFiscal(v: NonNullable<Ultima>) {
    const r = await emitirCupomFiscal(cfg, dadosCupom(v))
    setResultadoFiscal(r)
  }

  async function conectarPeso() {
    try {
      await conectarBalanca(num(cfg.balanca_baud) || 9600, setPeso)
      setSerialOk(true)
    } catch (e: any) {
      window.alert(e?.message || 'Não foi possível conectar a balança.')
    }
  }

  return (
    <>
      <PageHeader titulo="Ponto de Venda" sub="Código de barras, balança, pagamento e cupom" acao={
        <div className="flex items-center gap-2">
          {serialDisponivel() && (
            <Button onClick={() => void conectarPeso()} variant={serialOk ? 'primary' : 'ghost'}>
              <Weight className="h-4 w-4" /> {serialOk ? 'Balança conectada' : 'Conectar balança'}
            </Button>
          )}
          {peso != null && <Badge tone="blue">{qtd(peso)} kg</Badge>}
        </div>
      } />

      <div className="grid gap-5 xl:grid-cols-[1fr_420px]">
        <div className="space-y-5">
          <Card>
            <CardHeader titulo="Buscar produto" sub="Digite o nome ou aponte o leitor de código de barras" acao={
              <span className="text-xs text-slate-500">{dados.produtos.length} produtos</span>
            } />
            <CardBody>
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-brand-400" />
                <Input ref={buscaRef} autoFocus className="h-14 pl-12 text-base" placeholder="Nome, código ou código de barras..." value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={aoDigitarCodigo} />
                {busca && <button className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" onClick={() => setBusca('')}><X className="h-4 w-4" /></button>}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader titulo="Produtos" sub="Clique para adicionar ao carrinho" />
            <CardBody>
              {carregando ? <div className="py-10 text-center text-sm text-slate-500">Carregando produtos...</div> : produtos.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">Nenhum produto encontrado. Cadastre produtos primeiro.</div>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
                  {produtos.map((p) => (
                    <button key={p.id} onClick={() => adicionar(p.id)} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[.02] p-3 text-left transition hover:border-brand-500/40 hover:bg-brand-500/10">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-white">{p.nome}</div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">{p.codigo_barras || p.codigo || p.categoria}{p.pesavel ? ' · pesável' : ''}</div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="money text-sm text-brand-300">{money(p.preco_venda)}</div>
                        <div className="text-[10px] text-slate-500">{qtd(p.quantidade_sistema)} {p.unidade_venda}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-5 xl:sticky xl:top-24 xl:self-start">
          <Card>
            <CardHeader titulo="Carrinho" sub={`${itens.length} item(ns)`} acao={itens.length > 0 && <button className="text-xs text-red-300 hover:underline" onClick={() => setItens([])}>Limpar</button>} />
            <CardBody className="p-0">
              <div className="max-h-72 overflow-y-auto px-4">
                {itens.length === 0 ? <div className="flex flex-col items-center gap-2 py-10 text-slate-500"><ShoppingBasket className="h-8 w-8" /><span className="text-xs">Carrinho vazio</span></div> : itens.map((i, idx) => (
                  <div key={i.id} className="flex items-center gap-2 border-b border-white/5 py-2.5">
                    <div className="min-w-0 flex-1"><div className="truncate text-sm text-white">{i.nome}</div><div className="text-[10px] text-slate-500">{money(i.preco_unitario)} / {i.unidade}</div></div>
                    <Input className="w-20 text-right" type="number" step="0.001" value={i.quantidade} onChange={(e) => alterarQtd(idx, e.target.value)} />
                    <span className="money w-20 text-right text-sm text-white">{money(i.subtotal)}</span>
                    <button className="text-slate-600 hover:text-red-400" onClick={() => setItens(itens.filter((_, n) => n !== idx))}><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
              </div>
              <div className="space-y-2 border-t border-white/10 p-4 text-sm">
                <div className="flex justify-between text-slate-400"><span>Subtotal</span><span className="money">{money(subtotal)}</span></div>
                <div className="flex items-center justify-between gap-3"><Label className="!mb-0">Desconto (R$)</Label><Input className="w-28 text-right" type="number" step="0.01" value={desconto} onChange={(e) => setDesconto(e.target.value)} /></div>
                <div className="flex justify-between text-lg font-bold text-white"><span>Total</span><span className="money text-brand-400">{money(total)}</span></div>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader titulo="Pagamento" sub="Adicione uma ou mais formas" />
            <CardBody>
              <div className="grid grid-cols-2 gap-2">
                {FORMAS.map(({ id, label, icon: Icon }) => (
                  <button key={id} onClick={() => addPagamento(id)} disabled={itens.length === 0} className="btn-ghost !justify-start !px-3 !py-2 text-xs disabled:opacity-40"><Icon className="h-4 w-4 text-brand-400" />{label}</button>
                ))}
              </div>
              <div className="mt-3 space-y-2">
                {pagamentos.map((p, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <Select className="w-36" value={p.forma} onChange={(e) => setPagamentos(pagamentos.map((x, n) => n === idx ? { ...x, forma: e.target.value } : x))}>
                      {FORMAS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                    </Select>
                    <Input type="number" step="0.01" value={p.valor} onChange={(e) => setPagamentos(pagamentos.map((x, n) => n === idx ? { ...x, valor: Number(e.target.value) || 0 } : x))} />
                    <button className="text-slate-600 hover:text-red-400" onClick={() => setPagamentos(pagamentos.filter((_, n) => n !== idx))}><Delete className="h-4 w-4" /></button>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex justify-between text-xs"><span className="text-slate-400">Recebido</span><span className="money text-slate-200">{money(pago)}</span></div>
              <div className="flex justify-between text-xs"><span className="text-slate-400">Troco</span><span className={`money ${troco < 0 ? 'text-red-400' : 'text-emerald-400'}`}>{money(troco)}</span></div>
              <div className="mt-3"><Label>Cliente (opcional)</Label><Select value={clienteId} onChange={(e) => {
                setClienteId(e.target.value)
                setClienteNome(dados.clientes.find((c) => c.id === e.target.value)?.nome || '')
              }}><option value="">Consumidor geral</option>{dados.clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</Select></div>
              <Button variant="primary" className="mt-4 w-full !py-3.5 text-base" disabled={salvando || itens.length === 0} onClick={() => void finalizar()}>
                {salvando ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <CreditCard className="h-5 w-5" />}
                {salvando ? 'Finalizando...' : `Finalizar venda · ${money(total)}`}
              </Button>
            </CardBody>
          </Card>
        </div>
      </div>

      <Modal aberto={!!ultima} titulo="Venda concluída" onFechar={() => setUltima(null)}>
        {ultima && <div className="space-y-4 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400"><Smartphone className="h-7 w-7" /></div>
          <div><p className="text-xs uppercase tracking-wider text-slate-500">Cupom</p><p className="text-2xl font-bold text-white">{ultima.cupom}</p></div>
          <p className="text-sm text-slate-400">Total: <span className="money text-brand-400">{money(ultima.total)}</span></p>
          {ultima.troco > 0 && <p className="text-lg font-semibold text-emerald-300">Troco: <span className="money">{money(ultima.troco)}</span></p>}
          {erroImpressao && <p className="text-xs text-red-300">{erroImpressao}</p>}
          {resultadoFiscal && (
            <div className={`rounded-xl border px-3 py-2 text-xs ${resultadoFiscal.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-amber-500/30 bg-amber-500/10 text-amber-200'}`}>
              {resultadoFiscal.ok ? 'Cupom fiscal processado' : 'Fiscal: '}{resultadoFiscal.mensagem}
              {resultadoFiscal.chave && <div className="mt-1 font-mono text-[10px]">Chave: {resultadoFiscal.chave}</div>}
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <Button variant="primary" onClick={() => void imprimir(ultima)}><Printer className="h-4 w-4" /> Imprimir cupom</Button>
            <Button onClick={() => void imprimirBluetoothCupom(ultima)}>Bluetooth</Button>
            <Button onClick={() => baixarTxt(dadosCupom(ultima))}>Baixar TXT</Button>
            {fiscalConfigurada(cfg) && <Button onClick={() => void emitirFiscal(ultima)}>Emitir fiscal</Button>}
            <Button onClick={() => setUltima(null)}>Fechar</Button>
          </div>
          <p className="text-[11px] text-slate-600">Cupom não fiscal por padrão. Emissão fiscal exige serviço homologado configurado em Configurações.</p>
        </div>}
      </Modal>
    </>
  )
}
