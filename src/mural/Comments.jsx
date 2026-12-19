import {useMemo, useRef, useState} from 'react'
import {memberColor, memberName, useMural, useMuralContext, when} from './context.js'

// Conversa presa a um item do mural ou a uma marca do documento, com respostas e menções.
export function Comments({item, mark}) {
  const {store} = useMuralContext()
  const s = useMural(m => ({
    comments: m.comments,
    members: m.members,
    me: m.me,
    master: m.role === 'master',
    viewing: m.viewing,
    can: !m.viewing && (m.role === 'master' || Boolean(m.rights.comment)),
  }))
  const [reply, setReply] = useState(null)
  const threads = useMemo(() => {
    const here = [...s.comments.values()]
      .filter(c => (mark ? c.mark === mark : c.item === item))
      .sort((a, b) => (a.at < b.at ? -1 : 1))
    return here.filter(c => !c.parent).map(root => ({root, replies: here.filter(c => c.parent === root.id)}))
  }, [s.comments, item, mark])
  const post = parent => (body, mentions) => {
    setReply(null)
    void store.commit([store.add('comment', {...(mark ? {mark} : {item}), ...(parent && {parent}), body, mentions})])
  }
  const entry = (comment, root) => {
    const own = comment.author === s.me || s.master
    return (
      <article
        key={comment.id}
        className={'mural-comment' + (comment.resolved ? ' is-resolved' : '')}
        style={{'--who': memberColor(s.members, comment.author)}}
      >
        <header>
          <b>{memberName(s.members, comment.author)}</b>
          <time>{when(comment.at)}</time>
        </header>
        <p>{comment.body}</p>
        {!s.viewing && (
          <footer>
            {!comment.parent && s.can && (
              <button onClick={() => setReply(reply === root ? null : root)}>Responder</button>
            )}
            {!comment.parent && own && (
              <button onClick={() => store.commit([store.set_('comment', comment.id, {resolved: !comment.resolved})])}>
                {comment.resolved ? 'Reabrir' : 'Resolver'}
              </button>
            )}
            {own && <button onClick={() => store.commit([{t: 'comment', op: 'del', id: comment.id}])}>Apagar</button>}
          </footer>
        )}
      </article>
    )
  }
  return (
    <div className="mural-comments">
      {threads.map(({root, replies}) => (
        <div className="mural-talk" key={root.id}>
          {entry(root, root.id)}
          {replies.map(answer => entry(answer, root.id))}
          {reply === root.id && <Composer members={s.members} me={s.me} label="Responder" onPost={post(root.id)} />}
        </div>
      ))}
      {!threads.length && <p className="mural-small">Ninguém comentou ainda.</p>}
      {s.can && <Composer members={s.members} me={s.me} label="Comentar" onPost={post()} />}
    </div>
  )
}

function Composer({members, me, label, onPost}) {
  const [body, setBody] = useState('')
  const field = useRef(null)
  const asking = body.slice(0, field.current?.selectionStart ?? body.length).match(/(?:^|\s)@([\p{L}\d.]*)$/u)
  const options = asking
    ? members.filter(m => m.id !== me && m.name.toLowerCase().startsWith(asking[1].toLowerCase())).slice(0, 5)
    : []
  const pick = name => {
    const at = field.current.selectionStart
    setBody(body.slice(0, at - asking[1].length) + name + ' ' + body.slice(at))
    field.current.focus()
  }
  const send = () => {
    const text = body.trim()
    if (!text) return
    onPost(
      text,
      members.filter(m => text.includes('@' + m.name)).map(m => m.id)
    )
    setBody('')
  }
  return (
    <form
      className="mural-composer"
      onSubmit={event => {
        event.preventDefault()
        send()
      }}
    >
      <textarea
        ref={field}
        rows={2}
        value={body}
        maxLength={2000}
        aria-label={label}
        placeholder="Escreva. Use @ para citar alguém."
        onChange={event => setBody(event.target.value)}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.shiftKey) return
          event.preventDefault()
          if (options.length) pick(options[0].name)
          else send()
        }}
      />
      {options.length > 0 && (
        <ul className="mural-mentions">
          {options.map(m => (
            <li key={m.id}>
              <button type="button" onClick={() => pick(m.name)}>
                {m.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <button className="mural-button" disabled={!body.trim()}>
        {label}
      </button>
    </form>
  )
}
