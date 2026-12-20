/**
 * Pix com valor (BR Code estático, padrão do Banco Central), gerado com a chave
 * cadastrada na P7Store (Configurações > Pix). O cliente lê o QR e paga o valor exato.
 * Pix estático não avisa o sistema que o pagamento caiu: o operador confere no app do banco.
 */
export type PixEmpresa = { chave: string; recebedor: string; cidade: string }

const limpar = (s: unknown, max: number) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 .,-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, max)

const campo = (id: number, valor: string) => String(id).padStart(2, '0') + String(valor.length).padStart(2, '0') + valor

function crc16(dados: string): string {
  let crc = 0xffff
  for (let i = 0; i < dados.length; i++) {
    crc ^= dados.charCodeAt(i) << 8
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1
  }
  return (crc & 0xffff).toString(16).toUpperCase().padStart(4, '0')
}

/** Lê a chave Pix do cadastro da empresa (colunas pix_chave, pix_receiver, pix_city). */
export function pixDaEmpresa(empresa: Record<string, any> | null | undefined): PixEmpresa | null {
  const chave = String(empresa?.pix_chave || '').trim()
  if (!chave) return null
  return {
    chave,
    recebedor: limpar(empresa?.pix_receiver || empresa?.nome || 'RECEBEDOR', 25) || 'RECEBEDOR',
    cidade: limpar(empresa?.pix_city || 'SAO PAULO', 15) || 'SAO PAULO',
  }
}

export function payloadPix(pix: PixEmpresa, valor: number, identificador = '***'): string {
  const conta = campo(0, 'BR.GOV.BCB.PIX') + campo(1, pix.chave)
  const txid = identificador.replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***'
  let p = campo(0, '01') + campo(26, conta) + campo(52, '0000') + campo(53, '986')
  if (valor > 0) p += campo(54, valor.toFixed(2))
  p += campo(58, 'BR') + campo(59, pix.recebedor) + campo(60, pix.cidade) + campo(62, campo(5, txid)) + '6304'
  return p + crc16(p)
}

export async function qrPixDataUrl(payload: string): Promise<string> {
  const QRCode = await import('qrcode')
  return QRCode.toDataURL(payload, { width: 320, margin: 2, errorCorrectionLevel: 'M' })
}
