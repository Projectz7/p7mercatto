import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  Banknote, Camera, CreditCard, Delete, HandCoins, LoaderCircle, MessageCircle, Printer, QrCode, Search,
  ShoppingBasket, Smartphone, Trash2, Weight, X,
} from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { itemCarrinho, totalCarrinho } from '../lib/calc'
import { conectarBalanca, desconectarBalanca, serialDisponivel } from '../lib/balanca'
import { baixarTxt, empresaDoCupom, gerarEscPos, imprimirBluetooth, imprimirNavegador, imprimirWebUSB, linkWhatsApp, telefoneWhatsApp, textoCupomWhatsApp, type CupomDados } from '../lib/cupom'
import { lerEtiqueta, mesmoCodigo } from '../lib/etiqueta'
import { emitirCupomFiscal, fiscalConfigurada, type ResultadoFiscal } from '../lib/fiscal'
import { dataHoraBR, money, num, qtd } from '../lib/utils'
import type { ItemCarrinho, Pagamento, Venda } from '../types'
import { LeitorCamera } from '../components/LeitorCamera'
import { PixQr } from '../components/PixQr'
import { pixDaEmpresa } from '../lib/pix'
import { ehCelular, lerRetornoMaquininha, linkInfinitePay, type RetornoMaquininha } from '../lib/maquininha'
import { uid } from '../lib/utils'
import { Badge, Button, Card, CardBody, CardHeader, Input, Label, Modal, PageHeader, Select } from '../components/ui'

const FORMAS = [
  { id: 'dinheiro', label: 'Dinheiro', icon: Banknote, tecla: 'F4' },
  { id: 'pix', label: 'Pix', icon: QrCode, tecla: 'F5' },
  { id: 'credito', label: 'Cartão crédito', icon: CreditCard, tecla: 'F6' },
  { id: 'debito', label: 'Cartão débito', icon: CreditCard, tecla: 'F7' },
  { id: 'fiado', label: 'Fiado', icon: HandCoins, tecla: 'F8' },
]

/** "3*7891234567890" ou "3x7891..." = 3 unidades do produto. */
function separarQuantidade(texto: string): { quantidade?: number; codigo: string } {
  const m = texto.trim().match(/^(\d+(?:[.,]\d+)?)\s*[*xX]\s*(\S.*)$/)
  if (!m) return { codigo: texto.trim() }
  const q = Number(m[1].replace(',', '.'))
  return q > 0 ? { quantidade: q, codigo: m[2].trim() } : { codigo: texto.trim() }
}

/** Pagamento na tela do PDV; nsu/bandeira vêm da maquininha no celular. */
type PagamentoPDV = Pagamento & { pedido?: string; nsu?: string; bandeira?: string }

type Rascunho = { itens: ItemCarrinho[]; pagamentos: PagamentoPDV[]; desconto: string; clienteId: string; clienteNome: string }

const chaveRascunho = (empresaId: string) => `p7mercatto_pdv_${empresaId}`

/** Carrinho em andamento fica salvo no aparelho: sobrevive a recarregar a página e à ida até o app da maquininha. */
function lerRascunho(empresaId: string): Rascunho | null {
  try {
    const o = JSON.parse(localStorage.getItem(chaveRascunho(empresaId)) || 'null')
    if (!o || !Array.isArray(o.itens)) return null
    return {
      itens: o.itens.filter((i: any) => i && typeof i.id === 'string'),
      pagamentos: Array.isArray(o.pagamentos) ? o.pagamentos.filter((p: any) => p && typeof p.forma === 'string') : [],
      desconto: typeof o.desconto === 'string' ? o.desconto : '0',
      clienteId: typeof o.clienteId === 'string' ? o.clienteId : '',
      clienteNome: typeof o.clienteNome === 'string' ? o.clienteNome : '',
    }
  } catch {
    return null
  }
}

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
  const descontoRef = useRef<HTMLInputElement>(null)
  const empresaId = acesso?.empresaId || ''
  const [rascunho] = useState(() => lerRascunho(empresaId))
  const [busca, setBusca] = useState('')
  const [itens, setItens] = useState<ItemCarrinho[]>(rascunho?.itens || [])
  const [desconto, setDesconto] = useState(rascunho?.desconto || '0')
  const [pagamentos, setPagamentos] = useState<PagamentoPDV[]>(rascunho?.pagamentos || [])
  const [clienteId, setClienteId] = useState(rascunho?.clienteId || '')
  const [clienteNome, setClienteNome] = useState(rascunho?.clienteNome || '')
  const [cobranca, setCobranca] = useState<{ idx: number; parcelas: number } | null>(null)
  const [retorno, setRetorno] = useState<RetornoMaquininha | null>(null)
  const [peso, setPeso] = useState<number | null>(null)
  const [serialOk, setSerialOk] = useState(false)
  const [camera, setCamera] = useState(false)
  const [pixValor, setPixValor] = useState<number | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [ultima, setUltima] = useState<Ultima>(null)
  const [erroImpressao, setErroImpressao] = useState('')
  const [foneCupom, setFoneCupom] = useState('')
  const [resultadoFiscal, setResultadoFiscal] = useState<ResultadoFiscal | null>(null)

  const cfg = dados.config || {}
  const tipoImpressora = String(cfg.impressora || 'navegador')
  const mensagem = String(cfg.mensagem_cupom || 'Obrigado pela preferência!')
  const abrirGaveta = cfg.abrir_gaveta === true

  useEffect(() => () => { void desconectarBalanca() }, [])

  // Salva o carrinho em andamento a cada mudança.
  useEffect(() => {
    if (!empresaId) return
    try {
      if (itens.length === 0 && pagamentos.length === 0) localStorage.removeItem(chaveRascunho(empresaId))
      else localStorage.setItem(chaveRascunho(empresaId), JSON.stringify({ itens, pagamentos, desconto, clienteId, clienteNome }))
    } catch { /* storage cheio ou bloqueado */ }
  }, [empresaId, itens, pagamentos, desconto, clienteId, clienteNome])

  // Voltou do app da maquininha: marca o pagamento como aprovado ou avisa o problema.
  useEffect(() => {
    const r = lerRetornoMaquininha()
    if (!r) return
    setRetorno(r)
    if (r.ok) {
      setPagamentos((lista) => lista.map((p) => (p.pedido && p.pedido === r.pedido ? { ...p, nsu: r.nsu, bandeira: r.bandeira } : p)))
    }
  }, [])

  const cfgInfinite = dados.config?.infinitepay_ativo === true

  // Teclas de atalho do caixa. Usa sempre a versão atual das funções.
  const atalhos = useRef<(e: globalThis.KeyboardEvent) => void>(() => {})
  atalhos.current = (e) => {
    const forma = FORMAS.find((f) => f.tecla === e.key)
    if (forma) { e.preventDefault(); if (itens.length) addPagamento(forma.id); return }
    switch (e.key) {
      case 'F2': e.preventDefault(); buscaRef.current?.focus(); buscaRef.current?.select(); break
      case 'F3': e.preventDefault(); setCamera(true); break
      case 'F9': e.preventDefault(); descontoRef.current?.focus(); descontoRef.current?.select(); break
      case 'F10': e.preventDefault(); if (!salvando && itens.length) void finalizar(); break
      case 'Escape':
        if (pixValor != null) setPixValor(null)
        else if (cobranca) setCobranca(null)
        else if (camera) setCamera(false)
        else if (ultima) setUltima(null)
        else if (busca) setBusca('')
        buscaRef.current?.focus()
        break
    }
  }
  useEffect(() => {
    const ouvir = (e: globalThis.KeyboardEvent) => atalhos.current(e)
    window.addEventListener('keydown', ouvir)
    return () => window.removeEventListener('keydown', ouvir)
  }, [])

  function abrirMaquininha() {
    if (!cobranca) return
    const p = pagamentos[cobranca.idx]
    if (!p || num(p.valor) < 1) { window.alert('O valor mínimo na maquininha é R$ 1,00.'); return }
    const pedido = p.pedido || uid().replace(/[^a-zA-Z0-9]/g, '').slice(0, 20)
    const lista = pagamentos.map((x, n) => (n === cobranca.idx ? { ...x, pedido } : x))
    setPagamentos(lista)
    // Grava antes de sair da página (o efeito pode não rodar a tempo).
    try { localStorage.setItem(chaveRascunho(empresaId), JSON.stringify({ itens, pagamentos: lista, desconto, clienteId, clienteNome })) } catch { /* ignore */ }
    const url = linkInfinitePay({
      valor: num(p.valor),
      metodo: p.forma === 'debito' ? 'debit' : 'credit',
      parcelas: cobranca.parcelas,
      pedido,
      handle: String(dados.config?.infinitepay_handle || ''),
    })
    setCobranca(null)
    window.location.href = url
  }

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

  /** Código lido (leitor USB, câmera ou etiqueta de balança). Retorna true se achou o produto. */
  function processarCodigo(codigo: string, quantidade?: number): boolean {
    const t = codigo.trim().toLowerCase()
    if (!t) return false
    const exato = dados.produtos.find((p) =>
      [p.codigo_barras, p.codigo].some((c) => c && c.toLowerCase() === t),
    )
    if (exato) { adicionar(exato.id, quantidade); return true }
    const etiqueta = lerEtiqueta(codigo, cfg)
    if (etiqueta) {
      const candidatos = dados.produtos.filter((p) => mesmoCodigo(p.codigo, etiqueta.codigo) || mesmoCodigo(p.codigo_barras, etiqueta.codigo))
      const p = candidatos.find((x) => x.pesavel) || candidatos[0]
      if (!p) { window.alert(`Etiqueta de balança: produto de código ${etiqueta.codigo} não encontrado.`); return true }
      if (etiqueta.tipo === 'peso') { adicionar(p.id, etiqueta.valor); return true }
      if (!p.preco_venda) { window.alert(`${p.nome} está sem preço de venda.`); return true }
      adicionar(p.id, Number((etiqueta.valor / p.preco_venda).toFixed(3)))
      return true
    }
    return false
  }

  function aoDigitarCodigo(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const { quantidade, codigo } = separarQuantidade(busca)
    if (processarCodigo(codigo, quantidade)) return
    const lista = quantidade ? dados.produtos.filter((p) => [p.nome, p.codigo, p.codigo_barras].some((v) => String(v || '').toLowerCase().includes(codigo.toLowerCase()))) : produtos
    if (lista.length === 1) adicionar(lista[0].id, quantidade)
  }

  const processarRef = useRef(processarCodigo)
  processarRef.current = processarCodigo
  const aoLerCamera = useCallback((codigo: string) => {
    setCamera(false)
    if (!processarRef.current(codigo)) {
      setBusca(codigo)
      window.alert(`Código ${codigo} não encontrado nos produtos.`)
    }
  }, [])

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

  const pixEmpresa = useMemo(() => pixDaEmpresa(dados.empresa), [dados.empresa])

  function addPagamento(forma: string) {
    const restante = Math.max(0, total - pago)
    const valor = restante > 0 ? Number(restante.toFixed(2)) : 0
    setPagamentos([...pagamentos, { forma, valor }])
    // Pix: já mostra o QR com o valor para o cliente ler.
    if (forma === 'pix' && valor > 0) setPixValor(valor)
  }

  async function finalizar() {
    if (itens.length === 0) { window.alert('Adicione itens ao carrinho.'); return }
    if (total <= 0) { window.alert('Total inválido.'); return }
    if (pagamentos.some((p) => p.forma === 'fiado' && num(p.valor) > 0) && !clienteId) {
      window.alert('Para vender fiado, escolha o cliente.')
      return
    }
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
      operador: acesso!.nome, created_at: new Date().toISOString(), filial_id: null,
      itens: [...itens], recebido, troco: trocoVenda,
    }
    setUltima(vendaFinal)
    setFoneCupom(String(dados.clientes.find((c) => c.id === clienteId)?.telefone || ''))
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

  function enviarWhatsApp(v: NonNullable<Ultima>) {
    setErroImpressao('')
    if (!telefoneWhatsApp(foneCupom)) { setErroImpressao('Digite o telefone com DDD, ex.: 81 99999-9999.'); return }
    window.open(linkWhatsApp(foneCupom, textoCupomWhatsApp(dadosCupom(v)), ehCelular()), '_blank', 'noopener')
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
      await conectarBalanca(cfg, setPeso)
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
                <Input ref={buscaRef} autoFocus className="h-14 pl-12 pr-24 text-base" placeholder="Nome, código ou código de barras..." value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={aoDigitarCodigo} />
                <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1">
                  {busca && <button className="rounded-lg p-1.5 text-slate-500 hover:text-slate-200" onClick={() => setBusca('')}><X className="h-4 w-4" /></button>}
                  <button className="rounded-lg p-2 text-brand-400 hover:bg-white/10" title="Ler código pela câmera" onClick={() => setCamera(true)}><Camera className="h-5 w-5" /></button>
                </div>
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
            <CardHeader titulo="Carrinho" sub={`${itens.length} item(ns)`} acao={itens.length > 0 && <button className="text-xs text-red-300 hover:underline" onClick={() => { setItens([]); setPagamentos([]) }}>Limpar</button>} />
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
                <div className="flex items-center justify-between gap-3"><Label className="!mb-0">Desconto (R$)</Label><Input ref={descontoRef} className="w-28 text-right" type="number" step="0.01" value={desconto} onChange={(e) => setDesconto(e.target.value)} /></div>
                <div className="flex justify-between text-lg font-bold text-white"><span>Total</span><span className="money text-brand-400">{money(total)}</span></div>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader titulo="Pagamento" sub="Adicione uma ou mais formas" />
            <CardBody>
              <div className="grid grid-cols-2 gap-2">
                {FORMAS.map(({ id, label, icon: Icon, tecla }) => (
                  <button key={id} onClick={() => addPagamento(id)} disabled={itens.length === 0} className="btn-ghost !justify-start !px-3 !py-2 text-xs disabled:opacity-40"><Icon className="h-4 w-4 text-brand-400" /><span className="flex-1 text-left">{label}</span><kbd className="rounded bg-white/10 px-1 text-[9px] text-slate-400">{tecla}</kbd></button>
                ))}
              </div>
              <div className="mt-3 space-y-2">
                {pagamentos.map((p, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <Select className="w-36" value={p.forma} onChange={(e) => setPagamentos(pagamentos.map((x, n) => n === idx ? { ...x, forma: e.target.value } : x))}>
                      {FORMAS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                    </Select>
                    <Input type="number" step="0.01" value={p.valor} onChange={(e) => setPagamentos(pagamentos.map((x, n) => n === idx ? { ...x, valor: Number(e.target.value) || 0 } : x))} />
                    {cfgInfinite && (p.forma === 'credito' || p.forma === 'debito') && num(p.valor) > 0 && (
                      p.nsu
                        ? <span className="whitespace-nowrap rounded-lg bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-300" title={`NSU ${p.nsu}`}>Aprovado</span>
                        : <button className="whitespace-nowrap rounded-lg bg-brand-500/15 px-2 py-1 text-[11px] font-semibold text-brand-300 hover:bg-brand-500/25" onClick={() => setCobranca({ idx, parcelas: 1 })}>Cobrar</button>
                    )}
                    {p.forma === 'pix' && num(p.valor) > 0 && <button className="rounded-lg p-1.5 text-brand-400 hover:bg-white/10" title="Mostrar QR Pix" onClick={() => setPixValor(num(p.valor))}><QrCode className="h-4 w-4" /></button>}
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
                {!salvando && <kbd className="ml-1 rounded bg-black/20 px-1.5 text-[10px]">F10</kbd>}
              </Button>
              <p className="mt-2 text-center text-[10px] leading-relaxed text-slate-500">F2 buscar · F3 câmera · F9 desconto · Esc fechar · digite 3*código para 3 unidades</p>
            </CardBody>
          </Card>
        </div>
      </div>

      {retorno && (
        <div className={`fixed bottom-4 left-1/2 z-50 w-[92%] max-w-md -translate-x-1/2 rounded-xl border px-4 py-3 text-sm shadow-xl ${retorno.ok ? 'border-emerald-500/40 bg-emerald-950 text-emerald-100' : 'border-amber-500/40 bg-amber-950 text-amber-100'}`}>
          <div className="flex items-start justify-between gap-3">
            <span>{retorno.ok ? `Cartão aprovado${retorno.bandeira ? ` (${retorno.bandeira})` : ''} · NSU ${retorno.nsu}. Agora é só finalizar a venda.` : `A maquininha não concluiu o pagamento${retorno.aviso ? `: ${retorno.aviso}` : '.'}`}</span>
            <button className="text-xs opacity-70 hover:opacity-100" onClick={() => setRetorno(null)}>Fechar</button>
          </div>
        </div>
      )}

      <Modal aberto={!!cobranca} titulo="Cobrar na maquininha (InfinitePay)" onFechar={() => setCobranca(null)}>
        {cobranca && pagamentos[cobranca.idx] && <div className="space-y-4">
          <p className="text-center text-sm text-slate-400">{pagamentos[cobranca.idx].forma === 'debito' ? 'Débito' : 'Crédito'}</p>
          <p className="money text-center text-3xl font-bold text-brand-400">{money(pagamentos[cobranca.idx].valor)}</p>
          {pagamentos[cobranca.idx].forma === 'credito' && (
            <div><Label>Parcelas</Label><Select value={String(cobranca.parcelas)} onChange={(e) => setCobranca({ ...cobranca, parcelas: Number(e.target.value) })}>
              {Array.from({ length: 12 }, (_, i) => i + 1).filter((n) => num(pagamentos[cobranca.idx].valor) / n >= 1).map((n) => <option key={n} value={n}>{n}x de {money(num(pagamentos[cobranca.idx].valor) / n)}</option>)}
            </Select></div>
          )}
          {!ehCelular() && <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">A InfinitePay só abre no celular ou tablet com o app instalado. No computador, cobre na maquininha e registre aqui.</p>}
          <div className="flex justify-end gap-2"><Button onClick={() => setCobranca(null)}>Cancelar</Button><Button variant="primary" onClick={abrirMaquininha}><CreditCard className="h-4 w-4" /> Abrir InfinitePay</Button></div>
          <p className="text-[11px] text-slate-500">O carrinho fica salvo. Depois do pagamento, a InfinitePay volta para este PDV com o resultado.</p>
        </div>}
      </Modal>

      <PixQr pix={pixEmpresa} valor={pixValor} onFechar={() => { setPixValor(null); buscaRef.current?.focus() }} />

      <LeitorCamera aberto={camera} onLer={aoLerCamera} onFechar={() => setCamera(false)} />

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
          <div className="flex items-end gap-2 border-t border-white/10 pt-3 text-left">
            <div className="flex-1"><Label>Enviar comprovante no WhatsApp</Label><Input inputMode="tel" value={foneCupom} onChange={(e) => setFoneCupom(e.target.value)} placeholder="Telefone com DDD" /></div>
            <Button onClick={() => enviarWhatsApp(ultima)}><MessageCircle className="h-4 w-4" /> Enviar</Button>
          </div>
          <p className="text-[11px] text-slate-600">Cupom não fiscal por padrão. Emissão fiscal exige serviço homologado configurado em Configurações.</p>
        </div>}
      </Modal>
    </>
  )
}
