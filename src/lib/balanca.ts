/**
 * Balança via Web Serial (Chrome/Edge no computador).
 *
 * Dois jeitos de ler o peso:
 *  - "continuo": a balança manda o peso sozinha o tempo todo (Urano, muitas genéricas).
 *  - "pedir": o sistema pede o peso (ENQ, 0x05) e a balança responde
 *    (Toledo Prix e Filizola no protocolo de PDV).
 *
 * Respostas aceitas: "  000,250 kg", "ST,+000.25kg", STX 00250 ETX (peso em gramas,
 * sem vírgula). Respostas de peso instável/sobrecarga ("IIIII", "SSSSS") são ignoradas.
 * Sem suporte no navegador, o PDV segue com o peso digitado.
 */

export type BalancaOpcoes = {
  baudRate: number
  modo: 'continuo' | 'pedir'
  dataBits: 7 | 8
  parity: 'none' | 'even' | 'odd'
  stopBits: 1 | 2
  /** Intervalo entre pedidos de peso no modo "pedir" (ms). */
  intervalo: number
}

export const PERFIS_BALANCA: Record<string, { nome: string; opcoes: Partial<BalancaOpcoes> }> = {
  toledo: { nome: 'Toledo (Prix 3, Prix 4, 9094)', opcoes: { baudRate: 9600, modo: 'pedir', dataBits: 8, parity: 'none', stopBits: 1 } },
  filizola: { nome: 'Filizola (CS, Platina, BP)', opcoes: { baudRate: 9600, modo: 'pedir', dataBits: 8, parity: 'none', stopBits: 1 } },
  urano: { nome: 'Urano (POP, US)', opcoes: { baudRate: 9600, modo: 'continuo', dataBits: 8, parity: 'none', stopBits: 1 } },
  elgin: { nome: 'Elgin / Ramuza / genérica', opcoes: { baudRate: 9600, modo: 'continuo', dataBits: 8, parity: 'none', stopBits: 1 } },
  personalizado: { nome: 'Personalizado', opcoes: {} },
}

/** Monta as opções a partir da configuração salva. O perfil só preenche os campos na tela. */
export function opcoesBalanca(cfg: Record<string, any> | null | undefined): BalancaOpcoes {
  const c = cfg || {}
  const paridade = String(c.balanca_paridade || 'none')
  return {
    baudRate: Number(c.balanca_baud) || 9600,
    modo: c.balanca_modo === 'pedir' ? 'pedir' : 'continuo',
    dataBits: Number(c.balanca_data_bits) === 7 ? 7 : 8,
    parity: (['none', 'even', 'odd'].includes(paridade) ? paridade : 'none') as BalancaOpcoes['parity'],
    stopBits: Number(c.balanca_stop_bits) === 2 ? 2 : 1,
    intervalo: Math.max(200, Number(c.balanca_intervalo) || 500),
  }
}

/** Campos de configuração que um perfil preenche. */
export function camposDoPerfil(perfil: string): Record<string, unknown> {
  const o = PERFIS_BALANCA[perfil]?.opcoes
  if (!o || !Object.keys(o).length) return { balanca_perfil: perfil }
  return {
    balanca_perfil: perfil,
    balanca_baud: o.baudRate,
    balanca_modo: o.modo,
    balanca_data_bits: o.dataBits,
    balanca_paridade: o.parity,
    balanca_stop_bits: o.stopBits,
  }
}

type Leitor = { read(): Promise<{ value?: Uint8Array; done: boolean }>; cancel(): Promise<void>; releaseLock(): void }
type Escritor = { write(d: Uint8Array): Promise<void>; releaseLock(): void }
type SerialPortLike = {
  open(options: { baudRate: number; dataBits?: number; parity?: string; stopBits?: number }): Promise<void>
  close(): Promise<void>
  readable: { getReader(): Leitor } | null
  writable: { getWriter(): Escritor } | null
}

let porta: SerialPortLike | null = null
let leitor: Leitor | null = null
let escritor: Escritor | null = null
let lendo = false
let callback: ((peso: number) => void) | null = null
let timerPedido: ReturnType<typeof setInterval> | null = null

export function serialDisponivel(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator
}

export function parsePeso(trecho: string): number | null {
  const texto = trecho.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim()
  // Sem números (ex.: "IIIII" instável, "SSSSS" sobrecarga): ignora.
  if (!/\d/.test(texto)) return null
  const match = texto.match(/([+-]?\d+(?:[.,]\d+)?)/)
  if (!match) return null
  const bruto = match[1]
  let valor = Number(bruto.replace(',', '.'))
  if (!Number.isFinite(valor)) return null
  // Sem vírgula/ponto e com 5-6 dígitos: protocolo Toledo/Filizola, peso em gramas.
  if (!/[.,]/.test(bruto) && /^[+-]?\d{5,6}$/.test(bruto)) valor = valor / 1000
  if (valor < 0 || valor > 99999) return null
  return Number(valor.toFixed(3))
}

/**
 * Conecta à balança. Usa a porta já autorizada antes (sem perguntar de novo),
 * a menos que escolherPorta = true.
 */
export async function conectarBalanca(
  config: Record<string, any> | number | null | undefined,
  onPeso: (peso: number) => void,
  escolherPorta = false,
): Promise<void> {
  if (!serialDisponivel()) throw new Error('Balança precisa do Chrome ou Edge no computador (Web Serial).')
  const opcoes = typeof config === 'number' ? { ...opcoesBalanca({}), baudRate: config || 9600 } : opcoesBalanca(config)
  await desconectarBalanca()
  const serial = (navigator as any).serial
  let escolhida: SerialPortLike | null = null
  if (!escolherPorta) {
    const autorizadas: SerialPortLike[] = await serial.getPorts().catch(() => [])
    escolhida = autorizadas[0] || null
  }
  if (!escolhida) escolhida = await serial.requestPort()
  if (!escolhida) throw new Error('Nenhuma porta escolhida.')
  await escolhida.open({ baudRate: opcoes.baudRate, dataBits: opcoes.dataBits, parity: opcoes.parity, stopBits: opcoes.stopBits })
  porta = escolhida
  callback = onPeso
  lendo = true

  const decoder = new TextDecoder()
  let buffer = ''
  const reader = escolhida.readable?.getReader()
  if (!reader) throw new Error('A porta da balança não pode ser lida.')
  leitor = reader
  ;(async () => {
    try {
      while (lendo) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value || new Uint8Array(), { stream: true })
        // Separa por fim de linha ou pelos marcadores STX/ETX usados por Toledo e Filizola.
        const partes = buffer.split(/[\r\n\x02\x03]+/)
        buffer = partes.pop() || ''
        if (buffer.length > 200) buffer = ''
        for (const parte of partes) {
          const peso = parsePeso(parte)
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

  if (opcoes.modo === 'pedir' && escolhida.writable) {
    const writer = escolhida.writable.getWriter()
    escritor = writer
    const pedir = () => { if (lendo) void writer.write(new Uint8Array([0x05])).catch(() => {}) }
    pedir()
    timerPedido = setInterval(pedir, opcoes.intervalo)
  }
}

export async function desconectarBalanca(): Promise<void> {
  lendo = false
  callback = null
  if (timerPedido) { clearInterval(timerPedido); timerPedido = null }
  try { escritor?.releaseLock() } catch { /* ignore */ }
  escritor = null
  try { if (leitor) await leitor.cancel() } catch { /* ignore */ }
  leitor = null
  await new Promise((r) => setTimeout(r, 50))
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
