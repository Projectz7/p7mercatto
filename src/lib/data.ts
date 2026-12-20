import { supabase } from './supabase'
import { normalizarDados } from './calc'
import type { Dados } from '../types'

export async function rpc<T = any>(nome: string, args: Record<string, any> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(nome as any, args)
  if (error) throw new Error(error.message || 'Erro na operação')
  if (data && typeof data === 'object' && 'error' in (data as any)) {
    throw new Error(String((data as any).error))
  }
  return data as T
}

export const api = {
  async carregar(empresaId: string): Promise<Dados> {
    const raw = await rpc<any>('p7mercatto_carregar', { p_empresa: empresaId || null })
    return normalizarDados(raw)
  },

  salvarProduto(empresaId: string, dados: Record<string, any>) {
    return rpc('p7mercatto_salvar_produto', { p_empresa: empresaId, p_dados: dados })
  },

  excluirProduto(empresaId: string, id: string) {
    return rpc('p7mercatto_excluir_produto', { p_empresa: empresaId, p_id: id })
  },

  finalizarVenda(
    empresaId: string,
    carrinho: unknown[],
    pagamentos: unknown[],
    extras: { clienteId?: string; clienteNome?: string; desconto?: number; operador?: string } = {},
  ) {
    return rpc<{ id: string; cupom: string; total: number; subtotal: number; desconto: number; itens: number }>(
      'p7mercatto_finalizar_venda',
      {
        p_empresa: empresaId,
        p_carrinho: carrinho,
        p_pagamentos: pagamentos,
        p_cliente_id: extras.clienteId || null,
        p_cliente_nome: extras.clienteNome || '',
        p_desconto: extras.desconto || 0,
        p_operador: extras.operador || '',
      },
    )
  },

  cancelarVenda(empresaId: string, vendaId: string) {
    return rpc('p7mercatto_cancelar_venda', { p_empresa: empresaId, p_venda_id: vendaId })
  },

  entrada(
    empresaId: string,
    itens: unknown[],
    info: { fornecedor?: string; nota?: string; data?: string; observacao?: string } = {},
  ) {
    return rpc('p7mercatto_entrada', {
      p_empresa: empresaId,
      p_itens: itens,
      p_fornecedor: info.fornecedor || '',
      p_nota: info.nota || '',
      p_data: info.data || null,
      p_observacao: info.observacao || '',
    })
  },

  saida(
    empresaId: string,
    itens: unknown[],
    info: { destino?: string; tipo?: string; data?: string; observacao?: string } = {},
  ) {
    return rpc('p7mercatto_saida', {
      p_empresa: empresaId,
      p_itens: itens,
      p_destino: info.destino || '',
      p_tipo: info.tipo || 'perda',
      p_data: info.data || null,
      p_observacao: info.observacao || '',
    })
  },

  movimentoCaixa(
    empresaId: string,
    tipo: string,
    valor: number,
    forma = 'dinheiro',
    descricao = '',
    operador = '',
  ) {
    return rpc('p7mercatto_caixa_movimento', {
      p_empresa: empresaId,
      p_tipo: tipo,
      p_valor: valor,
      p_forma: forma,
      p_descricao: descricao,
      p_operador: operador,
    })
  },

  inventario(empresaId: string, itens: unknown[], observacao = '') {
    return rpc('p7mercatto_inventario', {
      p_empresa: empresaId,
      p_itens: itens,
      p_observacao: observacao,
    })
  },

  fecharCaixa(empresaId: string, operador = '') {
    return rpc('p7mercatto_fechar_caixa', {
      p_empresa: empresaId,
      p_operador: operador,
    })
  },

  receberFiado(empresaId: string, clienteId: string, valor: number, forma = 'dinheiro', operador = '') {
    return rpc('p7mercatto_receber_fiado', {
      p_empresa: empresaId,
      p_cliente_id: clienteId,
      p_valor: valor,
      p_forma: forma,
      p_operador: operador,
    })
  },

  salvarCliente(empresaId: string, dados: Record<string, any>) {
    return rpc('p7mercatto_salvar_cliente', { p_empresa: empresaId, p_dados: dados })
  },

  salvarFornecedor(empresaId: string, dados: Record<string, any>) {
    return rpc('p7mercatto_salvar_fornecedor', { p_empresa: empresaId, p_dados: dados })
  },

  excluirFornecedor(empresaId: string, id: string) {
    return rpc('p7mercatto_excluir_fornecedor', { p_empresa: empresaId, p_id: id })
  },

  notaVinculos(empresaId: string, cnpj: string, identificador: string) {
    return rpc<{ ja_importada: { em: string; operador: string } | null; vinculos: Array<{ codigo_fornecedor: string; sku_id: string; fator: number }> }>(
      'p7mercatto_nota_vinculos',
      { p_empresa: empresaId, p_cnpj: cnpj || '', p_identificador: identificador || '' },
    )
  },

  importarNota(empresaId: string, nota: Record<string, unknown>, itens: unknown[], operador = '') {
    return rpc<{ nota_id: string; itens: number; produtos_novos: number }>('p7mercatto_importar_nota', {
      p_empresa: empresaId,
      p_nota: nota,
      p_itens: itens,
      p_operador: operador,
    })
  },

  salvarConfig(empresaId: string, dados: Record<string, any>) {
    return rpc('p7mercatto_config_salvar', { p_empresa: empresaId, p_dados: dados })
  },
}
