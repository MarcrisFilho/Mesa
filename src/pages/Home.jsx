import {ArrowUpRight, BookOpen, Shield, Swords, UserRound, Zap} from 'lucide-react'
import DiceGlyph from '../components/character/DiceGlyph.jsx'
import {Link} from 'react-router-dom'
import {useAuth} from '../context/AuthContext'
import {Brand, Tag} from '../components/UI'

export default function Home() {
  const {user} = useAuth()
  return (
    <div className="landing">
      <header className="landing-nav">
        <Brand />
        <div className="landing-nav-right">
          <span className="nav-version">ALFA 0.1</span>
          {user ? (
            <Link className="btn btn-accent" to="/app?modo=jogador">
              Abrir painel <ArrowUpRight size={16} />
            </Link>
          ) : (
            <Link className="btn btn-outline" to="/auth">
              Entrar
            </Link>
          )}
        </div>
      </header>
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">
            <span className="online-dot" /> SUA MESA. SUAS REGRAS. SUA HISTÓRIA.
          </div>
          <h1>
            As melhores histórias
            <br />
            <em>não são contadas.</em>
            <br />
            São jogadas.
          </h1>
          <p>Personagens, campanhas e uma experiência de RPG pensada para quem vive cada sessão. Bem-vindo ao MESA.</p>
          <div className="hero-actions">
            <Link className="btn btn-accent btn-lg" to={user ? '/app?modo=jogador' : '/auth?modo=jogador'}>
              <UserRound size={18} /> {user ? 'Ir para jogador' : 'Entrar como jogador'}
            </Link>
            <Link className="btn btn-outline btn-lg" to={user ? '/app?modo=mestre' : '/auth?modo=mestre'}>
              <Swords size={18} /> {user ? 'Ir para mestre' : 'Entrar como mestre'}
            </Link>
          </div>
          <span className="hero-note">Uma conta. Duas perspectivas. Infinitas campanhas.</span>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="art-rings"></div>
          <div className="art-center">
            <div className="art-icon">
              <DiceGlyph sides={20} size={73} />
            </div>
            <div className="art-title">MESA</div>
            <div className="art-subtitle">DÊ VIDA AO IMPOSSÍVEL</div>
          </div>
          <span className="art-corner a1">01 / PERSONAGENS</span>
          <span className="art-corner a2">02 / CAMPANHAS</span>
          <span className="art-corner a3">03 / HISTÓRIAS</span>
        </div>
      </section>
      <section className="features">
        <article>
          <BookOpen size={24} />
          <h3>Seus personagens</h3>
          <p>Crie e organize personagens pessoais. Envie uma cópia para cada campanha sem perder o original.</p>
        </article>
        <article>
          <Shield size={24} />
          <h3>O mestre no comando</h3>
          <p>Gerencie campanhas e fichas vinculadas, com acesso restrito ao conteúdo permitido.</p>
        </article>
        <article>
          <Zap size={24} />
          <h3>Um mundo em construção</h3>
          <p>O tabletop e os tokens inteligentes chegarão nas próximas etapas do desenvolvimento.</p>
        </article>
      </section>
      <footer className="landing-footer">
        <Brand />
        <span>Feito para jogar. Feito para evoluir.</span>
        <Tag>PROJETO INDEPENDENTE</Tag>
      </footer>
    </div>
  )
}
