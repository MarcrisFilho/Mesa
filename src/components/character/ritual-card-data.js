export const RITUAL_ELEMENTS = ['Conhecimento','Energia','Morte','Sangue','Medo','Varia']
export const ritualSearchKey = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase()
const variantNames = new Map([['normal','Normal'],['padrao','Normal'],['discente','Discente'],['verdadeiro','Verdadeiro']])

// Expressions are presentation only. Preserve the source's dice and modifiers.
const expression = /(?<![\p{L}\d])([1-9]\d{0,2}\s*d\s*\d{1,4}(?:\s*[+\-−]\s*\d+(?:\s*d\s*\d{1,4})?)*)(?![\p{L}\d])/giu

function diceFromText(text) {
 return Array.from(String(text ?? '').matchAll(expression),match=>({
  label:match[1].replace(/\s+/g,'').replaceAll('−','-').toLowerCase(),
  sides:Number(/d\s*(\d+)/i.exec(match[1])[1]),
 })).filter(die=>die.sides>=2)
}

function effectDice(effects=[]) {
 return effects.flatMap(effect=>{
  const die=effect.dice
  if(!Number.isInteger(die?.count)||!Number.isInteger(die?.sides)||die.count<1||die.sides<2)return []
  const modifier=die.modifier??0
  return [`${die.count}d${die.sides}${modifier>0?'+'+modifier:modifier||''}`]
 })
}

function ritualVersion(name,description,{cost,extra=false,circle,affinity=false,dice=[]}={}) {
 const expressions=[...diceFromText(description),...dice.flatMap(diceFromText)]
 return {name,description,cost,extra,circle,affinity,dice:[...new Map(expressions.map(die=>[die.label,die])).values()]}
}

export function ritualCatalogData(snapshot,catalogById) {
 const id=snapshot?.mechanics?.properties?.catalog_id
  ?? snapshot?.origin?.id?.match(/^(?:official-ritual|manual-catalog-ritual):(.+)$/)?.[1]
 const record=catalogById?.get(id)
 if(record)return record
 try{return JSON.parse(snapshot?.mechanics?.extensions?.catalog_json??'null')}
 catch{return null}
}

export function ritualCardData({name,element,circle,record,snapshot}) {
 const mechanics=snapshot?.mechanics??{}
 const sourceDescription=record?.descricao??record?.resumo
 const base=ritualVersion('Normal',sourceDescription??snapshot?.description,{
  cost:record?.custo_pe_base??mechanics.costs?.pe,
  dice:[...(record?.efeitos_estruturados??[]).map(effect=>effect.dado??effect.valor),...effectDice(snapshot?.effects)],
 })
 const versions=[base]
 for(const [key,label] of [['discente','Discente'],['verdadeiro','Verdadeiro']]){
  const variant=record?.[key]
  if(variant)versions.push(ritualVersion(label,variant.efeito,{
   cost:variant.custo_pe_extra,extra:true,circle:variant.requer_circulo,affinity:variant.requer_afinidade,
  }))
 }
 for(const [index,variant] of (mechanics.variants??[]).entries()){
  const label=variantNames.get(ritualSearchKey(variant.id))
  versions.push(ritualVersion(label??`Variação ${index+1}`,variant.description,{
   cost:variant.costs?.pe,dice:effectDice(variant.effects),
  }))
 }
 const selectedElement=element??snapshot?.element??record?.elemento
 const key=ritualSearchKey(selectedElement)
 return {
  name:name??snapshot?.name??record?.nome,element:key,elementLabel:key==='varia'?'Variável':key==='realidade'?'Realidade':null,
  elements:record?.elementos??[],circle:circle??mechanics.circle??record?.circulo,versions,
  details:[
   ['Execução',record?.execucao??mechanics.execution],['Alcance',record?.alcance??mechanics.range],
   ['Alvo ou área',record?.alvo_ou_area??mechanics.target],['Duração',record?.duracao??mechanics.duration],
   ['Resistência',record?.resistencia??mechanics.resistance],
  ].filter(([,value])=>value),
  partial:record?.estado_fonte==='descricao_parcial',notes:record?.observacoes??[],
  personalDescription:sourceDescription&&snapshot?.description!==sourceDescription?snapshot?.description:null,
 }
}
