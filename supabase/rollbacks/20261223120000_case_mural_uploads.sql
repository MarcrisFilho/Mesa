-- Reversão de 20261223120000_case_mural_uploads.sql. Rode antes da reversão de 20261222120000, se for o caso.
-- Não apaga documento nenhum: os dos jogadores continuam no acervo, sem o nome de quem enviou.
-- Publique antes o frontend anterior.
begin;
set local lock_timeout='5s';

create or replace function private.can_edit_asset(p public.media_assets) returns boolean
 language sql stable set search_path='' as $$
 select private.account_ready() and (private.can_edit_sheet(p.character_id,p.campaign_character_id)
  or private.can_edit_creation(p.creation_id) or private.is_campaign_master(p.campaign_id)
  or (p.slot='token' and p.campaign_character_id is not null and exists(
   select 1 from public.campaign_characters c where c.id=p.campaign_character_id
    and c.owner_id=auth.uid() and private.is_campaign_member(c.campaign_id))));
$$;
create or replace function private.case_rights(p_permissions jsonb,p_viewer uuid) returns jsonb
 language sql immutable set search_path='' as $$
 select '{"create":true,"move":true,"link":true,"draw":true,"mark":true,"comment":true,"edit_others":false,"delete_others":false}'::jsonb
  || coalesce(p_permissions->'all','{}'::jsonb) || coalesce(p_permissions->'users'->(p_viewer::text),'{}'::jsonb);
$$;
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
create or replace function public.case_discard_uploads(p_campaign uuid,p_assets uuid[]) returns void
 language plpgsql security definer set search_path='' as $$
declare item uuid;
begin
 perform private.case_master(p_campaign);
 if p_assets is null or cardinality(p_assets)>800 then raise exception 'Lista inválida' using errcode='22023'; end if;
 foreach item in array p_assets loop perform private.retire_tabletop_image(p_campaign,item,auth.uid()); end loop;
end $$;
drop function public.case_upload(uuid,uuid,jsonb),public.case_delete_upload(uuid),private.case_draft_asset(uuid,uuid);
alter table public.case_documents drop column author_id,drop column preset;

-- Depois: supabase migration repair --status reverted 20261223120000
commit;
