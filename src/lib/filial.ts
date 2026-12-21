/**
 * Filial (loja / ponto de venda) DESTA máquina.
 *
 * Quem define a filial é o computador ou celular do caixa, não a conta: o operador
 * entra com a própria conta em qualquer loja. A escolha fica salva no aparelho e vai
 * em toda chamada ao banco no cabeçalho x-filial-id (o banco grava a filial sozinho).
 */

/** Valor guardado quando o gerente quer ver todas as filiais juntas (só consulta). */
export const TODAS = 'todas'

const chave = (empresaId: string) => `p7mercatto_filial_${empresaId}`

export function lerFilialMaquina(empresaId: string): string {
  if (!empresaId) return ''
  try { return localStorage.getItem(chave(empresaId)) || '' } catch { return '' }
}

export function gravarFilialMaquina(empresaId: string, filialId: string) {
  if (!empresaId) return
  try {
    if (filialId) localStorage.setItem(chave(empresaId), filialId)
    else localStorage.removeItem(chave(empresaId))
  } catch { /* navegador sem armazenamento: vale só nesta aba */ }
}

let empresaTemFiliais = false
let filialAtiva = ''

/** Atualizado pelo DataContext a cada carga. */
export function definirFilialAtiva(temFiliais: boolean, filialId: string) {
  empresaTemFiliais = temFiliais
  filialAtiva = filialId && filialId !== TODAS ? filialId : ''
}

/** Id enviado no cabeçalho (vazio = sem filial). */
export function filialDoCabecalho(): string {
  return empresaTemFiliais ? filialAtiva : ''
}

/** Vendas, entradas, saídas e caixa precisam saber em qual loja aconteceram. */
export function exigirFilial() {
  if (empresaTemFiliais && !filialAtiva) {
    throw new Error('Escolha no topo da tela em qual filial esta máquina está antes de registrar movimentos.')
  }
}

export function temFiliais(): boolean {
  return empresaTemFiliais
}
