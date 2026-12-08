export const RULE_SOURCES = {
  sheet: 'https://jamboeditora.com.br/wp-content/uploads/2023/07/Ordem-Paranormal-Ficha-de-Personagem-Editavel-2.pdf',
  community: 'https://caixinhaquantica.com/ficha-ordem-paranormal',
}
export const RESOURCE_RULE = {
  id: 'community-base-2026-11',
  edition: '1ª edição; revisão do livro não identificada pela fonte',
  status: 'Referência comunitária, não certificação oficial',
  source: RULE_SOURCES.community,
}
export const CLASSES = {
  combatente: 'Combatente',
  especialista: 'Especialista',
  ocultista: 'Ocultista',
  sobrevivente: 'Sobrevivente',
}
export const ATTRIBUTES = [
  ['agility', 'AGI', 'Agilidade'],
  ['strength', 'FOR', 'Força'],
  ['intellect', 'INT', 'Intelecto'],
  ['presence', 'PRE', 'Presença'],
  ['vigor', 'VIG', 'Vigor'],
]
// Nomenclature and attribute mapping: official public agent sheet, July 2023, p.1.
export const BASIC_SKILLS = [
  ['Acrobacia', 'agility'],
  ['Adestramento', 'presence'],
  ['Artes', 'presence'],
  ['Atletismo', 'strength'],
  ['Atualidades', 'intellect'],
  ['Ciências', 'intellect'],
  ['Crime', 'agility'],
  ['Diplomacia', 'presence'],
  ['Enganação', 'presence'],
  ['Fortitude', 'vigor'],
  ['Furtividade', 'agility'],
  ['Iniciativa', 'agility'],
  ['Intimidação', 'presence'],
  ['Intuição', 'presence'],
  ['Investigação', 'intellect'],
  ['Luta', 'strength'],
  ['Medicina', 'intellect'],
  ['Ocultismo', 'intellect'],
  ['Percepção', 'presence'],
  ['Pilotagem', 'agility'],
  ['Pontaria', 'agility'],
  ['Profissão', 'intellect'],
  ['Reflexos', 'agility'],
  ['Religião', 'presence'],
  ['Sobrevivência', 'intellect'],
  ['Tática', 'intellect'],
  ['Tecnologia', 'intellect'],
  ['Vontade', 'presence'],
]
export const TRAINING = {
  untrained: ['Não treinado', 0],
  trained: ['Treinado', 5],
  veteran: ['Veterano', 10],
  expert: ['Expert', 15],
}
export const CLASS_RESOURCES = {
  combatente: {pv: [20, 4, 'vigor'], pe: [2, 2, 'presence'], sanidade: [12, 3, null]},
  especialista: {pv: [16, 3, 'vigor'], pe: [3, 3, 'presence'], sanidade: [16, 4, null]},
  ocultista: {pv: [12, 2, 'vigor'], pe: [4, 4, 'presence'], sanidade: [20, 5, null]},
  sobrevivente: {pv: [8, 0, 'vigor'], pe: [2, 0, 'presence'], sanidade: [8, 0, null]},
}
