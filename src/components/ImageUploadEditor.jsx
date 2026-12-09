import {useEffect, useRef, useState} from 'react'
import {decodeImage, drawImageFrame, exportImage, imageFrame} from '../lib/image-processing'
import {imageProfile} from '../lib/image-profiles'
import './ImageUploadEditor.css'

const reset = {zoom: 1, x: 0, y: 0}

export default function ImageUploadEditor({
  profile = 'other',
  label = 'Selecionar imagem',
  disabled = false,
  onConfirm,
  onCancel,
  initialFile = null,
}) {
  const settings = imageProfile(profile)
  const [bitmap, setBitmap] = useState(null),
    [source, setSource] = useState(null),
    [mode, setMode] = useState(settings.mode),
    [view, setView] = useState(reset)
  const [phase, setPhase] = useState(''),
    [error, setError] = useState('')
  const busy = Boolean(phase)
  const dialog = useRef(null),
    preview = useRef(null),
    drag = useRef(null),
    preparedImage = useRef(null),
    mounted = useRef(false)
  const frame = bitmap ? imageFrame(bitmap.width, bitmap.height, profile, mode) : null

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      preparedImage.current = null
    }
  }, [])
  useEffect(() => () => bitmap?.close(), [bitmap])
  // Arquivo solto sobre a mesa: abre o enquadramento direto, sem escolher de novo.
  const chooseRef = useRef(null)
  chooseRef.current = choose
  useEffect(() => {
    if (initialFile) void chooseRef.current(initialFile)
  }, [initialFile])
  useEffect(() => {
    preparedImage.current = null
  }, [bitmap, profile, mode, view])
  useEffect(() => {
    if (!bitmap || !dialog.current) return
    dialog.current.showModal()
    return () => {
      if (dialog.current?.open) dialog.current.close()
    }
  }, [bitmap])
  useEffect(() => {
    if (!bitmap || !frame || !preview.current) return
    const scale = Math.min(900 / frame.width, 560 / frame.height)
    const width = Math.max(1, Math.round(frame.width * scale)),
      height = Math.max(1, Math.round(frame.height * scale))
    if (preview.current.width !== width) preview.current.width = width
    if (preview.current.height !== height) preview.current.height = height
    try {
      drawImageFrame(preview.current, bitmap, frame, view)
    } catch (cause) {
      setError(cause.message)
    }
  }, [bitmap, frame?.width, frame?.height, mode, view.x, view.y, view.zoom])

  async function choose(file) {
    if (!file) return
    setError('')
    setPhase('opening')
    try {
      const decoded = await decodeImage(file)
      if (!mounted.current) {
        decoded.close()
        return
      }
      try {
        imageFrame(decoded.width, decoded.height, profile, settings.mode)
      } catch (cause) {
        decoded.close()
        throw cause
      }
      setSource(file)
      setMode(settings.mode)
      setView(reset)
      setBitmap(decoded)
    } catch (cause) {
      if (mounted.current) setError(cause.message)
    } finally {
      if (mounted.current) setPhase('')
    }
  }
  function discardImage() {
    preparedImage.current = null
    setBitmap(null)
    setSource(null)
  }
  function cancel() {
    if (!busy) {
      discardImage()
      setError('')
      onCancel?.()
    }
  }
  async function confirm() {
    if (!bitmap || busy) return
    setPhase('processing')
    setError('')
    try {
      // Give the browser a paint before allocating the full-size canvas.
      await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)))
      if (!mounted.current) return
      const prepared = preparedImage.current ?? (await exportImage(bitmap, profile, mode, view, source))
      if (!mounted.current) return
      preparedImage.current = prepared
      setPhase('confirming')
      await onConfirm(prepared)
      if (mounted.current) discardImage()
    } catch (cause) {
      if (mounted.current) setError(cause.message)
    } finally {
      if (mounted.current) setPhase('')
    }
  }
  function startDrag(event) {
    if (!settings.adjustable || mode === 'free' || busy) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {pointer: event.pointerId, x: event.clientX, y: event.clientY, view}
  }
  function dragImage(event) {
    if (drag.current?.pointer !== event.pointerId || !frame) return
    const box = event.currentTarget.getBoundingClientRect()
    setView({
      ...drag.current.view,
      x: drag.current.view.x + ((event.clientX - drag.current.x) * frame.width) / box.width,
      y: drag.current.view.y + ((event.clientY - drag.current.y) * frame.height) / box.height,
    })
  }
  function endDrag(event) {
    if (drag.current?.pointer === event.pointerId) drag.current = null
  }

  return (
    <>
      <label className="btn btn-outline image-editor-trigger">
        {phase === 'opening' ? 'Abrindo imagem…' : label}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="visually-hidden"
          disabled={disabled || busy}
          onChange={event => {
            void choose(event.target.files?.[0])
            event.target.value = ''
          }}
        />
      </label>
      {error && !bitmap && (
        <small className="image-editor-error" role="alert">
          {error}
        </small>
      )}
      <dialog
        className="image-editor-dialog"
        ref={dialog}
        onCancel={event => {
          event.preventDefault()
          cancel()
        }}
        aria-label={'Enquadrar ' + settings.label}
      >
        {bitmap && frame && (
          <div className="image-editor-content">
            <header>
              <div>
                <span className="eyebrow">IMAGEM</span>
                <h2>Enquadrar {settings.label.toLocaleLowerCase()}</h2>
              </div>
              <button
                type="button"
                className="image-editor-close"
                aria-label="Cancelar edição"
                disabled={busy}
                onClick={cancel}
              >
                ×
              </button>
            </header>
            <div className="image-editor-preview" aria-label="Prévia do resultado exportado">
              <canvas
                ref={preview}
                onPointerDown={startDrag}
                onPointerMove={dragImage}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                style={{
                  touchAction: settings.adjustable ? 'none' : 'auto',
                  cursor: settings.adjustable ? 'grab' : 'default',
                }}
              />
            </div>
            {settings.adjustable ? (
              <div className="image-editor-controls">
                <label>
                  Enquadramento
                  <select
                    value={mode}
                    disabled={busy}
                    onChange={event => {
                      setMode(event.target.value)
                      setView(reset)
                    }}
                  >
                    <option value="cover">Preencher e recortar</option>
                    <option value="contain">Mostrar imagem inteira</option>
                  </select>
                </label>
                <label>
                  Zoom{' '}
                  <input
                    type="range"
                    min="1"
                    max="4"
                    step="0.05"
                    value={view.zoom}
                    disabled={busy}
                    onChange={event => setView(value => ({...value, zoom: Number(event.target.value)}))}
                  />
                </label>
                <p>Arraste a imagem para ajustar a posição. A área exibida corresponde ao arquivo final.</p>
              </div>
            ) : (
              <p className="image-editor-note">
                A imagem inteira será preservada. O tamanho será ajustado automaticamente.
              </p>
            )}
            {error && (
              <p className="notice notice-error" role="alert">
                {error}
              </p>
            )}
            <footer>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setView(reset)}>
                Ajustar automaticamente
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy}
                onClick={() => {
                  setMode(settings.mode)
                  setView(reset)
                }}
              >
                Restaurar
              </button>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={cancel}>
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-accent"
                disabled={busy}
                aria-live="polite"
                onClick={() => void confirm()}
              >
                {phase === 'processing' ? 'Preparando…' : phase === 'confirming' ? 'Confirmando…' : 'Usar imagem'}
              </button>
            </footer>
          </div>
        )}
      </dialog>
    </>
  )
}
