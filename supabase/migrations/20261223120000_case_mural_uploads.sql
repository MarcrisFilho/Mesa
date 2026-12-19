-- Mural: jogadores põem os próprios arquivos na mesa e o mestre entrega sem conferir campo a campo.
-- Só acrescenta: duas colunas, três funções novas e a versão nova de quatro funções.
-- Publique antes do frontend. Reversão: supabase/rollbacks/20261223120000_case_mural_uploads.sql.
begin;
set local lock_timeout='5s';

-- Vazio é documento do mestre. preset guarda o que ele mudou em relação ao padrão da entrega.
alter table public.case_documents
 add column author_id uuid references auth.users(id) on delete set null,
 add column preset jsonb not null default '{}'::jsonb check(jsonb_typeof(preset)='object' and length(preset::text)<=20000);
create index case_documents_author_idx on public.case_documents(author_id) where author_id is not null;
grant update(preset) on public.case_documents to authenticated;

-- O mestre pode desligar o envio, para todos ou para uma pessoa.
create or replace function private.case_rights(p_permissions jsonb,p_viewer uuid) returns jsonb
 language sql immutable set search_path='' as $$
 select '{"create":true,"upload":true,"move":true,"link":true,"draw":true,"mark":true,"comment":true,"edit_others":false,"delete_others":false}'::jsonb
  || coalesce(p_permissions->'all','{}'::jsonb) || coalesce(p_permissions->'users'->(p_viewer::text),'{}'::jsonb);
$$;

-- Igual à anterior, com o autor do documento quando foi um jogador que o pôs na mesa.
create or replace function private.case_delta(p_campaign uuid,p_viewer uuid,p_master boolean,p_private uuid,p_since timestamptz)
 returns jsonb language sql stable set search_path='' as $$
 with seen as materialized (select * from private.case_seen(p_campaign,p_viewer,p_master)),
 since as (select coalesce(p_since,'-infinity'::timestamptz) t),
 scope as materialized (
  select i.*,greatest(i.shown_at,s.gained) gained,(not i.personal and coalesce(s.everyone,true)) everyone
  from public.case_items i left join seen s on s.delivery_id=i.delivery_id
  where i.campaign_id=p_campaign and (not i.personal or i.author_id=p_private)
   and (i.delivery_id is null or s.delivery_id is not null)
 ),
 live as (select * from scope where deleted_at is null),
 links as (
  select l.*,greatest(a.gained,b.gained) gained from public.case_links l
  join live a on a.id=l.from_item join live b on b.id=l.to_item
  where l.campaign_id=p_campaign and (not l.personal or l.author_id=p_private)
 ),
 marks as (
  select m.*,s.gained from public.case_marks m join public.case_delivery_pages p on p.id=m.page_id
  join seen s on s.delivery_id=p.delivery_id
  where m.campaign_id=p_campaign and (not m.personal or m.author_id=p_private)
 ),
 notes as (
  select c.*,coalesce(i.gained,m.gained,s.gained) gained from public.case_comments c
  left join live i on i.id=c.item_id
  left join marks m on m.id=c.mark_id and m.deleted_at is null
  left join public.case_delivery_pages p on p.id=c.page_id left join seen s on s.delivery_id=p.delivery_id
  where c.campaign_id=p_campaign and coalesce(i.id,m.id,s.delivery_id) is not null
 )
 select jsonb_strip_nulls(jsonb_build_object(
  'board',(select jsonb_build_object('title',b.title,'enabled',b.enabled,
    'rights',private.case_rights(b.permissions,p_viewer),
    'permissions',case when p_master and p_private is not null then b.permissions end)
   from public.case_boards b,since where b.campaign_id=p_campaign and b.changed_at>=since.t),
  'deliveries',(select jsonb_agg(jsonb_build_object(
    'id',d.id,'kind',d.kind,'title',d.title,'description',nullif(d.description,''),
    'download',nullif(d.allow_download,false),'reserved',case when not s.everyone then true end,
    'at',case when p_master then d.access_at else s.gained end,
    'author',(select o.author_id from public.case_documents o where o.id=d.document_id),
    'fixed',case when d.movers is not null and not p_master and not (p_viewer=any(d.movers)) then true end,
    'pages',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'side',nullif(p.side,'front'),'label',nullif(p.label,''),
       'asset',p.asset_id,'preview',p.preview_asset_id,'w',p.width,'h',p.height,
       'text',case when p.body<>'' then true end,
       'excerpt',case when p.asset_id is null then left(p.body,420) end,
       'source',case when p_master and p_private is not null then p.page_id end) order by p.position),'[]'::jsonb)
      from public.case_delivery_pages p where p.delivery_id=d.id),
    'master',case when p_master and p_private is not null then jsonb_build_object('document',d.document_id,'version',d.document_version,
      'audience',d.audience,'movers',d.movers,'revoked',d.revoked_at,
      'readers',(select coalesce(jsonb_agg(r.user_id),'[]'::jsonb) from public.case_delivery_readers r where r.delivery_id=d.id)) end
   )) from public.case_deliveries d join seen s on s.delivery_id=d.id,since
   where greatest(d.changed_at,s.gained,case when p_master then d.master_at end)>=since.t),
  'items',(select jsonb_agg(jsonb_build_object('id',i.id,'kind',i.kind,'author',i.author_id,'by',nullif(i.updated_by,i.author_id),
    'private',nullif(i.personal,false),'reserved',case when not i.everyone and not i.personal then true end,
    'delivery',i.delivery_id,'page',i.page_id,'x',i.x,'y',i.y,'w',i.w,'h',i.h,'rot',nullif(i.rot,0),'z',i.z,
    'lock',nullif(i.locked,0),'group',i.group_id,'data',nullif(i.data,'{}'::jsonb),'rev',i.revision,'at',i.created_at))
   from live i,since where greatest(i.changed_at,i.gained)>=since.t),
  'links',(select jsonb_agg(jsonb_build_object('id',l.id,'author',l.author_id,'by',nullif(l.updated_by,l.author_id),
    'private',nullif(l.personal,false),'from',l.from_item,'to',l.to_item,'from_at',nullif(l.from_at,'{}'::jsonb),'to_at',nullif(l.to_at,'{}'::jsonb),
    'kind',l.kind,'color',l.color,'width',l.width,'dashed',nullif(l.dashed,false),'title',nullif(l.title,''),'note',nullif(l.note,''),
    'rev',l.revision,'at',l.created_at))
   from links l,since where l.deleted_at is null and greatest(l.changed_at,l.gained)>=since.t),
  'marks',(select jsonb_agg(jsonb_build_object('id',m.id,'author',m.author_id,'by',nullif(m.updated_by,m.author_id),'private',nullif(m.personal,false),
    'page',m.page_id,'kind',m.kind,'color',m.color,'shape',m.shape,'note',nullif(m.note,''),'rev',m.revision,'at',m.created_at))
   from marks m,since where m.deleted_at is null and greatest(m.changed_at,m.gained)>=since.t),
  'comments',(select jsonb_agg(jsonb_build_object('id',c.id,'author',c.author_id,'item',c.item_id,'mark',c.mark_id,'page',c.page_id,
    'parent',c.parent_id,'body',c.body,'mentions',case when cardinality(c.mentions)>0 then c.mentions end,
    'resolved',nullif(c.resolved,false),'rev',c.revision,'at',c.created_at))
   from notes c,since where c.deleted_at is null and greatest(c.changed_at,c.gained)>=since.t),
  -- Só aparece aqui o que a pessoa podia ver antes de ser retirado.
  'gone',case when p_since is not null then (select jsonb_agg(x.id) from (
    select i.id from scope i,since where i.deleted_at>=since.t
    union all select l.id from links l,since where l.deleted_at>=since.t
    union all select m.id from marks m,since where m.deleted_at>=since.t
    union all select c.id from notes c,since where c.deleted_at>=since.t) x) end
 ));
$$;

-- ---------------------------------------------------------------- arquivo do jogador
-- Entre o envio e a publicação a imagem é um rascunho: só quem enviou mexe nela. Depois de
-- publicada, vale a mesma leitura por entrega das pistas do mestre.
create function private.case_draft_asset(p_asset uuid,p_campaign uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select private.case_role(p_campaign)='player'
  and coalesce((select (private.case_rights(b.permissions,auth.uid())->>'upload')::boolean
   from public.case_boards b where b.campaign_id=p_campaign),true)
  and not exists(select 1 from public.case_pages where asset_id=p_asset or preview_asset_id=p_asset)
  and not exists(select 1 from public.case_delivery_pages where asset_id=p_asset or preview_asset_id=p_asset);
$$;
create or replace function private.can_edit_asset(p public.media_assets) returns boolean
 language sql stable set search_path='' as $$
 select private.account_ready() and (private.can_edit_sheet(p.character_id,p.campaign_character_id)
  or private.can_edit_creation(p.creation_id) or private.is_campaign_master(p.campaign_id)
  or (p.slot='token' and p.campaign_character_id is not null and exists(
   select 1 from public.campaign_characters c where c.id=p.campaign_character_id
    and c.owner_id=auth.uid() and private.is_campaign_member(c.campaign_id)))
  or (p.slot='image' and p.visibility='private' and p.campaign_id is not null and p.uploaded_by=auth.uid()
   and p.character_id is null and p.campaign_character_id is null and p.creation_id is null
   and private.case_draft_asset(p.id,p.campaign_id)));
$$;

-- Arquivo solto direto na mesa: documento, páginas, entrega para todos e cartão, de uma vez.
-- Repetir o mesmo id não duplica.
create function public.case_upload(p_campaign uuid,p_delivery uuid,p_spec jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();role text:=private.case_role(p_campaign);owner uuid;moment timestamptz;doc uuid;
 page jsonb;image uuid;place jsonb:=p_spec->'place';spot integer:=0;source uuid;
begin
 if role is null then raise exception 'Mural indisponível' using errcode='42501'; end if;
 if p_delivery is null or jsonb_typeof(p_spec->'pages') is distinct from 'array'
  or jsonb_array_length(p_spec->'pages') not between 1 and 120 or jsonb_typeof(place) is distinct from 'object' then
  raise exception 'Arquivo inválido' using errcode='22023'; end if;
 moment:=private.case_begin(p_campaign);
 if role='player' then
  owner:=actor;
  if not (select (private.case_rights(b.permissions,actor)->>'upload')::boolean from public.case_boards b where b.campaign_id=p_campaign) then
   raise exception 'O mestre não liberou o envio de arquivos' using errcode='42501'; end if;
  if (select count(*) from public.case_documents d where d.campaign_id=p_campaign and d.author_id is not null)>=500 then
   raise exception 'O mural chegou ao limite de arquivos dos jogadores' using errcode='22023'; end if;
 end if;
 if exists(select 1 from public.case_deliveries d join public.case_documents o on o.id=d.document_id
  where d.id=p_delivery and d.campaign_id=p_campaign and o.author_id is not distinct from owner) then
  return jsonb_build_object('repeated',true); end if;
 if (select count(*) from public.case_items i where i.campaign_id=p_campaign and i.deleted_at is null)>=2500 then
  raise exception 'O mural chegou ao limite de cartões' using errcode='22023'; end if;
 insert into public.case_documents(campaign_id,author_id,kind,title)
  values(p_campaign,owner,coalesce(p_spec->>'kind','document'),left(coalesce(nullif(trim(p_spec->>'title'),''),'Documento'),160)) returning id into doc;
 insert into public.case_deliveries(id,campaign_id,document_id,kind,title,audience,allow_download,access_at,changed_at,master_at)
  select p_delivery,p_campaign,d.id,d.kind,d.title,'all',true,moment,moment,moment from public.case_documents d where d.id=doc;
 for page in select value from jsonb_array_elements(p_spec->'pages') loop
  spot:=spot+1;
  -- Só serve imagem que a própria pessoa enviou agora: o id de um segredo do mestre não passa.
  foreach image in array array[(page->>'asset')::uuid,(page->>'preview')::uuid] loop
   perform private.case_check_asset(p_campaign,image);
   if image is not null and (not exists(select 1 from public.media_assets a where a.id=image and a.uploaded_by=actor)
    or exists(select 1 from public.case_pages c where image in (c.asset_id,c.preview_asset_id))) then
    raise exception 'Imagem indisponível' using errcode='22023'; end if;
  end loop;
  insert into public.case_pages(campaign_id,document_id,position,side,label,asset_id,preview_asset_id,width,height,body)
   values(p_campaign,doc,spot,coalesce(page->>'side','front'),coalesce(page->>'label',''),(page->>'asset')::uuid,(page->>'preview')::uuid,
    (page->>'w')::int,(page->>'h')::int,coalesce(page->>'body','')) returning id into source;
  -- O texto escondido de um PDF do mestre fica no acervo; o do jogador já é dele.
  insert into public.case_delivery_pages(campaign_id,delivery_id,page_id,position,side,label,asset_id,preview_asset_id,width,height,body)
   select p_campaign,p_delivery,c.id,c.position,c.side,c.label,c.asset_id,c.preview_asset_id,c.width,c.height,
    case when c.asset_id is null or owner is not null then c.body else '' end from public.case_pages c where c.id=source;
 end loop;
 insert into public.case_items(id,campaign_id,author_id,kind,delivery_id,x,y,w,h,rot,z,changed_at,shown_at)
  values((place->>'id')::uuid,p_campaign,actor,'evidence',p_delivery,(place->>'x')::float8,(place->>'y')::float8,(place->>'w')::float8,(place->>'h')::float8,
   coalesce((place->>'rot')::float8,0),coalesce((place->>'z')::float8,0),moment,moment);
 return private.case_publish(p_campaign,moment,'{}');
end $$;

-- Quem enviou pode apagar de vez, enquanto o mestre não tiver feito outra coisa com o documento.
create function public.case_delete_upload(p_delivery uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare doc public.case_documents%rowtype;assets uuid[];item uuid;moment timestamptz;everyone uuid[];
begin
 select o.* into doc from public.case_documents o join public.case_deliveries d on d.document_id=o.id where d.id=p_delivery;
 if doc.id is null or doc.author_id is distinct from auth.uid() or private.case_role(doc.campaign_id) is null then
  raise exception 'Documento indisponível' using errcode='42501'; end if;
 moment:=private.case_begin(doc.campaign_id);
 if exists(select 1 from public.case_deliveries where document_id=doc.id and id<>p_delivery)
  or exists(select 1 from public.case_pages where document_id=doc.id and (origin<>'original' or version>1)) then
  raise exception 'O mestre já usou este documento. Peça para ele apagar.' using errcode='22023'; end if;
 select coalesce(array_agg(distinct x.a),'{}') into assets from (
  select unnest(array[c.asset_id,c.preview_asset_id]) a from public.case_pages c where c.document_id=doc.id) x where x.a is not null;
 delete from public.case_documents where id=doc.id;
 foreach item in array assets loop perform private.retire_tabletop_image(doc.campaign_id,item); end loop;
 select coalesce(array_agg(viewer_id),'{}') into everyone from public.case_feed where campaign_id=doc.campaign_id;
 perform private.case_publish(doc.campaign_id,moment,everyone);
end $$;

-- Agora também para o jogador: cada um só devolve o que enviou e ninguém usa.
create or replace function public.case_discard_uploads(p_campaign uuid,p_assets uuid[]) returns void
 language plpgsql security definer set search_path='' as $$
declare item uuid;
begin
 if private.case_role(p_campaign) is null then raise exception 'Mural indisponível' using errcode='42501'; end if;
 if p_assets is null or cardinality(p_assets)>800 then raise exception 'Lista inválida' using errcode='22023'; end if;
 foreach item in array p_assets loop perform private.retire_tabletop_image(p_campaign,item,auth.uid()); end loop;
end $$;

revoke all on function private.case_draft_asset(uuid,uuid),public.case_upload(uuid,uuid,jsonb),public.case_delete_upload(uuid)
 from public,anon,authenticated;
grant execute on function private.case_draft_asset(uuid,uuid),public.case_upload(uuid,uuid,jsonb),public.case_delete_upload(uuid) to authenticated;

commit;
