import {useEffect, useRef, useState} from 'react'
import {Link} from 'react-router-dom'
import {Brand} from '../components/UI'
import DemoLink from '../components/DemoLink'
import FolderStage from '../components/folder3d/FolderStage'
import Glass from '../components/glass/Glass'
import '../brand/screens/landing.css'

// Telas do próprio MESA com dados fictícios, capturadas por scripts/redesign-lab/scenes.mjs.
const scene = name => `/assets/pasta/cena-${name}-v1.webp`

/* Entrada pública. `signIn` já leva o destino pedido no link direto. */
export default function LandingPage({signIn}) {
  const [open, setOpen] = useState(false)
  const [live, setLive] = useState(false)
  const [docked, setDocked] = useState(false)
  const actions = useRef(null)

  // No computador o 3D chega em tempo ocioso; no celular, só quando a pessoa toca.
  useEffect(() => {
    if (!window.matchMedia('(min-width: 900px) and (pointer: fine)').matches) return
    const idle = window.requestIdleCallback ?? (run => setTimeout(run, 600))
    const cancel = window.cancelIdleCallback ?? clearTimeout
    const id = idle(() => setLive(true), {timeout: 2500})
    return () => cancel(id)
  }, [])
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) =>
      setDocked(!entry.isIntersecting && entry.boundingClientRect.top < 0)
    )
    observer.observe(actions.current)
    return () => observer.disconnect()
  }, [])
  function toggle() {
    setLive(true)
    setOpen(value => !value)
  }

  return (
    <div className="landing">
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>
      <header className="landing-top">
        <Brand variant="header" />
        <nav aria-label="Navegação da página inicial">
          <a href="#recursos">Recursos</a>
          <Link className="btn btn-outline" to={signIn}>
            Entrar
          </Link>
        </nav>
      </header>
      <main id="conteudo">
        <section className="landing-hero">
          <div className="landing-copy">
            <h1>
              Sua campanha, <em>em um só lugar.</em>
            </h1>
            <p>Crie personagens, organize pistas e jogue com seu grupo sem sair da mesa.</p>
            <div className="landing-actions" ref={actions}>
              <Link className="btn btn-accent btn-lg" to={signIn}>
                Entrar no MESA
              </Link>
              <DemoLink />
            </div>
          </div>
          <div className="landing-object">
            <FolderStage
              id="exemplo"
              name="Helena Duarte"
              role="Especialista · NEX 25%"
              open={open}
              live={live}
              priority
            />
            <Glass className="landing-folder-bar">
              <span>Personagem de exemplo</span>
              <button type="button" className="glass-action" aria-pressed={open} onClick={toggle}>
                {open ? 'Fechar pasta' : 'Abrir pasta'}
              </button>
            </Glass>
          </div>
        </section>

        <section className="landing-features" id="recursos" aria-labelledby="recursos-titulo">
          <h2 id="recursos-titulo">O que fica sobre a mesa</h2>
          <article className="landing-scene is-wide">
            <img
              src={scene('tabletop')}
              alt="Tabletop com o mapa do arquivo, os tokens dos jogadores e a equipe ao lado"
              width="1440"
              height="810"
              loading="lazy"
              decoding="async"
            />
            <div>
              <h3>Tabletop compartilhado</h3>
              <p>Mapa, tokens e iniciativa na mesma tela. O mestre decide o que cada jogador enxerga.</p>
            </div>
          </article>
          <article className="landing-scene">
            <img
              src={scene('ficha')}
              alt="Ficha de personagem com atributos, PV, PE, sanidade e perícias"
              width="1100"
              height="825"
              loading="lazy"
              decoding="async"
            />
            <div>
              <h3>Fichas que calculam</h3>
              <p>
                Atributos, perícias, rituais e inventário com rolagem direto da ficha. Cada alteração salva sozinha.
              </p>
            </div>
          </article>
          <article className="landing-scene is-flipped">
            <img
              src={scene('mural')}
              alt="Mural de investigação com pistas ligadas por fios"
              width="1100"
              height="825"
              loading="lazy"
              decoding="async"
            />
            <div>
              <h3>Mural de investigação</h3>
              <p>Pistas, fotos e anotações ligadas por fios. O grupo monta o caso junto, em tempo real.</p>
            </div>
          </article>
        </section>
      </main>
      <footer className="landing-foot">
        <span>MESA</span>
        <span>Grupo privado. Contas criadas pelo administrador.</span>
      </footer>
      <Glass className="landing-dock" data-shown={docked} inert={!docked}>
        <DemoLink compact />
        <Link className="glass-action is-primary" to={signIn}>
          Entrar no MESA
        </Link>
      </Glass>
    </div>
  )
}
