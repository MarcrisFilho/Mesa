import {BookOpen, MousePointer2, Trash2, UserPlus} from 'lucide-react'
import {tokenGallery, tokenDefaultId, isDown} from '../../domain/rules/character-token.js'

export default function MyCharacterPanel({
  members,
  tokens,
  entities,
  scene,
  busy,
  onOpenSheet,
  onSelectToken,
  onRemoveToken,
  onAddToken,
  onChooseToken,
  availableKeys,
  variants,
  onChooseVariant,
}) {
  return (
    <section className="tt-my-character" aria-label="Meu personagem">
      {members.map(member => {
        const token = tokens.find(item => item.campaign_character_id === member.link_id)
        const sheet = entities.find(item => item.id === member.link_id)?.sheet_data
        const gallery = tokenGallery(sheet, availableKeys)
        const down = isDown(sheet)
        const preference = sheet?.modules?.token_state_v1?.active_id
        const activeId = gallery.some(item => item.id === preference)
          ? preference
          : tokenDefaultId(sheet, availableKeys)
        const campaignVariants = (variants ?? []).filter(
          row => row.link_id === member.link_id && row.kind === 'variant' && row.available
        )
        return (
          <article className={`tt-my-row${down ? ' is-down' : ''}`} key={member.link_id}>
            <div className="tt-my-identity">
              <strong title={member.name}>{member.name}</strong>
              <span className={`tt-my-status${token ? ' is-on' : ''}`}>{token ? 'Na cena' : 'Fora da cena'}</span>
            </div>
            {down && <span className="tt-my-down">Caído / Morrendo</span>}
            <div className="tt-my-actions">
              <button type="button" className="tt-my-primary" onClick={() => onOpenSheet(member.link_id)}>
                <BookOpen size={16} /> Abrir ficha
              </button>
              {scene?.status === 'active' &&
                (token ? (
                  <>
                    <button type="button" onClick={() => onSelectToken(token)}>
                      <MousePointer2 size={16} /> Selecionar token
                    </button>
                    <button
                      type="button"
                      className="tt-my-danger"
                      disabled={busy}
                      onClick={() => onRemoveToken(member, token)}
                    >
                      <Trash2 size={16} /> Remover da cena
                    </button>
                  </>
                ) : (
                  <button type="button" disabled={busy} onClick={() => onAddToken(member)}>
                    <UserPlus size={16} /> Adicionar à cena
                  </button>
                ))}
            </div>
            {!!(gallery.length + campaignVariants.length) && (
              <div className="tt-my-variations" role="group" aria-label={`Variações de ${member.name}`}>
                <div className="tt-my-variations-title">Aparências</div>
                <div className="tt-my-variations-list">
                  {gallery.map(item => (
                    <button
                      type="button"
                      key={item.id}
                      className={activeId === item.id && !down ? 'is-active' : ''}
                      aria-pressed={activeId === item.id && !down}
                      disabled={!token || busy || down || activeId === item.id}
                      onClick={() => onChooseToken(token, item.id)}
                    >
                      {item.name}
                    </button>
                  ))}
                  {campaignVariants.map(item => (
                    <button
                      type="button"
                      key={item.id}
                      className={item.active && !down ? 'is-active' : ''}
                      aria-pressed={item.active && !down}
                      disabled={!token || busy || down || item.active}
                      onClick={() => onChooseVariant(item)}
                    >
                      {item.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </article>
        )
      })}
      {!members.length && <p className="tt-player-scene">Vincule sua ficha à campanha para controlar seu token.</p>}
    </section>
  )
}
