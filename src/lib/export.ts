/** Exportação de relatórios em CSV e XLSX (planilha). */

function csvCell(v: unknown): string {
  const s = String(v ?? '').replace(/"/g, '""')
  return `"${s}"`
}

export function baixarCSV(nome: string, linhas: unknown[][]): void {
  const conteudo = linhas.map((linha) => linha.map(csvCell).join(';')).join('\r\n')
  const blob = new Blob(['\ufeff' + conteudo], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${nome}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function baixarXLSX(nome: string, abas: Array<{ nome: string; linhas: unknown[][] }>): Promise<void> {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  for (const aba of abas) {
    const ws = XLSX.utils.aoa_to_sheet(aba.linhas)
    XLSX.utils.book_append_sheet(wb, ws, aba.nome.slice(0, 31))
  }
  XLSX.writeFile(wb, `${nome}.xlsx`)
}
