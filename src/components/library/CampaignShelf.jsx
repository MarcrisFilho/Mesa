import {Link} from 'react-router-dom'
import PrivateImage from '../PrivateImage'
import {shortDate} from '../../lib/utils'

const rules = campaign => (campaign.rule_pack === 'base_survival' ? 'Base + Sobrevivendo ao Horror' : 'Livro básico')

function Cover({campaign, asset, eager}) {
  return (
    <div className="campaign-art" aria-hidden="true">
      <PrivateImage
        asset={asset}
        compact
        mediaScope={'campaign:' + campaign.id}
        variant="cover"
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : undefined}
        fallback={<span>{campaign.name.slice(0, 1).toLocaleUpperCase('pt-BR')}</span>}
      />
    </div>
  )
}
const Archived = ({campaign}) => (campaign.status === 'archived' ? <span className="tag">Arquivada</span> : null)

/* Uma campanha em destaque e as outras em linhas: sem grade de cartões iguais. */
export function CampaignFeature({campaign, asset}) {
  return (
    <article className="campaign-feature">
      <Cover campaign={campaign} asset={asset} eager />
      <div>
        <h2>
          <Link to={`/campanhas/${campaign.id}`}>{campaign.name}</Link>
        </h2>
        {campaign.description && <p>{campaign.description}</p>}
        <p className="campaign-meta">
          {rules(campaign)} <i aria-hidden="true">/</i> Criada em {shortDate(campaign.created_at)}{' '}
          <Archived campaign={campaign} />
        </p>
        <div className="btn-row">
          <Link className="btn btn-accent" to={`/campanhas/${campaign.id}`}>
            Abrir Central do Mestre
          </Link>
          <Link className="btn btn-outline" to={`/campanhas/${campaign.id}/tabletop`}>
            Abrir Tabletop
          </Link>
        </div>
      </div>
    </article>
  )
}

export function CampaignRows({campaigns, assets, player = false}) {
  if (!campaigns.length) return null
  return (
    <ul className="campaign-rows">
      {campaigns.map((campaign, index) => (
        <li key={campaign.id} className="campaign-row">
          <Link className="campaign-row-main" to={`/campanhas/${campaign.id}`}>
            <Cover campaign={campaign} asset={assets[campaign.id]} eager={index < 4} />
            <span className="campaign-row-text">
              <strong>{campaign.name}</strong>
              <span>
                {rules(campaign)} <Archived campaign={campaign} />
              </span>
            </span>
          </Link>
          <Link className={`btn ${player ? 'btn-accent' : 'btn-outline'}`} to={`/campanhas/${campaign.id}/tabletop`}>
            Abrir Tabletop
          </Link>
        </li>
      ))}
    </ul>
  )
}
