import TokenPanel from './TokenPanel.jsx'
import useCharacterTokenCatalogue from './useCharacterTokenCatalogue.js'

export default function CharacterTokenTab({client, user, link, character, master, canAct, ...props}) {
  const catalogue = useCharacterTokenCatalogue(client, canAct ? user : null, link, character)
  return <TokenPanel {...props} client={client} link={link} master={master} catalogue={catalogue} />
}
