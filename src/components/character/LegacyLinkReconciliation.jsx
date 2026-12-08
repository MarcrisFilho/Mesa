import {useEffect, useState} from 'react'
import {supabase} from '../../lib/supabase'
import {useAuth} from '../../context/AuthContext'
import PrivateImage from '../PrivateImage'
import {assetsById} from '../../lib/private-image-cache'

const result = async query => {
  const {data, error} = await query
  if (error) throw error
  return data
}
const show = value => (value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value))
const fields = [
  ['PV', 'resources.pv.current', sheet => sheet?.resources?.pv?.current],
  ['PV máximo', 'resources.pv.max', sheet => sheet?.resources?.pv?.max],
  ['PE', 'resources.pe.current', sheet => sheet?.resources?.pe?.current],
  ['PE máximo', 'resources.pe.max', sheet => sheet?.resources?.pe?.max],
  ['SAN', 'resources.sanidade.current', sheet => sheet?.resources?.sanidade?.current],
  ['SAN máximo', 'resources.sanidade.max', sheet => sheet?.resources?.sanidade?.max],
  ['Atributos', 'attributes', sheet => sheet?.attributes],
  ['NEX', 'identity.nex', sheet => sheet?.identity?.nex],
  ['Evolução', 'progression', sheet => sheet?.progression],
  ['Escolhas de evolução', 'official_ability_choices_v1', sheet => sheet?.modules?.official_ability_choices_v1],
  ['Habilidades', 'abilities', sheet => sheet?.abilities],
  ['Rituais', 'rituals', sheet => sheet?.rituals],
  ['Combate', 'combat', sheet => sheet?.combat],
  ['Efeitos', 'effects', sheet => sheet?.effects],
  ['Condições', 'conditions', sheet => sheet?.conditions],
  ['Retrato', 'portrait_asset_id', sheet => sheet?.modules?.mesa_editor_v1?.portrait_asset_id],
  ['Token Normal', 'normal_asset_id', sheet => sheet?.modules?.token_state_v1?.normal_asset_id],
  ['Token Combate', 'armed_asset_id', sheet => sheet?.modules?.token_state_v1?.armed_asset_id],
  ['Token Caído', 'down_asset_id', sheet => sheet?.modules?.token_state_v1?.down_asset_id],
]

export default function LegacyLinkReconciliation({link, onConverted}) {
  const {user} = useAuth(),
    [preview, setPreview] = useState(null),
    [images, setImages] = useState({}),
    [decision, setDecision] = useState('preserve_original'),
    [ack, setAck] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function refresh() {
    setError('')
    setAck(false)
    setDecision('preserve_original')
    setPreview(await result(supabase.rpc('preview_legacy_character_link', {p_link: link.id})))
  }
  useEffect(() => {
    let active = true
    result(supabase.rpc('preview_legacy_character_link', {p_link: link.id}))
      .then(data => {
        if (active) setPreview(data)
      })
      .catch(cause => {
        if (active) setError(cause.message)
      })
    return () => {
      active = false
    }
  }, [link.id])
  useEffect(() => {
    if (preview?.state !== 'legacy') return
    let active = true
    const ids = [
      preview.copy.sheet_data?.modules?.mesa_editor_v1?.portrait_asset_id,
      preview.original.sheet_data?.modules?.mesa_editor_v1?.portrait_asset_id,
      ...['normal', 'armed', 'down'].flatMap(key => [
        preview.copy.sheet_data?.modules?.token_state_v1?.[`${key}_asset_id`],
        preview.original.sheet_data?.modules?.token_state_v1?.[`${key}_asset_id`],
      ]),
    ].filter(Boolean)
    void assetsById(supabase, user.id, ids)
      .then(rows => {
        if (active) setImages(rows)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [preview, user.id])
  async function confirm() {
    if (!ack || busy || preview?.state !== 'legacy') return
    setBusy(true)
    setError('')
    try {
      await result(
        supabase.rpc('confirm_legacy_link_reconciliation', {
          p_link: link.id,
          p_copy_revision: preview.copy.revision,
          p_original_revision: preview.original.revision,
          p_decision: decision,
          p_confirm: true,
        })
      )
      await onConverted()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }
  if (!preview && !error)
    return (
      <section className="notice" role="status">
        Comparando a cópia da campanha com a ficha pessoal…
      </section>
    )
  const copy = preview?.copy?.sheet_data,
    original = preview?.original?.sheet_data
  const differences = [
    {label: 'Nome', path: 'name', left: preview?.original?.name, right: preview?.copy?.name},
    {label: 'Conceito / notas', path: 'concept', left: preview?.original?.concept, right: preview?.copy?.notes},
    ...fields.map(([label, path, read]) => ({label, path, left: read(original), right: read(copy)})),
  ].filter(row => JSON.stringify(row.left) !== JSON.stringify(row.right))
  return (
    <section className="panel-section legacy-reconciliation">
      <div className="section-toolbar">
        <div>
          <span className="eyebrow">TRANSIÇÃO SEGURA</span>
          <h2>Reconciliar ficha antiga</h2>
        </div>
      </div>
      {preview?.state === 'orphan' ? (
        <p role="alert">{preview.reason} A cópia permanece intacta para análise manual.</p>
      ) : (
        <>
          <p>
            Esta campanha usa uma cópia independente. Compare os dados antes de usar a ficha pessoal como fonte única.
          </p>
          <button
            type="button"
            className="btn btn-outline"
            disabled={busy}
            onClick={() => void refresh().catch(cause => setError(cause.message))}
          >
            Atualizar comparação
          </button>
          {preview?.state === 'legacy' && (
            <>
              <div className="legacy-compare-counts">
                <span>
                  Inventário: pessoal {preview.original_instances} · cópia {preview.copy_instances}
                </span>
                <span>
                  Imagens: pessoal {preview.original_assets} · cópia {preview.copy_assets}
                </span>
              </div>
              <p>
                Original identificado: <strong>{preview.original.name}</strong> · Cópia da campanha:{' '}
                <strong>{preview.copy.name}</strong>.
              </p>
              <div className="legacy-content-compare">
                <div>
                  <strong>Inventário, habilidades e rituais pessoais</strong>
                  {preview.original_content?.length ? (
                    <ul>
                      {preview.original_content.map((entry, index) => (
                        <li key={index}>
                          {entry.name} · {entry.type} · ×{entry.quantity}
                          {Object.keys(entry.state ?? {}).length ? ` · ${JSON.stringify(entry.state)}` : ''}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>Sem conteúdos.</p>
                  )}
                </div>
                <div>
                  <strong>Inventário, habilidades e rituais da campanha</strong>
                  {preview.copy_content?.length ? (
                    <ul>
                      {preview.copy_content.map((entry, index) => (
                        <li key={index}>
                          {entry.name} · {entry.type} · ×{entry.quantity}
                          {Object.keys(entry.state ?? {}).length ? ` · ${JSON.stringify(entry.state)}` : ''}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>Sem conteúdos.</p>
                  )}
                </div>
              </div>
              <div className="legacy-image-compare">
                {[
                  ['Retrato', sheet => sheet?.modules?.mesa_editor_v1?.portrait_asset_id],
                  ['Normal', sheet => sheet?.modules?.token_state_v1?.normal_asset_id],
                  ['Combate', sheet => sheet?.modules?.token_state_v1?.armed_asset_id],
                  ['Caído', sheet => sheet?.modules?.token_state_v1?.down_asset_id],
                ].map(([label, read]) => (
                  <div className="legacy-image-row" key={label}>
                    <strong>{label}</strong>
                    {[original, copy].map((sheet, index) => {
                      const asset = images[read(sheet)]
                      return (
                        <div key={index}>
                          <span>{index === 0 ? 'Pessoal' : 'Campanha'}</span>
                          <PrivateImage
                            asset={asset}
                            compact
                            variant="tokenCard"
                            alt={`${label} ${index === 0 ? 'pessoal' : 'da campanha'}`}
                            fallback={<span>Sem imagem</span>}
                          />
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
              {differences.length ? (
                <div className="legacy-compare-table" role="table" aria-label="Diferenças entre fichas">
                  <div role="row">
                    <strong role="columnheader">Campo</strong>
                    <strong role="columnheader">Pessoal</strong>
                    <strong role="columnheader">Campanha</strong>
                  </div>
                  {differences.map(row => (
                    <div role="row" key={row.path}>
                      <span role="cell">{row.label}</span>
                      <code role="cell">{show(row.left)}</code>
                      <code role="cell">{show(row.right)}</code>
                    </div>
                  ))}
                </div>
              ) : (
                <p>Os campos comparados são iguais.</p>
              )}
              <fieldset className="legacy-decision">
                <legend>Escolha os dados que ficarão ativos</legend>
                <label>
                  <input
                    type="radio"
                    name="legacy-decision"
                    value="preserve_original"
                    checked={decision === 'preserve_original'}
                    onChange={() => {
                      setDecision('preserve_original')
                      setAck(false)
                    }}
                  />
                  Manter a ficha pessoal atual
                </label>
                <label>
                  <input
                    type="radio"
                    name="legacy-decision"
                    value="adopt_copy"
                    disabled={!preview.can_adopt}
                    checked={decision === 'adopt_copy'}
                    onChange={() => {
                      setDecision('adopt_copy')
                      setAck(false)
                    }}
                  />
                  Adotar a cópia da campanha, incluindo inventário e evolução
                </label>
                {!preview.can_adopt && (
                  <p>
                    A cópia usa um formato antigo incompatível com a transferência automática. Ela permanece disponível
                    para revisão manual.
                  </p>
                )}
              </fieldset>
              <p>
                Um backup recuperável dos dois lados será salvo antes da conversão. Os arquivos da cópia serão
                preservados na biblioteca pessoal.{' '}
                {decision === 'adopt_copy'
                  ? 'A ficha pessoal atual será substituída pelos dados da cópia após sua confirmação.'
                  : 'A ficha pessoal atual permanecerá ativa; os dados da cópia ficarão no backup.'}
              </p>
              <label className="sheet-check">
                <input type="checkbox" checked={ack} onChange={event => setAck(event.target.checked)} />
                Conferi as diferenças e confirmo esta escolha.
              </label>
              <button type="button" className="btn btn-accent" disabled={!ack || busy} onClick={() => void confirm()}>
                {busy ? 'Preservando…' : 'Confirmar e vincular ficha pessoal'}
              </button>
            </>
          )}
        </>
      )}
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
