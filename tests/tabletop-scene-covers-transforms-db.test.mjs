import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const migrations=new URL('../supabase/migrations/',import.meta.url)
const target='20261205120000_tabletop_scene_covers_and_transforms.sql'

test('capas, transformações e exclusão completa mantêm permissões e recursos compartilhados',async()=>{
 const db=new PGlite()
 const query=(sql,args)=>db.query(sql,args)
 const one=async(sql,args)=>(await query(sql,args)).rows[0]
 const as=n=>db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id(n)}',false)`)
 const reset=()=>db.exec('reset role')
 const migrate=async name=>db.exec(await readFile(new URL(name,migrations),'utf8'))
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
   create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;`)
  for(const name of (await readdir(migrations)).filter(name=>name.endsWith('.sql')&&name<target).sort())await migrate(name)
  for(const [actor,role] of [[1,'master'],[2,'player'],[3,'player'],[4,'master']]){
   await query('insert into auth.users(id,email) values($1,$2)',[id(actor),`fixture${actor}@example.test`])
   await query('insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',[id(actor),`fixture.${actor}`,role])
  }
  const mesa=id(10),otherMesa=id(11)
  await query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Mesa'),($3,$4,'Outra mesa')",[mesa,id(1),otherMesa,id(4)])
  await query('insert into public.campaign_members(campaign_id,user_id) values($1,$2),($1,$3)',[mesa,id(2),id(3)])
  const sheet=emptySheet();sheet.identity.nex=5;sheet.resources.pv={current:7,max:10}
  await query("insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,'Agente',$3)",[id(20),id(2),sheet])
  await query("insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,kind,name,sheet_data,link_state) values($1,$2,$3,$4,'player_character','Agente','{}','live')",[id(21),mesa,id(2),id(20)])
  await as(1)
  const active=await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Arquivo') returning *",[mesa])
  const other=await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Porão') returning *",[mesa])
  const free=await one("insert into public.tabletop_tokens(scene_id,display_name,x,y,size) values($1,'Lanterna',.2,.7,1.25) returning *",[active.id])
  await one('select public.activate_tabletop_scene($1,$2)',[active.id,active.revision])
  await reset();await migrate(target)
  const legacy=await one('select * from public.tabletop_tokens where id=$1',[free.id])
  assert.deepEqual([Number(legacy.x),Number(legacy.y),Number(legacy.size),Number(legacy.rotation),legacy.flipped],[.2,.7,1.25,0,false])

  const asset=async(campaign,slot)=>{
   const row=await one("insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,$2,'private','image/png',12) returning *",[campaign,slot])
   await query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)",[row.object_path])
   return row
  }
  await as(4)
  const foreignCover=await asset(otherMesa,'scene_cover')
  await as(1)
  const firstCover=await asset(mesa,'scene_cover'),cover=await asset(mesa,'scene_cover'),map=await asset(mesa,'image')
  const sharedMap=await asset(mesa,'image'),libraryToken=await asset(mesa,'token')
  await assert.rejects(query('update public.tabletop_scenes set cover_asset_id=$1 where id=$2',[foreignCover.id,active.id]),/Cover asset/)
  await assert.rejects(query('update public.tabletop_scenes set cover_asset_id=$1 where id=$2',[map.id,active.id]),/Cover asset/)
  await query('update public.tabletop_scenes set cover_asset_id=$1,map_asset_id=$2 where id=$3',[firstCover.id,map.id,active.id])
  await query('update public.tabletop_scenes set cover_asset_id=$1,map_asset_id=$2 where id=$3',[cover.id,sharedMap.id,other.id])
  await query("insert into public.campaign_clues(campaign_id,title,media_asset_id) values($1,'Pista',$2)",[mesa,sharedMap.id])
  await query('update public.tabletop_scenes set cover_asset_id=$1 where id=$2',[cover.id,active.id])
  await query('update public.tabletop_scenes set cover_asset_id=null where id=$1',[other.id])
  assert.equal((await one('select cover_asset_id from public.tabletop_scenes where id=$1',[active.id])).cover_asset_id,cover.id)
  await query('update public.tabletop_tokens set image_asset_id=$1 where id=$2',[libraryToken.id,free.id])
  const secret=await one("insert into public.tabletop_tokens(scene_id,display_name,visibility) values($1,'Secreto','master') returning id",[active.id])

  await as(2)
  assert.equal((await one('select id from public.media_assets where id=$1',[cover.id])).id,cover.id)
  assert.equal(await one('select id from public.media_assets where id=$1',[sharedMap.id]),undefined)
  assert.equal(await one('select id from storage.objects where name=$1',[firstCover.object_path]),undefined)
  assert.deepEqual((await query('select public.pending_tabletop_images()')).rows,[])
  const player=await one("select public.manage_my_tabletop_token($1,$2,'add') as id",[active.id,id(21)])
  const original=await one('select * from public.tabletop_tokens where id=$1',[player.id])
  const moved=await one('select t.* from public.move_tabletop_token($1,.61,.72,$2,$3) t',[player.id,original.revision,id(100)])
  const transformed=await one('select t.* from public.transform_tabletop_token($1,$2,2.4,137.25,true) t',[player.id,moved.revision])
  assert.deepEqual([Number(transformed.x),Number(transformed.y),Number(transformed.size),Number(transformed.rotation),transformed.flipped],[.61,.72,2.4,137.25,true])
  await assert.rejects(query('select public.transform_tabletop_token($1,$2,.39,null,null)',[player.id,transformed.revision]),/Invalid token transform/)
  await assert.rejects(query('select public.transform_tabletop_token($1,$2,null,360,null)',[player.id,transformed.revision]),/Invalid token transform/)
  await assert.rejects(query('select public.transform_tabletop_token($1,$2,null,42,null)',[player.id,original.revision]),/Token revision changed/)
  await assert.rejects(query("select public.set_tabletop_token_visibility($1,'master',$2)",[player.id,transformed.revision]),/Token unavailable/)
  await assert.rejects(query('select public.delete_tabletop_scene($1,$2)',[active.id,100]),/Scene unavailable/)

  await as(3)
  const realtimeRow=await one('select * from public.tabletop_tokens where id=$1',[player.id])
  assert.equal(Number(realtimeRow.rotation),137.25)
  assert.equal(await one('select id from public.tabletop_tokens where id=$1',[secret.id]),undefined)
  await assert.rejects(query('select public.transform_tabletop_token($1,$2,null,null,false)',[player.id,transformed.revision]),/Token unavailable/)
  await as(1)
  const hidden=await one("select t.* from public.set_tabletop_token_visibility($1,'master',$2) t",[player.id,transformed.revision])
  const campaignRevision=(await one('select revision from public.campaigns where id=$1',[mesa])).revision
  await as(2)
  assert.equal(await one('select * from public.tabletop_tokens where id=$1',[player.id]),undefined)
  await assert.rejects(query('select public.transform_tabletop_token($1,$2,null,45,null)',[player.id,hidden.revision]),/Token unavailable/)
  await as(1)
  const revealed=await one("select t.* from public.set_tabletop_token_visibility($1,'campaign',$2) t",[player.id,hidden.revision])
  assert.ok(Number((await one('select revision from public.campaigns where id=$1',[mesa])).revision)>Number(campaignRevision))
  assert.equal(revealed.flipped,true)

  // Manutenção de acervo: o caminho gerado muda com o MIME e conserva a mesma linha e as FKs.
  const nextPath=map.object_path.replace(/\.png$/,'.webp')
  await reset()
  const sceneBefore=await one('select id,map_asset_id,width,height,revision from public.tabletop_scenes where id=$1',[active.id])
  await query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)",[nextPath])
  await as(2)
  assert.equal((await one('select name from storage.objects where name=$1',[map.object_path])).name,map.object_path)
  assert.equal(await one('select name from storage.objects where name=$1',[nextPath]),undefined)
  await assert.rejects(query("update public.media_assets set mime_type='image/webp' where id=$1",[map.id]),/permission denied/)
  await reset()
  const promoted=await one("update public.media_assets set mime_type='image/webp',byte_size=9 where id=$1 and object_path=$2 returning *",[map.id,map.object_path])
  assert.deepEqual([promoted.id,promoted.object_path,promoted.uploaded_by,promoted.visibility,promoted.campaign_id],[map.id,nextPath,map.uploaded_by,map.visibility,map.campaign_id])
  assert.deepEqual(await one('select id,map_asset_id,width,height,revision from public.tabletop_scenes where id=$1',[active.id]),sceneBefore)
  await as(2)
  assert.equal((await one('select name from storage.objects where name=$1',[nextPath])).name,nextPath)
  assert.equal(await one('select name from storage.objects where name=$1',[map.object_path]),undefined)
  await as(4)
  assert.equal(await one('select name from storage.objects where name=$1',[nextPath]),undefined)
  await reset()
  assert.equal((await one("update public.media_assets set mime_type='image/png',byte_size=12 where id=$1 and object_path=$2 returning object_path",[map.id,nextPath])).object_path,map.object_path)
  assert.equal((await one('select count(*)::int n from storage.objects where name=any($1)',[[map.object_path,nextPath]])).n,2)
  await as(2)
  assert.equal((await one('select name from storage.objects where name=$1',[map.object_path])).name,map.object_path)
  assert.equal(await one('select name from storage.objects where name=$1',[nextPath]),undefined)

  await reset()
  await query("insert into public.tabletop_objects(scene_id,name,x,y) values($1,'Marcador',.5,.5)",[active.id])
  await query("insert into public.tabletop_links(source_scene_id,destination_scene_id,name,x,y) values($1,$2,'Porta',.5,.5)",[other.id,active.id])
  await query('insert into public.tabletop_scene_access(scene_id,user_id) values($1,$2)',[active.id,id(2)])
  const roll=await one("insert into public.dice_rolls(actor_id,command_id,request_hash,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,'campaign','manual','Ataque','{}') returning id",[id(1),id(101),'a'.repeat(64),mesa])
  await query('insert into public.tabletop_attack_requests(scene_id,actor_id,command_id,attacker_token_id,target_token_id,attack_id,attack_roll_id) values($1,$2,$3,$4,$5,$6,$7)',[active.id,id(1),id(102),free.id,player.id,'test',roll.id])
  await as(4)
  await assert.rejects(query('select public.delete_tabletop_scene($1,$2)',[active.id,1]),/Scene unavailable/)
  assert.deepEqual((await query('select public.pending_tabletop_images()')).rows,[])
  await as(1)
  await assert.rejects(query('select public.delete_tabletop_scene($1,$2)',[active.id,1]),/Scene revision changed/)
  const revision=(await one('select revision from public.tabletop_scenes where id=$1',[active.id])).revision
  await query('select public.delete_tabletop_scene($1,$2)',[active.id,revision])
  const queued=(await query('select public.pending_tabletop_images() as path')).rows.map(row=>row.path)
  assert.deepEqual(new Set(queued),new Set([map.object_path,firstCover.object_path,cover.object_path]))
  assert.equal(await one('select id from public.media_assets where id=$1',[map.id]),undefined)
  assert.equal((await one('select id from public.media_assets where id=$1',[libraryToken.id])).id,libraryToken.id)
  assert.equal((await one('select map_asset_id from public.tabletop_scenes where id=$1',[other.id])).map_asset_id,sharedMap.id)
  await assert.rejects(query('update public.tabletop_scenes set map_asset_id=$1 where id=$2',[map.id,other.id]),/Map asset/)
  await query('select public.finish_tabletop_image_cleanup($1)',[queued])
  assert.equal((await query('select public.pending_tabletop_images()')).rows.length,3)
  // Simula o DELETE de metadados feito pela API do Storage após apagar o objeto.
  await query("delete from storage.objects where bucket_id='mesa-images' and name=any($1)",[queued])
  await query('select public.finish_tabletop_image_cleanup($1)',[queued])
  assert.deepEqual((await query('select public.pending_tabletop_images()')).rows,[])
  await as(2)
  assert.deepEqual((await query("select id from public.tabletop_scenes where status='active'")).rows,[])
  assert.equal(Number((await one('select pv_current from public.tabletop_team_status where link_id=$1',[id(21)])).pv_current),7)
  await reset()
  for(const table of ['tabletop_tokens','tabletop_events','tabletop_objects','tabletop_links','tabletop_scene_access','tabletop_attack_requests']){
   assert.equal((await one(`select count(*)::int as count from public.${table}`)).count,0,table)
  }
  assert.equal((await one('select id from public.characters where id=$1',[id(20)])).id,id(20))
  assert.equal((await one('select id from public.campaign_characters where id=$1',[id(21)])).id,id(21))
  assert.equal((await one('select id from public.dice_rolls where id=$1',[roll.id])).id,roll.id)
  assert.equal((await one('select id from public.media_assets where id=$1',[foreignCover.id])).id,foreignCover.id)
 }finally{await db.close()}
})
