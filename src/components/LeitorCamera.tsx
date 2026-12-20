import { useEffect, useRef, useState } from 'react'
import { Camera, X } from 'lucide-react'

/**
 * Leitor de código de barras pela câmera (celular, tablet ou webcam).
 * Usa o leitor nativo do navegador quando existe (Android/Chrome) e,
 * senão, a biblioteca ZXing carregada só quando a câmera é aberta.
 */
export function LeitorCamera({ aberto, onLer, onFechar }: { aberto: boolean; onLer: (codigo: string) => void; onFechar: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    if (!aberto) return
    let ativo = true
    let stream: MediaStream | null = null
    let parar: (() => void) | null = null
    setErro('')

    const entregar = (codigo: string) => {
      if (!ativo || !codigo) return
      ativo = false
      try { navigator.vibrate?.(80) } catch { /* ignore */ }
      onLer(codigo)
    }

    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador não dá acesso à câmera.')
        const Nativo = (window as any).BarcodeDetector
        if (Nativo) {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
          if (!ativo || !video.current) return
          video.current.srcObject = stream
          await video.current.play()
          const detector = new Nativo({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'] })
          const loop = async () => {
            if (!ativo || !video.current) return
            try {
              const achados = await detector.detect(video.current)
              if (achados?.[0]?.rawValue) return entregar(String(achados[0].rawValue))
            } catch { /* quadro sem código */ }
            setTimeout(() => void loop(), 150)
          }
          void loop()
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser')
          if (!ativo || !video.current) return
          const leitor = new BrowserMultiFormatReader()
          const controles = await leitor.decodeFromConstraints(
            { video: { facingMode: 'environment' }, audio: false },
            video.current,
            (resultado) => { if (resultado) entregar(resultado.getText()) },
          )
          parar = () => controles.stop()
          if (!ativo) parar()
        }
      } catch (e: any) {
        if (ativo) setErro(e?.name === 'NotAllowedError' ? 'Permita o uso da câmera para ler o código.' : (e?.message || 'Não foi possível abrir a câmera.'))
      }
    })()

    return () => {
      ativo = false
      try { parar?.() } catch { /* ignore */ }
      stream?.getTracks().forEach((t) => t.stop())
      const v = video.current
      if (v?.srcObject) {
        ;(v.srcObject as MediaStream).getTracks?.().forEach((t) => t.stop())
        v.srcObject = null
      }
    }
  }, [aberto, onLer])

  if (!aberto) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#0c0f15]">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <span className="flex items-center gap-2 text-sm font-semibold text-white"><Camera className="h-4 w-4 text-brand-400" /> Aponte para o código de barras</span>
          <button className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10" onClick={onFechar}><X className="h-5 w-5" /></button>
        </div>
        <div className="relative aspect-[4/3] bg-black">
          <video ref={video} className="h-full w-full object-cover" muted playsInline />
          <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80 shadow-[0_0_12px_rgba(239,68,68,.9)]" />
        </div>
        {erro && <p className="px-4 py-3 text-sm text-red-300">{erro}</p>}
        <p className="px-4 py-3 text-[11px] text-slate-500">Funciona no celular, tablet ou webcam. A câmera precisa de permissão do navegador.</p>
      </div>
    </div>
  )
}
