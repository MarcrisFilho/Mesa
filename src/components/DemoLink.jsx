import {useEffect, useRef} from 'react'
import {Link, useLocation} from 'react-router-dom'

/*
 * Acesso à demonstração pública. É só um link: nada da demonstração é baixado
 * antes do clique. Com `enabled={false}` volta ao estado desabilitado.
 */
export default function DemoLink({enabled = true, compact = false}) {
  // Quem sai da demonstração volta com o foco neste botão.
  const link = useRef(null),
    {state} = useLocation()
  useEffect(() => {
    if (state?.fromDemo) link.current?.focus({preventScroll: true})
  }, [state])
  if (!enabled)
    return (
      <button type="button" className={compact ? 'glass-action' : 'btn btn-outline btn-lg'} disabled>
        Visualização demo · Em breve
      </button>
    )
  if (compact)
    return (
      <Link className="glass-action" to="/demo">
        Visualização demo
      </Link>
    )
  return (
    <span className="demo-link">
      <Link ref={link} className="btn btn-outline btn-lg" to="/demo" aria-describedby="demo-nota">
        Visualização demo
      </Link>
      <small id="demo-nota">Sem cadastro</small>
    </span>
  )
}
