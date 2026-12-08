import {useState} from 'react'
import {useNavigate} from 'react-router-dom'
import {Modal} from './UI'
import CampaignInviteAcceptance from './CampaignInviteAcceptance'
import {inviteCodeFromLink} from '../lib/campaign-invite'
import {invalidateLibrarySnapshot} from '../lib/private-image-cache'
import {useAuth} from '../context/AuthContext'

export default function JoinCampaignModal({joinedCampaignIds, onClose}) {
  const {user} = useAuth()
  const navigate = useNavigate()
  const [link, setLink] = useState('')
  const [code, setCode] = useState('')
  const [validationCount, setValidationCount] = useState(0)
  const [error, setError] = useState('')
  function validate(event) {
    event.preventDefault()
    const nextCode = inviteCodeFromLink(link, window.location.origin)
    if (!nextCode) {
      setCode('')
      setError('Cole um link de convite válido do MESA.')
      return
    }
    setError('')
    setCode(nextCode)
    setValidationCount(count => count + 1)
  }
  function joined(campaignId) {
    invalidateLibrarySnapshot(user.id, 'jogador')
    navigate(`/campanhas/${campaignId}`)
  }
  return (
    <Modal onClose={onClose} ariaLabel="Entrar em campanha">
      <div className="edit-dialog join-campaign-dialog">
        <div className="creation-head">
          <div>
            <div className="eyebrow">CONVITE DE CAMPANHA</div>
            <h2>Entrar em campanha</h2>
          </div>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Fechar
          </button>
        </div>
        <form onSubmit={validate}>
          <label>
            Link de convite
            <input
              className="form-control"
              type="url"
              required
              value={link}
              onChange={event => {
                setLink(event.target.value)
                setCode('')
                setError('')
              }}
              placeholder="https://mesa.exemplo/convite/..."
              autoFocus
            />
          </label>
          <button type="submit" className="btn btn-outline">
            Validar convite
          </button>
        </form>
        {error && (
          <div className="notice notice-error" role="alert">
            {error}
          </div>
        )}
        {code && (
          <CampaignInviteAcceptance
            key={`${code}:${validationCount}`}
            code={code}
            joinedCampaignIds={joinedCampaignIds}
            onJoined={joined}
          />
        )}
      </div>
    </Modal>
  )
}
