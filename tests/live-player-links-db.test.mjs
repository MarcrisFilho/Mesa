import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'
import {blankCreation} from '../src/domain/creations.js'

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`

test('ingresso cria vínculo, edição usa original e remoção preserva ficha',async()=>{
 const db=new PGlite()
 const one=async(sql,args=[])=>(await db.query(sql,args)).rows[0]
 const as=async n=>db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id(n)}',false)`)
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
  for(const name of (await readdir(directory)).filter(name=>name.endsWith('.sql')).sort())
   await db.exec(await readFile(new URL(name,directory),'utf8'))
  for(const [n,role] of [[1,'master'],[2,'player'],[3,'player'],[5,'player']]){
   await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)',[id(n),`links${n}@example.test`,{mesa_username:`links.${n}`}])
   await db.query('insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',[id(n),`links.${n}`,role])
  }
  const sheet=emptySheet();sheet.identity.nex=5;sheet.resources.pv={current:10,max:10}
  await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)',[id(20),id(2),'Original',sheet])
  await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)',[id(21),id(3),'Alheio',sheet])
  await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3),($4,$2,$5)',[id(10),id(1),'Mesa A',id(11),'Mesa B'])
  await db.query('insert into public.campaign_invites(id,campaign_id,created_by,invite_code) values($1,$2,$3,$4),($5,$6,$3,$7)',[id(30),id(10),id(1),id(40),id(31),id(11),id(41)])
  await as(2)
  await one('select public.join_campaign_by_code($1,$2)',[id(40),id(20)])
  let link=await one("select * from public.campaign_characters where source_character_id=$1",[id(20)])
  assert.equal(link.link_state,'live');assert.deepEqual(link.sheet_data,{})
  const next={...sheet,resources:{...sheet.resources,pv:{...sheet.resources.pv,current:3}}}
  await db.query('update public.characters set sheet_data=$1 where id=$2',[next,id(20)])
  assert.equal((await one('select sheet_data from public.characters where id=$1',[id(20)])).sheet_data.resources.pv.current,3)
  await one('select public.join_campaign_by_code($1,$2)',[id(41),id(20)])
  assert.equal((await one("select count(*)::int n from public.campaign_characters where source_character_id=$1 and link_state='live'",[id(20)])).n,2)
  const asset=await one("insert into public.media_assets(character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id,object_path",[id(20)])
  await as(1)
  const scene=await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Cena') returning id",[id(10)])
  const token=await one("insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x,y,size,visibility) values($1,$2,'Original',.3,.4,1,'campaign') returning id",[scene.id,link.id])
  await db.exec('reset role')
  await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2),($3,$4)',[id(10),id(5),id(11),id(3)])
  await db.query("insert into storage.objects(bucket_id,name) select 'mesa-images',object_path from public.media_assets where id=$1",[asset.id])
  await as(2)
  const withToken={...next,modules:{...next.modules,token_state_v1:{normal_asset_id:asset.id,in_combat:false}}}
  await db.query('update public.characters set sheet_data=$1 where id=$2',[withToken,id(20)])
  await as(1)
  assert.equal((await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1',[token.id])).automatic_image_asset_id,asset.id)
  const visible=async()=>({asset:(await one('select count(*)::int n from public.media_assets where id=$1',[asset.id])).n,
   object:(await one("select count(*)::int n from storage.objects where bucket_id='mesa-images' and name=$1",[asset.object_path])).n})
  assert.deepEqual(await visible(),{asset:1,object:1}) // mestre
  await as(2)
  assert.deepEqual(await visible(),{asset:1,object:1}) // proprietário
  await as(5)
  assert.deepEqual(await visible(),{asset:0,object:0}) // cena ainda preparada
  await db.exec('reset role')
  await db.query("update public.tabletop_scenes set status='active',visibility='campaign' where id=$1",[scene.id])
  await as(5)
  assert.deepEqual(await visible(),{asset:1,object:1}) // membro da cena ativa
  assert.equal((await one('select count(*)::int n from public.characters where id=$1',[id(20)])).n,0)
  await as(3)
  assert.deepEqual(await visible(),{asset:0,object:0}) // membro de outra campanha
  await db.exec('reset role')
  await db.query("update public.tabletop_scenes set status='prepared',visibility='master' where id=$1",[scene.id])
  await as(5)
  assert.deepEqual(await visible(),{asset:0,object:0}) // acesso revogado com a cena
  await as(3)
  assert.equal((await one('select count(*)::int n from public.characters where id=$1',[id(20)])).n,0)
  assert.equal((await one('select count(*)::int n from public.campaign_characters where id=$1',[link.id])).n,0)
  assert.equal((await one('select count(*)::int n from public.media_assets where id=$1',[asset.id])).n,0)
  assert.equal((await db.query("update public.characters set name='Forjado' where id=$1",[id(20)])).affectedRows,0)
  await as(1)
  const masterSheet=await one('select sheet_data from public.characters where id=$1',[id(20)])
  assert.equal(masterSheet.sheet_data.resources.pv.current,3)
  assert.equal((await one('select count(*)::int n from public.characters where id=$1',[id(21)])).n,0)
  await db.query("update public.characters set name='Atualizado' where id=$1",[id(20)])
  await as(3)
  await assert.rejects(one('select public.unlink_campaign_character($1)',[link.id]))
  await as(1)
  await one('select public.unlink_campaign_character($1)',[link.id])
  assert.equal((await one('select count(*)::int n from public.campaign_characters where id=$1',[link.id])).n,0)
  await as(2)
  assert.equal((await one('select name from public.characters where id=$1',[id(20)])).name,'Atualizado')
  assert.equal((await one("select count(*)::int n from public.campaign_characters where source_character_id=$1",[id(20)])).n,1)
  await db.exec('reset role')
  const copy={...sheet,resources:{...sheet.resources,pv:{current:8,max:10}}}
  const legacy=await one("insert into public.campaign_characters(campaign_id,owner_id,source_character_id,kind,name,sheet_data) values($1,$2,$3,'player_character','Cópia antiga',$4) returning id,revision",[id(10),id(2),id(20),copy])
  const oldPortrait=await one("insert into public.media_assets(uploaded_by,campaign_character_id,slot,visibility,mime_type,byte_size) values($1,$2,'portrait','target','image/png',100) returning id,object_path",[id(2),legacy.id])
  await as(2)
  await db.query("update public.campaign_characters set name='Cópia em uso' where id=$1",[legacy.id])
  assert.equal((await one('select name from public.campaign_characters where id=$1',[legacy.id])).name,'Cópia em uso')
  const preview=await one('select public.preview_legacy_character_link($1) as data',[legacy.id])
  assert.equal(preview.data.state,'legacy')
  assert.equal(preview.data.copy.sheet_data.resources.pv.current,8)
  assert.equal(preview.data.original.sheet_data.resources.pv.current,3)
  await as(3)
  await assert.rejects(one('select public.preview_legacy_character_link($1)',[legacy.id]))
  await assert.rejects(one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'adopt_copy',true)",[legacy.id,preview.data.copy.revision,preview.data.original.revision]))
  await as(5)
  await assert.rejects(one('select public.preview_legacy_character_link($1)',[legacy.id]))
  await as(2)
  await assert.rejects(one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'adopt_copy',false)",[legacy.id,preview.data.copy.revision,preview.data.original.revision]))
  await assert.rejects(one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'adopt_copy',true)",[legacy.id,preview.data.copy.revision+1,preview.data.original.revision]))
  assert.equal((await one('select count(*)::int n from public.legacy_character_backups where link_id=$1',[legacy.id])).n,0)
  await one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'preserve_original',true)",[legacy.id,preview.data.copy.revision,preview.data.original.revision])
  assert.equal((await one('select link_state,sheet_data from public.campaign_characters where id=$1',[legacy.id])).link_state,'live')
  assert.equal((await one('select count(*)::int n from public.legacy_character_backups where link_id=$1',[legacy.id])).n,1)
  const movedPortrait=await one('select character_id,campaign_character_id,object_path from public.media_assets where id=$1',[oldPortrait.id])
  assert.equal(movedPortrait.character_id,id(20));assert.equal(movedPortrait.campaign_character_id,null)
  assert.equal(movedPortrait.object_path,oldPortrait.object_path)
  assert.equal((await one('select sheet_data from public.characters where id=$1',[id(20)])).sheet_data.resources.pv.current,3)
  await one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'preserve_original',true)",[legacy.id,preview.data.copy.revision,preview.data.original.revision])
  await db.exec('reset role;set role service_role')
  const campaign=await one('select name,revision from public.campaigns where id=$1',[id(11)])
  const job=await one('select (public.begin_campaign_deletion($1,$2,$3,$4,$5)).*',[id(1),id(11),campaign.name,campaign.revision,id(70)])
  assert.equal(job.preserved_count,0)
  await one('select public.finalize_campaign_deletion($1,$2)',[id(1),job.id])
  assert.equal((await one('select count(*)::int n from public.characters where id=$1',[id(20)])).n,1)
  await db.exec('reset role')
  await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)',[id(12),id(1),'Mesa C'])
  await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)',[id(12),id(2)])
  const advanced={...copy,identity:{...copy.identity,nex:10}}
  const old=await one("insert into public.campaign_characters(campaign_id,owner_id,source_character_id,kind,name,sheet_data) values($1,$2,$3,'player_character','Cópia evoluída',$4) returning id",[id(12),id(2),id(20),advanced])
  const adoptedToken=await one("insert into public.media_assets(campaign_character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",[old.id])
  const copiedSheet={...advanced,modules:{...advanced.modules,token_state_v1:{normal_asset_id:adoptedToken.id,in_combat:false}}}
  await db.query('update public.campaign_characters set sheet_data=$1 where id=$2',[copiedSheet,old.id])
  const copiedScene=await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Cena antiga') returning id",[id(12)])
  const copiedTabletopToken=await one("insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name) values($1,$2,'Cópia') returning id",[copiedScene.id,old.id])
  assert.equal((await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1',[copiedTabletopToken.id])).automatic_image_asset_id,adoptedToken.id)
  const originalItem=blankCreation('item');originalItem.name='Item pessoal'
  const copiedItem=blankCreation('item');copiedItem.name='Item da cópia'
  const instance=item=>({schema_version:1,snapshot:item,quantity:1,equipped:false,state:{},modifications:[],curses:[],adjustments:[],notes:''})
  await db.query('insert into public.content_instances(character_id,data) values($1,$2)',[id(20),instance(originalItem)])
  await db.query('insert into public.content_instances(campaign_character_id,data) values($1,$2)',[old.id,instance(copiedItem)])
  await as(2)
  const adoption=await one('select public.preview_legacy_character_link($1) as data',[old.id])
  assert.equal(adoption.data.original_content[0].name,'Item pessoal')
  assert.equal(adoption.data.copy_content[0].name,'Item da cópia')
  await assert.rejects(one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'adopt_copy',true)",[old.id,adoption.data.copy.revision+1,adoption.data.original.revision]))
  await db.exec('reset role')
  assert.equal((await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1',[copiedTabletopToken.id])).automatic_image_asset_id,adoptedToken.id)
  await as(2)
  await one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'adopt_copy',true)",[old.id,adoption.data.copy.revision,adoption.data.original.revision])
  assert.equal((await one('select sheet_data from public.characters where id=$1',[id(20)])).sheet_data.identity.nex,10)
  assert.equal((await one('select sheet_data from public.characters where id=$1',[id(20)])).sheet_data.resources.pv.current,8)
  assert.equal((await one('select decision from public.legacy_character_backups where link_id=$1',[old.id])).decision,'adopt_copy')
  assert.equal((await one('select data from public.content_instances where character_id=$1',[id(20)])).data.snapshot.name,'Item da cópia')
  assert.equal((await one('select jsonb_array_length(original_instances) as n from public.legacy_character_backups where link_id=$1',[old.id])).n,1)
  await db.exec('reset role')
  assert.equal((await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1',[copiedTabletopToken.id])).automatic_image_asset_id,adoptedToken.id)
  assert.equal((await one('select character_id from public.media_assets where id=$1',[adoptedToken.id])).character_id,id(20))
  assert.equal((await one('select name from public.characters where id=$1',[id(21)])).name,'Alheio')
  assert.equal((await one('select count(*)::int n from private.reconcile_authorizations')).n,0)
  await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3),($4,$2,$5)',[id(13),id(1),'Mesa com histórico',id(14),'Outra mesa'])
  await db.query('insert into public.campaign_invites(id,campaign_id,created_by,invite_code) values($1,$2,$3,$4)',[id(35),id(13),id(1),id(45)])
  await as(2)
  await one('select public.join_campaign_by_code($1,$2)',[id(45),id(20)])
  const historicalLink=await one("select id from public.campaign_characters where campaign_id=$1 and source_character_id=$2",[id(13),id(20)])
  await as(1)
  await one('select public.unlink_campaign_character($1)',[historicalLink.id])
  await db.exec('reset role;set role service_role')
  await db.query("insert into public.dice_rolls(id,actor_id,command_id,request_hash,character_id,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,$5,$6,'campaign','manual','Rolagem antiga',$7),($8,$2,$9,$4,$5,$10,'campaign','manual','Outra mesa',$7)",[id(80),id(2),id(81),'d'.repeat(64),id(20),id(13),{total:12},id(82),id(83),id(14)])
  const historicalCampaign=await one('select name,revision from public.campaigns where id=$1',[id(13)])
  await db.exec('reset role')
  await as(2)
  await assert.rejects(one('select public.begin_campaign_deletion($1,$2,$3,$4,$5)',[id(2),id(13),historicalCampaign.name,historicalCampaign.revision,id(84)]))
  await db.exec('reset role;set role service_role')
  const historicalJob=await one('select (public.begin_campaign_deletion($1,$2,$3,$4,$5)).*',[id(1),id(13),historicalCampaign.name,historicalCampaign.revision,id(84)])
  assert.equal((await one('select count(*)::int n from public.dice_rolls where id=$1',[id(80)])).n,1)
  await one('select public.finalize_campaign_deletion($1,$2)',[id(1),historicalJob.id])
  assert.equal((await one('select count(*)::int n from public.dice_rolls where id=$1',[id(80)])).n,0)
  assert.equal((await one('select count(*)::int n from public.dice_rolls where id=$1',[id(82)])).n,1)
  assert.equal((await one('select count(*)::int n from public.characters where id=$1',[id(20)])).n,1)
 }finally{await db.close()}
})
