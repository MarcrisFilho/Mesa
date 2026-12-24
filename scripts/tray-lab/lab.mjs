// Bancada da bandeja: a do layout, com a bandeja ligada, dados escolhidos pela verificação e o 3D em software.
// Só fala com 127.0.0.1 e não lê o .env do projeto. Nada daqui entra no site.
import {EQUIPMENT_STATE} from '../../src/domain/rules/equipment-customization.js'
import {openLayoutLab, DANTE, DANTE_LINK, LIA, CASE, uid} from '../layout-lab/lab.mjs'

export {DANTE, DANTE_LINK, LIA, CASE, uid}

export async function openTrayLab(options = {}) {
  const faces = []
  const lab = await openLayoutLab({
    ...options,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...(options.args ?? [])],
    defines: {'import.meta.env.VITE_BANDEJA_3D': JSON.stringify('true'), ...options.defines},
    die: sides => Math.min(sides, faces.shift() ?? 3),
  })
  // Fixture da referência: Percepção com 3d20, manter o maior, +5.
  await lab.admin(async db => {
    await db.exec('alter table public.characters disable trigger user')
    const {rows} = await db.query('select sheet_data from public.characters where id=$1', [DANTE])
    const sheet = rows[0].sheet_data
    for (const key of ['presence', 'strength']) sheet.attributes[key] = {base: 3, modifiers: []}
    sheet.attributes.intellect = {base: 0, modifiers: []}
    sheet.modules.mesa_editor_v1 = {...sheet.modules.mesa_editor_v1, skill_rules: 'manual'}
    for (const skill of sheet.skills)
      if (['percepcao', 'luta'].includes(skill.id)) Object.assign(skill, {bonus: 5, penalty: 0, modifiers: []})
    sheet.resources.pe = {...sheet.resources.pe, current: 9}
    await db.query('update public.characters set sheet_data=$2 where id=$1', [DANTE, sheet])
    // Maldição paga na Katana: 2 PE por ataque e dados extras só depois do acerto confirmado.
    await db.query(
      `update public.content_instances set data=jsonb_set(data,'{state}',$2::jsonb)
       where character_id=$1 and data->'snapshot'->>'name'='Katana'`,
      [
        DANTE,
        JSON.stringify({
          [EQUIPMENT_STATE]: JSON.stringify({upgrades: [{id: 'curse-weapon-antielemento', targetElement: 'Sangue'}]}),
        }),
      ]
    )
    await db.exec('alter table public.characters enable trigger user')
  })
  return {
    ...lab,
    // As próximas faces, na ordem em que o servidor sorteia.
    next: (...values) => faces.splice(0, faces.length, ...values),
    rolls: () => lab.admin(async db => (await db.query('select * from public.dice_rolls order by created_at')).rows),
  }
}
