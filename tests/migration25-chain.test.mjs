import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'
import {blankCreature} from '../src/domain/rules/creature-sheet.js'
import {tokenTransform,tabletopTokenAppearance} from '../src/lib/tabletop-token-motion.js'

test('cadeia completa de migrações aplica no PostgreSQL local',async t=>{
 const db=new PGlite()
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
   create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;`)
  const directory=new URL('../supabase/migrations/',import.meta.url)
  const names=(await readdir(directory)).filter(name=>name.endsWith('.sql')).sort()
  assert.deepEqual(names.slice(-9),['20261207120000_encounter_combat_v2.sql',
   '20261208120000_assigned_npc_media.sql','20261208121000_encounter_status_visibility.sql',
   '20261209120000_encounter_identity_visibility.sql','20261210120000_equipment_customization.sql',
   '20261210121000_encounter_title_only_update.sql','20261210122000_low_egress_edge_context.sql',
   '20261210123000_linked_token_down_state.sql','20261210124000_tabletop_scene_fog.sql'])
  for(const name of names)await db.exec(await readFile(new URL(name,directory),'utf8'))
  assert.equal((await db.query("select count(*)::int n from pg_proc where proname='valid_creature_document'")).rows[0].n,1)
  assert.equal((await db.query("select count(*)::int n from pg_proc where proname='copy_personal_character_as_npc'")).rows[0].n,1)
  assert.equal((await db.query("select has_column_privilege('authenticated','public.media_assets','thumbnail_data','UPDATE') allowed")).rows[0].allowed,true)
  assert.equal((await db.query("select count(*)::int n from pg_trigger where tgname='validate_survivor_campaign_sheet' and not tgisinternal")).rows[0].n,1)
  assert.equal((await db.query("select public from storage.buckets where id='mesa-images'")).rows[0].public,false)
  assert.deepEqual((await db.query(`select tablename from pg_publication_tables where pubname='supabase_realtime'
   and tablename like 'encounter_%' order by tablename`)).rows.map(row=>row.tablename),
   ['encounter_live_cards','encounter_live_state','encounter_player_cards'])
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
  const one=async(sql,args=[])=>(await db.query(sql,args)).rows[0]
  const as=n=>db.exec("reset role;set role authenticated;select set_config('request.jwt.claim.sub','"+id(n)+"',false)")
  for(const [n,role] of [[1,'master'],[2,'player'],[3,'master']]){
   const username='jogo.'+n
   await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)',[id(n),username+'@example.test',{mesa_username:username}])
   await db.query('insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',[id(n),username,role])
  }
  await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Mesa A')",[id(10),id(1)])
  await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)',[id(10),id(2)])
  await as(1)
  const scene=await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Ativa') returning *",[id(10)])
  const other=await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Preparada') returning *",[id(10)])
  await db.query('select public.activate_tabletop_scene($1,$2)',[scene.id,Number(scene.revision)])
  await db.exec('reset role')
  const npc=await one("insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,'npc','Mauro',$3) returning *",[id(20),id(10),emptySheet()])
  const token=await one("insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x,y,size,rotation,flipped,visibility) values($1,$2,$3,.3,.4,1.7,37,true,'campaign') returning *",[scene.id,npc.id,'Mauro'])
  await as(1)
  await t.test('queda do NPC é sincronizada no token, preserva transformações e não repete escritas',async()=>{
   const add=async()=>(await one("insert into public.media_assets(campaign_character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",[npc.id])).id
   const base=await add(),armed=await add(),fallen=await add(),sheet=npc.sheet_data
   const readToken=()=>one('select * from public.tabletop_tokens where id=$1',[token.id])
   const writeSheet=()=>db.query('update public.campaign_characters set sheet_data=$1 where id=$2',[sheet,npc.id])
   sheet.modules.token_state_v1={normal_asset_id:base,armed_asset_id:armed,down_asset_id:fallen,in_combat:false}
   sheet.resources.pv={current:1,max:10}
   await writeSheet()
   assert.equal((await readToken()).automatic_image_asset_id,base)
   sheet.modules.token_state_v1.in_combat=true
   await writeSheet()
   assert.equal((await readToken()).automatic_image_asset_id,armed)
   sheet.resources.pv.current=0
   await writeSheet()
   const down=await readToken()
   assert.equal(down.automatic_down,true)
   assert.equal(down.automatic_image_asset_id,fallen)
   assert.deepEqual(tokenTransform(down),tokenTransform(token))
   await as(2)
   assert.deepEqual(await readToken(),down)
   await assert.rejects(db.query('update public.tabletop_tokens set automatic_down=false where id=$1',[token.id]),/permission denied/)
   await as(1)
   await writeSheet()
   assert.equal((await readToken()).revision,down.revision)
   delete sheet.modules.token_state_v1.down_asset_id
   await writeSheet()
   const fallback=await readToken()
   assert.deepEqual(tabletopTokenAppearance(fallback),{assetId:base,state:'down'})
   sheet.resources.pv.current=1
   await writeSheet()
   assert.deepEqual(tabletopTokenAppearance(await readToken()),{assetId:armed,state:token.visual_state})
   assert.equal(await one("select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='tabletop_tokens'")!==undefined,true)
   await db.exec('reset role')
   assert.equal((await one("select private.character_token_is_down($1,false,true) as down",[{modules:{creature_v1:{hp:{current:0}}}}])).down,true)
  })
  await t.test('criatura com ficha própria e NPC atribuído usam os recursos da sua instância de campanha',async()=>{
   await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)")
   const creatureSheet=emptySheet()
   creatureSheet.modules.creature_v1={...blankCreature(),name:'Criatura',hp:{current:5,max:5}}
   await db.query("insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,'creature','Criatura',$3)",[id(22),id(10),creatureSheet])
   const original=emptySheet()
   original.identity.nex=5
   original.resources.pv={current:5,max:5}
   await db.query("insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,'Original',$3)",[id(23),id(1),original])
   await as(1)
   const asset=await one("insert into public.media_assets(character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",[id(23)])
   original.modules.token_state_v1={down_asset_id:asset.id}
   await db.query('update public.characters set sheet_data=$1 where id=$2',[original,id(23)])
   const copy=(await one('select public.copy_personal_character_as_npc($1,$2,$3) as id',[id(10),id(23),id(24)])).id
   const add=entity=>one("insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,visibility) values($1,$2,'Alvo','campaign') returning id",[scene.id,entity])
   const creature=await add(id(22)),assigned=await add(copy)
   creatureSheet.modules.creature_v1.hp.current=0
   await db.query('update public.campaign_characters set sheet_data=$1 where id=$2',[creatureSheet,id(22)])
   const assignedSheet=(await one('select sheet_data from public.campaign_characters where id=$1',[copy])).sheet_data
   assignedSheet.resources.pv.current=0
   await db.query('update public.campaign_characters set sheet_data=$1 where id=$2',[assignedSheet,copy])
   await as(2)
   const read=tokenId=>one('select automatic_down,automatic_image_asset_id from public.tabletop_tokens where id=$1',[tokenId])
   assert.deepEqual(await read(creature.id),{automatic_down:true,automatic_image_asset_id:null})
   assert.deepEqual(await read(assigned.id),{automatic_down:true,automatic_image_asset_id:asset.id})
   assert.equal((await one('select id from public.media_assets where id=$1',[asset.id])).id,asset.id)
   await as(1)
   assert.equal((await one("select sheet_data #>> '{resources,pv,current}' as pv from public.characters where id=$1",[id(23)])).pv,'5')
  })
  await t.test('ocultação persiste por cena com revisão, autorização e exclusão em cascata',async()=>{
   const save=(sceneId,areaId,area,revision)=>one('select * from public.save_tabletop_fog_area($1,$2,$3,$4)',[sceneId,areaId,area,revision])
   const rectangles=()=>db.query('select * from public.tabletop_scene_fog order by scene_id')
   const a={x:.1,y:.2,width:.25,height:.3,hidden:true},b={...a,x:.3},revealed={...a,hidden:false}
   await as(1)
   const first=await save(scene.id,id(30),a,0)
   assert.equal(first.revision,1)
   assert.equal((await save(scene.id,id(30),a,1)).revision,1)
   assert.equal((await save(scene.id,id(31),b,1)).revision,2)
   await assert.rejects(save(scene.id,id(30),revealed,1),/Fog revision changed/)
   await assert.rejects(save(scene.id,id(30),{...a,width:2},2),/outside the map/)
   assert.deepEqual((await save(scene.id,id(30),revealed,2)).areas,{[id(30)]:revealed,[id(31)]:b})
   await save(other.id,id(32),b,0)
   await as(2)
   const playerFog=(await rectangles()).rows
   assert.equal(playerFog.length,1)
   assert.deepEqual(playerFog[0].areas,{[id(30)]:revealed,[id(31)]:b})
   assert.equal((await one('select id from public.tabletop_tokens where id=$1',[token.id])).id,token.id)
   await assert.rejects(save(scene.id,id(30),a,3),/Scene unavailable/)
   await assert.rejects(db.query('delete from public.tabletop_scene_fog where scene_id=$1',[scene.id]),/permission denied/)
   await as(3)
   assert.equal((await rectangles()).rows.length,0)
   await assert.rejects(save(scene.id,id(30),a,3),/Scene unavailable/)
   await as(1)
   assert.equal((await save(scene.id,id(30),a,3)).areas[id(30)].hidden,true)
   assert.deepEqual((await save(scene.id,id(31),null,4)).areas,{[id(30)]:a})
   assert.equal((await one('select revision from public.tabletop_scenes where id=$1',[scene.id])).revision,Number(scene.revision)+1)
   await db.exec('reset role')
   await db.query('delete from public.tabletop_scenes where id=$1',[other.id])
   assert.equal((await rectangles()).rows.length,1)
   assert.equal((await one("select count(*)::int n from pg_publication_tables where pubname='supabase_realtime' and tablename='tabletop_scene_fog'")).n,1)
   await db.exec(await readFile(new URL('../supabase/rollbacks/20261210123000_linked_token_down_state.sql',import.meta.url),'utf8'))
   assert.equal((await one('select * from public.tabletop_tokens where id=$1',[token.id])).automatic_down,undefined)
   assert.equal((await rectangles()).rows.length,1)
  })
 }finally{await db.close()}
})
