import {useState} from 'react'
import {Link} from 'react-router-dom'
import PrivateImage from '../PrivateImage'

const rules = campaign =>
  campaign.rule_pack === 'base_survival' ? 'Base + Sobrevivendo ao Horror' : 'Ordem Paranormal'
const status = campaign => (campaign.status === 'archived' ? 'Arquivada' : 'Em andamento')

/*
 * Capa editorial: aparece enquanto a arte chega e fica no lugar dela se não houver capa.
 * Nunca uma letra solta e nunca a arte de outra campanha.
 */
function EditorialCover({campaign}) {
  return (
    <span className="campaign-editorial" aria-hidden="true">
      <span className="campaign-editorial-kicker">{rules(campaign)}</span>
      <span className="campaign-editorial-title">{campaign.name}</span>
      <span className="campaign-editorial-tape" />
    </span>
  )
}

/* Pôster inteiro (contain) sobre um fundo desfocado da mesma arte: sem cortar rostos nem o título. */
function Poster({campaign, asset, eager, variant = 'cover'}) {
  const [ready, setReady] = useState(false)
  return (
    <span className="campaign-poster" data-ready={ready} aria-hidden="true">
      <EditorialCover campaign={campaign} />
      {asset && (
        <>
          <PrivateImage
            asset={asset}
            mediaScope={'campaign:' + campaign.id}
            variant="cover"
            className="campaign-poster-backdrop"
            alt=""
            loading={eager ? 'eager' : 'lazy'}
          />
          <PrivateImage
            asset={asset}
            mediaScope={'campaign:' + campaign.id}
            variant={variant}
            className="campaign-poster-art"
            alt=""
            loading={eager ? 'eager' : 'lazy'}
            fetchPriority={eager ? 'high' : undefined}
            onLoad={() => setReady(true)}
          />
        </>
      )}
    </span>
  )
}

function Actions({campaign, player}) {
  return (
    <div className="btn-row">
      {player ? (
        <>
          <Link className="btn btn-accent" to={`/campanhas/${campaign.id}/tabletop`}>
            Entrar na mesa
          </Link>
          <Link className="btn btn-outline" to={`/campanhas/${campaign.id}`}>
            Ver campanha
          </Link>
        </>
      ) : (
        <>
          <Link className="btn btn-accent" to={`/campanhas/${campaign.id}`}>
            Abrir Central do Mestre
          </Link>
          <Link className="btn btn-outline" to={`/campanhas/${campaign.id}/tabletop`}>
            Abrir tabletop
          </Link>
        </>
      )}
    </div>
  )
}

/* Uma campanha: abertura de aventura. Título e sinopse ficam no HTML, fora do pôster. */
export function CampaignOpening({campaign, asset, player = false}) {
  return (
    <article className="campaign-opening">
      <div className="campaign-opening-text">
        <p className="campaign-kicker">
          {rules(campaign)} <i aria-hidden="true">/</i> {player ? 'Jogador' : 'Mestre'}
        </p>
        <h2>
          <Link to={`/campanhas/${campaign.id}`}>{campaign.name}</Link>
        </h2>
        {campaign.description && <p className="campaign-synopsis">{campaign.description}</p>}
        <p className="campaign-status">
          <span className={campaign.status === 'archived' ? 'tag' : 'campaign-live'}>{status(campaign)}</span>
        </p>
        <Actions campaign={campaign} player={player} />
      </div>
      <Poster campaign={campaign} asset={asset} eager variant="full" />
    </article>
  )
}

/* Várias campanhas: coleção com o mesmo tratamento, cada capa leva à campanha. */
export function CampaignCollection({campaigns, assets, player = false}) {
  if (!campaigns.length) return null
  return (
    <ul className="campaign-collection">
      {campaigns.map((campaign, index) => (
        <li key={campaign.id} className="campaign-card">
          <Link className="campaign-card-cover" to={`/campanhas/${campaign.id}`} aria-label={campaign.name}>
            <Poster campaign={campaign} asset={assets[campaign.id]} eager={index < 4} />
          </Link>
          <div className="campaign-card-text">
            <p className="campaign-kicker">
              {rules(campaign)} <i aria-hidden="true">/</i> {status(campaign)}
            </p>
            <h3>
              <Link to={`/campanhas/${campaign.id}`}>{campaign.name}</Link>
            </h3>
            {campaign.description && <p className="campaign-synopsis">{campaign.description}</p>}
            <Actions campaign={campaign} player={player} />
          </div>
        </li>
      ))}
    </ul>
  )
}

export function CampaignShelf({campaigns, assets, player = false}) {
  if (!campaigns.length) return null
  if (campaigns.length === 1)
    return <CampaignOpening campaign={campaigns[0]} asset={assets[campaigns[0].id]} player={player} />
  return <CampaignCollection campaigns={campaigns} assets={assets} player={player} />
}
