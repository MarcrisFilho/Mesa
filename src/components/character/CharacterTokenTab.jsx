import TokenPanel from './TokenPanel.jsx'
import CharacterTokenVariants from './CharacterTokenVariants.jsx'
import useCharacterTokenCatalogue from './useCharacterTokenCatalogue.js'
import {availableLegacyTokenKeys} from '../../lib/character-token-variants.js'

export default function CharacterTokenTab({client, user, link, character, master, canAct, ...props}) {
  const catalogue = useCharacterTokenCatalogue(client, canAct ? user : null, link, character)
  const availableKeys = link && !master ? availableLegacyTokenKeys(catalogue.rows) : undefined
  return (
    <>
      <TokenPanel {...props} client={client} availableKeys={availableKeys} />
      {canAct && (
        <CharacterTokenVariants
          client={client}
          user={user}
          link={link}
          character={character}
          master={master}
          catalogue={catalogue}
        />
      )}
    </>
  )
}
