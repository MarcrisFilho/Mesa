import {createContext, useContext} from 'react'

// A bandeja da sessão, ou null quando ela está desligada ou fora da área privada (a demonstração, por exemplo).
export const DiceTrayContext = createContext(null)
export const useDiceTray = () => useContext(DiceTrayContext)

export const VISIBILITY_TEXT = {
  personal: 'Só você vê',
  campaign: 'A campanha vê',
  master: 'Só o mestre vê',
}

/** Bandeja vazia para montar uma soma dado a dado, com a mesma visibilidade do rolador livre. */
export const freeAction = ({campaignId, master, quiet = false, theme = 'neutral'}) => {
  const visibility = campaignId ? (master ? 'master' : 'campaign') : 'personal'
  return {
    key: 'free',
    title: 'Rolagem livre',
    subtitle: 'Soma de todos os dados',
    visibility,
    quiet,
    theme,
    body: () => ({visibility, campaign_id: campaignId ?? undefined}),
  }
}
