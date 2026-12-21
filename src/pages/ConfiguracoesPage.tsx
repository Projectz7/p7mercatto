import { useEffect, useState } from 'react'
import { ArrowUpRight, Barcode, Calculator, MapPin, Plus, CheckCircle2, LoaderCircle, Lock, Printer, Save, Scale, ShieldCheck, Store, Wifi } from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { SUPABASE_CONFIGURADO } from '../lib/supabase'
import { baixarTxt, empresaDoCupom, gerarEscPos, imprimirBluetooth, imprimirNavegador, imprimirWebUSB, type CupomDados } from '../lib/cupom'
import { camposDoPerfil, conectarBalanca, desconectarBalanca, PERFIS_BALANCA, serialDisponivel } from '../lib/balanca'
import { fiscalConfigurada } from '../lib/fiscal'
import { EmDesenvolvimento } from '../components/EmDesenvolvimento'
import { Badge, Button, Card, CardBody, CardHeader, Input, Label, PageHeader, Select } from '../components/ui'
import { money, num } from '../lib/utils'
import { lerPrecificacao, percentualSobreVenda, precoSugerido, totalImpostos, type Precificacao } from '../lib/precificacao'

const EMPRESA_P7STORE_URL = 'https://p7store.vercel.app/settings'

export function ConfiguracoesPage() {
  const { dados, executar, filiais } = useDados()
  const [filialForm, setFilialForm] = useState<{ id?: string; nome: string; endereco: string; telefone: string; ativo?: boolean } | null>(null)
  const { acesso } = useAuth()
  const [form, setForm] = useState<Record<string, any>>({})
  const [salvando, setSalvando] = useState(false)
  const [mensagem, setMensagem] = useState('')
  const [pesoTeste, setPesoTeste] = useState<number | null>(null)

  useEffect(() => { setForm({ ...(dados.config || {}) }) }, [dados.config])

  const set = (chave: string, valor: unknown) => setForm((f) => ({ ...f, [chave]: valor }))
  const prec = lerPrecificacao(form)
  const setPrec = (parcial: Partial<Precificacao>) => setForm((f) => ({ ...f, precificacao: { ...lerPrecificacao(f), ...parcial } }))
  const pct = (v: string) => (v === '' ? 0 : Math.max(0, Number(v.replace(',', '.')) || 0))
  const categorias = [...new Set(dados.produtos.map((p) => p.categoria).filter(Boolean))].sort()
  const exemploPreco = precoSugerido(10, prec)

  async function salvarFilial() {
    if (!filialForm || !filialForm.nome.trim()) return
    setSalvando(true)
    const ok = await executar(() => api.salvarFilial(acesso!.empresaId, filialForm))
    setSalvando(false)
    if (ok) { setFilialForm(null); setMensagem('Filial salva.') }
  }

  async function salvar() {
    setSalvando(true)
    const ok = await executar(() => api.salvarConfig(acesso!.empresaId, form))
    setSalvando(false)
    if (ok) setMensagem('Configurações salvas no mesmo banco do P7Store.')
  }

  const empresa = dados.empresa || {}
  const logo = typeof empresa.logo_url === 'string' && /^https:\/\//.test(empresa.logo_url) ? empresa.logo_url : ''

  const cupomTeste: CupomDados = {
    cupom: 'P7M-TESTE',
    data: new Date().toLocaleString('pt-BR'),
    empresa: empresaDoCupom(dados.empresa, form),
    itens: [{ nome: 'Produto de teste', quantidade: 2, unidade: 'UN', precoUnitario: 5, subtotal: 10 }],
    subtotal: 10, desconto: 0, total: 10,
    pagamentos: [{ forma: 'dinheiro', valor: 10 }],
    mensagem: String(form.mensagem_cupom || 'Obrigado pela preferência!'),
  }

  async function testarImpressora() {
    setMensagem('')
    try {
      const tipo = String(form.impressora || 'navegador')
      if (tipo === 'webusb') {
        await imprimirWebUSB(gerarEscPos(cupomTeste, { abrirGaveta: form.abrir_gaveta === true }), parseInt(String(form.vendor_id || ''), 16) || undefined, parseInt(String(form.product_id || ''), 16) || undefined)
      } else if (tipo === 'bluetooth') {
        await imprimirBluetooth(gerarEscPos(cupomTeste, { abrirGaveta: form.abrir_gaveta === true }))
      } else if (tipo === 'txt') {
        baixarTxt(cupomTeste)
      } else {
        imprimirNavegador(cupomTeste)
      }
      setMensagem('Teste de impressão enviado.')
    } catch (e: any) {
      setMensagem(e?.message || 'Falha no teste de impressão.')
    }
  }

  async function testarBalanca(escolherPorta = false) {
    setMensagem('')
    setPesoTeste(null)
    try {
      await conectarBalanca(form, setPesoTeste, escolherPorta)
      setMensagem('Balança conectada. Coloque um produto no prato para ver o peso. Se nada aparecer, troque o perfil ou a velocidade.')
    } catch (e: any) {
      setMensagem(e?.message || 'Falha ao conectar a balança.')
    }
  }

  if (!acesso?.isGerente) {
    return (
      <>
        <PageHeader titulo="Configurações" sub="Empresa, impressora, balança e integrações" />
        <Card><CardBody className="flex flex-col items-center gap-3 py-14 text-center">
          <Lock className="h-8 w-8 text-slate-500" />
          <p className="text-sm text-slate-300">Só o dono ou um gerente pode mudar as configurações.</p>
        </CardBody></Card>
      </>
    )
  }

  return (
    <>
      <PageHeader titulo="Configurações" sub="Empresa, impressora, balança e integrações" acao={<Button variant="primary" disabled={salvando} onClick={() => void salvar()}>{salvando ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Salvar configurações</Button>} />
      {mensagem && <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"><CheckCircle2 className="h-4 w-4" />{mensagem}</div>}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader titulo="Dados da empresa" sub="Vêm do cadastro da empresa na P7Store" acao={
            <a className="btn-ghost !px-3 !py-1.5 text-xs" href={EMPRESA_P7STORE_URL} target="_blank" rel="noreferrer">Editar na P7Store <ArrowUpRight className="h-3.5 w-3.5" /></a>
          } />
          <CardBody className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[.03] p-3">
              {logo ? <img src={logo} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" /> : <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-white/5 text-slate-500"><Store className="h-5 w-5" /></div>}
              <div className="min-w-0 space-y-0.5 text-sm">
                <p className="truncate font-semibold text-white">{String(empresa.nome || 'Empresa sem nome')}</p>
                <p className="text-xs text-slate-400">CNPJ: {String(empresa.cnpj || '—')}</p>
                <p className="text-xs text-slate-400">Telefone: {String(empresa.telefone || '—')}</p>
                <p className="text-xs text-slate-400">Endereço: {String(empresa.endereco || '—')}</p>
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">Para mudar estes dados em todos os apps, edite na P7Store. Abaixo você pode, se quiser, usar outro texto só no cupom do Mercatto (deixe vazio para usar o cadastro).</p>
            <div><Label>Nome no cupom</Label><Input value={form.nome_fantasia || ''} onChange={(e) => set('nome_fantasia', e.target.value)} placeholder={String(empresa.nome || 'Mercado do Bairro')} /></div>
            <div><Label>CNPJ no cupom</Label><Input value={form.cnpj || ''} onChange={(e) => set('cnpj', e.target.value)} placeholder={String(empresa.cnpj || '00.000.000/0001-00')} /></div>
            <div><Label>Endereço no cupom</Label><Input value={form.endereco || ''} onChange={(e) => set('endereco', e.target.value)} placeholder={String(empresa.endereco || '')} /></div>
            <div><Label>Telefone no cupom</Label><Input value={form.telefone || ''} onChange={(e) => set('telefone', e.target.value)} placeholder={String(empresa.telefone || '')} /></div>
            <div><Label>Mensagem do cupom</Label><Input value={form.mensagem_cupom || ''} onChange={(e) => set('mensagem_cupom', e.target.value)} placeholder="Obrigado pela preferência!" /></div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader titulo="Impressora de cupom" sub="ESC/POS por WebUSB/Bluetooth ou impressão do navegador" />
          <CardBody className="space-y-3">
            <div><Label>Tipo de impressão</Label><Select value={form.impressora || 'navegador'} onChange={(e) => set('impressora', e.target.value)}>
              <option value="navegador">Impressão do navegador (PDF)</option>
              <option value="webusb">ESC/POS via WebUSB</option>
              <option value="bluetooth">ESC/POS via Bluetooth</option>
              <option value="txt">Baixar comprovante TXT</option>
            </Select></div>
            {form.impressora === 'webusb' && <div className="grid grid-cols-2 gap-3">
              <div><Label>Vendor ID (hex)</Label><Input value={form.vendor_id || ''} onChange={(e) => set('vendor_id', e.target.value)} placeholder="04b8" /></div>
              <div><Label>Product ID (hex)</Label><Input value={form.product_id || ''} onChange={(e) => set('product_id', e.target.value)} placeholder="0202" /></div>
            </div>}
            <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" className="h-4 w-4 accent-orange-500" checked={form.abrir_gaveta === true} onChange={(e) => set('abrir_gaveta', e.target.checked)} /> Abrir a gaveta de dinheiro ao imprimir</label>
            <p className="text-[11px] leading-relaxed text-slate-500">A gaveta precisa estar ligada na impressora térmica e só abre na impressão ESC/POS (WebUSB ou Bluetooth).</p>
            <Button onClick={() => void testarImpressora()}><Printer className="h-4 w-4" /> Imprimir cupom de teste</Button>
            <p className="text-[11px] leading-relaxed text-slate-500">Impressões por WebUSB/Web Bluetooth exigem Chrome ou Edge em HTTPS e permissão do usuário.</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader titulo="Balança" sub="Ligada no computador pelo cabo serial ou USB" />
          <CardBody className="space-y-3">
            <div><Label>Marca / perfil</Label><Select value={form.balanca_perfil || 'personalizado'} onChange={(e) => setForm((f) => ({ ...f, ...camposDoPerfil(e.target.value) }))}>
              {Object.entries(PERFIS_BALANCA).map(([id, p]) => <option key={id} value={id}>{p.nome}</option>)}
            </Select></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Velocidade (baud)</Label><Select value={String(form.balanca_baud || 9600)} onChange={(e) => set('balanca_baud', Number(e.target.value))}><option>2400</option><option>4800</option><option>9600</option><option>19200</option><option>38400</option><option>115200</option></Select></div>
              <div><Label>Como lê o peso</Label><Select value={form.balanca_modo || 'continuo'} onChange={(e) => set('balanca_modo', e.target.value)}><option value="continuo">A balança envia sozinha</option><option value="pedir">O sistema pede o peso</option></Select></div>
            </div>
            <details className="rounded-xl border border-white/10 px-3 py-2 text-sm text-slate-300">
              <summary className="cursor-pointer text-xs text-slate-400">Ajustes avançados (só se o técnico pedir)</summary>
              <div className="mt-3 grid grid-cols-3 gap-3">
                <div><Label>Bits de dados</Label><Select value={String(form.balanca_data_bits || 8)} onChange={(e) => set('balanca_data_bits', Number(e.target.value))}><option>8</option><option>7</option></Select></div>
                <div><Label>Paridade</Label><Select value={form.balanca_paridade || 'none'} onChange={(e) => set('balanca_paridade', e.target.value)}><option value="none">Nenhuma</option><option value="even">Par</option><option value="odd">Ímpar</option></Select></div>
                <div><Label>Stop bits</Label><Select value={String(form.balanca_stop_bits || 1)} onChange={(e) => set('balanca_stop_bits', Number(e.target.value))}><option>1</option><option>2</option></Select></div>
              </div>
            </details>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => void testarBalanca()} disabled={!serialDisponivel()}><Scale className="h-4 w-4" /> Conectar e testar</Button>
              <Button variant="ghost" onClick={() => void testarBalanca(true)} disabled={!serialDisponivel()}>Escolher outra porta</Button>
              {pesoTeste != null && <Badge tone="blue">{pesoTeste.toFixed(3)} kg</Badge>}
            </div>
            <Button onClick={() => void desconectarBalanca()} variant="danger">Desconectar balança</Button>
            <p className="text-[11px] text-slate-500">{serialDisponivel() ? 'Web Serial disponível neste navegador.' : 'Web Serial indisponível — use Chrome ou Edge no computador.'} Salve as configurações depois do teste. Sem balança, digite o peso no PDV.</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader titulo="Maquininha no celular" sub="Cobrar cartão abrindo o app da InfinitePay com o valor" />
          <CardBody className="space-y-3">
            <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" className="h-4 w-4 accent-orange-500" checked={form.infinitepay_ativo === true} onChange={(e) => set('infinitepay_ativo', e.target.checked)} /> Usar InfinitePay (InfiniteTap) no PDV</label>
            <div><Label>InfiniteTag da empresa (opcional)</Label><Input value={form.infinitepay_handle || ''} onChange={(e) => set('infinitepay_handle', e.target.value)} placeholder="$minhaempresa" /></div>
            <p className="text-[11px] leading-relaxed text-slate-500">No PDV, escolha Cartão crédito ou débito e toque em "Cobrar": o app da InfinitePay abre com o valor e volta com a aprovação. Precisa do app InfinitePay instalado e logado no celular ou tablet do caixa. Com a InfiniteTag preenchida, o app confere se está na conta certa.</p>
            <p className="text-[11px] leading-relaxed text-slate-500">Mercado Pago e RecargaPay não permitem abrir o app de cobrança com o valor por link. O Mercado Pago tem integração com as maquininhas Point por servidor (fase futura).</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader titulo="Etiqueta de balança" sub="Código de barras que começa com 2 (açougue, frios, hortifrúti)" acao={<Barcode className="h-5 w-5 text-brand-400" />} />
          <CardBody className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div><Label>O valor da etiqueta é</Label><Select value={form.etiqueta_tipo || 'preco'} onChange={(e) => set('etiqueta_tipo', e.target.value)}><option value="preco">Preço total</option><option value="peso">Peso</option></Select></div>
              <div><Label>Dígitos do código do produto</Label><Select value={String(form.etiqueta_digitos_codigo || 4)} onChange={(e) => set('etiqueta_digitos_codigo', Number(e.target.value))}><option value="4">4</option><option value="5">5</option><option value="6">6</option></Select></div>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">Use a mesma configuração da balança. O código do produto na balança deve ser igual ao campo Código do produto aqui no Mercatto. No PDV, é só passar a etiqueta no leitor.</p>
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader titulo="Filiais (lojas)" sub="Uma empresa, várias lojas: cada uma com estoque, vendas e caixa separados" acao={
            <Button sm onClick={() => setFilialForm({ nome: '', endereco: '', telefone: '' })}><Plus className="h-3.5 w-3.5" /> Nova filial</Button>
          } />
          <CardBody className="space-y-3">
            {filiais.length === 0 && <p className="text-sm text-slate-400">A empresa ainda funciona como uma loja só. Ao cadastrar a primeira filial, todo o estoque atual passa para ela, e cada máquina passa a escolher em qual filial está.</p>}
            {filiais.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[.03] p-3 text-sm">
                <MapPin className="h-4 w-4 text-brand-400" />
                <div className="min-w-0 flex-1"><p className="font-semibold text-white">{f.nome}</p><p className="truncate text-xs text-slate-500">{[f.endereco, f.telefone].filter(Boolean).join(' · ') || 'Sem endereço'}</p></div>
                {!f.ativo && <Badge tone="amber">Desativada</Badge>}
                <Button sm onClick={() => setFilialForm({ ...f })}>Editar</Button>
              </div>
            ))}
            {filialForm && (
              <div className="grid gap-3 rounded-xl border border-brand-500/30 p-3 sm:grid-cols-3">
                <div><Label>Nome da filial</Label><Input value={filialForm.nome} onChange={(e) => setFilialForm({ ...filialForm, nome: e.target.value })} placeholder="Ex.: Loja Centro" /></div>
                <div><Label>Endereço</Label><Input value={filialForm.endereco} onChange={(e) => setFilialForm({ ...filialForm, endereco: e.target.value })} /></div>
                <div><Label>Telefone</Label><Input value={filialForm.telefone} onChange={(e) => setFilialForm({ ...filialForm, telefone: e.target.value })} /></div>
                {filialForm.id && <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" className="h-4 w-4 accent-orange-500" checked={filialForm.ativo !== false} onChange={(e) => setFilialForm({ ...filialForm, ativo: e.target.checked })} /> Filial ativa</label>}
                <div className="flex gap-2 sm:col-span-3 sm:justify-end">
                  <Button onClick={() => setFilialForm(null)}>Cancelar</Button>
                  <Button variant="primary" disabled={salvando || !filialForm.nome.trim()} onClick={() => void salvarFilial()}>Salvar filial</Button>
                </div>
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-slate-500">O operador entra com a própria conta em qualquer loja: quem define a filial é a máquina (escolhida no topo da tela). O DiGest e o PreciCalc continuam vendo a empresa inteira.</p>
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader titulo="Precificação" sub="Impostos, taxas e margem para o preço sugerido (mesmo cálculo do PreciCalc)" acao={<Calculator className="h-5 w-5 text-brand-400" />} />
          <CardBody className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div><Label>Regime de impostos</Label><Select value={prec.regime} onChange={(e) => setPrec({ regime: e.target.value as Precificacao['regime'] })}>
                <option value="simples">Simples Nacional (alíquota única)</option>
                <option value="detalhado">Separado (PIS, COFINS, ICMS...)</option>
              </Select></div>
              {prec.regime === 'simples'
                ? <div><Label>Alíquota do Simples (%)</Label><Input type="number" step="0.01" value={prec.simples_aliquota ?? ''} onChange={(e) => setPrec({ simples_aliquota: pct(e.target.value) })} /></div>
                : <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                    <div><Label>ICMS %</Label><Input type="number" step="0.01" value={prec.icms ?? ''} onChange={(e) => setPrec({ icms: pct(e.target.value) })} /></div>
                    <div><Label>PIS %</Label><Input type="number" step="0.01" value={prec.pis ?? ''} onChange={(e) => setPrec({ pis: pct(e.target.value) })} /></div>
                    <div><Label>COFINS %</Label><Input type="number" step="0.01" value={prec.cofins ?? ''} onChange={(e) => setPrec({ cofins: pct(e.target.value) })} /></div>
                    <div><Label>IRPJ %</Label><Input type="number" step="0.01" value={prec.irpj ?? ''} onChange={(e) => setPrec({ irpj: pct(e.target.value) })} /></div>
                    <div><Label>CSLL %</Label><Input type="number" step="0.01" value={prec.csll ?? ''} onChange={(e) => setPrec({ csll: pct(e.target.value) })} /></div>
                  </div>}
              <div><Label>Outros impostos %</Label><Input type="number" step="0.01" value={prec.outros_impostos ?? ''} onChange={(e) => setPrec({ outros_impostos: pct(e.target.value) })} /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-5">
              <div><Label>Taxa do cartão %</Label><Input type="number" step="0.01" value={prec.taxa_cartao ?? ''} onChange={(e) => setPrec({ taxa_cartao: pct(e.target.value) })} /></div>
              <div><Label>Comissão %</Label><Input type="number" step="0.01" value={prec.comissao ?? ''} onChange={(e) => setPrec({ comissao: pct(e.target.value) })} /></div>
              <div><Label>Custo fixo %</Label><Input type="number" step="0.01" value={prec.custo_fixo ?? ''} onChange={(e) => setPrec({ custo_fixo: pct(e.target.value) })} /></div>
              <div><Label>Margem de lucro %</Label><Input type="number" step="0.01" value={prec.margem_lucro ?? ''} onChange={(e) => setPrec({ margem_lucro: pct(e.target.value) })} /></div>
              <div><Label>Arredondar preço</Label><Select value={prec.arredondamento} onChange={(e) => setPrec({ arredondamento: e.target.value as Precificacao['arredondamento'] })}>
                <option value="99">Terminar em ,99</option><option value="90">Terminar em ,90</option><option value="inteiro">Real inteiro</option><option value="nenhum">Sem arredondar</option>
              </Select></div>
            </div>
            {categorias.length > 0 && (
              <details className="rounded-xl border border-white/10 px-3 py-2 text-sm text-slate-300">
                <summary className="cursor-pointer text-xs text-slate-400">Margem diferente por categoria (deixe vazio para usar a padrão)</summary>
                <div className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {categorias.map((c) => (
                    <div key={c}><Label>{c} %</Label><Input type="number" step="0.01" placeholder={String(prec.margem_lucro ?? '')} value={prec.margens_categoria?.[c] ?? ''} onChange={(e) => {
                      const m = { ...(prec.margens_categoria || {}) }
                      if (e.target.value === '') delete m[c]; else m[c] = pct(e.target.value)
                      setPrec({ margens_categoria: m })
                    }} /></div>
                  ))}
                </div>
              </details>
            )}
            <div className={`rounded-xl border px-3 py-2 text-xs ${exemploPreco ? 'border-white/10 bg-white/[.03] text-slate-300' : 'border-red-500/30 bg-red-500/10 text-red-200'}`}>
              {exemploPreco
                ? <>Impostos {totalImpostos(prec).toFixed(2)}% + taxas, custo fixo e lucro = {percentualSobreVenda(prec).toFixed(2)}% do preço. Exemplo: produto que custa {money(10)} sai por <b className="text-white">{money(exemploPreco)}</b>.</>
                : 'A soma dos percentuais passou de 95%: não dá para calcular o preço. Revise os valores.'}
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">Preço = custo ÷ (1 − soma dos % ÷ 100). O custo vem da nota de compra, já com IPI, ST, frete e desconto. O preço sugerido aparece ao importar a nota; nada muda sozinho.</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader titulo="Integração fiscal" sub="Cupom fiscal homologado (PAF/SEFAZ)" />
          <CardBody className="space-y-3">
            <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" className="h-4 w-4 accent-orange-500" checked={form.fiscal_habilitado === true} onChange={(e) => set('fiscal_habilitado', e.target.checked)} /> Habilitar emissão fiscal via serviço homologado</label>
            <div><Label>Provedor</Label><Input value={form.fiscal_provedor || ''} onChange={(e) => set('fiscal_provedor', e.target.value)} placeholder="Nome do software fiscal" /></div>
            <div><Label>Endpoint da API</Label><Input value={form.fiscal_endpoint || ''} onChange={(e) => set('fiscal_endpoint', e.target.value)} placeholder="https://api.seuprovedor.com/cupom" /></div>
            <div><Label>Chave de API</Label><Input type="password" value={form.fiscal_chave || ''} onChange={(e) => set('fiscal_chave', e.target.value)} /></div>
            <div><Label>Ambiente</Label><Select value={form.fiscal_ambiente || 'homologacao'} onChange={(e) => set('fiscal_ambiente', e.target.value)}><option value="homologacao">Homologação</option><option value="producao">Produção</option></Select></div>
            <div className={`rounded-xl border px-3 py-2 text-xs ${fiscalConfigurada(form) ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-amber-500/30 bg-amber-500/10 text-amber-200'}`}>
              {fiscalConfigurada(form) ? 'Integração fiscal configurada — o PDV enviará os cupons automaticamente.' : 'Sem integração fiscal: o app emite apenas comprovante não fiscal.'}
            </div>
          </CardBody>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader titulo="Aparelhos compatíveis" sub="O que funciona em cada aparelho e como ligar" />
        <CardBody className="grid gap-3 text-xs leading-relaxed text-slate-400 md:grid-cols-2 xl:grid-cols-3">
          <div className="rounded-xl border border-white/10 p-3"><p className="mb-1 text-sm font-semibold text-white">Leitor de código de barras USB</p>Qualquer modelo que "digita" o código (o padrão). Ligue no USB, clique na busca do PDV e passe o produto. Funciona em qualquer navegador.</div>
          <div className="rounded-xl border border-white/10 p-3"><p className="mb-1 text-sm font-semibold text-white">Câmera do celular ou webcam</p>No PDV, toque no ícone de câmera ao lado da busca. Funciona no Android, iPhone e computador com webcam.</div>
          <div className="rounded-xl border border-white/10 p-3"><p className="mb-1 text-sm font-semibold text-white">Balança</p>Toledo, Filizola, Urano e similares, pelo cabo serial (com adaptador USB-serial nas máquinas novas) ou USB. Precisa de Chrome ou Edge no computador. Escolha o perfil acima e teste.</div>
          <div className="rounded-xl border border-white/10 p-3"><p className="mb-1 text-sm font-semibold text-white">Impressora térmica USB</p>Elgin, Bematech, Epson, Daruma, Tanca e genéricas de 58/80 mm. O jeito mais simples é "Impressão do navegador". Para imprimir direto (ESC/POS, com gaveta), o Windows precisa do driver WinUSB nela (programa Zadig).</div>
          <div className="rounded-xl border border-white/10 p-3"><p className="mb-1 text-sm font-semibold text-white">Impressora Bluetooth</p>Impressoras portáteis de 58/80 mm. Funciona no Chrome do Android e do computador. O iPhone não permite Bluetooth no navegador: use a impressão do navegador.</div>
          <div className="rounded-xl border border-white/10 p-3"><p className="mb-1 text-sm font-semibold text-white">Gaveta de dinheiro</p>Ligada na impressora térmica (cabo RJ11). Marque "Abrir a gaveta ao imprimir" e use impressão ESC/POS (USB ou Bluetooth).</div>
        </CardBody>
      </Card>

      <Card className="mt-5">
        <CardHeader titulo="Integrações com o ecossistema" sub="Áreas que dependem de outros apps não quebram este painel" />
        <CardBody className="grid gap-4 lg:grid-cols-2">
          <EmDesenvolvimento app="DiGest" descricao="Fluxo de caixa e financeiro unificado." />
          <EmDesenvolvimento app="PreciCalc" descricao="Repasse automático de custos e margens para precificação." />
          <EmDesenvolvimento app="AtendIA" descricao="Pedidos e atendimento via WhatsApp." />
          <EmDesenvolvimento app="P7Vision" descricao="Painel gerencial com indicadores do mercado." />
        </CardBody>
      </Card>

      <Card className="mt-5">
        <CardHeader titulo="Sistema" sub="P7Mercatto dentro do ecossistema P7Store" />
        <CardBody className="flex flex-wrap items-center gap-3 text-sm">
          <span className="flex items-center gap-2 text-slate-300"><Store className="h-4 w-4 text-brand-400" /> Empresa: {String(dados.empresa?.nome || '—')}</span>
          <Badge tone={SUPABASE_CONFIGURADO ? 'green' : 'amber'}>{SUPABASE_CONFIGURADO ? 'Supabase conectado' : 'Configure o Supabase'}</Badge>
          <Badge tone="blue">Acesso: {acesso?.origem === 'auth' ? 'Gestor (SSO)' : 'Funcionário (token)'}</Badge>
          <span className="flex items-center gap-2 text-slate-500"><ShieldCheck className="h-4 w-4" /> Versão 1.0.0 · {new Date().getFullYear()}</span>
          {!SUPABASE_CONFIGURADO && <span className="flex items-center gap-2 text-xs text-amber-300"><Wifi className="h-4 w-4" /> Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.</span>}
        </CardBody>
      </Card>
    </>
  )
}
