// Resolve a perícia vinculada a um ataque na ficha, nunca a partir da escolha do cliente.
// A ficha v1 não possui attack.skill_id, então opções personalizadas podem ser
// declaradas em sheet.modules.attack_skill_v1[attack.id] (ID de uma perícia existente).
const canonical = value =>
  typeof value === 'string'
    ? value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, '')
    : ''

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export function resolveAttackSkill(sheet, attack, requestedSkillId) {
  if (!isRecord(sheet) || !isRecord(attack) || typeof attack.id !== 'string') {
    return {ok: false, reason: 'Ataque inválido.'}
  }

  const kind = attack.kind ?? sheet.modules?.attack_context_v1?.[attack.id]
  if (kind !== 'melee' && kind !== 'ranged') {
    return {ok: false, reason: 'Tipo do ataque não configurado. Resolva manualmente.'}
  }

  if (!Array.isArray(sheet.skills) || typeof requestedSkillId !== 'string') {
    return {ok: false, reason: 'Perícia de ataque inválida.'}
  }

  const configured = sheet.modules?.attack_skill_v1
  if (configured !== undefined && !isRecord(configured)) {
    return {ok: false, reason: 'Configuração de perícias de ataque inválida.'}
  }

  let matches
  if (configured && Object.hasOwn(configured, attack.id)) {
    // Não usar uma perícia livre fornecida no pedido: exige vínculo na ficha.
    const expectedId = configured[attack.id]
    matches = typeof expectedId === 'string' ? sheet.skills.filter(skill => skill?.id === expectedId) : []
  } else {
    // Convenção de combate do modo padrão: corpo a corpo -> Luta;
    // à distância -> Pontaria. Regras especiais exigem configuração explícita.
    const expected = kind === 'melee' ? 'luta' : 'pontaria'
    matches = sheet.skills.filter(skill => canonical(skill?.id) === expected || canonical(skill?.name) === expected)
  }

  // Não escolher arbitrariamente uma das perícias se houver duplicatas/ambiguidade.
  if (matches.length !== 1) {
    return {
      ok: false,
      reason: 'Perícia do ataque não configurada ou ambígua. Resolva manualmente ou vincule uma perícia.',
    }
  }

  if (matches[0].id !== requestedSkillId) {
    return {ok: false, reason: 'A perícia escolhida não está vinculada a este ataque.'}
  }

  return {ok: true, kind, skillId: matches[0].id}
}
