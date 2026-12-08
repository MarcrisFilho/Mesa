import {ChevronDown, ChevronUp, Image, PenLine, Plus, Trash2} from 'lucide-react'
import PrivateImage from '../PrivateImage'

export function SceneCover({scene, asset, onView, mediaScope}) {
  const Tag = onView ? 'button' : 'div'
  return (
    <Tag
      className="tt-scene-cover"
      {...(onView ? {type: 'button', onClick: onView, title: 'Visualizar ' + scene.name} : {})}
    >
      <PrivateImage
        asset={asset}
        compact
        mediaScope={mediaScope}
        variant="cover"
        alt=""
        draggable={false}
        loading={onView ? 'lazy' : 'eager'}
        fallback={
          <span className="tt-scene-placeholder">
            <Image size={27} strokeWidth={1.25} aria-hidden="true" />
          </span>
        }
      />
      <strong>{scene?.name ?? 'Nenhuma cena ativa'}</strong>
    </Tag>
  )
}

export function SceneList({
  scenes,
  sceneId,
  assets,
  campaignId,
  busy,
  onView,
  onActivate,
  onEdit,
  onDelete,
  onReorder,
  onCreate,
}) {
  return (
    <>
      <div className="tt-scene-heading">
        <h2>Cenas</h2>
        <button type="button" className="tt-new-scene" disabled={busy} onClick={onCreate}>
          <Plus size={15} /> Nova cena
        </button>
      </div>
      <div className="tt-scene-list">
        {scenes.map((item, index) => {
          const active = item.status === 'active'
          return (
            <article
              key={item.id}
              className={'tt-scene-card' + (active ? ' is-active' : '') + (item.id === sceneId ? ' is-viewed' : '')}
            >
              <SceneCover
                mediaScope={'campaign:' + campaignId + ':scene:' + item.id}
                scene={item}
                asset={assets[item.cover_asset_id]}
                onView={() => onView(item.id)}
              />
              <div className="tt-scene-actions">
                {active ? (
                  <span className="tt-scene-active">Cena atual</span>
                ) : (
                  <button className="tt-activate" type="button" disabled={busy} onClick={() => onActivate(item)}>
                    Definir como atual
                  </button>
                )}
                <div className="tt-scene-icons">
                  <button
                    type="button"
                    title="Subir cena"
                    aria-label={'Subir ' + item.name}
                    disabled={busy || index === 0}
                    onClick={() => onReorder(item, scenes[index - 1])}
                  >
                    <ChevronUp size={15} />
                  </button>
                  <button
                    type="button"
                    title="Descer cena"
                    aria-label={'Descer ' + item.name}
                    disabled={busy || index === scenes.length - 1}
                    onClick={() => onReorder(item, scenes[index + 1])}
                  >
                    <ChevronDown size={15} />
                  </button>
                  <button
                    type="button"
                    title="Editar cena"
                    aria-label={'Editar ' + item.name}
                    disabled={busy}
                    onClick={() => onEdit(item)}
                  >
                    <PenLine size={14} />
                  </button>
                  <button
                    className="tt-scene-trash"
                    type="button"
                    title="Excluir cena"
                    aria-label={'Excluir ' + item.name}
                    disabled={busy}
                    onClick={() => onDelete(item)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            </article>
          )
        })}
      </div>
      {!scenes.length && <p>Nenhuma cena cadastrada.</p>}
    </>
  )
}
