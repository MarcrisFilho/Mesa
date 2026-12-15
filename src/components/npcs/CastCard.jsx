import {UserRound} from 'lucide-react'
import PrivateImage from '../PrivateImage'

// Barras de PV, PE e SAN. Valores ausentes aparecem como travessão.
export function CastResources({stats}) {
  if (!stats?.length) return null
  return (
    <div className="cast-resources">
      {stats.map(([key, label, current, max]) => {
        const known = Number.isFinite(Number(current)) && Number.isFinite(Number(max)) && Number(max) > 0
        const ratio = known ? Math.max(0, Math.min(1, Number(current) / Number(max))) : 0
        return (
          <div key={key} className={'cast-resource cast-resource-' + key}>
            <span className="cast-resource-label">{label}</span>
            <span className="cast-resource-track" aria-hidden="true">
              <span style={{'--fill': ratio}} />
            </span>
            <span className="cast-resource-value">
              {current ?? '—'}/{max ?? '—'}
            </span>
          </div>
        )
      })}
    </div>
  )
}

export function CastPortrait({asset, mediaScope, name, token, tokenScope, pendingBlob, onPreviewLoaded}) {
  const initial = (name ?? '?').trim().slice(0, 1).toLocaleUpperCase('pt-BR') || '?'
  return (
    <span className="cast-portrait">
      {asset || pendingBlob ? (
        <PrivateImage
          asset={asset}
          compact
          mediaScope={mediaScope}
          variant="portrait"
          loading="lazy"
          alt=""
          pendingBlob={pendingBlob}
          onPreviewLoaded={onPreviewLoaded}
          fallback={<span className="cast-portrait-initial">{initial}</span>}
        />
      ) : (
        <span className="cast-portrait-initial" aria-hidden="true">
          {initial || <UserRound size={22} />}
        </span>
      )}
      {token && (
        <span className="cast-portrait-token" title="Token do tabletop">
          <PrivateImage
            asset={token}
            compact
            mediaScope={tokenScope ?? mediaScope}
            variant="token"
            loading="lazy"
            alt=""
            fallback={null}
          />
        </span>
      )}
    </span>
  )
}

export default function CastCard({portrait, title, badge, meta, children, actions, tone = 'player'}) {
  return (
    <article className={'cast-card cast-card-' + tone}>
      {portrait}
      <div className="cast-card-body">
        <header className="cast-card-head">
          <strong title={title}>{title}</strong>
          {badge && <span className="cast-badge">{badge}</span>}
        </header>
        {meta && <div className="cast-card-meta">{meta}</div>}
        {children}
        {actions && <div className="cast-card-actions">{actions}</div>}
      </div>
    </article>
  )
}
