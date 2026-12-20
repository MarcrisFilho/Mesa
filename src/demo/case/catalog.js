// Catálogo mínimo da demo. Textos próprios e curtos, só com o que Lia usa. O catálogo completo
// do MESA fica no banco e exige conta.
export const CATALOG = {
  official_origins: [
    {
      id: 'investigador',
      name: 'Investigador',
      description: 'Vive de seguir rastros que outras pessoas deixam passar.',
      trained_skills: ['Investigação', 'Percepção'],
      power_name: 'Faro para Pistas',
      power_description: 'Uma vez por cena, ao procurar pistas, pode gastar 1 PE para somar +5 ao teste.',
      mechanics: {automation: 'manual', cost_pe: 1, bonus: 5, frequency: 'uma vez por cena'},
    },
  ],
  official_abilities: [
    ability('especialista_classe_ecletico', 'Eclético', '2 PE', 'Gasta 2 PE para testar uma perícia como treinada.'),
    ability(
      'especialista_classe_perito',
      'Perito',
      '2 PE',
      'Em duas perícias treinadas escolhidas, gasta 2 PE para somar 1d6 ao teste.'
    ),
  ],
  official_items: [
    item('lanterna_tatica', 'Lanterna tática', 'I', 1, 'Facho firme para cômodos sem luz.'),
    item('demo_caderno', 'Caderno de campo', '0', 1, 'Folhas numeradas para anotar horários e nomes.'),
    item('demo_radio', 'Rádio portátil', '0', 1, 'Recebe a frequência interna da estação.'),
  ],
  official_rituals: [],
}

function ability(id, name, cost, effect) {
  return {
    id,
    family: 'especialista',
    group_name: 'classe',
    track: null,
    element: null,
    nex: 5,
    name,
    data: {id, classe: 'especialista', grupo: 'classe', nome: name, efeito: effect, nex: 5, custo: cost},
  }
}
function item(id, name, category, slots, description) {
  return {
    id,
    section: 'Geral',
    subgroup: 'Operacionais',
    name,
    category,
    slots,
    data: {
      id,
      nome: name,
      tipo: 'equipamento_geral',
      subgrupo: 'operacionais',
      categoria: category,
      espacos: slots,
      descricao_resumida: description,
      regras_especiais: [],
    },
  }
}
