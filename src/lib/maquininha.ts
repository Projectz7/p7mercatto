/**
 * Maquininha no celular: abre o app da InfinitePay (InfiniteTap) já com o valor.
 * Funciona no celular/tablet com o app InfinitePay instalado e logado na conta da empresa.
 * No fim, a InfinitePay volta para o PDV com o resultado (NSU, autorização, bandeira).
 * Documentação: https://www.infinitepay.io/checkout-tap
 */
export type CobrancaCartao = {
  valor: number
  metodo: 'credit' | 'debit'
  parcelas: number
  pedido: string
  handle?: string
}

export const RETORNO_MAQUININHA = 'infinitepay'

export function linkInfinitePay(c: CobrancaCartao): string {
  const params = new URLSearchParams({
    amount: String(Math.round(c.valor * 100)),
    payment_method: c.metodo,
    installments: String(c.metodo === 'credit' ? Math.min(12, Math.max(1, Math.floor(c.parcelas || 1))) : 1),
    order_id: c.pedido,
    result_url: `${window.location.origin}/pdv?maquininha=${RETORNO_MAQUININHA}`,
    app_client_referrer: 'P7Mercatto',
  })
  const handle = String(c.handle || '').replace(/^[$@]/, '').trim()
  if (handle) params.set('handle', handle)
  if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) params.set('af_force_deeplink', 'true')
  return `infinitepaydash://infinitetap-app?${params.toString()}`
}

export function ehCelular(): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
}

export type RetornoMaquininha = {
  ok: boolean
  pedido: string
  nsu: string
  autorizacao: string
  bandeira: string
  aviso: string
}

/** Lê o retorno da InfinitePay na URL do PDV (e limpa a URL). */
export function lerRetornoMaquininha(): RetornoMaquininha | null {
  const q = new URLSearchParams(window.location.search)
  if (q.get('maquininha') !== RETORNO_MAQUININHA) return null
  const r: RetornoMaquininha = {
    pedido: q.get('order_id') || '',
    nsu: q.get('nsu') || '',
    autorizacao: q.get('aut') || '',
    bandeira: q.get('card_brand') || '',
    aviso: q.get('warning') || '',
    ok: false,
  }
  r.ok = !!r.nsu && !r.aviso
  window.history.replaceState(null, '', window.location.pathname)
  return r
}
