/** Cupom/comprovante do PDV. Navegador imprime ESC/POS (WebUSB), PDF via impressão do sistema ou TXT. */

export type CupomItem = {
  nome: string
  quantidade: number
  unidade: string
  precoUnitario: number
  subtotal: number
}

export type CupomDados = {
  cupom: string
  data: string
  empresa: { nome?: string; cnpj?: string; endereco?: string; telefone?: string }
  cliente?: string
  operador?: string
  itens: CupomItem[]
  subtotal: number
  desconto: number
  total: number
  pagamentos: Array<{ forma: string; valor: number }>
  troco?: number
  mensagem?: string
}

/** Dados da empresa no cupom: o que foi personalizado no Mercatto, senão o cadastro da P7Store. */
export function empresaDoCupom(
  empresa: Record<string, any> | null | undefined,
  cfg: Record<string, any> | null | undefined,
): CupomDados['empresa'] {
  const e = empresa || {}
  const c = cfg || {}
  const pick = (a: unknown, b: unknown) => String((typeof a === 'string' && a.trim()) ? a : (b ?? '')).trim()
  return {
    nome: pick(c.nome_fantasia, e.nome) || 'P7Mercatto',
    cnpj: pick(c.cnpj, e.cnpj),
    endereco: pick(c.endereco, e.endereco),
    telefone: pick(c.telefone, e.telefone),
  }
}

const limpar = (s: unknown): string =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')

const money = (v: number) => (Number(v) || 0).toFixed(2).replace('.', ',')

function linhaDupla(esq: string, dir: string, largura = 32): string {
  const a = limpar(esq).slice(0, largura)
  const b = limpar(dir).slice(0, 12)
  return a + ' '.repeat(Math.max(1, largura - a.length - b.length)) + b
}

export function textoCupom(d: CupomDados, largura = 32): string {
  const L = '-'.repeat(largura)
  const linhas: string[] = []
  linhas.push(L)
  linhas.push(centralizar(limpar(d.empresa?.nome || 'P7Mercatto').toUpperCase(), largura))
  if (d.empresa?.cnpj) linhas.push(centralizar(`CNPJ: ${limpar(d.empresa.cnpj)}`, largura))
  if (d.empresa?.endereco) linhas.push(centralizar(limpar(d.empresa.endereco).slice(0, largura), largura))
  if (d.empresa?.telefone) linhas.push(centralizar(`Tel: ${limpar(d.empresa.telefone)}`, largura))
  linhas.push(L)
  linhas.push(`CUPOM: ${limpar(d.cupom)}`)
  linhas.push(limpar(d.data))
  if (d.cliente) linhas.push(`CLIENTE: ${limpar(d.cliente).slice(0, largura - 9)}`)
  if (d.operador) linhas.push(`OPERADOR: ${limpar(d.operador).slice(0, largura - 10)}`)
  linhas.push(L)
  for (const i of d.itens) {
    linhas.push(linhaDupla(`${limpar(i.nome).slice(0, 22)}`, money(i.subtotal), largura))
    linhas.push(`  ${money(i.quantidade)} ${limpar(i.unidade)} x ${money(i.precoUnitario)}`)
  }
  linhas.push(L)
  linhas.push(linhaDupla('SUBTOTAL', `R$ ${money(d.subtotal)}`, largura))
  if (d.desconto > 0) linhas.push(linhaDupla('DESCONTO', `- R$ ${money(d.desconto)}`, largura))
  linhas.push(linhaDupla('TOTAL', `R$ ${money(d.total)}`, largura))
  if (d.pagamentos.length) {
    for (const p of d.pagamentos) linhas.push(linhaDupla(limpar(p.forma), `R$ ${money(p.valor)}`, largura))
  }
  if ((d.troco || 0) > 0) linhas.push(linhaDupla('TROCO', `R$ ${money(d.troco || 0)}`, largura))
  linhas.push(L)
  linhas.push(centralizar(limpar(d.mensagem || 'Obrigado pela preferencia!'), largura))
  linhas.push(centralizar('P7Mercatto - Estoque | Vendas | Controle', largura))
  linhas.push('')
  linhas.push('')
  return linhas.join('\n')
}

function centralizar(s: string, largura: number): string {
  const t = limpar(s).slice(0, largura)
  const esp = Math.max(0, Math.floor((largura - t.length) / 2))
  return ' '.repeat(esp) + t
}

/** ESC/POS: initializes, center header, prints ASCII text, cuts paper. Opcional: abre a gaveta de dinheiro. */
export function gerarEscPos(d: CupomDados, opcoes: { abrirGaveta?: boolean } = {}): Uint8Array {
  const encoder = new TextEncoder()
  const bytes: number[] = []
  const cmd = (...b: number[]) => bytes.push(...b)
  const txt = (s: string) => bytes.push(...encoder.encode(s + '\n'))

  cmd(0x1b, 0x40) // ESC @
  if (opcoes.abrirGaveta) cmd(0x1b, 0x70, 0x00, 0x19, 0xfa) // ESC p 0: pulso para abrir a gaveta
  cmd(0x1b, 0x61, 0x01) // center
  cmd(0x1d, 0x21, 0x11) // double size
  txt(limpar(d.empresa?.nome || 'P7Mercatto').toUpperCase())
  cmd(0x1d, 0x21, 0x00)
  txt(limpar(d.empresa?.cnpj || ''))
  txt(limpar(d.empresa?.endereco || ''))
  cmd(0x1b, 0x61, 0x00) // left
  for (const linha of textoCupom(d).split('\n')) {
    if (linha.trim() === limpar(d.empresa?.nome || 'P7Mercatto').toUpperCase()) continue
    if (linha.trim() === limpar(d.empresa?.cnpj || '') && d.empresa?.cnpj) continue
    if (linha.trim() === limpar(d.empresa?.endereco || '') && d.empresa?.endereco) continue
    txt(linha.trimEnd())
  }
  cmd(0x1b, 0x64, 0x02) // feed
  cmd(0x1d, 0x56, 0x42, 0x00) // cut
  return new Uint8Array(bytes)
}

/** Impressora ESC/POS via WebUSB (Chrome/Edge, HTTPS). */
export async function imprimirWebUSB(
  dados: Uint8Array,
  vendorId?: number,
  productId?: number,
): Promise<void> {
  const usb = (navigator as any).usb
  if (!usb) throw new Error('WebUSB indisponível. Use Chrome ou Edge em HTTPS.')
  const filtros = vendorId && productId ? [{ vendorId, productId }] : []
  const device = await usb.requestDevice({ filters: filtros })
  await device.open()
  try {
    if (!device.configuration) await device.selectConfiguration(1)
    const iface = device.configuration.interfaces.find((i: any) =>
      i.alternates?.some((a: any) => a.interfaceClass === 7),
    ) || device.configuration.interfaces[0]
    if (!iface) throw new Error('Interface de impressora não encontrada.')
    try {
      await device.claimInterface(iface.interfaceNumber)
    } catch {
      throw new Error('O Windows não liberou a impressora para o navegador. Ela está usando o driver do fabricante: troque para o driver WinUSB (programa Zadig) ou use "Impressão do navegador".')
    }
    const alternates = iface.alternates || []
    const endpoint = alternates
      .flatMap((a: any) => a.endpoints || [])
      .find((e: any) => e.direction === 'out')
    if (!endpoint) throw new Error('Endpoint de impressão não encontrado.')
    await device.transferOut(endpoint.endpointNumber, dados)
  } finally {
    try { await device.close() } catch { /* ignore */ }
  }
}

/**
 * Serviços BLE das impressoras térmicas mais comuns:
 * genéricas chinesas (18F0/FF00/FFE0), Microchip/ISSC (49535343), Nordic UART,
 * e as de "e7810a71" (várias marcas de 58 mm).
 */
const SERVICOS_IMPRESSORA = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
]

/** Impressora de cupom via Web Bluetooth: acha sozinha o canal de escrita da impressora. */
export async function imprimirBluetooth(dados: Uint8Array): Promise<void> {
  const bt = (navigator as any).bluetooth
  if (!bt) throw new Error('Bluetooth indisponível neste navegador. Use Chrome ou Edge (no Android ou no computador). iPhone não tem suporte.')
  const device = await bt.requestDevice({
    acceptAllDevices: true,
    optionalServices: SERVICOS_IMPRESSORA,
  })
  const server = await device.gatt.connect()
  try {
    let caracteristica: any = null
    for (const uuid of SERVICOS_IMPRESSORA) {
      let servico: any
      try { servico = await server.getPrimaryService(uuid) } catch { continue }
      const lista: any[] = await servico.getCharacteristics().catch(() => [])
      caracteristica = lista.find((c) => c.properties?.writeWithoutResponse || c.properties?.write) || null
      if (caracteristica) break
    }
    if (!caracteristica) {
      throw new Error('Esta impressora Bluetooth usa um padrão não reconhecido. Use a impressão do navegador ou USB.')
    }
    const semResposta = caracteristica.properties?.writeWithoutResponse && typeof caracteristica.writeValueWithoutResponse === 'function'
    for (let i = 0; i < dados.length; i += 100) {
      const parte = dados.slice(i, i + 100)
      if (semResposta) {
        await caracteristica.writeValueWithoutResponse(parte)
        await new Promise((r) => setTimeout(r, 20))
      } else if (typeof caracteristica.writeValueWithResponse === 'function') {
        await caracteristica.writeValueWithResponse(parte)
      } else {
        await caracteristica.writeValue(parte)
      }
    }
  } finally {
    device.gatt.disconnect()
  }
}

export function imprimirNavegador(d: CupomDados): void {
  const w = window.open('', '_blank', 'width=420,height=700')
  if (!w) {
    baixarTxt(d)
    return
  }
  const escape = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Cupom ${escape(d.cupom)}</title>
    <style>
      @page { size: 80mm auto; margin: 4mm; }
      body { font: 12px/1.35 'Courier New', monospace; color: #000; width: 72mm; margin: 0 auto; }
      h1 { font-size: 16px; text-align: center; margin: 0 0 4px; }
      .c { text-align: center; }
      .line { border-top: 1px dashed #000; margin: 6px 0; }
      .row { display: flex; justify-content: space-between; gap: 6px; }
      .row span:last-child { white-space: nowrap; }
      .small { font-size: 10px; color: #333; }
      .total { font-weight: bold; font-size: 14px; }
    </style></head><body>
    <div class="line"></div><h1>${escape(d.empresa?.nome || 'P7Mercatto')}</h1>
    <div class="c small">${escape(d.empresa?.cnpj || '')} ${escape(d.empresa?.endereco || '')}</div>
    <div class="line"></div>
    <div class="row"><span>CUPOM ${escape(d.cupom)}</span><span>${escape(d.data)}</span></div>
    ${d.cliente ? `<div class="small">Cliente: ${escape(d.cliente)}</div>` : ''}
    ${d.operador ? `<div class="small">Operador: ${escape(d.operador)}</div>` : ''}
    <div class="line"></div>
    ${d.itens.map((i) => `<div class="row"><span>${escape(i.nome)}<br><span class="small">${money(i.quantidade)} ${escape(i.unidade)} x ${money(i.precoUnitario)}</span></span><span>${money(i.subtotal)}</span></div>`).join('')}
    <div class="line"></div>
    <div class="row"><span>Subtotal</span><span>${money(d.subtotal)}</span></div>
    ${d.desconto > 0 ? `<div class="row"><span>Desconto</span><span>- ${money(d.desconto)}</span></div>` : ''}
    <div class="row total"><span>TOTAL</span><span>R$ ${money(d.total)}</span></div>
    ${d.pagamentos.map((p) => `<div class="row small"><span>${escape(p.forma)}</span><span>R$ ${money(p.valor)}</span></div>`).join('')}
    ${(d.troco || 0) > 0 ? `<div class="row small"><span>Troco</span><span>R$ ${money(d.troco || 0)}</span></div>` : ''}
    <div class="line"></div><div class="c">${escape(d.mensagem || 'Obrigado pela preferencia!')}</div>
    <div class="c small">P7Mercatto - Estoque | Vendas | Controle</div><br><br>
    <script>window.onload=function(){setTimeout(function(){window.print()},250)}</script>
    </body></html>`)
  w.document.close()
}

export function baixarTxt(d: CupomDados): void {
  const blob = new Blob([textoCupom(d)], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `cupom-${d.cupom.replace(/[^a-zA-Z0-9-]/g, '')}.txt`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Comprovante em texto para o WhatsApp (negrito com *...*). */
export function textoCupomWhatsApp(d: CupomDados): string {
  const brl = (v: number) => `R$ ${money(v)}`
  const l: string[] = []
  l.push(`*${String(d.empresa?.nome || 'Comprovante').trim()}*`)
  if (d.empresa?.cnpj) l.push(`CNPJ: ${d.empresa.cnpj}`)
  l.push(`Comprovante ${d.cupom} · ${d.data}`)
  if (d.cliente) l.push(`Cliente: ${d.cliente}`)
  l.push('')
  for (const i of d.itens) {
    l.push(`${i.nome}`)
    l.push(`   ${money(i.quantidade)} ${i.unidade} x ${money(i.precoUnitario)} = ${brl(i.subtotal)}`)
  }
  l.push('')
  if (d.desconto > 0) {
    l.push(`Subtotal: ${brl(d.subtotal)}`)
    l.push(`Desconto: - ${brl(d.desconto)}`)
  }
  l.push(`*Total: ${brl(d.total)}*`)
  for (const p of d.pagamentos) l.push(`${p.forma}: ${brl(p.valor)}`)
  if ((d.troco || 0) > 0) l.push(`Troco: ${brl(d.troco || 0)}`)
  l.push('')
  l.push(d.mensagem || 'Obrigado pela preferência!')
  l.push('_Comprovante não fiscal_')
  return l.join('\n')
}

/** Telefone brasileiro com DDI 55. Vazio se não parece um celular/fixo válido. */
export function telefoneWhatsApp(tel: string): string {
  let d = String(tel || '').replace(/\D/g, '').replace(/^0+/, '')
  if (d.length === 10 || d.length === 11) d = '55' + d
  return d.length === 12 || d.length === 13 ? d : ''
}

/** Abre o WhatsApp Web (computador) ou o app (celular) com o comprovante pronto para enviar. */
export function linkWhatsApp(tel: string, texto: string, celular: boolean): string {
  const fone = telefoneWhatsApp(tel)
  const msg = encodeURIComponent(texto)
  return celular
    ? `https://wa.me/${fone}?text=${msg}`
    : `https://web.whatsapp.com/send?phone=${fone}&text=${msg}`
}
