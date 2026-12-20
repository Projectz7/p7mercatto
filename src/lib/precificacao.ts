/**
 * Preço de venda pela margem, no mesmo método do PreciCalc (markup divisor):
 *   preço = custo ÷ (1 − (impostos + taxas + custo fixo + lucro) ÷ 100)
 * Assim a margem de lucro informada é a que sobra de fato sobre o preço de venda.
 */

export type Precificacao = {
  /** simples = um percentual único (DAS); detalhado = PIS, COFINS, ICMS... separados. */
  regime?: 'simples' | 'detalhado'
  simples_aliquota?: number
  pis?: number
  cofins?: number
  icms?: number
  irpj?: number
  csll?: number
  outros_impostos?: number
  /** Taxa média da maquininha/cartão sobre a venda. */
  taxa_cartao?: number
  comissao?: number
  /** Custo fixo (aluguel, folha, luz...) como % do faturamento. */
  custo_fixo?: number
  /** Margem de lucro padrão, em % do preço de venda. */
  margem_lucro?: number
  /** Margem por categoria de produto (sobrepõe a padrão). */
  margens_categoria?: Record<string, number>
  arredondamento?: 'nenhum' | '90' | '99' | 'inteiro'
}

export const PRECIFICACAO_PADRAO: Precificacao = {
  regime: 'simples',
  simples_aliquota: 4,
  pis: 0.65,
  cofins: 3,
  icms: 18,
  irpj: 1.2,
  csll: 1.08,
  outros_impostos: 0,
  taxa_cartao: 2,
  comissao: 0,
  custo_fixo: 10,
  margem_lucro: 15,
  margens_categoria: {},
  arredondamento: '99',
}

const p = (v: unknown) => {
  const x = Number(v)
  return Number.isFinite(x) && x > 0 ? x : 0
}

export function lerPrecificacao(config: Record<string, unknown> | null | undefined): Precificacao {
  const salvo = (config?.precificacao && typeof config.precificacao === 'object') ? config.precificacao as Precificacao : {}
  return { ...PRECIFICACAO_PADRAO, ...salvo, margens_categoria: { ...(salvo.margens_categoria || {}) } }
}

/** true quando o gerente já salvou a precificação nas Configurações. */
export function precificacaoConfigurada(config: Record<string, unknown> | null | undefined): boolean {
  return !!(config?.precificacao && typeof config.precificacao === 'object')
}

export function totalImpostos(cfg: Precificacao): number {
  if (cfg.regime === 'detalhado') {
    return p(cfg.pis) + p(cfg.cofins) + p(cfg.icms) + p(cfg.irpj) + p(cfg.csll) + p(cfg.outros_impostos)
  }
  return p(cfg.simples_aliquota) + p(cfg.outros_impostos)
}

export function margemDaCategoria(cfg: Precificacao, categoria?: string | null): number {
  const m = categoria ? cfg.margens_categoria?.[categoria] : undefined
  return m != null && Number.isFinite(Number(m)) && String(m) !== '' ? p(m) : p(cfg.margem_lucro)
}

/** Soma de tudo que sai do preço de venda, em %. */
export function percentualSobreVenda(cfg: Precificacao, categoria?: string | null): number {
  return totalImpostos(cfg) + p(cfg.taxa_cartao) + p(cfg.comissao) + p(cfg.custo_fixo) + margemDaCategoria(cfg, categoria)
}

export function arredondar(preco: number, modo: Precificacao['arredondamento']): number {
  if (!(preco > 0)) return 0
  const c = Math.round(preco * 100) / 100
  if (modo === 'inteiro') return Math.ceil(c)
  if (modo === '99' || modo === '90') {
    const fim = modo === '99' ? 0.99 : 0.9
    let r = Math.floor(c) + fim
    if (r + 1e-9 < c) r += 1
    return Math.round(r * 100) / 100
  }
  return c
}

/** Preço sugerido. Devolve null se a soma dos percentuais chega perto de 100% (conta impossível). */
export function precoSugerido(custo: number, cfg: Precificacao, categoria?: string | null): number | null {
  if (!(custo > 0)) return null
  const pct = percentualSobreVenda(cfg, categoria)
  if (pct >= 95) return null
  return arredondar(custo / (1 - pct / 100), cfg.arredondamento)
}

/** Margem de lucro que sobra num preço, já descontados impostos, taxas e custo fixo (em %). */
export function margemReal(preco: number, custo: number, cfg: Precificacao): number | null {
  if (!(preco > 0) || !(custo >= 0)) return null
  const despesas = totalImpostos(cfg) + p(cfg.taxa_cartao) + p(cfg.comissao) + p(cfg.custo_fixo)
  return ((preco - custo) / preco) * 100 - despesas
}
