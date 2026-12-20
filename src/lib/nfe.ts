/**
 * Leitura da nota fiscal de compra (NF-e) para entrada de mercadoria.
 *
 * O XML é o caminho exato: traz código de barras da embalagem e da unidade,
 * quantidade comercial e tributável (caixa → unidades), NCM e todos os valores
 * que compõem o custo real do item (IPI, ST, frete, seguro, outras despesas,
 * desconto). Não usa IA.
 */

export type ItemNota = {
  /** Posição do item na nota (nItem). */
  n: number
  /** Código do produto no fornecedor (cProd). */
  codigo_fornecedor: string
  /** Código de barras da embalagem comprada (cEAN). */
  ean: string
  /** Código de barras da unidade de venda (cEANTrib). */
  ean_unidade: string
  descricao: string
  ncm: string
  cfop: string
  /** Unidade e quantidade como foi comprado (ex.: CX, 10). */
  unidade_compra: string
  quantidade_compra: number
  /** Unidades por embalagem (ex.: caixa com 12 = 12). 1 quando não há conversão. */
  fator: number
  /** Unidade em que entra no estoque (ex.: UN, KG). */
  unidade_estoque: string
  /** Valor dos produtos do item, sem impostos por fora. */
  valor_produtos: number
  /** Impostos e despesas que entram no custo (IPI, ST, frete, seguro, outras) menos desconto. */
  acrescimos: number
  /** Custo total do item já com acréscimos. */
  custo_total: number
  validade: string
}

export type NotaCompra = {
  origem: 'xml' | 'ia'
  /** Chave de acesso (44 dígitos). Vazia quando a IA não conseguiu ler. */
  chave: string
  numero: string
  serie: string
  emissao: string
  fornecedor: { nome: string; cnpj: string }
  /** CNPJ/CPF do destinatário, para conferir se a nota é desta empresa. */
  destinatario_doc: string
  valor_total: number
  itens: ItemNota[]
}

export const soDigitos = (s: unknown) => String(s ?? '').replace(/\D/g, '')

/** "SEM GTIN" e códigos inválidos viram vazio. */
export function limparEan(v: unknown): string {
  const d = soDigitos(v)
  return d.length === 8 || d.length === 12 || d.length === 13 || d.length === 14 ? d : ''
}

const n = (v: unknown) => {
  const x = Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(x) ? x : 0
}

function txt(el: Element | null | undefined, tag: string): string {
  if (!el) return ''
  const f = el.getElementsByTagNameNS('*', tag)[0] || el.getElementsByTagName(tag)[0]
  return f?.textContent?.trim() || ''
}

/** Soma um campo em qualquer grupo de imposto do item (ex.: vICMSST está dentro de ICMS10, ICMS70...). */
function somaTag(el: Element | null, tag: string): number {
  if (!el) return 0
  let s = 0
  const lista = el.getElementsByTagNameNS('*', tag)
  for (let i = 0; i < lista.length; i++) s += n(lista[i].textContent)
  return s
}

const UNIDADES_PESO = new Set(['KG', 'KGS', 'G', 'GR', 'L', 'LT', 'ML', 'M', 'MT', 'M2', 'M3'])

/** Decide quantas unidades vêm em cada embalagem comprada. */
export function fatorEmbalagem(uCom: string, qCom: number, uTrib: string, qTrib: number): number {
  const uc = uCom.toUpperCase().trim()
  const ut = uTrib.toUpperCase().trim()
  if (!qCom || !qTrib || uc === ut) return 1
  // Peso/volume: o estoque segue a unidade comercial (o fornecedor converte de formas variadas).
  if (UNIDADES_PESO.has(ut) || UNIDADES_PESO.has(uc)) return 1
  const f = qTrib / qCom
  if (!Number.isFinite(f) || f <= 1) return 1
  return Math.round(f * 1000) / 1000
}

export function lerXmlNfe(xml: string): NotaCompra {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('O arquivo não é um XML válido.')
  const infNFe = doc.getElementsByTagNameNS('*', 'infNFe')[0] || doc.getElementsByTagName('infNFe')[0]
  if (!infNFe) throw new Error('Este XML não é de uma NF-e (nota fiscal eletrônica de produtos).')

  const ide = infNFe.getElementsByTagNameNS('*', 'ide')[0]
  const emit = infNFe.getElementsByTagNameNS('*', 'emit')[0]
  const dest = infNFe.getElementsByTagNameNS('*', 'dest')[0]
  const total = infNFe.getElementsByTagNameNS('*', 'ICMSTot')[0]

  const chaveAttr = soDigitos(infNFe.getAttribute('Id'))
  const chaveProt = soDigitos(txt(doc.documentElement, 'chNFe'))
  const chave = chaveProt.length === 44 ? chaveProt : chaveAttr.length === 44 ? chaveAttr : ''

  const itens: ItemNota[] = []
  const dets = infNFe.getElementsByTagNameNS('*', 'det')
  for (let i = 0; i < dets.length; i++) {
    const det = dets[i]
    const prod = det.getElementsByTagNameNS('*', 'prod')[0]
    const imposto = det.getElementsByTagNameNS('*', 'imposto')[0] || null
    if (!prod) continue
    const uCom = txt(prod, 'uCom')
    const qCom = n(txt(prod, 'qCom'))
    const uTrib = txt(prod, 'uTrib')
    const qTrib = n(txt(prod, 'qTrib'))
    const vProd = n(txt(prod, 'vProd'))
    const fator = fatorEmbalagem(uCom, qCom, uTrib, qTrib)
    const acrescimos =
      n(txt(prod, 'vFrete')) + n(txt(prod, 'vSeg')) + n(txt(prod, 'vOutro')) - n(txt(prod, 'vDesc')) +
      somaTag(imposto?.getElementsByTagNameNS('*', 'IPI')[0] || null, 'vIPI') +
      somaTag(imposto, 'vICMSST') + somaTag(imposto, 'vFCPST')
    const rastro = prod.getElementsByTagNameNS('*', 'rastro')[0]
    itens.push({
      n: Number(det.getAttribute('nItem')) || i + 1,
      codigo_fornecedor: txt(prod, 'cProd'),
      ean: limparEan(txt(prod, 'cEAN')),
      ean_unidade: limparEan(txt(prod, 'cEANTrib')),
      descricao: txt(prod, 'xProd'),
      ncm: soDigitos(txt(prod, 'NCM')),
      cfop: txt(prod, 'CFOP'),
      unidade_compra: uCom.toUpperCase(),
      quantidade_compra: qCom,
      fator,
      unidade_estoque: fator > 1 ? (uTrib.toUpperCase() || 'UN') : (uCom.toUpperCase() || 'UN'),
      valor_produtos: vProd,
      acrescimos: Math.round(acrescimos * 100) / 100,
      custo_total: Math.round((vProd + acrescimos) * 100) / 100,
      validade: rastro ? txt(rastro, 'dVal').slice(0, 10) : '',
    })
  }
  if (!itens.length) throw new Error('A nota não tem itens de produto.')

  return {
    origem: 'xml',
    chave,
    numero: txt(ide, 'nNF'),
    serie: txt(ide, 'serie'),
    emissao: (txt(ide, 'dhEmi') || txt(ide, 'dEmi')).slice(0, 10),
    fornecedor: { nome: txt(emit, 'xFant') || txt(emit, 'xNome'), cnpj: soDigitos(txt(emit, 'CNPJ') || txt(emit, 'CPF')) },
    destinatario_doc: soDigitos(txt(dest, 'CNPJ') || txt(dest, 'CPF')),
    valor_total: n(txt(total, 'vNF')),
    itens,
  }
}

/** Identificador da nota para não importar duas vezes. */
export function idNota(nota: Pick<NotaCompra, 'chave' | 'fornecedor' | 'numero' | 'serie'>): string {
  if (soDigitos(nota.chave).length === 44) return soDigitos(nota.chave)
  const cnpj = soDigitos(nota.fornecedor.cnpj)
  const num = soDigitos(nota.numero).replace(/^0+/, '')
  if (!cnpj || !num) return ''
  return `${cnpj}-${num}-${soDigitos(nota.serie).replace(/^0+/, '') || '0'}`
}

/** Normaliza texto para comparar nomes de produto. */
export function normalizarNome(s: string): string {
  return s
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Semelhança simples entre nomes (0 a 1), por palavras em comum. */
export function semelhanca(a: string, b: string): number {
  const pa = new Set(normalizarNome(a).split(' ').filter((p) => p.length > 1))
  const pb = new Set(normalizarNome(b).split(' ').filter((p) => p.length > 1))
  if (!pa.size || !pb.size) return 0
  let comum = 0
  pa.forEach((p) => { if (pb.has(p)) comum++ })
  return (2 * comum) / (pa.size + pb.size)
}
