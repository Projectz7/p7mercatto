import { useEffect, useState } from 'react'
import { ArrowUpRight, Barcode, CheckCircle2, LoaderCircle, Lock, Printer, Save, Scale, ShieldCheck, Store, Wifi } from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { SUPABASE_CONFIGURADO } from '../lib/supabase'
import { baixarTxt, empresaDoCupom, gerarEscPos, imprimirBluetooth, imprimirNavegador, imprimirWebUSB, type CupomDados } from '../lib/cupom'
import { conectarBalanca, desconectarBalanca, serialDisponivel } from '../lib/balanca'
import { fiscalConfigurada } from '../lib/fiscal'
import { EmDesenvolvimento } from '../components/EmDesenvolvimento'
import { Badge, Button, Card, CardBody, CardHeader, Input, Label, PageHeader, Select } from '../components/ui'
import { num } from '../lib/utils'

const EMPRESA_P7STORE_URL = 'https://p7store.vercel.app/settings'

export function ConfiguracoesPage() {
  const { dados, executar } = useDados()
  const { acesso } = useAuth()
  const [form, setForm] = useState<Record<string, any>>({})
  const [salvando, setSalvando] = useState(false)
  const [mensagem, setMensagem] = useState('')
  const [pesoTeste, setPesoTeste] = useState<number | null>(null)

  useEffect(() => { setForm({ ...(dados.config || {}) }) }, [dados.config])

  const set = (chave: string, valor: unknown) => setForm((f) => ({ ...f, [chave]: valor }))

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

  async function testarBalanca() {
    setMensagem('')
    try {
      await conectarBalanca(num(form.balanca_baud) || 9600, setPesoTeste)
      setMensagem('Balança conectada. Pise ou coloque um produto para ver o peso.')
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
          <CardHeader titulo="Balança" sub="Leitura de peso por Web Serial" />
          <CardBody className="space-y-3">
            <div><Label>Baud rate</Label><Select value={form.balanca_baud || 9600} onChange={(e) => set('balanca_baud', e.target.value)}><option>9600</option><option>4800</option><option>19200</option><option>115200</option></Select></div>
            <div className="flex items-center gap-3"><Button onClick={() => void testarBalanca()} disabled={!serialDisponivel()}><Scale className="h-4 w-4" /> Conectar e testar</Button>{pesoTeste != null && <Badge tone="blue">{pesoTeste.toFixed(3)} kg</Badge>}</div>
            <Button onClick={() => void desconectarBalanca()} variant="danger">Desconectar balança</Button>
            <p className="text-[11px] text-slate-500">{serialDisponivel() ? 'Web Serial disponível neste navegador.' : 'Web Serial indisponível — use Chrome ou Edge.'} Na ausência de balança, digite o peso manualmente no PDV.</p>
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
