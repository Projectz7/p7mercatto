import { useEffect, useState } from 'react'
import { Copy, QrCode } from 'lucide-react'
import { payloadPix, qrPixDataUrl, type PixEmpresa } from '../lib/pix'
import { money } from '../lib/utils'
import { Button, Modal } from './ui'

/** QR Pix com o valor da venda para o cliente ler e pagar. */
export function PixQr({ pix, valor, onFechar }: { pix: PixEmpresa | null; valor: number | null; onFechar: () => void }) {
  const [img, setImg] = useState('')
  const [copiado, setCopiado] = useState(false)
  const payload = pix && valor && valor > 0 ? payloadPix(pix, valor) : ''

  useEffect(() => {
    setImg(''); setCopiado(false)
    if (!payload) return
    let ativo = true
    qrPixDataUrl(payload).then((u) => { if (ativo) setImg(u) }).catch(() => {})
    return () => { ativo = false }
  }, [payload])

  async function copiar() {
    try { await navigator.clipboard.writeText(payload); setCopiado(true) } catch { /* ignore */ }
  }

  return (
    <Modal aberto={valor != null} titulo="Pagamento com Pix" onFechar={onFechar}>
      {!pix ? (
        <div className="space-y-2 text-center text-sm text-slate-300">
          <QrCode className="mx-auto h-8 w-8 text-slate-500" />
          <p>A chave Pix da empresa ainda não foi cadastrada.</p>
          <p className="text-xs text-slate-500">Cadastre em P7Store → Configurações → Pix. Depois disso o QR aparece aqui com o valor da venda.</p>
        </div>
      ) : (
        <div className="space-y-3 text-center">
          <p className="text-xs uppercase tracking-wider text-slate-500">Valor</p>
          <p className="money text-3xl font-bold text-brand-400">{money(valor)}</p>
          <div className="mx-auto flex h-64 w-64 items-center justify-center rounded-2xl bg-white p-2">
            {img ? <img src={img} alt="QR Code Pix" className="h-full w-full" /> : <span className="text-xs text-slate-500">Gerando QR...</span>}
          </div>
          <p className="text-xs text-slate-400">{pix.recebedor} · chave {pix.chave}</p>
          <div className="flex justify-center gap-2">
            <Button onClick={() => void copiar()}><Copy className="h-4 w-4" /> {copiado ? 'Copiado!' : 'Copiar Pix copia e cola'}</Button>
            <Button variant="primary" onClick={onFechar}>Pronto</Button>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">Confira no app do banco que o Pix caiu antes de finalizar a venda.</p>
        </div>
      )}
    </Modal>
  )
}
