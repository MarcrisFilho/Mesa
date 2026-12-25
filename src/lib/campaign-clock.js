// Leitura e gravação do calendário da campanha, sem tela.
// O aviso do Realtime só traz a revisão; o valor vem sempre de uma leitura autorizada.
import {errorMessage} from './utils.js'

export const campaignClockEnabled = import.meta.env?.VITE_CALENDARIO_CAMPANHA === 'true'
export const CLOCK_SAVE_DELAY = 700

export async function readCampaignClock(client, campaignId) {
  const {data, error} = await client
    .from('campaign_clocks')
    .select('moment,approximate,revision')
    .eq('campaign_id', campaignId)
    .maybeSingle()
  if (error) throw error
  return data
}

export async function saveCampaignClock(client, campaignId, revision, value) {
  const {data, error} = await client.rpc('save_campaign_clock', {
    p_campaign: campaignId,
    p_revision: revision,
    p_moment: value.moment,
    p_approximate: value.approximate,
  })
  if (error) throw error
  return data
}

/**
 * Guarda o que está na tela. Uma sequência de cliques do mestre vira uma gravação só, e um aviso que
 * chega no meio da edição não desfaz o que ele acabou de escolher.
 */
export function createCampaignClock({client, campaignId, onChange, clock = globalThis}) {
  let saved = null,
    draft = null,
    loaded = false,
    issue = '',
    timer = null,
    saving = null,
    reading = 0,
    closed = false
  const revision = () => Number(saved?.revision ?? 0)
  const emit = () => {
    if (!closed) onChange({value: draft ?? saved, loaded, saving: Boolean(draft), issue})
  }
  const accept = row => {
    if (Number(row?.revision ?? 0) >= revision()) saved = row
  }

  async function reload() {
    const request = ++reading
    try {
      const row = await readCampaignClock(client, campaignId)
      if (closed || request !== reading) return
      accept(row)
      loaded = true
    } catch {
      // Sem resposta agora: o próximo aviso ou reconexão tenta de novo.
      return
    }
    emit()
  }

  function flush() {
    clock.clearTimeout(timer)
    timer = null
    if (!draft) return saving ?? Promise.resolve()
    // Espera a gravação em curso, que traz a revisão certa para a próxima.
    saving ??= send().finally(() => {
      saving = null
      if (draft && !timer) return flush()
    })
    return saving
  }

  async function send() {
    const sent = draft
    try {
      accept(await saveCampaignClock(client, campaignId, revision(), sent))
      if (draft === sent) draft = null
      issue = ''
    } catch (error) {
      draft = null
      clock.clearTimeout(timer)
      timer = null
      issue =
        error?.code === '40001'
          ? 'A data mudou em outra aba. Mostrando a mais recente.'
          : 'Não salvou: ' + errorMessage(error)
      if (!closed) await reload()
    }
    emit()
  }

  return {
    reload,
    flush,
    notify(event) {
      const hint = Number(event?.new?.revision)
      if (event?.new?.campaign_id === campaignId && hint && hint <= revision()) return
      // A própria gravação também avisa: quem a fez recebe a revisão na resposta.
      if (saving) void saving.then(() => (hint && hint <= revision() ? undefined : reload()))
      else void reload()
    },
    edit(value) {
      if (!loaded) return
      draft = value
      issue = ''
      clock.clearTimeout(timer)
      timer = clock.setTimeout(() => void flush(), CLOCK_SAVE_DELAY)
      emit()
    },
    close() {
      closed = true
      void flush()
    },
  }
}
