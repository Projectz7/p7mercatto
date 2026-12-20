/**
 * Leitura do DANFE (PDF ou foto) por IA, para quando não houver o XML.
 *
 * Usa a IA que a empresa já cadastrou na P7Store (Configurações > IA, tabela
 * ia_integrations), do mesmo jeito que o DiGest. O prompt é só para nota de
 * compra de mercadoria de mercado/distribuidora: todo item entra no estoque.
 */
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase'
import { fatorEmbalagem, limparEan, soDigitos, type ItemNota, type NotaCompra } from './nfe'

export type IntegracaoIa = {
  id: string
  nome: string
  provedor: string
  modelo: string
  api_key: string
  endpoint: string
}

const CHAVE_ESCOLHIDA = 'p7mercatto_ia_nota'

/** Lista as IAs ativas da empresa. Funciona na conta da empresa (SSO da P7Store). */
export async function listarIas(empresaId: string): Promise<IntegracaoIa[]> {
  const { data, error } = await supabase.from('ia_integrations').select('*').eq('empresa_id', empresaId)
  if (error) throw new Error('Não foi possível ler as IAs cadastradas na P7Store.')
  return (data || [])
    .filter((i: any) => i.ativo !== false)
    .map((i: any) => ({
      id: String(i.id), nome: String(i.nome || i.provedor || 'IA'), provedor: String(i.provedor || ''),
      modelo: String(i.modelo || ''), api_key: String(i.api_key || ''), endpoint: String(i.endpoint || ''),
    }))
}

export function iaEscolhida(lista: IntegracaoIa[]): IntegracaoIa | undefined {
  const id = localStorage.getItem(CHAVE_ESCOLHIDA)
  return lista.find((i) => i.id === id) || lista[0]
}

export function guardarIaEscolhida(id: string) {
  localStorage.setItem(CHAVE_ESCOLHIDA, id)
}

export const PROMPT_NOTA_MERCADO = `Você lê NOTAS FISCAIS DE COMPRA (DANFE) de um MERCADO / DISTRIBUIDORA. Todos os itens da nota são MERCADORIA que vai entrar no estoque da loja.
Responda APENAS com um objeto JSON, sem texto antes ou depois, sem markdown, neste formato:
{"chave":"44 dígitos da chave de acesso ou vazio","numero":"","serie":"","emissao":"AAAA-MM-DD","fornecedor":{"nome":"","cnpj":"só dígitos"},"destinatario_cnpj":"só dígitos","valor_total":0,
"itens":[{"codigo":"código do produto no fornecedor","ean":"código de barras se aparecer, senão vazio","descricao":"","ncm":"","cfop":"","unidade":"UN, CX, FD, PCT, KG...","quantidade":0,"valor_unitario":0,"valor_total":0,"desconto":0,"ipi":0,"icms_st":0,"unidades_por_embalagem":1,"validade":"AAAA-MM-DD ou vazio"}]}
REGRAS:
1) Um objeto em "itens" para CADA linha da tabela "Dados dos produtos/serviços", na mesma ordem. Não junte nem pule linhas. Não invente itens.
2) Números como número (3500.5), nunca texto com R$. Use ponto como separador decimal.
3) "ean": só se o código de barras (GTIN/EAN, 8, 12, 13 ou 14 dígitos) estiver escrito na nota. Nunca invente nem use o código interno do fornecedor como EAN.
4) "unidades_por_embalagem": quantas unidades vêm em cada embalagem comprada, quando a descrição deixar claro (ex.: "CX C/12", "FD 12X1KG", "PCT 6UN" = 12, 12, 6). Se não estiver claro, use 1.
5) Não extraia totais, impostos da nota inteira, frete total, duplicatas nem dados adicionais como se fossem itens.
6) Campo ilegível: deixe vazio ou 0, mas mantenha a linha.`

type Arquivo = { mime: string; base64: string; nome: string }

async function lerBase64(file: Blob): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer())
  let s = ''
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Reduz fotos grandes (celular) para no máximo 2000 px, em JPEG. */
async function prepararImagem(file: File): Promise<Arquivo> {
  try {
    const bmp = await createImageBitmap(file)
    const escala = Math.min(1, 2000 / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * escala)
    canvas.height = Math.round(bmp.height * escala)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('imagem'))), 'image/jpeg', 0.85))
    return { mime: 'image/jpeg', base64: await lerBase64(blob), nome: file.name }
  } catch {
    return { mime: file.type || 'image/jpeg', base64: await lerBase64(file), nome: file.name }
  }
}

const COMPATIVEIS_OPENAI = new Set(['openai', 'openrouter', 'meta', 'grok', 'deepseek', 'huggingface', 'outro'])

type Chamada = { url: string; headers: Record<string, string>; body: unknown; extrair: (d: any) => string }

function montarChamada(ia: IntegracaoIa, arq: Arquivo): Chamada | null {
  const pdf = arq.mime === 'application/pdf'
  const pedido = 'Leia esta nota fiscal de compra e devolva o JSON.'
  switch (ia.provedor) {
    case 'anthropic': {
      const doc = pdf
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: arq.base64 } }
        : { type: 'image', source: { type: 'base64', media_type: arq.mime, data: arq.base64 } }
      return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: { 'Content-Type': 'application/json', 'x-api-key': ia.api_key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: { model: ia.modelo, max_tokens: 8000, system: PROMPT_NOTA_MERCADO, messages: [{ role: 'user', content: [doc, { type: 'text', text: pedido }] }] },
        extrair: (d: any) => (d?.content || []).map((c: any) => c?.text || '').join(''),
      }
    }
    case 'gemini':
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${ia.modelo}:generateContent?key=${ia.api_key}`,
        headers: { 'Content-Type': 'application/json' },
        body: { contents: [{ parts: [{ inlineData: { mimeType: arq.mime, data: arq.base64 } }, { text: PROMPT_NOTA_MERCADO + '\n\n' + pedido }] }], generationConfig: { responseMimeType: 'application/json' } },
        extrair: (d: any) => (d?.candidates?.[0]?.content?.parts || []).map((x: any) => x?.text || '').join(''),
      }
    case 'nvidia': {
      if (pdf) return null
      return {
        url: `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/nvidia-proxy`,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        body: { api_key: ia.api_key, model: ia.modelo, max_tokens: 8000, messages: [{ role: 'system', content: PROMPT_NOTA_MERCADO }, { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:${arq.mime};base64,${arq.base64}` } }, { type: 'text', text: pedido }] }] },
        extrair: (d: any) => d?.choices?.[0]?.message?.content || '',
      }
    }
    case 'ollama':
    case 'local': {
      if (pdf) return null
      const base = (ia.endpoint || ia.api_key || 'http://localhost:11434').replace(/\/+$/, '')
      return {
        url: `${base}/api/chat`,
        headers: { 'Content-Type': 'application/json' },
        body: { model: ia.modelo, stream: false, format: 'json', messages: [{ role: 'user', content: PROMPT_NOTA_MERCADO + '\n\n' + pedido, images: [arq.base64] }] },
        extrair: (d: any) => d?.message?.content || '',
      }
    }
    default: {
      if (!COMPATIVEIS_OPENAI.has(ia.provedor)) return null
      // PDF direto só OpenAI e OpenRouter aceitam; nos outros, mande foto ou o XML.
      if (pdf && ia.provedor !== 'openai' && ia.provedor !== 'openrouter') return null
      const url = ia.provedor === 'deepseek' ? 'https://api.deepseek.com/chat/completions'
        : ia.provedor === 'grok' ? 'https://api.x.ai/v1/chat/completions'
        : ia.provedor === 'openrouter' || ia.provedor === 'meta' ? 'https://openrouter.ai/api/v1/chat/completions'
        : ia.provedor === 'huggingface' ? `https://api-inference.huggingface.co/models/${ia.modelo}/v1/chat/completions`
        : ia.provedor === 'outro' ? `${ia.endpoint.replace(/\/+$/, '')}/v1/chat/completions`
        : 'https://api.openai.com/v1/chat/completions'
      const anexo = pdf
        ? { type: 'file', file: { filename: arq.nome || 'nota.pdf', file_data: `data:application/pdf;base64,${arq.base64}` } }
        : { type: 'image_url', image_url: { url: `data:${arq.mime};base64,${arq.base64}` } }
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (ia.api_key) headers.Authorization = `Bearer ${ia.api_key}`
      return {
        url, headers,
        body: { model: ia.modelo, max_tokens: 8000, messages: [{ role: 'system', content: PROMPT_NOTA_MERCADO }, { role: 'user', content: [anexo, { type: 'text', text: pedido }] }] },
        extrair: (d: any) => d?.choices?.[0]?.message?.content || '',
      }
    }
  }
}

/** Pega o primeiro objeto JSON da resposta (tolera ```json e texto em volta). */
export function extrairJson(texto: string): any {
  const limpo = texto.replace(/```(?:json)?/gi, '')
  const ini = limpo.indexOf('{')
  const fim = limpo.lastIndexOf('}')
  if (ini < 0 || fim <= ini) throw new Error('A IA não devolveu os dados da nota. Tente de novo ou use o XML.')
  return JSON.parse(limpo.slice(ini, fim + 1))
}

const num = (v: unknown) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  const s = String(v ?? '').replace(/[^\d,.-]/g, '')
  const x = Number(s.includes(',') && !s.includes('.') ? s.replace(',', '.') : s.replace(/,/g, ''))
  return Number.isFinite(x) ? x : 0
}

/** Converte a resposta da IA para o mesmo formato do XML. */
export function notaDaIa(j: any): NotaCompra {
  const itens: ItemNota[] = (Array.isArray(j?.itens) ? j.itens : []).map((it: any, i: number) => {
    const qtd = num(it?.quantidade)
    const vt = num(it?.valor_total) || Math.round(qtd * num(it?.valor_unitario) * 100) / 100
    const fatorIa = Math.max(1, Math.round(num(it?.unidades_por_embalagem) || 1))
    const unidade = String(it?.unidade || 'UN').toUpperCase().trim()
    const fator = fatorEmbalagem(unidade, 1, fatorIa > 1 ? 'UN' : unidade, fatorIa)
    const acrescimos = Math.round((num(it?.ipi) + num(it?.icms_st) - num(it?.desconto)) * 100) / 100
    return {
      n: i + 1,
      codigo_fornecedor: String(it?.codigo || '').trim(),
      ean: limparEan(it?.ean),
      ean_unidade: '',
      descricao: String(it?.descricao || '').trim(),
      ncm: soDigitos(it?.ncm),
      cfop: soDigitos(it?.cfop),
      unidade_compra: unidade,
      quantidade_compra: qtd,
      fator,
      unidade_estoque: fator > 1 ? 'UN' : unidade,
      valor_produtos: vt,
      acrescimos,
      custo_total: Math.round((vt + acrescimos) * 100) / 100,
      validade: /^\d{4}-\d{2}-\d{2}$/.test(String(it?.validade || '')) ? String(it.validade) : '',
    }
  }).filter((it: ItemNota) => it.descricao && it.quantidade_compra > 0)
  if (!itens.length) throw new Error('A IA não encontrou itens na nota. Confira se a foto está nítida e inteira.')
  const chave = soDigitos(j?.chave)
  return {
    origem: 'ia',
    chave: chave.length === 44 ? chave : '',
    numero: soDigitos(j?.numero),
    serie: soDigitos(j?.serie),
    emissao: /^\d{4}-\d{2}-\d{2}$/.test(String(j?.emissao || '')) ? String(j.emissao) : '',
    fornecedor: { nome: String(j?.fornecedor?.nome || '').trim(), cnpj: soDigitos(j?.fornecedor?.cnpj) },
    destinatario_doc: soDigitos(j?.destinatario_cnpj),
    valor_total: num(j?.valor_total),
    itens,
  }
}

export async function lerNotaComIa(file: File, ia: IntegracaoIa): Promise<NotaCompra> {
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  if (!pdf && !file.type.startsWith('image/')) throw new Error('Envie o XML, o PDF ou uma foto da nota.')
  const arq = pdf ? { mime: 'application/pdf', base64: await lerBase64(file), nome: file.name } : await prepararImagem(file)
  const chamada = montarChamada(ia, arq)
  if (!chamada) {
    throw new Error(pdf
      ? `A IA "${ia.nome}" não lê PDF direto. Tire uma foto da nota, use o XML ou escolha uma IA Claude, Gemini ou OpenAI.`
      : `A IA "${ia.nome}" (${ia.provedor}) não lê imagens. Use o XML ou escolha uma IA Claude, Gemini ou OpenAI.`)
  }
  const resp = await fetch(chamada.url, { method: 'POST', headers: chamada.headers, body: JSON.stringify(chamada.body) })
  const bruto = await resp.text()
  if (!resp.ok) {
    let msg = bruto.slice(0, 200)
    try { const d = JSON.parse(bruto); msg = d?.error?.message || d?.error || d?.message || msg } catch { /* texto puro */ }
    throw new Error(`A IA recusou a leitura (${resp.status}): ${msg}`)
  }
  let dados: any
  try { dados = JSON.parse(bruto) } catch { throw new Error('Resposta inválida da IA.') }
  return notaDaIa(extrairJson(String(chamada.extrair(dados) || '')))
}
