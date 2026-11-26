import {effectiveAttribute,skillTotal} from './character-calculations.js'
import {collectEffectSources} from '../effects/sources.js'
import {creatureTestProfile} from './creature-sheet.js'

export function attributeTestProfile(attribute,maximum=20){
 if(!Number.isInteger(attribute)||attribute<0||attribute>maximum)throw Error('Atributo inválido para a rolagem.')
 return {expression:[{kind:'dice',sign:1,count:attribute||2,sides:20}],selection:attribute===0?'lowest':'highest'}
}

export function sheetSkillProfile(sheet,skill,contexts,instances,sources=collectEffectSources(sheet,instances)){
 const attribute=effectiveAttribute(sheet,skill.attribute,instances,true,sources)
 const calculation=skillTotal(sheet,skill,contexts,instances,sources)
 return {...attributeTestProfile(attribute),bonus:calculation.total,attribute,calculation}
}

export function creatureSkillProfile(creature,config){
 const profile=creatureTestProfile(config,creature.attributes)
 return {...profile,expression:[{kind:'dice',sign:1,count:profile.count,sides:profile.sides}],bonus:profile.bonus+profile.modifier,skillBase:profile.bonus}
}
