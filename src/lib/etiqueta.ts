/**
 * Etiqueta de balança (EAN-13 começando com 2), como as das balanças Toledo,
 * Filizola e Urano usadas em açougue, frios e hortifrúti.
 * Formato: 2 + código do produto (4, 5 ou 6 dígitos) + valor + dígito verificador.
 * O valor é o PREÇO total em centavos ou o PESO em gramas, conforme a configuração.
 */
export type EtiquetaConfig = {
  etiqueta_digitos_codigo?: number | string
  etiqueta_tipo?: string
  [key: string]: unknown
}

export type Etiqueta = {
  codigo: string
  tipo: 'preco' | 'peso'
  /** Preço em reais ou peso em kg. */
  valor: number
}

function digitoEAN13Valido(c: string): boolean {
  let soma = 0
  for (let i = 0; i < 12; i++) soma += Number(c[i]) * (i % 2 === 0 ? 1 : 3)
  return (10 - (soma % 10)) % 10 === Number(c[12])
}

export function lerEtiqueta(texto: string, cfg: EtiquetaConfig): Etiqueta | null {
  const c = String(texto || '').trim()
  if (!/^2\d{12}$/.test(c)) return null
  if (!digitoEAN13Valido(c)) return null
  const n = [4, 5, 6].includes(Number(cfg.etiqueta_digitos_codigo)) ? Number(cfg.etiqueta_digitos_codigo) : 4
  const codigo = c.slice(1, 1 + n)
  const bruto = Number(c.slice(1 + n, 12))
  if (!Number.isFinite(bruto) || bruto <= 0) return null
  const tipo = cfg.etiqueta_tipo === 'peso' ? 'peso' : 'preco'
  return { codigo, tipo, valor: tipo === 'peso' ? bruto / 1000 : bruto / 100 }
}

/** Compara códigos ignorando zeros à esquerda ("0012" = "12"). */
export function mesmoCodigo(a: unknown, b: string): boolean {
  const x = String(a ?? '').trim()
  if (!x || !/^\d+$/.test(x)) return false
  return x.replace(/^0+/, '') === b.replace(/^0+/, '')
}
