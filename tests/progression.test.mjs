import test from 'node:test'
import assert from 'node:assert/strict'
import { VALID_NEX,isValidNex,getNextNex,getPreviousNex,getNexIndex,getNexProgression,nexPath,previewNexProgression } from '../src/domain/rules/progression.js'
import { emptySheet,prepareSheetSave } from '../src/domain/character-sheet.js'
import { calculateResource } from '../src/domain/rules/character-calculations.js'
import {createProgressionHandler} from '../supabase/functions/character-progression/handler.js'

function sheet(){const s=emptySheet();s.identity.nex=5;s.resources={pv:{current:18,max:30},pe:{current:4,max:10},sanidade:{current:9,max:20}};s.modules={mesa_editor_v1:{progression_mode:'nex'},resource_pv:{mode:'manual',manual_base:30},resource_pe:{mode:'manual',manual_base:10},resource_sanidade:{mode:'manual',manual_base:20}};return s}
test('NEX padrão tem exatamente vinte marcos e 95 → 99 → limite',()=>{
 assert.equal(VALID_NEX.length,20);assert.deepEqual(getNexProgression(),[5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,99])
 for(const [i,value] of VALID_NEX.entries()){assert.equal(isValidNex(value),true);assert.equal(getNexIndex(value),i)}
 for(const value of [0,12,37,96,97,98,100,NaN])assert.equal(isValidNex(value),false)
 assert.equal(getNextNex(5),10);assert.equal(getNextNex(90),95);assert.equal(getNextNex(95),99);assert.equal(getNextNex(99),null);assert.equal(getPreviousNex(99),95)
})
test('trajetos processam cada estágio sem saltar 99',()=>{
 assert.deepEqual(nexPath(5,25),[10,15,20,25]);assert.deepEqual(nexPath(90,99),[95,99]);assert.deepEqual(nexPath(99,90),[95,90])
 assert.throws(()=>nexPath(95,100),/sequência/)
})
test('prévia não altera ficha nem cura PV, PE ou SAN',()=>{
 const s=sheet(),before=structuredClone(s),preview=previewNexProgression(s,10)
 assert.equal(preview.sheet.identity.nex,10);assert.deepEqual(s,before)
 for(const key of ['pv','pe','sanidade']){assert.equal(preview.sheet.resources[key].current,s.resources[key].current);assert.equal(preview.resources[key].before,preview.resources[key].after)}
})
test('99 calcula o marco de 95 antes de preservar máximos, sem duplicar ajuste',()=>{
 const s=sheet();s.identity.nex=5;s.modules.resource_pv={mode:'automatic',adjustment:4};s.modules.mesa_editor_v1.resource_rules='community-base-2026-11';s.identity.class={id:'combatente',version:'1'};s.attributes.vigor={base:2,modifiers:[]};s.resources.pv.max=26
 const preview=previewNexProgression(s,99)
 assert.equal(preview.requiresManualAt99,true);assert.equal(preview.sheet.modules.resource_pv.mode,'manual');assert.equal(preview.sheet.resources.pv.current,18)
 assert.deepEqual(preview.path.slice(-2),[95,99])
 assert.equal(preview.sheet.modules.resource_pv.manual_base,130)
 assert.equal(calculateResource(preview.sheet,'pv').effective,134)
})
test('ficha legada inválida não é normalizada e salvar não altera NEX diretamente',()=>{
 const s=sheet();s.identity.nex=37;assert.throws(()=>previewNexProgression(s,40),/sequência/)
 const row={name:'A',concept:'',sheet_data:sheet()},draft=structuredClone(row);draft.sheet_data.identity.nex=10
 assert.throws(()=>prepareSheetSave(draft,row),/Evoluir personagem/)
})
test('endpoint recusa NEX 100 e pedido com benefícios forjados',async()=>{
 const admin={auth:{getUser:async()=>({data:{user:{id:crypto.randomUUID()}}})},from:()=>({select:()=>({eq:()=>({single:async()=>({data:{active:true,must_change_password:false}})})})})}
 const handle=createProgressionHandler({admin,allowedOrigins:['https://mesa.test']})
 const call=body=>handle(new Request('https://mesa.test',{method:'POST',headers:{authorization:'Bearer token',origin:'https://mesa.test'},body:JSON.stringify({command_id:crypto.randomUUID(),character_id:crypto.randomUUID(),target_nex:body.target_nex,...body})}))
 assert.equal((await call({target_nex:100})).status,400)
 assert.equal((await call({target_nex:10,benefits:['forged']})).status,400)
})
