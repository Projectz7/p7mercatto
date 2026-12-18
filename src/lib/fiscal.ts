import type { CupomDados } from './cupom'

/**
 * Adaptador para cupom FISCAL homologado (PAF/SEFAZ).
 * O navegador NÃO emite cupom fiscal válido por conta própria: é necessário
 * um serviço homologado. Configure endpoint + chave em Configurações.
 * Sem configuração, o app segue emitindo apenas comprovante não fiscal.
 */
export type FiscalConfig = {
  fiscal_habilitado?: boolean
  fiscal_provedor?: string
  fiscal_endpoint?: string
  fiscal_chave?: string
  fiscal_ambiente?: 'homologacao' | 'producao'
  [key: string]: unknown
}

export type ResultadoFiscal = {
  ok: boolean
  mensagem: string
  chave?: string
  cupom?: string
  detalhes?: unknown
}

export function fiscalConfigurada(cfg: FiscalConfig): boolean {
  return cfg.fiscal_habilitado === true && typeof cfg.fiscal_endpoint === 'string' && cfg.fiscal_endpoint.startsWith('http') && typeof cfg.fiscal_chave === 'string' && cfg.fiscal_chave.length > 8
}

export async function emitirCupomFiscal(cfg: FiscalConfig, dados: CupomDados): Promise<ResultadoFiscal> {
  if (!fiscalConfigurada(cfg)) {
    return {
      ok: false,
      mensagem: 'Integração fiscal não configurada. O comprovante do PDV é não fiscal.',
    }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const resposta = await fetch(String(cfg.fiscal_endpoint), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${String(cfg.fiscal_chave)}`,
      },
      body: JSON.stringify({
        provedor: cfg.fiscal_provedor || 'generico',
        ambiente: cfg.fiscal_ambiente || 'homologacao',
        empresa: dados.empresa,
        cupom: dados.cupom,
        data: dados.data,
        cliente: dados.cliente || null,
        itens: dados.itens.map((i) => ({
          descricao: i.nome,
          quantidade: i.quantidade,
          unidade: i.unidade,
          valor_unitario: i.precoUnitario,
          valor_total: i.subtotal,
        })),
        subtotal: dados.subtotal,
        desconto: dados.desconto,
        total: dados.total,
        pagamentos: dados.pagamentos,
      }),
      signal: controller.signal,
    })

    const texto = await resposta.text()
    let json: any = null
    try { json = JSON.parse(texto) } catch { /* resposta texto */ }

    if (!resposta.ok) {
      return {
        ok: false,
        mensagem: json?.mensagem || json?.message || `Falha do serviço fiscal (${resposta.status}).`,
        detalhes: json || texto.slice(0, 500),
      }
    }

    return {
      ok: json?.ok !== false,
      mensagem: json?.mensagem || json?.message || 'Cupom fiscal processado.',
      chave: json?.chave || json?.key,
      cupom: json?.cupom || dados.cupom,
      detalhes: json,
    }
  } catch (e: any) {
    return {
      ok: false,
      mensagem: e?.name === 'AbortError' ? 'Tempo esgotado ao contactar o serviço fiscal.' : (e?.message || 'Falha na comunicação fiscal.'),
    }
  } finally {
    clearTimeout(timer)
  }
}
