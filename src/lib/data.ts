import { supabase } from './supabase'
import { normalizarDados } from './calc'
import type { Dados, Filial } from '../types'
import { exigirFilial } from './filial'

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
    exigirFilial()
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
    exigirFilial()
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
    exigirFilial()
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
    exigirFilial()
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
    exigirFilial()
    return rpc('p7mercatto_inventario', {
      p_empresa: empresaId,
      p_itens: itens,
      p_observacao: observacao,
    })
  },

  fecharCaixa(empresaId: string, operador = '') {
    exigirFilial()
    return rpc('p7mercatto_fechar_caixa', {
      p_empresa: empresaId,
      p_operador: operador,
    })
  },

  receberFiado(empresaId: string, clienteId: string, valor: number, forma = 'dinheiro', operador = '') {
    exigirFilial()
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
    exigirFilial()
    return rpc<{ nota_id: string; itens: number; produtos_novos: number }>('p7mercatto_importar_nota', {
      p_empresa: empresaId,
      p_nota: nota,
      p_itens: itens,
      p_operador: operador,
    })
  },

  /** Filiais e estoque por filial. Sem a migration de filiais, devolve vazio (app segue como antes). */
  async carregarFiliais(empresaId: string): Promise<{ filiais: Filial[]; estoque: Array<{ filial_id: string; sku_id: string; quantidade: number }>; permitidas: string[] | null }> {
    try {
      const r = await rpc<any>('p7mercatto_filiais_carregar', { p_empresa: empresaId })
      const filiais: Filial[] = (Array.isArray(r?.filiais) ? r.filiais : []).map((f: any) => ({
        id: String(f.id), nome: String(f.nome || 'Filial'), endereco: String(f.endereco || ''),
        telefone: String(f.telefone || ''), ativo: f.ativo !== false,
      }))
      const estoque = (Array.isArray(r?.estoque) ? r.estoque : []).map((e: any) => ({
        filial_id: String(e.filial_id), sku_id: String(e.sku_id), quantidade: Number(e.quantidade) || 0,
      }))
      const permitidas = Array.isArray(r?.permitidas) ? r.permitidas.map(String) : null
      return { filiais, estoque, permitidas }
    } catch {
      return { filiais: [], estoque: [], permitidas: null }
    }
  },

  listarFuncionarios(empresaId: string) {
    return rpc<Array<{ id: string; nome: string; is_gerente: boolean; ativo: boolean; filiais: string[] }>>(
      'p7mercatto_funcionarios_listar', { p_empresa: empresaId },
    )
  },

  /** Lista vazia = funcionário liberado em todas as filiais. */
  salvarFuncionarioFiliais(empresaId: string, funcionarioId: string, filiais: string[]) {
    return rpc('p7mercatto_funcionario_filiais_salvar', { p_empresa: empresaId, p_funcionario: funcionarioId, p_filiais: filiais })
  },

  salvarFilial(empresaId: string, dados: Record<string, any>) {
    return rpc('p7mercatto_salvar_filial', { p_empresa: empresaId, p_dados: dados })
  },

  transferir(empresaId: string, origem: string, destino: string, itens: unknown[], observacao = '') {
    return rpc('p7mercatto_transferir', {
      p_empresa: empresaId, p_origem: origem, p_destino: destino, p_itens: itens, p_observacao: observacao,
    })
  },

  salvarConfig(empresaId: string, dados: Record<string, any>) {
    return rpc('p7mercatto_config_salvar', { p_empresa: empresaId, p_dados: dados })
  },
}
