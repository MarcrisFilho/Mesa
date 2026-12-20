import {Link} from 'react-router-dom'
import {useEffect, useRef} from 'react'
import {ChevronRight, LoaderCircle, ShieldCheck} from 'lucide-react'
import DiceGlyph from './character/DiceGlyph.jsx'

export function Brand({to = '/', variant = 'original'}) {
  if (variant === 'header')
    return (
      <Link to={to} className="brand brand-header" aria-label="MESA, início">
        <img src="/assets/branding/mesa-logo-header-v1.webp" alt="MESA" width="117" height="60" decoding="async" />
      </Link>
    )
  return (
    <Link to={to} className="brand brand-original" aria-label="MESA, início">
      <img
        src="/assets/branding/mesa-logo-original-376-v1.webp"
        srcSet="/assets/branding/mesa-logo-original-376-v1.webp 376w, /assets/branding/mesa-logo-original-v1.webp 751w"
        sizes="(max-width: 700px) 80vw, 376px"
        width="376"
        height="205"
        alt="MESA"
        decoding="async"
      />
    </Link>
  )
}
export function Spinner({text = 'Carregando...'}) {
  return (
    <div className="waiting" role="status">
      <LoaderCircle className="spinner-icon" size={22} />
      <span>{text}</span>
    </div>
  )
}

export function modalPortalTarget() {
  return document.activeElement?.closest('dialog[open]') ?? document.body
}
export function Modal({children, onClose, ariaLabel = 'Editar ficha de campanha', className = ''}) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    const previous = document.activeElement
    dialog.showModal()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = overflow
      previous?.focus()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={`modal-overlay ${className}`.trim()}
      aria-label={ariaLabel}
      onCancel={e => {
        e.preventDefault()
        onClose()
      }}
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {children}
    </dialog>
  )
}
export function Empty({icon: Icon = DiceGlyph, title, description, action}) {
  return (
    <div className="empty">
      <Icon size={35} strokeWidth={1.5} />
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  )
}
/* Falha de carga: o que houve e como tentar de novo, sem perder a tela. */
export function LoadError({message, onRetry}) {
  return (
    <div className="notice notice-error load-error" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="btn btn-outline" onClick={onRetry}>
          Tentar novamente
        </button>
      )}
    </div>
  )
}
export function Tag({children, accent = false}) {
  return <span className={`tag ${accent ? 'tag-accent' : ''}`}>{children}</span>
}
export function SectionHeading({eyebrow, title, description, action}) {
  return (
    <div className="section-head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  )
}
export function SecureNote() {
  return (
    <p className="secure-note">
      <ShieldCheck size={15} /> Sessão protegida pelas permissões do banco de dados.
    </p>
  )
}
export function InlineAction({to, children}) {
  return (
    <Link className="inline-link" to={to}>
      {children}
      <ChevronRight size={15} />
    </Link>
  )
}

// Paleta própria do MESA; só aplicar quando o conteúdo possuir contexto elemental.
export function ElementTag({element}) {
  const names = {morte: 'Morte', sangue: 'Sangue', conhecimento: 'Conhecimento', energia: 'Energia', medo: 'Medo'}
  if (!names[element]) return null
  return (
    <span className={`element-tag element-${element}`}>
      <span aria-hidden="true">{element === 'morte' ? '◈' : '◇'}</span>
      {names[element]}
    </span>
  )
}
