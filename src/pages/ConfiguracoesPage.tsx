import { useEffect, useState } from 'react'
import { CheckCircle2, LoaderCircle, Printer, Save, Scale, ShieldCheck, Store, Wifi } from 'lucide-react'
import { useDados } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/data'
import { SUPABASE_CONFIGURADO } from '../lib/supabase'
import { baixarTxt, gerarEscPos, imprimirBluetooth, imprimirNavegador, imprimirWebUSB, type CupomDados } from '../lib/cupom'
import { conectarBalanca, desconectarBalanca, serialDisponivel } from '../lib/balanca'
import { fiscalConfigurada } from '../lib/fiscal'
import { EmDesenvolvimento } from '../components/EmDesenvolvimento'
import { Badge, Button, Card, CardBody, CardHeader, Input, Label, PageHeader, Select } from '../components/ui'
import { num } from '../lib/utils'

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

  const cupomTeste: CupomDados = {
    cupom: 'P7M-TESTE',
    data: new Date().toLocaleString('pt-BR'),
    empresa: { nome: String(form.nome_fantasia || 'P7Mercatto'), cnpj: String(form.cnpj || ''), endereco: String(form.endereco || ''), telefone: String(form.telefone || '') },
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
        await imprimirWebUSB(gerarEscPos(cupomTeste), parseInt(String(form.vendor_id || ''), 16) || undefined, parseInt(String(form.product_id || ''), 16) || undefined)
      } else if (tipo === 'bluetooth') {
        await imprimirBluetooth(gerarEscPos(cupomTeste))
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

  return (
    <>
      <PageHeader titulo="Configurações" sub="Empresa, impressora, balança e integrações" acao={<Button variant="primary" disabled={salvando} onClick={() => void salvar()}>{salvando ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Salvar configurações</Button>} />
      {mensagem && <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"><CheckCircle2 className="h-4 w-4" />{mensagem}</div>}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader titulo="Dados da empresa" sub="Aparecem no cabeçalho do cupom" />
          <CardBody className="space-y-3">
            <div><Label>Nome fantasia</Label><Input value={form.nome_fantasia || ''} onChange={(e) => set('nome_fantasia', e.target.value)} placeholder="Mercado do Bairro" /></div>
            <div><Label>CNPJ</Label><Input value={form.cnpj || ''} onChange={(e) => set('cnpj', e.target.value)} placeholder="00.000.000/0001-00" /></div>
            <div><Label>Endereço</Label><Input value={form.endereco || ''} onChange={(e) => set('endereco', e.target.value)} /></div>
            <div><Label>Telefone</Label><Input value={form.telefone || ''} onChange={(e) => set('telefone', e.target.value)} /></div>
            <div><Label>Mensagem do cupom</Label><Input value={form.mensagem_cupom || ''} onChange={(e) => set('mensagem_cupom', e.target.value)} /></div>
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
