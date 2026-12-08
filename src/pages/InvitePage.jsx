import {Link, useNavigate, useParams} from 'react-router-dom'
import {ScrollText} from 'lucide-react'
import {Brand} from '../components/UI'
import CampaignInviteAcceptance from '../components/CampaignInviteAcceptance'

export default function InvitePage() {
  const {code} = useParams()
  const navigate = useNavigate()
  return (
    <div className="invite-screen">
      <header className="invite-header">
        <Brand />
        <Link to="/app?modo=jogador" className="inline-link">
          Meu painel →
        </Link>
      </header>
      <div className="invite-wrap">
        <div className="invite-seal">
          <ScrollText size={37} />
        </div>
        <div className="eyebrow">CONVITE DE CAMPANHA</div>
        <h1>Convite de campanha</h1>
        <CampaignInviteAcceptance code={code} onJoined={id => navigate(`/campanhas/${id}`, {replace: true})} />
        <div className="hero-note">MESA · acesso privado</div>
      </div>
    </div>
  )
}
