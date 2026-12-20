import {MATCH_TIME, RADIO_LINE} from '../case/documents.js'
import {FULL, SIMPLE} from './steps.js'

const signed = value => (value < 0 ? `− ${-value}` : `+ ${value}`)
const rolled = ({name, total, natural, bonus}) =>
  natural === null || natural === undefined
    ? `${name}: ${total}.`
    : `${name}: ${total}. O dado deu ${natural}${bonus ? `, ${signed(bonus)} da ficha` : ''}.`

const TEXT = {
  'roll.percepcao': event =>
    `${rolled(event)} No rádio: ${RADIO_LINE} Esta pista é roteirizada: aparece com qualquer número.`,
  'roll.attribute': event => `${rolled(event)} Com mais de um d20, vale o maior.`,
  'pv.restored': () => 'PV de volta ao que era. A ficha guarda cada mudança.',
  'ability.opened': () => 'Você viu o efeito, o custo e a fonte do poder.',
  'ticket.opened': () => `Trem 06, ${MATCH_TIME}. O destino está ilegível.`,
  'token.desk': () => 'Lia chegou à mesa do chefe.',
  'register.read': () => 'Você encontrou o registro de chegadas. Ele já está no mural.',
  'map.centered': () => 'O mapa voltou inteiro para a tela.',
  'panel.opened': () => 'Este é o painel do mestre. O token continua onde estava.',
  'combat.ended': () => 'Combate encerrado. Ninguém se feriu.',
  'role.player': () => 'O registro foi entregue. Você voltou à visão de Lia.',
  'folder.opened': () => 'A ficha está aberta.',
  'mural.opened': () => 'O mural abriu com as duas pistas na mesa.',
  'doc.register': () => `Há um trem às ${MATCH_TIME} no registro.`,
  'mural.beside': () => 'Os dois papéis estão lado a lado.',
  'mural.linked': () => `Pistas ligadas. Os dois marcam ${MATCH_TIME}.`,
  'mural.noted': () => 'Hipótese guardada no mural de treino.',
}
export const outcomeText = outcome =>
  outcome ? (TEXT[outcome.type]?.(outcome) ?? (outcome.total !== undefined ? rolled(outcome) : '')) : ''

// O que a pessoa fez, para o resumo final.
export const SUMMARY = {
  'simples-percepcao': 'Ouviu o rádio com um teste de Percepção.',
  'simples-bilhete': 'Examinou o bilhete do trem 06.',
  'simples-token': 'Levou Lia até a mesa do chefe.',
  'simples-gaveta': 'Encontrou o registro de chegadas.',
  'simples-mural': 'Abriu o mural de investigação.',
  'simples-ligacao': 'Ligou os dois documentos pelo horário.',
}
export const stepTitle = id => [...SIMPLE, ...FULL].find(step => step.id === id)?.title ?? ''
