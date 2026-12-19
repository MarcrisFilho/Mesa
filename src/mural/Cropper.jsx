import {useEffect, useRef, useState} from 'react'
import {normalRect} from '../domain/mural-geometry.js'
import {Dialog} from './Dialog.jsx'
import {Field} from './Fields.jsx'
import {useMuralContext} from './context.js'

async function original(images, asset) {
  const release = images.hold(asset)
  try {
    for (let n = 0; n < 400 && !images.url(asset); n++) await new Promise(done => setTimeout(done, 50))
    const url = images.url(asset)
    if (!url) throw new Error('Não foi possível carregar a página.')
    return await createImageBitmap(await (await fetch(url)).blob())
  } finally {
    release()
  }
}

// Gera uma página NOVA, com pixels próprios. O trecho fora do recorte ou sob a tarja não
// existe no arquivo gerado, então não há o que descobrir nele.
export function Cropper({page, onSave, onClose}) {
  return page.asset_id ? (
    <ImageCropper page={page} onSave={onSave} onClose={onClose} />
  ) : (
    <TextCropper page={page} onSave={onSave} onClose={onClose} />
  )
}
function useSaving(onSave) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const save = async make => {
    setBusy(true)
    setError('')
    try {
      await onSave(await make())
    } catch (reason) {
      setError(reason.message)
      setBusy(false)
    }
  }
  return {busy, error, save}
}

function ImageCropper({page, onSave, onClose}) {
  const {images} = useMuralContext()
  const [bitmap, setBitmap] = useState(null)
  const [mode, setMode] = useState('crop')
  const [crop, setCrop] = useState(null)
  const [bars, setBars] = useState([])
  const [draft, setDraft] = useState(null)
  const [label, setLabel] = useState('')
  const {busy, error, save} = useSaving(onSave)
  const [failed, setFailed] = useState('')
  const canvas = useRef(null)
  useEffect(() => {
    let gone = false
    original(images, page.asset_id).then(
      image => !gone && setBitmap(image),
      reason => !gone && setFailed(reason.message)
    )
    return () => {
      gone = true
    }
  }, [images, page.asset_id])
  useEffect(() => {
    if (!bitmap) return
    const el = canvas.current
    el.width = bitmap.width
    el.height = bitmap.height
    const pen = el.getContext('2d')
    pen.drawImage(bitmap, 0, 0)
    pen.fillStyle = '#0b0b0b'
    for (const [x, y, w, h] of [...bars, ...(mode === 'bar' && draft ? [draft] : [])])
      pen.fillRect(x * el.width, y * el.height, w * el.width, h * el.height)
    const cut = mode === 'crop' && draft ? draft : crop
    if (!cut) return
    const [x, y, w, h] = [cut[0] * el.width, cut[1] * el.height, cut[2] * el.width, cut[3] * el.height]
    pen.fillStyle = 'rgb(11 11 11 / 72%)'
    pen.beginPath()
    pen.rect(0, 0, el.width, el.height)
    pen.rect(x, y, w, h)
    pen.fill('evenodd')
    pen.strokeStyle = '#d2564f'
    pen.lineWidth = Math.max(2, el.width / 400)
    pen.strokeRect(x, y, w, h)
  }, [bitmap, bars, crop, draft, mode])
  const down = event => {
    event.preventDefault()
    const el = canvas.current,
      box = el.getBoundingClientRect()
    el.setPointerCapture(event.pointerId)
    const at = e => ({x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height})
    const start = at(event)
    let rect = null
    const move = e => {
      rect = normalRect(start, at(e))
      setDraft(rect)
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      setDraft(null)
      if (!rect || rect[2] < 0.01 || rect[3] < 0.01) return
      if (mode === 'crop') setCrop(rect)
      else setBars(old => [...old, rect])
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  const make = () => {
    const [x, y, w, h] = crop ?? [0, 0, 1, 1]
    const out = document.createElement('canvas')
    out.width = Math.max(1, Math.round(w * bitmap.width))
    out.height = Math.max(1, Math.round(h * bitmap.height))
    const pen = out.getContext('2d')
    pen.drawImage(bitmap, -x * bitmap.width, -y * bitmap.height)
    pen.fillStyle = '#0b0b0b'
    for (const [bx, by, bw, bh] of bars)
      pen.fillRect(
        Math.floor((bx - x) * bitmap.width),
        Math.floor((by - y) * bitmap.height),
        Math.ceil(bw * bitmap.width) + 1,
        Math.ceil(bh * bitmap.height) + 1
      )
    return {canvas: out, origin: bars.length ? 'censored' : 'crop', source: page.id, side: page.side, label}
  }
  return (
    <Dialog title="Preparar versão para entregar" onClose={onClose} className="mural-cropper">
      <p className="mural-small">
        Recorte um trecho ou cubra com tarjas. O resultado vira uma página nova, sem o conteúdo retirado e sem o texto
        extraído. O original não muda.
      </p>
      <div className="mural-row">
        <button className="mural-button" aria-pressed={mode === 'crop'} onClick={() => setMode('crop')}>
          Recortar
        </button>
        <button className="mural-button" aria-pressed={mode === 'bar'} onClick={() => setMode('bar')}>
          Cobrir com tarja
        </button>
        <button
          className="mural-button"
          disabled={!crop && !bars.length}
          onClick={() => {
            if (mode === 'bar' && bars.length) setBars(bars.slice(0, -1))
            else if (crop) setCrop(null)
            else setBars([])
          }}
        >
          Desfazer
        </button>
      </div>
      <div className="mural-crop-area">
        {bitmap ? <canvas ref={canvas} onPointerDown={down} /> : <p>{failed || 'Carregando a página…'}</p>}
      </div>
      <footer>
        <Field label="Nome desta versão" value={label} limit={120} placeholder="Só a assinatura" onSave={setLabel} />
        {error && <p role="alert">{error}</p>}
        <button
          className="mural-button is-red"
          disabled={busy || !bitmap || (!crop && !bars.length)}
          onClick={() => save(make)}
        >
          {busy ? 'Guardando…' : 'Criar versão'}
        </button>
      </footer>
    </Dialog>
  )
}

function TextCropper({page, onSave, onClose}) {
  const [text, setText] = useState(page.body)
  const [censored, setCensored] = useState(false)
  const field = useRef(null)
  const {busy, error, save} = useSaving(onSave)
  const cut = run => {
    const {selectionStart: a, selectionEnd: b} = field.current
    if (a !== b) run(a, b)
  }
  return (
    <Dialog title="Preparar versão para entregar" onClose={onClose} className="mural-cropper">
      <p className="mural-small">
        Selecione um trecho do texto. O resultado vira uma página nova; o original não muda.
      </p>
      <div className="mural-row">
        <button className="mural-button" onClick={() => cut((a, b) => setText(text.slice(a, b)))}>
          Ficar só com a seleção
        </button>
        <button
          className="mural-button"
          onClick={() =>
            cut((a, b) => {
              // Tarja de tamanho fixo: o comprimento também é pista.
              setText(text.slice(0, a) + '█████' + text.slice(b))
              setCensored(true)
            })
          }
        >
          Cobrir a seleção
        </button>
        <button className="mural-button" onClick={() => (setText(page.body), setCensored(false))}>
          Voltar ao original
        </button>
      </div>
      <textarea ref={field} className="mural-crop-text" value={text} readOnly aria-label="Texto da página" />
      <footer>
        {error && <p role="alert">{error}</p>}
        <button
          className="mural-button is-red"
          disabled={busy || text === page.body || !text.trim()}
          onClick={() =>
            save(() => ({body: text, origin: censored ? 'censored' : 'crop', source: page.id, side: page.side}))
          }
        >
          {busy ? 'Guardando…' : 'Criar versão'}
        </button>
      </footer>
    </Dialog>
  )
}
