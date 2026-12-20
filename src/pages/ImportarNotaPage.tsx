import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, Camera, CheckCircle2, FileCode2, FileUp, LoaderCircle, Lock, Sparkles, Wand2 } from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { mesmoCodigo } from '../lib/etiqueta'
import { idNota, lerXmlNfe, semelhanca, soDigitos, type ItemNota, type NotaCompra } from '../lib/nfe'
import { guardarIaEscolhida, iaEscolhida, lerNotaComIa, listarIas, type IntegracaoIa } from '../lib/iaNota'
import { lerPrecificacao, margemReal, precificacaoConfigurada, precoSugerido } from '../lib/precificacao'
import { dataBR, money, num, qtd } from '../lib/utils'
import type { Produto } from '../types'
import { Badge, Button, Card, CardBody, CardHeader, Input, PageHeader, Select } from '../components/ui'

type Ligacao = 'fornecedor' | 'codigo' | 'nome' | 'novo'

type Linha = {
  item: ItemNota
  incluir: boolean
  sku_id: string
  ligacao: Ligacao
  nome: string
  categoria: string
  codigo_barras: string
  fator: string
  preco: string
  atualizar_preco: boolean
}

const ROTULO_LIGACAO: Record<Ligacao, { texto: string; tom: 'green' | 'blue' | 'amber' | 'brand' }> = {
  fornecedor: { texto: 'Já ligado antes', tom: 'green' },
  codigo: { texto: 'Pelo código de barras', tom: 'green' },
  nome: { texto: 'Pelo nome: confira', tom: 'amber' },
  novo: { texto: 'Produto novo', tom: 'brand' },
}

function quantidadeEstoque(l: Linha): number {
  return Math.round(l.item.quantidade_compra * Math.max(num(l.fator), 0.001) * 1000) / 1000
}

function custoUnitario(l: Linha): number {
  const q = quantidadeEstoque(l)
  return q > 0 ? Math.round((l.item.custo_total / q) * 10000) / 10000 : 0
}

export function ImportarNotaPage() {
  const { dados, executar } = useDados()
  const { acesso } = useAuth()
  const arquivoRef = useRef<HTMLInputElement>(null)
  const fotoRef = useRef<HTMLInputElement>(null)

  const [ias, setIas] = useState<IntegracaoIa[]>([])
  const [iaId, setIaId] = useState('')
  const [avisoIa, setAvisoIa] = useState('')
  const [lendo, setLendo] = useState('')
  const [erro, setErro] = useState('')
  const [nota, setNota] = useState<NotaCompra | null>(null)
  const [linhas, setLinhas] = useState<Linha[]>([])
  const [jaImportada, setJaImportada] = useState<{ em: string; operador: string } | null>(null)
  const [dataEntrada, setDataEntrada] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [resultado, setResultado] = useState<{ itens: number; produtos_novos: number } | null>(null)

  const prec = useMemo(() => lerPrecificacao(dados.config), [dados.config])
  const temPrecificacao = precificacaoConfigurada(dados.config)
  const produtos = useMemo(() => dados.produtos.filter((p) => p.ativo !== false), [dados.produtos])
  const porId = useMemo(() => new Map(dados.produtos.map((p) => [p.id, p])), [dados.produtos])
  const categorias = useMemo(() => [...new Set(dados.produtos.map((p) => p.categoria).filter(Boolean))].sort(), [dados.produtos])

  useEffect(() => {
    if (!acesso?.isGerente) return
    listarIas(acesso.empresaId)
      .then((lista) => {
        setIas(lista)
        setIaId(iaEscolhida(lista)?.id || '')
        if (!lista.length) setAvisoIa('Nenhuma IA cadastrada na P7Store (Configurações > IA). O XML funciona sem IA.')
      })
      .catch(() => setAvisoIa('Para ler PDF ou foto, entre pela conta da empresa (P7Store). O XML funciona sempre.'))
  }, [acesso?.isGerente, acesso?.empresaId])

  if (!acesso?.isGerente) {
    return (
      <>
        <PageHeader titulo="Importar nota de compra" />
        <Card><CardBody className="flex flex-col items-center gap-3 py-14 text-center">
          <Lock className="h-8 w-8 text-slate-500" />
          <p className="text-sm text-slate-300">Só o dono ou um gerente pode importar notas de compra.</p>
        </CardBody></Card>
      </>
    )
  }

  function ligar(item: ItemNota, vinculos: Array<{ codigo_fornecedor: string; sku_id: string; fator: number }>): Linha {
    const eanVenda = item.fator > 1 ? (item.ean_unidade || '') : (item.ean_unidade || item.ean)
    const base: Linha = {
      item, incluir: true, sku_id: '', ligacao: 'novo', nome: item.descricao, categoria: '',
      codigo_barras: eanVenda, fator: String(item.fator), preco: '', atualizar_preco: false,
    }
    const vinc = vinculos.find((v) => v.codigo_fornecedor === item.codigo_fornecedor && porId.has(v.sku_id))
    let p: Produto | undefined
    if (vinc) {
      p = porId.get(vinc.sku_id)
      base.ligacao = 'fornecedor'
      base.fator = String(num(vinc.fator) || item.fator)
    }
    if (!p) {
      const codigos = [item.ean_unidade, item.ean].filter(Boolean)
      p = produtos.find((x) => codigos.some((c) => mesmoCodigo(x.codigo_barras, c)))
      if (p) {
        base.ligacao = 'codigo'
        // Comprou a caixa e o produto é vendido pela caixa: sem conversão.
        if (item.ean && mesmoCodigo(p.codigo_barras, item.ean) && !mesmoCodigo(p.codigo_barras, item.ean_unidade)) base.fator = '1'
      }
    }
    if (!p) {
      let melhor = 0
      for (const x of produtos) {
        const s = semelhanca(item.descricao, x.nome)
        if (s > melhor) { melhor = s; p = x }
      }
      if (melhor >= 0.75) base.ligacao = 'nome'
      else p = undefined
    }
    if (p) {
      base.sku_id = p.id
      base.nome = p.nome
      base.categoria = p.categoria
      base.codigo_barras = p.codigo_barras || base.codigo_barras
      base.preco = String(num(p.preco_venda) || '')
    } else if (temPrecificacao) {
      base.preco = String(precoSugerido(custoUnitario(base), prec, '') ?? '')
    }
    return base
  }

  async function abrirNota(n: NotaCompra) {
    const ident = idNota(n)
    const r = await api.notaVinculos(acesso!.empresaId, n.fornecedor.cnpj, ident).catch(() => ({ ja_importada: null, vinculos: [] }))
    setJaImportada(r.ja_importada || null)
    setNota(n)
    setDataEntrada(n.emissao || '')
    setLinhas(n.itens.map((it) => ligar(it, r.vinculos || [])))
  }

  async function receberArquivo(file: File | undefined) {
    if (!file) return
    setErro(''); setResultado(null); setNota(null); setLinhas([])
    const xml = /\.xml$/i.test(file.name) || file.type.includes('xml')
    try {
      if (xml) {
        setLendo('Lendo o XML da nota...')
        await abrirNota(lerXmlNfe(await file.text()))
      } else {
        const ia = ias.find((i) => i.id === iaId)
        if (!ia) throw new Error(avisoIa || 'Escolha a IA que vai ler a nota.')
        setLendo(`A IA "${ia.nome}" está lendo a nota. Pode levar até um minuto...`)
        await abrirNota(await lerNotaComIa(file, ia))
      }
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível ler a nota.')
    } finally {
      setLendo('')
      if (arquivoRef.current) arquivoRef.current.value = ''
      if (fotoRef.current) fotoRef.current.value = ''
    }
  }

  const mudar = (i: number, parcial: Partial<Linha>) => setLinhas((ls) => ls.map((l, n) => (n === i ? { ...l, ...parcial } : l)))

  function trocarProduto(i: number, skuId: string) {
    const l = linhas[i]
    const p = porId.get(skuId)
    if (!p) {
      mudar(i, {
        sku_id: '', ligacao: 'novo', nome: l.item.descricao, categoria: '', atualizar_preco: false,
        codigo_barras: l.item.fator > 1 ? l.item.ean_unidade : (l.item.ean_unidade || l.item.ean),
        preco: temPrecificacao ? String(precoSugerido(custoUnitario(l), prec, '') ?? '') : '',
      })
    } else {
      mudar(i, { sku_id: p.id, ligacao: 'fornecedor', nome: p.nome, categoria: p.categoria, codigo_barras: p.codigo_barras || l.codigo_barras, preco: String(num(p.preco_venda) || ''), atualizar_preco: false })
    }
  }

  function sugeridoDe(l: Linha): number | null {
    if (!temPrecificacao) return null
    const cat = l.sku_id ? porId.get(l.sku_id)?.categoria : l.categoria
    return precoSugerido(custoUnitario(l), prec, cat)
  }

  function aplicarSugeridos() {
    setLinhas((ls) => ls.map((l) => {
      const s = sugeridoDe(l)
      return s ? { ...l, preco: String(s), atualizar_preco: true } : l
    }))
  }

  const incluidas = linhas.filter((l) => l.incluir)
  const totalCusto = incluidas.reduce((s, l) => s + l.item.custo_total, 0)
  const novos = incluidas.filter((l) => !l.sku_id).length
  const empresaDoc = soDigitos(dados.empresa?.cnpj)
  const outraEmpresa = !!(nota?.destinatario_doc && empresaDoc && nota.destinatario_doc !== empresaDoc)
  const invalida = incluidas.some((l) => quantidadeEstoque(l) <= 0 || (!l.sku_id && !l.nome.trim()))

  async function confirmar() {
    if (!nota || !incluidas.length || invalida) return
    setSalvando(true)
    setErro('')
    let r: { itens: number; produtos_novos: number } | null = null
    const ok = await executar(async () => {
      r = await api.importarNota(acesso!.empresaId, {
        identificador: idNota(nota), chave: nota.chave, numero: nota.numero, serie: nota.serie,
        emissao: nota.emissao || null, data: dataEntrada || null, fornecedor_nome: nota.fornecedor.nome,
        fornecedor_cnpj: nota.fornecedor.cnpj, valor_total: nota.valor_total, origem: nota.origem,
      }, incluidas.map((l) => ({
        sku_id: l.sku_id || null,
        nome: l.nome.trim(),
        categoria: l.categoria,
        codigo_barras: l.codigo_barras,
        unidade: l.item.unidade_estoque,
        ncm: l.item.ncm,
        quantidade: quantidadeEstoque(l),
        custo_unitario: custoUnitario(l),
        validade: l.item.validade,
        codigo_fornecedor: l.item.codigo_fornecedor,
        fator: num(l.fator) || 1,
        preco_venda: (!l.sku_id || l.atualizar_preco) && num(l.preco) > 0 ? num(l.preco) : null,
      })), acesso!.nome)
    })
    setSalvando(false)
    if (ok && r) { setResultado(r); setNota(null); setLinhas([]) }
    else if (!ok) setErro('Não foi possível dar entrada na nota. Veja a mensagem no topo da tela.')
  }

  return (
    <>
      <PageHeader titulo="Importar nota de compra" sub="Toda a nota entra no estoque como mercadoria, com quantidade, código de barras e custo" acao={<Link to="/entradas" className="btn-ghost"><ArrowLeft className="h-4 w-4" /> Entradas</Link>} />

      {resultado && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          <CheckCircle2 className="h-4 w-4" /> Nota lançada: {resultado.itens} itens no estoque{resultado.produtos_novos ? `, ${resultado.produtos_novos} produtos novos cadastrados` : ''}.
        </div>
      )}
      {erro && <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"><AlertTriangle className="h-4 w-4 shrink-0" />{erro}</div>}

      {!nota && (
        <Card>
          <CardHeader titulo="Enviar a nota" sub="O XML é o mais exato. Sem ele, mande o PDF ou uma foto do DANFE." />
          <CardBody className="space-y-4">
            <input ref={arquivoRef} type="file" accept=".xml,text/xml,application/xml,application/pdf,image/*" className="hidden" onChange={(e) => void receberArquivo(e.target.files?.[0])} />
            <input ref={fotoRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void receberArquivo(e.target.files?.[0])} />
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={!!lendo} onClick={() => arquivoRef.current?.click()}><FileUp className="h-4 w-4" /> Escolher XML, PDF ou foto</Button>
              <Button disabled={!!lendo} onClick={() => fotoRef.current?.click()}><Camera className="h-4 w-4" /> Tirar foto da nota</Button>
            </div>
            {lendo && <p className="flex items-center gap-2 text-sm text-slate-300"><LoaderCircle className="h-4 w-4 animate-spin" /> {lendo}</p>}
            <div className="grid gap-3 text-xs leading-relaxed text-slate-400 md:grid-cols-2">
              <div className="rounded-xl border border-white/10 p-3"><p className="mb-1 flex items-center gap-2 text-sm font-semibold text-white"><FileCode2 className="h-4 w-4 text-emerald-400" /> XML da nota</p>O fornecedor manda por e-mail junto com a nota. Traz código de barras, quantidade da caixa e da unidade e todos os impostos. Não usa IA.</div>
              <div className="rounded-xl border border-white/10 p-3"><p className="mb-1 flex items-center gap-2 text-sm font-semibold text-white"><Sparkles className="h-4 w-4 text-brand-400" /> PDF ou foto (IA)</p>
                {ias.length > 0 ? (
                  <Select value={iaId} onChange={(e) => { setIaId(e.target.value); guardarIaEscolhida(e.target.value) }}>
                    {ias.map((i) => <option key={i.id} value={i.id}>{i.nome} ({i.provedor}{i.modelo ? ` · ${i.modelo}` : ''})</option>)}
                  </Select>
                ) : <span>{avisoIa || 'Carregando as IAs da P7Store...'}</span>}
                <p className="mt-2">Usa a IA cadastrada na P7Store. Confira os itens antes de confirmar.</p>
              </div>
            </div>
            {!temPrecificacao && <p className="text-xs text-amber-300">Dica: preencha Configurações &gt; Precificação para o app sugerir o preço de venda de cada item.</p>}
          </CardBody>
        </Card>
      )}

      {nota && (
        <Card>
          <CardHeader
            titulo={`Nota ${nota.numero || 's/ número'}${nota.serie ? ` série ${nota.serie}` : ''} · ${nota.fornecedor.nome || 'Fornecedor'}`}
            sub={`${nota.fornecedor.cnpj ? `CNPJ ${nota.fornecedor.cnpj} · ` : ''}Emissão ${nota.emissao ? dataBR(nota.emissao) : '—'} · Valor da nota ${money(nota.valor_total)} · ${nota.origem === 'xml' ? 'lida do XML' : 'lida pela IA'}`}
            acao={<Button sm onClick={() => { setNota(null); setLinhas([]) }}>Trocar nota</Button>}
          />
          <CardBody className="space-y-3">
            {jaImportada && <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200"><AlertTriangle className="h-4 w-4" /> Esta nota já foi importada em {dataBR(jaImportada.em)}{jaImportada.operador ? ` por ${jaImportada.operador}` : ''}. Ela não pode entrar de novo no estoque.</div>}
            {outraEmpresa && <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"><AlertTriangle className="h-4 w-4" /> Esta nota foi emitida para outro CNPJ ({nota.destinatario_doc}), não para o da empresa.</div>}
            {nota.origem === 'ia' && <p className="text-xs text-amber-300">Lida pela IA: confira quantidades, valores e unidades por caixa antes de confirmar.</p>}
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
              <span>Data da entrada</span><Input type="date" className="!w-40" value={dataEntrada} onChange={(e) => setDataEntrada(e.target.value)} />
              {temPrecificacao && <Button sm onClick={aplicarSugeridos}><Wand2 className="h-3.5 w-3.5" /> Usar preço sugerido em todos</Button>}
            </div>

            <div className="table-wrap"><table className="table text-xs">
              <thead><tr>
                <th>Entra</th><th>Item da nota</th><th>Produto no Mercatto</th><th>Un. por caixa</th><th>Qtd. no estoque</th><th>Custo unit.</th><th>Preço de venda</th>
              </tr></thead>
              <tbody>{linhas.map((l, i) => {
                const p = l.sku_id ? porId.get(l.sku_id) : undefined
                const sug = sugeridoDe(l)
                const custo = custoUnitario(l)
                const custoAnterior = p ? num(p.custo_medio || p.preco_custo) : 0
                const margem = margemReal(num(l.preco), custo, prec)
                const rot = ROTULO_LIGACAO[l.ligacao]
                return <tr key={l.item.n} className={l.incluir ? '' : 'opacity-40'}>
                  <td><input type="checkbox" className="h-4 w-4 accent-orange-500" checked={l.incluir} onChange={(e) => mudar(i, { incluir: e.target.checked })} /></td>
                  <td className="min-w-48">
                    <p className="font-medium text-white">{l.item.descricao}</p>
                    <p className="text-slate-500">{qtd(l.item.quantidade_compra)} {l.item.unidade_compra} · {money(l.item.custo_total)}{l.item.ean ? ` · EAN ${l.item.ean}` : ''}</p>
                  </td>
                  <td className="min-w-56 space-y-1">
                    <Select value={l.sku_id} onChange={(e) => trocarProduto(i, e.target.value)}>
                      <option value="">+ Cadastrar como produto novo</option>
                      {produtos.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
                    </Select>
                    {!l.sku_id && <div className="grid grid-cols-2 gap-1">
                      <Input value={l.nome} onChange={(e) => mudar(i, { nome: e.target.value })} placeholder="Nome do produto" />
                      <Input value={l.categoria} list="cats-nota" onChange={(e) => mudar(i, { categoria: e.target.value })} placeholder="Categoria" />
                      <Input className="col-span-2" value={l.codigo_barras} onChange={(e) => mudar(i, { codigo_barras: e.target.value })} placeholder="Código de barras da unidade" />
                    </div>}
                    <Badge tone={rot.tom}>{rot.texto}</Badge>
                  </td>
                  <td><Input type="number" min="0.001" step="1" className="!w-20" value={l.fator} onChange={(e) => mudar(i, { fator: e.target.value })} /></td>
                  <td className="whitespace-nowrap">{qtd(quantidadeEstoque(l))} {l.item.unidade_estoque}</td>
                  <td className="whitespace-nowrap">
                    {money(custo)}
                    {p && custoAnterior > 0 && Math.abs(custo - custoAnterior) / custoAnterior > 0.005 && (
                      <p className={custo > custoAnterior ? 'text-red-300' : 'text-emerald-300'}>antes {money(custoAnterior)}</p>
                    )}
                  </td>
                  <td className="min-w-40 space-y-1">
                    {l.sku_id && <label className="flex items-center gap-1 text-slate-400"><input type="checkbox" className="h-3.5 w-3.5 accent-orange-500" checked={l.atualizar_preco} onChange={(e) => mudar(i, { atualizar_preco: e.target.checked })} /> Atualizar preço</label>}
                    {(!l.sku_id || l.atualizar_preco) ? <Input type="number" step="0.01" value={l.preco} onChange={(e) => mudar(i, { preco: e.target.value })} /> : <p className="text-white">{money(p?.preco_venda)}</p>}
                    {sug != null && <button type="button" className="text-brand-400 hover:underline" onClick={() => mudar(i, { preco: String(sug), atualizar_preco: true })}>Sugerido {money(sug)}</button>}
                    {margem != null && num(l.preco) > 0 && (!l.sku_id || l.atualizar_preco) && <p className={margem < 0 ? 'text-red-300' : 'text-slate-500'}>Lucro {margem.toFixed(1)}%</p>}
                  </td>
                </tr>
              })}</tbody>
            </table></div>
            <datalist id="cats-nota">{categorias.map((c) => <option key={c} value={c} />)}</datalist>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3 text-sm">
              <span className="text-slate-400">{incluidas.length} de {linhas.length} itens · {novos} produtos novos · custo {money(totalCusto)}</span>
              <Button variant="primary" disabled={salvando || !!jaImportada || !incluidas.length || invalida} onClick={() => void confirmar()}>
                {salvando ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Dar entrada no estoque
              </Button>
            </div>
          </CardBody>
        </Card>
      )}
    </>
  )
}
