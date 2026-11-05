import { Link } from 'react-router-dom'
import { ChevronRight, Dices, LoaderCircle, ShieldCheck } from 'lucide-react'

export function Brand({ to = '/' }) {
  return <Link to={to} className="brand" aria-label="MESA, início"><span className="brand-mark"><Dices size={19}/></span><span>MESA<span className="brand-period">.</span></span></Link>
}
export function Spinner({ text = 'Carregando...' }) {
  return <div className="waiting"><LoaderCircle className="spinner-icon" size={22}/><span>{text}</span></div>
}
export function Empty({ icon: Icon = Dices, title, description, action }) {
  return <div className="empty"><Icon size={35} strokeWidth={1.5}/><h3>{title}</h3><p>{description}</p>{action}</div>
}
export function Tag({ children, accent = false }) { return <span className={`tag ${accent ? 'tag-accent' : ''}`}>{children}</span> }
export function SectionHeading({ eyebrow, title, description, action }) {
  return <div className="section-head"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{description && <p>{description}</p>}</div>{action}</div>
}
export function SecureNote() { return <p className="secure-note"><ShieldCheck size={15}/> Sessão protegida pelas permissões do banco de dados.</p> }
export function InlineAction({ to, children }) {return <Link className="inline-link" to={to}>{children}<ChevronRight size={15}/></Link>}
