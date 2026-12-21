import {useState} from 'react'
import {BookOpen, Crosshair, Frame, Settings, Trash2, X} from 'lucide-react'
import {KIND_LABEL, LINK_KIND, canEdit, itemTitle} from '../domain/mural-state.js'
import {Comments} from './Comments.jsx'
import {Check, Choice, Field, Inks} from './Fields.jsx'
import {Timeline} from './Timeline.jsx'
import {COVER, FORMATTED, HYPOTHESIS_STATES, INK, PAPER} from './looks.js'
import {TextFormat} from './TextFormat.jsx'
import {memberColor, memberName, useChannel, useMural, useMuralContext, when} from './context.js'

const TABS = [
  ['details', 'Detalhes'],
  ['comments', 'Conversas'],
  ['people', 'Pessoas'],
  ['views', 'Lugares'],
]
export function SidePanel({tab, setTab, onClose, linkFilter, setLinkFilter}) {
  const keys = event => {
    const step = {ArrowRight: 1, ArrowLeft: -1}[event.key]
    if (!step) return
    event.preventDefault()
    event.stopPropagation()
    const n = TABS.findIndex(t => t[0] === tab) + step
    setTab(TABS[(n + TABS.length) % TABS.length][0])
    const bar = event.currentTarget
    requestAnimationFrame(() => bar.querySelector('[aria-selected=true]')?.focus())
  }
  return (
    <aside className="mural-side-panel" aria-label="Painel do mural">
      <div className="mural-panel-top">
        <div className="mural-tabs" role="tablist" aria-label="Seções do painel" onKeyDown={keys}>
          {TABS.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              id={'mural-tab-' + id}
              aria-controls="mural-tabpanel"
              aria-selected={tab === id}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <button className="mural-icon" aria-label="Recolher painel" onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </div>
      <div
        className="mural-panel-body"
        id="mural-tabpanel"
        role="tabpanel"
        aria-labelledby={'mural-tab-' + tab}
        tabIndex={0}
      >
        {tab === 'details' && <Details />}
        {tab === 'comments' && <Talks />}
        {tab === 'people' && <People />}
        {tab === 'views' && <Places linkFilter={linkFilter} setLinkFilter={setLinkFilter} />}
      </div>
    </aside>
  )
}

function Details() {
  const {ui} = useMuralContext()
  const link = useMural(s => s.links.get(ui.link))
  const item = useMural(s => (ui.selection.size === 1 ? s.items.get([...ui.selection][0]) : null))
  if (link) return <LinkDetails key={link.id} link={link} />
  if (item) return <ItemDetails key={item.id} item={item} />
  if (ui.selection.size > 1)
    return (
      <p className="mural-small">
        {ui.selection.size} itens selecionados. Use a barra sobre eles para ligar, alinhar, agrupar ou retirar.
      </p>
    )
  return (
    <div className="mural-help">
      <p>Selecione uma pista, uma nota ou um fio para ver os detalhes.</p>
      <dl>
        <dt>Mover o mural</dt>
        <dd>arraste o pano</dd>
        <dt>Zoom</dt>
        <dd>roda do mouse, + e −</dd>
        <dt>Selecionar vários</dt>
        <dd>Shift e arraste até encostar, ou Ctrl e clique</dd>
        <dt>Pôr uma imagem ou documento</dt>
        <dd>solte o arquivo no pano, ou cole com Ctrl+V</dd>
        <dt>Mover a seleção</dt>
        <dd>setas; com Shift, passo maior</dd>
        <dt>Ligar pistas</dt>
        <dd>L e clique nas duas pontas</dd>
        <dt>Abrir</dt>
        <dd>duplo clique ou Enter</dd>
      </dl>
    </div>
  )
}

const pageName = (page, n) => page.label || (page.side === 'back' ? `Página ${n + 1}, verso` : `Página ${n + 1}`)

function ItemDetails({item}) {
  const {store, ui} = useMuralContext()
  const s = useMural(m => ({
    deliveries: m.deliveries,
    links: m.links,
    items: m.items,
    members: m.members,
    me: m.me,
    edit: canEdit(m, item, 'edit'),
    share: canEdit(m, item, 'private'),
    link: !m.viewing && (m.role === 'master' || Boolean(m.rights.link)),
  }))
  const change = patch => void store.commit([store.set_('item', item.id, patch)])
  const save = data => change({data})
  const delivery = s.deliveries.get(item.delivery)
  const near = [...s.links.values()].filter(row => row.from === item.id || row.to === item.id)
  const other = row => (row.from === item.id ? row.to : row.from)
  const disabled = !s.edit
  return (
    <>
      <h2 className="mural-panel-title">{itemTitle(item, s.deliveries)}</h2>
      <p className="mural-small">
        {item.data.folded ? 'Caderno' : KIND_LABEL[item.kind]} de {memberName(s.members, item.author)}, {when(item.at)}.
        {item.by && item.by !== item.author && ` Última mudança de ${memberName(s.members, item.by)}.`}
      </p>
      {delivery && (
        <>
          {delivery.description && <p>{delivery.description}</p>}
          {delivery.master ? (
            <Audience delivery={delivery} />
          ) : (
            delivery.fixed && <p className="mural-small">O mestre fixou esta pista no lugar.</p>
          )}
          <button className="mural-button" onClick={() => ui.openItem(item.id)}>
            <BookOpen aria-hidden="true" /> Abrir no leitor
          </button>
          {delivery.master && (
            <button className="mural-button" onClick={() => ui.openArchive(delivery.master.document)}>
              <Settings aria-hidden="true" /> Configurações do documento
            </button>
          )}
          {delivery.author === s.me && <RemoveUpload delivery={delivery} />}
          {item.kind === 'evidence' && delivery.pages.length > 1 && (
            <Choice
              label="Página à mostra"
              value={item.page ?? delivery.pages[0].id}
              disabled={disabled}
              options={Object.fromEntries(delivery.pages.map((page, n) => [page.id, pageName(page, n)]))}
              onChange={page => change({page})}
            />
          )}
          {item.kind === 'crop' && (
            <Field
              label="Título do recorte"
              value={item.data.title}
              disabled={disabled}
              onSave={title => save({title: title || null})}
            />
          )}
        </>
      )}
      {item.kind === 'note' && item.data.folded && (
        <>
          <button className="mural-button" onClick={() => ui.openItem(item.id)}>
            <BookOpen aria-hidden="true" /> Abrir o caderno
          </button>
          <Choice
            label="Capa"
            value={item.data.color ?? 'kraft'}
            options={COVER}
            disabled={disabled}
            onChange={color => save({color})}
          />
        </>
      )}
      {item.kind === 'note' && !item.data.folded && (
        <>
          <Choice
            label="Papel"
            value={item.data.color ?? 'kraft'}
            options={PAPER}
            disabled={disabled}
            onChange={color => save({color})}
          />
          <Check
            label="Escrever à máquina"
            checked={Boolean(item.data.typed)}
            disabled={disabled}
            onChange={typed => save({typed: typed || null})}
          />
        </>
      )}
      {item.kind === 'hypothesis' && (
        <Choice
          label="Situação, segundo o grupo"
          value={item.data.state ?? 'open'}
          options={HYPOTHESIS_STATES}
          disabled={disabled}
          onChange={state => save({state})}
        />
      )}
      {FORMATTED.has(item.kind) && !item.data.folded && !disabled && (
        <div className="mural-field">
          <span>Texto</span>
          <TextFormat item={item} className="mural-format is-panel" />
        </div>
      )}
      {item.kind === 'text' && (
        <Check
          label="Com cara de giz"
          checked={Boolean(item.data.chalk)}
          disabled={disabled}
          onChange={chalk => save({chalk: chalk || null})}
        />
      )}
      {['shape', 'stroke', 'region'].includes(item.kind) && (
        <Inks
          value={item.data.color ?? {text: 'paper', region: 'kraft'}[item.kind] ?? 'red'}
          disabled={disabled}
          onChange={color => save({color})}
        />
      )}
      {item.kind === 'timeline' && <Timeline item={item} disabled={disabled} save={save} />}
      {s.share && !delivery?.reserved && (
        <Check label="Só eu vejo" checked={Boolean(item.private)} onChange={value => change({private: value})} />
      )}
      <section className="mural-near">
        <h3>Ligações</h3>
        <ul>
          {near.map(row => (
            <li key={row.id}>
              <button
                onClick={() => {
                  ui.select(new Set())
                  ui.setLink(row.id)
                }}
              >
                <i style={{background: INK[row.color] ?? INK.red}} aria-hidden="true" />
                {itemTitle(s.items.get(other(row)), s.deliveries)}
                <small>{row.title || LINK_KIND[row.kind]}</small>
              </button>
            </li>
          ))}
        </ul>
        {near.length > 0 && (
          <button className="mural-button" onClick={() => ui.locate([item.id, ...near.map(other)])}>
            <Crosshair aria-hidden="true" /> Enquadrar todas
          </button>
        )}
        {s.link && <LinkTo item={item} taken={new Set([item.id, ...near.map(other)])} />}
      </section>
    </>
  )
}

// Só para quem enviou: some da mesa, do arquivo de pistas e do acervo do mestre.
function RemoveUpload({delivery}) {
  const {store} = useMuralContext()
  const [sure, setSure] = useState(false)
  if (!sure)
    return (
      <button className="mural-button is-danger" onClick={() => setSure(true)}>
        <Trash2 aria-hidden="true" /> Apagar o arquivo que enviei
      </button>
    )
  return (
    <div className="mural-row">
      <p className="mural-small">Apaga para todos, com as marcações feitas nele. Não tem volta.</p>
      <button
        className="mural-button is-danger"
        onClick={() =>
          store
            .rpc('case_delete_upload', {p_delivery: delivery.id})
            .then(() => store.sync())
            .catch(error => store.notify(error.message, 'error'))
        }
      >
        Apagar de vez
      </button>
      <button className="mural-button" onClick={() => setSure(false)}>
        Manter
      </button>
    </div>
  )
}

function Audience({delivery}) {
  const members = useMural(s => s.members)
  const {audience, readers, revoked} = delivery.master
  return (
    <p className="mural-small">
      {revoked
        ? 'Entrega revogada. Só você ainda vê este cartão.'
        : audience === 'all'
          ? 'Todos os jogadores podem abrir.'
          : `Podem abrir: ${readers.map(id => memberName(members, id)).join(', ') || 'só você'}.`}
    </p>
  )
}

const byName = (a, b) => a[1].localeCompare(b[1], 'pt-BR')
// Ligar sem arrastar: escolhe o destino pelo nome.
function LinkTo({item, taken}) {
  const {ui} = useMuralContext()
  const {items, deliveries} = useMural(s => ({items: s.items, deliveries: s.deliveries}))
  const targets = [...items.values()]
    .filter(row => !taken.has(row.id) && !['view', 'stroke', 'shape', 'region'].includes(row.kind))
    .map(row => [row.id, itemTitle(row, deliveries).slice(0, 70)])
    .sort(byName)
  if (!targets.length) return null
  return (
    <label className="mural-field">
      <span>Ligar a…</span>
      <select value="" onChange={event => event.target.value && ui.linkItems(item.id, event.target.value)}>
        <option value="">Escolha a pista</option>
        {targets.map(([id, title]) => (
          <option key={id} value={id}>
            {title}
          </option>
        ))}
      </select>
    </label>
  )
}

function LinkDetails({link}) {
  const {store, ui} = useMuralContext()
  const s = useMural(m => {
    const own = m.role === 'master' || link.author === m.me
    return {
      items: m.items,
      deliveries: m.deliveries,
      members: m.members,
      edit: !m.viewing && (own || Boolean(m.rights.edit_others)),
      remove: !m.viewing && (own || Boolean(m.rights.delete_others)),
    }
  })
  const disabled = !s.edit
  const save = patch => void store.commit([store.set_('link', link.id, patch)])
  const ends = [...s.items.values()]
    .filter(row => !['view', 'stroke'].includes(row.kind))
    .map(row => [row.id, itemTitle(row, s.deliveries).slice(0, 70)])
    .sort(byName)
  const end = (side, other, label) => (
    <Choice
      label={label}
      value={link[side]}
      disabled={disabled}
      options={ends.filter(([id]) => id !== link[other])}
      onChange={id => save({[side]: id, [side + '_at']: {}})}
    />
  )
  return (
    <>
      <h2 className="mural-panel-title">{link.title || 'Fio entre pistas'}</h2>
      <p className="mural-small">
        Ligado por {memberName(s.members, link.author)}, {when(link.at)}. É uma leitura do grupo: o mural não diz se
        está certa.
      </p>
      <Field
        label="Título"
        value={link.title}
        limit={80}
        disabled={disabled}
        placeholder="Mesmo horário?"
        onSave={title => save({title})}
      />
      <Choice
        label="O que o grupo quer dizer"
        value={link.kind}
        options={LINK_KIND}
        disabled={disabled}
        onChange={kind => save({kind})}
      />
      <Field
        label="Anotação"
        value={link.note}
        multiline
        limit={1000}
        disabled={disabled}
        onSave={note => save({note})}
      />
      {end('from', 'to', 'Desta pista')}
      {end('to', 'from', 'Até esta')}
      <Inks value={link.color} disabled={disabled} onChange={color => save({color})} />
      <Choice
        label="Espessura"
        value={String(link.width)}
        options={[
          ['1.5', 'Linha'],
          ['2.5', 'Barbante'],
          ['4', 'Cordão'],
          ['6', 'Corda'],
        ]}
        disabled={disabled}
        onChange={width => save({width: Number(width)})}
      />
      <Check label="Tracejado" checked={Boolean(link.dashed)} disabled={disabled} onChange={dashed => save({dashed})} />
      <div className="mural-row">
        <button className="mural-button" onClick={() => ui.locate([link.from, link.to])}>
          <Crosshair aria-hidden="true" /> Ver as pontas
        </button>
        {s.remove && (
          <button className="mural-button is-danger" onClick={() => ui.removeLink(link.id)}>
            <Trash2 aria-hidden="true" /> Remover fio
          </button>
        )}
      </div>
    </>
  )
}

function Talks() {
  const {ui} = useMuralContext()
  const {items, deliveries, comments} = useMural(s => ({
    items: s.items,
    deliveries: s.deliveries,
    comments: s.comments,
  }))
  const only = ui.selection.size === 1 ? items.get([...ui.selection][0]) : null
  if (only)
    return (
      <>
        <h2 className="mural-panel-title">{itemTitle(only, deliveries)}</h2>
        <Comments item={only.id} />
      </>
    )
  const open = new Map()
  for (const note of comments.values())
    if (note.item && !note.parent && !note.resolved && items.has(note.item)) open.set(note.item, note)
  if (!open.size) return <p className="mural-small">Nenhuma conversa aberta. Selecione uma pista para comentar.</p>
  return (
    <>
      <h2 className="mural-panel-title">Em discussão</h2>
      <ul className="mural-talks">
        {[...open].map(([id, note]) => (
          <li key={id}>
            <button
              onClick={() => {
                ui.select(new Set([id]))
                ui.locate(id)
              }}
            >
              <b>{itemTitle(items.get(id), deliveries)}</b>
              <span>{note.body.slice(0, 100)}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

const RIGHTS = {
  create: 'Criar notas, perguntas e cartões',
  upload: 'Pôr as próprias imagens e documentos',
  move: 'Mover o que é dos outros',
  link: 'Ligar pistas com fios',
  draw: 'Desenhar e usar símbolos',
  mark: 'Marcar documentos',
  comment: 'Comentar',
  edit_others: 'Editar o que é dos outros',
  delete_others: 'Apagar o que é dos outros',
}
function People() {
  const {store, ui} = useMuralContext()
  const s = useMural(m => ({members: m.members, me: m.me, master: m.role === 'master'}))
  const {online, following} = useChannel(c => ({online: c.online, following: c.following}))
  return (
    <>
      <ul className="mural-crew">
        {s.members.map(member => {
          const here = online.includes(member.id) || member.id === s.me
          return (
            <li key={member.id} style={{'--who': memberColor(s.members, member.id)}}>
              <i className={here ? 'is-on' : ''} aria-hidden="true" />
              <span>
                <b>{member.name}</b>
                <small>
                  {member.master ? 'Mestre' : 'Jogador'}, {here ? 'no mural agora' : 'fora do mural'}
                </small>
              </span>
              {member.id !== s.me && here && (
                <button
                  className="mural-button"
                  aria-pressed={following === member.id}
                  onClick={() => ui.follow(member.id)}
                >
                  {following === member.id ? 'Parar' : 'Acompanhar'}
                </button>
              )}
              {s.master && !member.master && (
                <button
                  className="mural-button"
                  onClick={() => store.viewAs(member.id).catch(e => store.notify(e.message, 'error'))}
                >
                  Ver como
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {s.master && <BoardSettings />}
      <Preferences />
    </>
  )
}
export function BoardSettings() {
  const {store} = useMuralContext()
  const {board, members} = useMural(s => ({board: s.board, members: s.members}))
  const [who, setWho] = useState('all')
  const permissions = board.permissions ?? {}
  const allowed = key =>
    Boolean((who === 'all' ? undefined : permissions.users?.[who]?.[key]) ?? permissions.all?.[key])
  const save = patch =>
    store
      .rpc('case_settings', {p_campaign: store.campaignId, p_patch: patch})
      .then(() => store.sync())
      .catch(error => store.notify(error.message, 'error'))
  const change = (key, value) =>
    save({
      permissions:
        who === 'all'
          ? {...permissions, all: {...permissions.all, [key]: value}}
          : {...permissions, users: {...permissions.users, [who]: {...permissions.users?.[who], [key]: value}}},
    })
  return (
    <section className="mural-near">
      <h3>O que os jogadores podem fazer</h3>
      <Choice
        label="Vale para"
        value={who}
        options={[['all', 'Todos os jogadores'], ...members.filter(m => !m.master).map(m => [m.id, m.name])]}
        onChange={setWho}
      />
      {Object.entries(RIGHTS).map(([key, label]) => (
        <Check key={key} label={label} checked={allowed(key)} onChange={value => change(key, value)} />
      ))}
      <Field label="Nome do mural" value={board.title} limit={80} onSave={title => title && save({title})} />
      <Check
        label="Mural aberto para os jogadores"
        checked={board.enabled !== false}
        onChange={enabled => save({enabled})}
      />
    </section>
  )
}
function Preferences() {
  const {prefs, setPrefs} = useMuralContext()
  const toggle = (key, label) => (
    <Check label={label} checked={prefs[key]} onChange={value => setPrefs({[key]: value})} />
  )
  return (
    <section className="mural-near">
      <h3>Nesta janela</h3>
      {toggle('animations', 'Animações')}
      {toggle('textures', 'Textura do pano e do papel')}
      {toggle('sounds', 'Sons')}
      {toggle('cursors', 'Mostrar meu cursor aos outros')}
    </section>
  )
}

function Places({linkFilter, setLinkFilter}) {
  const {store, ui} = useMuralContext()
  const {items, members, master, me, viewing} = useMural(s => ({
    items: s.items,
    members: s.members,
    master: s.role === 'master',
    me: s.me,
    viewing: Boolean(s.viewing),
  }))
  const list = kind => [...items.values()].filter(item => item.kind === kind)
  const all = Object.keys(LINK_KIND),
    kinds = linkFilter.kinds ?? all
  const toggle = kind => {
    const next = kinds.includes(kind) ? kinds.filter(k => k !== kind) : [...kinds, kind]
    setLinkFilter({...linkFilter, kinds: next.length === all.length ? null : next})
  }
  const regions = list('region')
  return (
    <>
      <section className="mural-near">
        <h3>Enquadramentos guardados</h3>
        {list('view').map(item => {
          const own = !viewing && (master || item.author === me)
          return (
            <div className="mural-place" key={item.id}>
              <button
                className="mural-icon"
                aria-label={`Ir para ${item.data.title}`}
                title="Ir para lá"
                onClick={() => ui.locate(item.id)}
              >
                <Frame aria-hidden="true" />
              </button>
              <Field
                label="Nome"
                value={item.data.title}
                limit={80}
                disabled={!own}
                onSave={title => title && store.commit([store.set_('item', item.id, {data: {title}})])}
              />
              {own && (
                <button
                  className="mural-icon"
                  aria-label={`Apagar ${item.data.title}`}
                  onClick={() => ui.remove(new Set([item.id]))}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              )}
            </div>
          )
        })}
        {!viewing && (
          <button className="mural-button" onClick={() => ui.setTool('view')}>
            <Frame aria-hidden="true" /> Marcar novo enquadramento
          </button>
        )}
      </section>
      {regions.length > 0 && (
        <section className="mural-near">
          <h3>Regiões</h3>
          <ul className="mural-talks">
            {regions.map(item => (
              <li key={item.id}>
                <button onClick={() => ui.locate(item.id)}>
                  <b>{item.data.text || 'Região sem nome'}</b>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="mural-near">
        <h3>Fios à mostra</h3>
        {Object.entries(LINK_KIND).map(([kind, label]) => (
          <Check key={kind} label={label} checked={kinds.includes(kind)} onChange={() => toggle(kind)} />
        ))}
        <Choice
          label="De quem"
          value={linkFilter.author}
          options={[['', 'Todos'], ...members.map(m => [m.id, m.name])]}
          onChange={author => setLinkFilter({...linkFilter, author})}
        />
        <Check
          label="Destacar só os fios da seleção"
          checked={linkFilter.focus}
          onChange={focus => setLinkFilter({...linkFilter, focus})}
        />
      </section>
    </>
  )
}
