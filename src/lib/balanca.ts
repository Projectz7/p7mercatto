/**
 * Balança via Web Serial (Chrome/Edge). Protocolos comuns enviam linhas como
 * "  000,250 kg" ou "ST,+000.25kg". O parsing tolera vírgula/ponto e sinal.
 * Se o navegador não suportar, o PDV continua com peso digitado manualmente.
 */

type SerialPortLike = {
  open(options: { baudRate: number }): Promise<void>
  close(): Promise<void>
  readable: { getReader(): { read(): Promise<{ value?: Uint8Array; done: boolean }>; cancel(): Promise<void>; releaseLock(): void } }
}

let porta: SerialPortLike | null = null
let lendo = false
let callback: ((peso: number) => void) | null = null

export function serialDisponivel(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator
}

function parsePeso(linha: string): number | null {
  const texto = linha.replace(/\s+/g, ' ')
  const match = texto.match(/([+-]?\d+(?:[.,]\d+)?)/)
  if (!match) return null
  const valor = Number(match[1].replace(',', '.'))
  if (!Number.isFinite(valor)) return null
  // Balanças de mercearia normalmente enviam o peso em kg com 2-3 decimais.
  if (valor > 99999) return null
  return valor
}

export async function conectarBalanca(
  baudRate: number,
  onPeso: (peso: number) => void,
): Promise<void> {
  if (!serialDisponivel()) throw new Error('Web Serial não disponível neste navegador. Use Chrome ou Edge.')
  await desconectarBalanca()
  const serial = (navigator as any).serial
  const escolhida: SerialPortLike = await serial.requestPort()
  await escolhida.open({ baudRate: baudRate || 9600 })
  porta = escolhida
  callback = onPeso
  lendo = true
  const decoder = new TextDecoder()
  let buffer = ''
  const reader = escolhida.readable.getReader()
  ;(async () => {
    try {
      while (lendo) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value || new Uint8Array(), { stream: true })
        const linhas = buffer.split(/[\r\n]+/)
        buffer = linhas.pop() || ''
        for (const linha of linhas) {
          const peso = parsePeso(linha)
          if (peso != null && callback) callback(peso)
        }
      }
    } catch {
      // desconexão física
    } finally {
      try { reader.releaseLock() } catch { /* ignore */ }
      lendo = false
    }
  })()
}

export async function desconectarBalanca(): Promise<void> {
  lendo = false
  callback = null
  try {
    if (porta) await porta.close()
  } catch {
    // ignore
  }
  porta = null
}

export function balancaConectada(): boolean {
  return !!porta && lendo
}
