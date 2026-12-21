import type { Dados, Lancamento, Produto, Venda } from '../types'
import { array, diaLocal, num, texto } from './utils'
import type { ItemCarrinho } from '../types'

const n = (v: unknown) => num(v)

export function normProduto(raw: any): Produto {
  const o = raw && typeof raw === 'object' ? raw : {}
  return {
    id: texto(o.id, 40),
    nome: texto(o.nome, 160),
    codigo: texto(o.codigo, 40),
    codigo_barras: texto(o.codigo_barras, 40),
    descricao: texto(o.descricao, 500),
    categoria: texto(o.categoria, 80) || 'Geral',
    unidade: texto(o.unidade, 10) || 'UN',
    unidade_venda: texto(o.unidade_venda, 10) || texto(o.unidade, 10) || 'UN',
    pesavel: o.pesavel === true,
    preco_custo: n(o.preco_custo),
    preco_venda: n(o.preco_venda),
    custo_medio: n(o.custo_medio) || n(o.preco_custo),
    estoque_minimo: n(o.estoque_minimo),
    quantidade_sistema: n(o.quantidade_sistema),
    validade: typeof o.validade === 'string' ? o.validade.slice(0, 10) : null,
    fornecedor: texto(o.fornecedor, 120),
    ativo: o.ativo !== false,
    localizacao: texto(o.localizacao, 80),
    created_at: typeof o.created_at === 'string' ? o.created_at : undefined,
  }
}

export function normVenda(raw: any): Venda {
  const o = raw && typeof raw === 'object' ? raw : {}
  return {
    id: texto(o.id, 40),
    cupom: texto(o.cupom, 40),
    cliente_id: typeof o.cliente_id === 'string' ? o.cliente_id : null,
    cliente_nome: texto(o.cliente_nome, 120),
    subtotal: n(o.subtotal),
    desconto: n(o.desconto),
    total: n(o.total),
    custo_total: n(o.custo_total),
    forma_pagamento: texto(o.forma_pagamento, 30) || 'dinheiro',
    pagamentos: array<any>(o.pagamentos)
      .map((p) => ({ forma: texto(p?.forma, 30), valor: n(p?.valor) }))
      .filter((p) => p.valor > 0),
    status: texto(o.status, 20) || 'concluida',
    operador: texto(o.operador, 80),
    created_at: texto(o.created_at, 40),
    filial_id: typeof o.filial_id === 'string' ? o.filial_id : null,
  }
}

export function normLancamento(raw: any): Lancamento {
  const o = raw && typeof raw === 'object' ? raw : {}
  return {
    id: texto(o.id, 40),
    empresa_id: texto(o.empresa_id, 40),
    created_at: texto(o.created_at, 40),
    data: texto(o.data, 40),
    categoria: texto(o.categoria, 80),
    descricao: texto(o.descricao, 200),
    valor: n(o.valor),
    meio_transacao: texto(o.meio_transacao, 30),
    forma_pagamento: texto(o.forma_pagamento, 30),
    tipo_movimento: texto(o.tipo_movimento, 30),
    operador: texto(o.operador, 80),
    venda_id: typeof o.venda_id === 'string' ? o.venda_id : null,
    cliente_id: typeof o.cliente_id === 'string' ? o.cliente_id : null,
    filial_id: typeof o.filial_id === 'string' ? o.filial_id : null,
  }
}

/** Fiado em aberto por cliente: vendas no fiado (não canceladas) menos o que já foi recebido. */
export function fiadoPorCliente(dados: Dados): Map<string, { devido: number; recebido: number; saldo: number }> {
  const mapa = new Map<string, { devido: number; recebido: number; saldo: number }>()
  const pegar = (id: string) => {
    let r = mapa.get(id)
    if (!r) { r = { devido: 0, recebido: 0, saldo: 0 }; mapa.set(id, r) }
    return r
  }
  for (const v of dados.vendas) {
    if (v.status === 'cancelada' || !v.cliente_id) continue
    const fiado = v.pagamentos.filter((p) => p.forma === 'fiado').reduce((s, p) => s + p.valor, 0)
      || (v.pagamentos.length === 0 && v.forma_pagamento === 'fiado' ? v.total : 0)
    if (fiado > 0) pegar(v.cliente_id).devido += fiado
  }
  for (const l of dados.lancamentos) {
    if (l.categoria === 'Recebimento de fiado' && l.cliente_id) pegar(l.cliente_id).recebido += n(l.valor)
  }
  for (const r of mapa.values()) r.saldo = Math.max(0, Number((r.devido - r.recebido).toFixed(2)))
  return mapa
}

export function normalizarDados(raw: any): Dados {
  const o = raw && typeof raw === 'object' ? raw : {}
  const a = o.assinatura && typeof o.assinatura === 'object' ? o.assinatura : null
  return {
    assinatura: a
      ? { liberado: a.liberado === true, ativo: a.ativo === true, expira_em: typeof a.expira_em === 'string' ? a.expira_em : null }
      : undefined,
    empresa: o.empresa && typeof o.empresa === 'object' ? o.empresa : null,
    produtos: array<any>(o.produtos).map(normProduto),
    entradas: array<any>(o.entradas),
    saidas: array<any>(o.saidas),
    vendas: array<any>(o.vendas).map(normVenda),
    lancamentos: array<any>(o.lancamentos).map(normLancamento),
    clientes: array<any>(o.clientes),
    fornecedores: array<any>(o.fornecedores),
    config: o.config && typeof o.config === 'object' ? o.config : {},
  }
}

export function estoqueBaixo(p: Produto): boolean {
  return p.quantidade_sistema <= p.estoque_minimo
}

export function venceEmBreve(p: Produto, dias = 7): boolean {
  if (!p.validade) return false
  const diff = new Date(p.validade + 'T12:00:00').getTime() - Date.now()
  return diff >= 0 && diff <= dias * 86400000
}

export function margem(p: Produto): number {
  if (!p.preco_venda) return 0
  return ((p.preco_venda - p.custo_medio) / p.preco_venda) * 100
}

export function itemCarrinho(p: Produto, quantidade: number, preco?: number): ItemCarrinho {
  const q = Math.max(0, Number(quantidade) || 0)
  const pu = preco != null ? Number(preco) || 0 : p.preco_venda
  return {
    id: p.id,
    nome: p.nome,
    codigo: p.codigo || p.codigo_barras,
    quantidade: q,
    preco_unitario: pu,
    unidade: p.unidade_venda || p.unidade,
    pesavel: p.pesavel,
    subtotal: q * pu,
  }
}

export function totalCarrinho(itens: ItemCarrinho[]): number {
  return itens.reduce((s, i) => s + i.subtotal, 0)
}

export function totalPorForma(vendas: Venda[], forma: string): number {
  return vendas
    .filter((v) => v.status !== 'cancelada' && v.forma_pagamento === forma)
    .reduce((s, v) => s + v.total, 0)
}

export function lucroVenda(v: Venda): number {
  return v.status === 'cancelada' ? 0 : v.total - v.custo_total
}

/** Movimentos gravados pelo PDV (vendas, suprimento, sangria, fechamento). Lançamentos do DiGest não têm tipo_movimento. */
export function doPDV(l: Lancamento): boolean {
  return ['entrada', 'saida', 'fechamento'].includes(String(l.tipo_movimento || ''))
}

export function saldoCaixa(lancamentos: Lancamento[]): number {
  return lancamentos
    .filter((l) => l.tipo_movimento !== 'fechamento')
    .reduce((s, l) => s + n(l.valor), 0)
}

export function porDia(vendas: Venda[], dias = 7) {
  const out: Array<{ dia: string; total: number; vendas: number }> = []
  for (let i = dias - 1; i >= 0; i--) {
    const d = new Date()
    d.setHours(12, 0, 0, 0)
    d.setDate(d.getDate() - i)
    const chave = diaLocal(d)
    const doDia = vendas.filter((v) => v.status !== 'cancelada' && diaLocal(v.created_at) === chave)
    out.push({
      dia: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
      total: doDia.reduce((s, v) => s + v.total, 0),
      vendas: doDia.length,
    })
  }
  return out
}

export function rankingProdutos(dados: Dados, limite = 8) {
  const mapa = new Map<string, { nome: string; qtd: number; receita: number }>()
  for (const s of dados.saidas) {
    if (s.tipo_saida !== 'venda') continue
    const p = dados.produtos.find((x) => x.id === s.sku_id)
    const nome = p?.nome || 'Produto removido'
    const atual = mapa.get(s.sku_id) || { nome, qtd: 0, receita: 0 }
    atual.qtd += n(s.quantidade)
    atual.receita += n(s.quantidade) * n(s.preco_unitario)
    mapa.set(s.sku_id, atual)
  }
  return [...mapa.values()].sort((a, b) => b.qtd - a.qtd).slice(0, limite)
}
