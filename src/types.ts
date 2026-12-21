import type { Precificacao } from './lib/precificacao'

export type Produto = {
  id: string
  nome: string
  codigo: string
  codigo_barras: string
  descricao: string
  categoria: string
  unidade: string
  unidade_venda: string
  pesavel: boolean
  preco_custo: number
  preco_venda: number
  custo_medio: number
  estoque_minimo: number
  quantidade_sistema: number
  validade: string | null
  fornecedor: string
  ativo: boolean
  localizacao: string
  created_at?: string
  /** Total da empresa (todas as filiais). Só difere de quantidade_sistema quando uma filial está escolhida. */
  quantidade_total?: number
}

export type Lancamento = {
  id: string
  empresa_id: string
  created_at: string
  data: string
  categoria: string
  descricao: string
  valor: number
  meio_transacao: string
  forma_pagamento: string
  tipo_movimento: string
  operador: string
  venda_id: string | null
  cliente_id: string | null
  filial_id: string | null
}

export type Entrada = {
  id: string
  sku_id: string
  quantidade: number
  custo_unitario: number
  custo_total: number
  fornecedor: string
  nota_fiscal: string
  data_entrada: string
  validade: string | null
  tipo_entrada: string
  created_at: string
  filial_id?: string | null
}

export type Saida = {
  id: string
  sku_id: string
  quantidade: number
  preco_unitario: number
  custo_total: number
  destino: string
  observacao: string
  data_saida: string
  tipo_saida: string
  venda_id: string | null
  created_at: string
  filial_id?: string | null
}

export type Venda = {
  id: string
  cupom: string
  cliente_id: string | null
  cliente_nome: string
  subtotal: number
  desconto: number
  total: number
  custo_total: number
  forma_pagamento: string
  pagamentos: Array<{ forma: string; valor: number }>
  status: string
  operador: string
  created_at: string
  filial_id: string | null
}

export type Cliente = {
  id: string
  nome: string
  telefone: string
  email: string
  cnpj: string
  endereco: string
  cidade: string
  estado: string
  cep: string
  observacoes: string
}

export type Filial = {
  id: string
  nome: string
  endereco: string
  telefone: string
  ativo: boolean
}

export type Fornecedor = {
  id: string
  nome: string
  cnpj: string
  telefone: string
  email: string
  endereco: string
  cidade: string
  observacoes: string
  ativo: boolean
}

export type ConfigMercatto = {
  nome_fantasia?: string
  cnpj?: string
  endereco?: string
  telefone?: string
  mensagem_cupom?: string
  impressora?: string
  largura_cupom?: number
  balanca_porta?: number
  balanca_baud?: number
  fiscal_habilitado?: boolean
  fiscal_provedor?: string
  fiscal_chave?: string
  /** Impostos, taxas e margem para sugerir o preço de venda (lib/precificacao.ts). */
  precificacao?: Precificacao
  [key: string]: unknown
}

/** Liberação do app para a empresa (empresa_apps, controlada pelo ADM da P7Store). */
export type Assinatura = { liberado: boolean; ativo: boolean; expira_em: string | null }

export type Dados = {
  /** undefined = banco ainda não informa (não bloqueia). */
  assinatura?: Assinatura
  empresa: Record<string, any> | null
  produtos: Produto[]
  entradas: Entrada[]
  saidas: Saida[]
  vendas: Venda[]
  lancamentos: Lancamento[]
  clientes: Cliente[]
  fornecedores: Fornecedor[]
  config: ConfigMercatto
}

export type ItemCarrinho = {
  id: string
  nome: string
  codigo: string
  quantidade: number
  preco_unitario: number
  unidade: string
  pesavel: boolean
  subtotal: number
}

export type Pagamento = { forma: string; valor: number }

export const VAZIO: Dados = {
  empresa: null,
  produtos: [],
  entradas: [],
  saidas: [],
  vendas: [],
  lancamentos: [],
  clientes: [],
  fornecedores: [],
  config: {},
}
