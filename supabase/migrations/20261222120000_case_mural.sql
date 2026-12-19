begin;

-- Mural de Investigação.
-- Três camadas separadas:
--   1. Acervo do mestre (case_folders, case_documents, case_pages): só o mestre lê.
--   2. Entregas (case_deliveries*): cópia do que cada jogador pode abrir. Não carrega o
--      documento de origem, a numeração original das páginas nem o nome dos leitores.
--   3. Mural (case_items, case_links, case_marks, case_comments): trabalho do grupo.
-- Jogador nunca lê tabela: toda leitura passa por private.case_delta, que aplica a mesma
-- regra de visibilidade à carga inicial, à sincronização e ao aviso em tempo real.

-- ---------------------------------------------------------------- tabelas
create table public.case_boards (
 campaign_id uuid primary key references public.campaigns(id) on delete cascade,
 title text not null default 'Mural do caso' check(length(trim(title)) between 1 and 80),
 enabled boolean not null default true,
 permissions jsonb not null default '{}'::jsonb check(jsonb_typeof(permissions)='object' and length(permissions::text)<=8000),
 changed_at timestamptz not null default clock_timestamp(),
 last_at timestamptz not null default clock_timestamp()
);

create table public.case_folders (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 parent_id uuid references public.case_folders(id) on delete set null,
 name text not null check(length(trim(name)) between 1 and 80),
 sort_order integer not null default 0,
 created_at timestamptz not null default now()
);
create index case_folders_campaign_idx on public.case_folders(campaign_id,sort_order);
create index case_folders_parent_idx on public.case_folders(parent_id);

create table public.case_documents (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 folder_id uuid references public.case_folders(id) on delete set null,
 clue_id uuid references public.campaign_clues(id) on delete set null,
 kind text not null default 'document' check(kind in ('photo','document','letter','note','diary','medical',
  'clipping','map','floorplan','operation','ritual','testimony','digital','audio','video','other')),
 title text not null check(length(trim(title)) between 1 and 160),
 summary text not null default '' check(length(summary)<=4000),
 master_note text not null default '' check(length(master_note)<=10000),
 location text not null default '' check(length(location)<=120),
 characters text[] not null default '{}' check(cardinality(characters)<=40),
 session_label text not null default '' check(length(session_label)<=80),
 category text not null default '' check(length(category)<=80),
 tags text[] not null default '{}' check(cardinality(tags)<=40),
 status text not null default 'active' check(status in ('active','archived')),
 version integer not null default 1 check(version>0),
 revision bigint not null default 1,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index case_documents_campaign_idx on public.case_documents(campaign_id,updated_at desc);
create index case_documents_folder_idx on public.case_documents(folder_id) where folder_id is not null;
create unique index case_documents_clue_idx on public.case_documents(clue_id) where clue_id is not null;

create table public.case_pages (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 document_id uuid not null references public.case_documents(id) on delete cascade,
 version integer not null default 1 check(version>0),
 position integer not null check(position between 1 and 400),
 side text not null default 'front' check(side in ('front','back')),
 origin text not null default 'original' check(origin in ('original','crop','censored')),
 source_page_id uuid references public.case_pages(id) on delete set null,
 label text not null default '' check(length(label)<=120),
 asset_id uuid references public.media_assets(id),
 preview_asset_id uuid references public.media_assets(id),
 width integer check(width between 1 and 20000),
 height integer check(height between 1 and 20000),
 body text not null default '' check(length(body)<=60000),
 created_at timestamptz not null default now(),
 check(asset_id is not null or length(trim(body))>0)
);
create index case_pages_document_idx on public.case_pages(document_id,version,position);
create index case_pages_campaign_idx on public.case_pages(campaign_id);
create index case_pages_source_idx on public.case_pages(source_page_id) where source_page_id is not null;
create index case_pages_asset_idx on public.case_pages(asset_id) where asset_id is not null;
create index case_pages_preview_idx on public.case_pages(preview_asset_id) where preview_asset_id is not null;

create table public.case_deliveries (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 document_id uuid not null references public.case_documents(id) on delete cascade,
 document_version integer not null default 1,
 kind text not null default 'document' check(length(kind)<=20),
 title text not null check(length(trim(title)) between 1 and 160),
 description text not null default '' check(length(description)<=4000),
 -- 'some' sem nenhum leitor é uma entrega preparada: só o mestre enxerga.
 audience text not null default 'some' check(audience in ('all','some')),
 allow_download boolean not null default false,
 movers uuid[] check(movers is null or cardinality(movers)<=40),
 revoked_at timestamptz,
 access_at timestamptz not null default clock_timestamp(),
 changed_at timestamptz not null default clock_timestamp(),
 master_at timestamptz not null default clock_timestamp(),
 created_at timestamptz not null default now()
);
create index case_deliveries_campaign_idx on public.case_deliveries(campaign_id);
create index case_deliveries_document_idx on public.case_deliveries(document_id);

create table public.case_delivery_readers (
 delivery_id uuid not null references public.case_deliveries(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 granted_at timestamptz not null default clock_timestamp(),
 primary key(delivery_id,user_id)
);
create index case_delivery_readers_user_idx on public.case_delivery_readers(user_id,delivery_id);
create index case_delivery_readers_campaign_idx on public.case_delivery_readers(campaign_id);

create table public.case_delivery_pages (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 delivery_id uuid not null references public.case_deliveries(id) on delete cascade,
 page_id uuid references public.case_pages(id) on delete set null,
 position integer not null,
 side text not null default 'front' check(side in ('front','back')),
 label text not null default '' check(length(label)<=120),
 asset_id uuid references public.media_assets(id),
 preview_asset_id uuid references public.media_assets(id),
 width integer,
 height integer,
 body text not null default '' check(length(body)<=60000)
);
create index case_delivery_pages_delivery_idx on public.case_delivery_pages(delivery_id,position);
create index case_delivery_pages_campaign_idx on public.case_delivery_pages(campaign_id);
create index case_delivery_pages_page_idx on public.case_delivery_pages(page_id) where page_id is not null;
create index case_delivery_pages_asset_idx on public.case_delivery_pages(asset_id) where asset_id is not null;
create index case_delivery_pages_preview_idx on public.case_delivery_pages(preview_asset_id) where preview_asset_id is not null;

create table public.case_items (
 id uuid primary key,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 author_id uuid not null references auth.users(id) on delete cascade,
 updated_by uuid,
 kind text not null check(kind in ('evidence','crop','note','text','question','hypothesis','timeline','region','view','shape','stroke')),
 -- Pessoal vale só para o autor: nem o mestre lê.
 personal boolean not null default false,
 delivery_id uuid references public.case_deliveries(id) on delete cascade,
 page_id uuid references public.case_delivery_pages(id) on delete set null,
 x double precision not null check(x between -200000 and 200000),
 y double precision not null check(y between -200000 and 200000),
 w double precision not null check(w between 4 and 12000),
 h double precision not null check(h between 4 and 12000),
 rot double precision not null default 0 check(rot between -360 and 360),
 z double precision not null default 0 check(z between -1e9 and 1e9),
 -- 0 livre, 1 travado, 2 travado pelo mestre.
 locked smallint not null default 0 check(locked between 0 and 2),
 group_id uuid,
 data jsonb not null default '{}'::jsonb check(jsonb_typeof(data)='object' and length(data::text)<=40000),
 revision bigint not null default 1,
 changed_at timestamptz not null default clock_timestamp(),
 shown_at timestamptz not null default clock_timestamp(),
 deleted_at timestamptz,
 created_at timestamptz not null default now(),
 check((kind in ('evidence','crop'))=(delivery_id is not null))
);
create index case_items_campaign_idx on public.case_items(campaign_id,changed_at);
create index case_items_author_idx on public.case_items(author_id);
create index case_items_delivery_idx on public.case_items(delivery_id) where delivery_id is not null;
create index case_items_page_idx on public.case_items(page_id) where page_id is not null;

create table public.case_links (
 id uuid primary key,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 author_id uuid not null references auth.users(id) on delete cascade,
 updated_by uuid,
 personal boolean not null default false,
 from_item uuid not null references public.case_items(id) on delete cascade,
 to_item uuid not null references public.case_items(id) on delete cascade,
 -- Âncoras normalizadas {x,y} e, para trecho de documento, {page,rect}.
 from_at jsonb not null default '{}'::jsonb check(jsonb_typeof(from_at)='object' and length(from_at::text)<=600),
 to_at jsonb not null default '{}'::jsonb check(jsonb_typeof(to_at)='object' and length(to_at::text)<=600),
 -- Linguagem visual do grupo. O sistema nunca confirma uma teoria.
 kind text not null default 'observed' check(kind in ('observed','hypothesis','doubt','contradiction')),
 color text not null default 'red' check(color ~ '^[a-z]{2,16}$'),
 width double precision not null default 2 check(width between 1 and 8),
 dashed boolean not null default false,
 title text not null default '' check(length(title)<=120),
 note text not null default '' check(length(note)<=2000),
 revision bigint not null default 1,
 changed_at timestamptz not null default clock_timestamp(),
 deleted_at timestamptz,
 created_at timestamptz not null default now(),
 check(from_item<>to_item)
);
create index case_links_campaign_idx on public.case_links(campaign_id,changed_at);
create index case_links_from_idx on public.case_links(from_item);
create index case_links_to_idx on public.case_links(to_item);
create index case_links_author_idx on public.case_links(author_id);

create table public.case_marks (
 id uuid primary key,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 author_id uuid not null references auth.users(id) on delete cascade,
 updated_by uuid,
 personal boolean not null default false,
 page_id uuid not null references public.case_delivery_pages(id) on delete cascade,
 kind text not null default 'highlight' check(kind in ('highlight','rect','circle','arrow','stroke','point')),
 color text not null default 'amber' check(color ~ '^[a-z]{2,16}$'),
 shape jsonb not null check(jsonb_typeof(shape)='object' and length(shape::text)<=20000),
 note text not null default '' check(length(note)<=2000),
 revision bigint not null default 1,
 changed_at timestamptz not null default clock_timestamp(),
 deleted_at timestamptz,
 created_at timestamptz not null default now()
);
create index case_marks_campaign_idx on public.case_marks(campaign_id,changed_at);
create index case_marks_page_idx on public.case_marks(page_id);
create index case_marks_author_idx on public.case_marks(author_id);

create table public.case_comments (
 id uuid primary key,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 author_id uuid not null references auth.users(id) on delete cascade,
 updated_by uuid,
 item_id uuid references public.case_items(id) on delete cascade,
 mark_id uuid references public.case_marks(id) on delete cascade,
 page_id uuid references public.case_delivery_pages(id) on delete cascade,
 parent_id uuid references public.case_comments(id) on delete cascade,
 body text not null check(length(trim(body)) between 1 and 4000),
 mentions uuid[] not null default '{}' check(cardinality(mentions)<=20),
 resolved boolean not null default false,
 revision bigint not null default 1,
 changed_at timestamptz not null default clock_timestamp(),
 deleted_at timestamptz,
 created_at timestamptz not null default now(),
 check(num_nonnulls(item_id,mark_id,page_id)=1)
);
create index case_comments_campaign_idx on public.case_comments(campaign_id,changed_at);
create index case_comments_item_idx on public.case_comments(item_id) where item_id is not null;
create index case_comments_mark_idx on public.case_comments(mark_id) where mark_id is not null;
create index case_comments_page_idx on public.case_comments(page_id) where page_id is not null;
create index case_comments_parent_idx on public.case_comments(parent_id) where parent_id is not null;
create index case_comments_author_idx on public.case_comments(author_id);

-- Idempotência: repetir a mesma operação devolve o resultado guardado.
create table public.case_operations (
 actor_id uuid not null references auth.users(id) on delete cascade,
 op_id uuid not null,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 hash text not null,
 result jsonb not null,
 created_at timestamptz not null default now(),
 primary key(actor_id,op_id)
);
create index case_operations_campaign_idx on public.case_operations(campaign_id,created_at);

-- Uma linha por pessoa e campanha. É a única tabela do mural no Realtime e cada um só lê
-- a própria linha, com o pedaço que já foi filtrado para ela. A sequência é da pessoa:
-- um buraco nunca denuncia movimento secreto.
create table public.case_feed (
 key text primary key,
 viewer_id uuid not null references auth.users(id) on delete cascade,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 seq bigint not null default 0,
 at timestamptz not null default clock_timestamp(),
 payload jsonb not null default '{}'::jsonb,
 reset_at timestamptz not null default '-infinity',
 seen_at timestamptz not null default now(),
 unique(campaign_id,viewer_id)
);
create index case_feed_viewer_idx on public.case_feed(viewer_id);

do $$ declare item text;begin
 foreach item in array array['case_boards','case_folders','case_documents','case_pages','case_deliveries',
  'case_delivery_readers','case_delivery_pages','case_items','case_links','case_marks','case_comments',
  'case_operations','case_feed'] loop
  execute format('alter table public.%I enable row level security',item);
  execute format('revoke all on public.%I from public,anon,authenticated',item);
 end loop;
 foreach item in array array['case_boards','case_folders','case_documents','case_pages','case_deliveries',
  'case_delivery_readers','case_delivery_pages','case_items','case_links','case_marks','case_comments'] loop
  execute format('create trigger guard_campaign_deletion_activity before insert or update or delete on public.%I for each row execute function private.guard_campaign_deletion_activity()',item);
 end loop;
end $$;

create trigger case_documents_revision before update on public.case_documents
 for each row execute function private.bump_revision();

-- ---------------------------------------------------------------- acervo do mestre
create policy case_folders_master on public.case_folders for all to authenticated
 using((select private.account_ready()) and private.is_campaign_master(campaign_id))
 with check((select private.account_ready()) and private.is_campaign_master(campaign_id));
create policy case_documents_master on public.case_documents for all to authenticated
 using((select private.account_ready()) and private.is_campaign_master(campaign_id))
 with check((select private.account_ready()) and private.is_campaign_master(campaign_id));
create policy case_pages_master on public.case_pages for select to authenticated
 using((select private.account_ready()) and private.is_campaign_master(campaign_id));
grant select,delete on public.case_folders to authenticated;
grant insert(id,campaign_id,parent_id,name,sort_order),update(parent_id,name,sort_order) on public.case_folders to authenticated;
grant select on public.case_documents,public.case_pages to authenticated;
grant insert(id,campaign_id,folder_id,kind,title,summary,master_note,location,characters,session_label,category,tags,status),
 update(folder_id,kind,title,summary,master_note,location,characters,session_label,category,tags,status)
 on public.case_documents to authenticated;

create policy case_feed_own on public.case_feed for select to authenticated
 using(viewer_id=(select auth.uid()) and (select private.account_ready()));
grant select(key,viewer_id,campaign_id,seq,at,payload) on public.case_feed to authenticated;
alter publication supabase_realtime add table public.case_feed;

-- Mesma campanha da pasta-mãe, sem ciclo e no máximo quatro níveis.
create function private.check_case_folder() returns trigger language plpgsql security definer set search_path='' as $$
declare cursor_id uuid:=new.parent_id;depth integer:=1;below integer;
begin
 if new.parent_id is not null and not exists(select 1 from public.case_folders f
  where f.id=new.parent_id and f.campaign_id=new.campaign_id) then raise exception 'Pasta indisponível' using errcode='22023'; end if;
 while cursor_id is not null loop
  if cursor_id=new.id then raise exception 'Uma pasta não pode ficar dentro dela mesma' using errcode='22023'; end if;
  depth:=depth+1;
  if depth>4 then raise exception 'Limite de quatro níveis de pastas' using errcode='22023'; end if;
  select parent_id into cursor_id from public.case_folders where id=cursor_id;
 end loop;
 if tg_op='UPDATE' and new.parent_id is distinct from old.parent_id then
  with recursive tree(id,level) as (
   select f.id,1 from public.case_folders f where f.parent_id=new.id
   union all select f.id,t.level+1 from public.case_folders f join tree t on f.parent_id=t.id where t.level<5
  ) select coalesce(max(level),0) into below from tree;
  if depth+below>4 then raise exception 'Limite de quatro níveis de pastas' using errcode='22023'; end if;
 end if;
 return new;
end $$;
create trigger case_folders_check before insert or update of parent_id on public.case_folders
 for each row execute function private.check_case_folder();

create function private.check_case_document() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.folder_id is not null and not exists(select 1 from public.case_folders f
  where f.id=new.folder_id and f.campaign_id=new.campaign_id) then raise exception 'Pasta indisponível' using errcode='22023'; end if;
 return new;
end $$;
create trigger case_documents_check before insert or update of folder_id on public.case_documents
 for each row execute function private.check_case_document();

-- ---------------------------------------------------------------- permissões e visibilidade
create function private.case_role(p_campaign uuid) returns text
 language sql stable security definer set search_path='' as $$
 select case when not private.account_ready() then null
  when private.is_campaign_master(p_campaign) then 'master'
  when private.is_campaign_member(p_campaign) and not exists(
   select 1 from public.case_boards b where b.campaign_id=p_campaign and not b.enabled) then 'player' end;
$$;

-- Padrão: o jogador trabalha no mural, mas não altera nem apaga o que é de outro.
create function private.case_rights(p_permissions jsonb,p_viewer uuid) returns jsonb
 language sql immutable set search_path='' as $$
 select '{"create":true,"move":true,"link":true,"draw":true,"mark":true,"comment":true,"edit_others":false,"delete_others":false}'::jsonb
  || coalesce(p_permissions->'all','{}'::jsonb) || coalesce(p_permissions->'users'->(p_viewer::text),'{}'::jsonb);
$$;

-- O que cada um pode abrir. "gained" é quando o acesso começou para essa pessoa.
create function private.case_seen(p_campaign uuid,p_viewer uuid,p_master boolean)
 returns table(delivery_id uuid,gained timestamptz,everyone boolean) language sql stable set search_path='' as $$
 select d.id,case when p_master then d.created_at when d.audience='all' then d.access_at else greatest(r.granted_at,d.access_at) end,
  d.audience='all' and d.revoked_at is null
 from public.case_deliveries d
 left join public.case_delivery_readers r on r.delivery_id=d.id and r.user_id=p_viewer
 where d.campaign_id=p_campaign and (p_master or (d.revoked_at is null and (d.audience='all' or r.user_id is not null)));
$$;

-- Única fonte de leitura do mural. p_since nulo traz tudo; com data, só o que mudou ou
-- passou a ser visível desde então. p_private é de quem são as anotações pessoais incluídas
-- (nulo quando o mestre confere a visão de um jogador: as notas pessoais dele continuam dele).
create function private.case_delta(p_campaign uuid,p_viewer uuid,p_master boolean,p_private uuid,p_since timestamptz)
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

-- Leitura do arquivo: só enquanto houver entrega aberta para a pessoa.
create function private.case_can_read_asset(p_asset uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select private.account_ready() and exists(
  select 1 from public.case_delivery_pages p join public.case_deliveries d on d.id=p.delivery_id
  where (p.asset_id=p_asset or p.preview_asset_id=p_asset) and d.revoked_at is null
   and private.case_role(d.campaign_id)='player'
   and (d.audience='all' or exists(select 1 from public.case_delivery_readers r
     where r.delivery_id=d.id and r.user_id=(select auth.uid()))));
$$;
create or replace function private.can_read_asset(p public.media_assets) returns boolean
 language sql stable set search_path='' as $$
 select private.can_read_asset_before_encounters(p) or private.can_read_encounter_portrait(p)
  or (p.campaign_id is not null and private.case_can_read_asset(p.id))
$$;
create policy case_assets_read on public.media_assets for select to authenticated
 using(campaign_id is not null and private.case_can_read_asset(id));

-- ---------------------------------------------------------------- escrita e aviso
-- Toda escrita passa por este cadeado: ordem única por campanha e horário crescente.
create function private.case_begin(p_campaign uuid) returns timestamptz
 language plpgsql security definer set search_path='' as $$
declare moment timestamptz;
begin
 insert into public.case_boards(campaign_id) values(p_campaign) on conflict do nothing;
 select last_at into moment from public.case_boards where campaign_id=p_campaign for update;
 moment:=greatest(clock_timestamp(),moment+interval '1 microsecond');
 update public.case_boards set last_at=moment where campaign_id=p_campaign;
 return moment;
end $$;

-- Recalcula o que mudou para cada pessoa com o mural aberto e grava na linha dela.
create function private.case_publish(p_campaign uuid,p_at timestamptz,p_lost uuid[]) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare viewer record;change jsonb;mine jsonb:='{}';place bigint;
begin
 -- Quem perdeu acesso recarrega tudo: a tela dele não recebe a lista do que sumiu.
 update public.case_feed set reset_at=p_at where campaign_id=p_campaign and viewer_id=any(p_lost);
 for viewer in select f.key,f.viewer_id,c.owner_id=f.viewer_id master from public.case_feed f
  join public.campaigns c on c.id=f.campaign_id
  where f.campaign_id=p_campaign and (f.seen_at>now()-interval '36 hours' or f.viewer_id=auth.uid())
   and (c.owner_id=f.viewer_id or exists(select 1 from public.campaign_members m
    where m.campaign_id=p_campaign and m.user_id=f.viewer_id))
  order by f.viewer_id
 loop
  change:=case when viewer.viewer_id=any(p_lost) then '{"reset":true}'::jsonb
   else private.case_delta(p_campaign,viewer.viewer_id,viewer.master,viewer.viewer_id,p_at) end;
  if change='{}'::jsonb then continue; end if;
  update public.case_feed set seq=seq+1,at=p_at,
   payload=case when length(change::text)>100000 then '{"sync":true}'::jsonb else change end
   where key=viewer.key returning seq into place;
  if viewer.viewer_id=auth.uid() then mine:=jsonb_build_object('seq',place,'at',p_at,'change',change); end if;
 end loop;
 return mine;
end $$;

-- Carga inicial e recuperação após queda. p_as: o mestre confere o que outra pessoa recebe
-- (o UUID zero representa um jogador sem nenhuma entrega reservada).
create function public.case_sync(p_campaign uuid,p_since timestamptz default null,p_as uuid default null) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();role text:=private.case_role(p_campaign);moment timestamptz;feed public.case_feed%rowtype;
 floor_at timestamptz:=p_since;change jsonb;
begin
 if role is null then
  if private.account_ready() and private.is_campaign_member(p_campaign) then return '{"disabled":true}'::jsonb; end if;
  raise exception 'Mural indisponível' using errcode='42501';
 end if;
 if p_as is not null and role<>'master' then raise exception 'Mural indisponível' using errcode='42501'; end if;
 insert into public.case_boards(campaign_id) values(p_campaign) on conflict do nothing;
 -- Espera a escrita em andamento terminar; sem isso, ela poderia ficar fora desta leitura e da próxima.
 perform 1 from public.case_boards where campaign_id=p_campaign for share;
 moment:=clock_timestamp();
 if p_as is not null then
  return jsonb_build_object('full',true,'as',p_as,'role','player',
   'change',private.case_delta(p_campaign,p_as,false,null,null));
 end if;
 insert into public.case_feed(key,viewer_id,campaign_id) values(actor::text||':'||p_campaign::text,actor,p_campaign)
  on conflict(key) do update set seen_at=now() where public.case_feed.seen_at<now()-interval '1 hour';
 select * into feed from public.case_feed where key=actor::text||':'||p_campaign::text;
 if floor_at<=feed.reset_at or floor_at<moment-interval '7 days' or floor_at>moment then floor_at:=null; end if;
 change:=private.case_delta(p_campaign,actor,role='master',actor,floor_at);
 if floor_at is null and role='master' then
  delete from public.case_operations where campaign_id=p_campaign and created_at<now()-interval '3 days';
  delete from public.case_comments where campaign_id=p_campaign and deleted_at<now()-interval '30 days';
  delete from public.case_marks where campaign_id=p_campaign and deleted_at<now()-interval '30 days';
  delete from public.case_links where campaign_id=p_campaign and deleted_at<now()-interval '30 days';
  delete from public.case_items where campaign_id=p_campaign and deleted_at<now()-interval '30 days';
 end if;
 return jsonb_strip_nulls(jsonb_build_object('full',case when floor_at is null then true end,'role',role,'seq',feed.seq,'at',moment,
  'me',actor,'members',case when floor_at is null then (select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'master',nullif(p.master,false)) order by p.master desc,p.name)
   from (select a.user_id id,a.display_name name,true master from public.campaigns c join public.managed_accounts a on a.user_id=c.owner_id where c.id=p_campaign
    union all select a.user_id,a.display_name,false from public.campaign_members m join public.managed_accounts a on a.user_id=m.user_id
     where m.campaign_id=p_campaign and m.user_id<>(select owner_id from public.campaigns where id=p_campaign)) p) end,
  'change',change));
end $$;

-- Conflito é por campo: duas pessoas mexendo em coisas diferentes do mesmo cartão convivem;
-- mexendo na mesma, vence quem chegou primeiro e a outra recebe o estado atual.
create function private.case_stale(p_current jsonb,p_patch jsonb,p_was jsonb) returns boolean
 language plpgsql immutable set search_path='' as $$
declare item text;part text;
begin
 if p_was is null then return true; end if;
 for item in select jsonb_object_keys(p_patch) loop
  if item='data' then
   for part in select jsonb_object_keys(p_patch->'data') loop
    if coalesce(p_current->'data'->part,'null') is distinct from coalesce(p_was->'data'->part,'null') then return true; end if;
   end loop;
  elsif coalesce(p_current->item,'null') is distinct from coalesce(p_was->item,'null') then return true; end if;
 end loop;
 return false;
end $$;

-- Quem, além do autor, via uma anotação que está virando pessoal.
create function private.case_item_viewers(p_item public.case_items,p_actor uuid) returns uuid[]
 language sql stable set search_path='' as $$
 select coalesce(array_agg(f.viewer_id),'{}') from public.case_feed f join public.campaigns c on c.id=f.campaign_id
 where f.campaign_id=p_item.campaign_id and f.viewer_id<>p_actor and not p_item.personal and (p_item.delivery_id is null or exists(
  select 1 from private.case_seen(p_item.campaign_id,f.viewer_id,f.viewer_id=c.owner_id) s where s.delivery_id=p_item.delivery_id));
$$;

create function public.case_apply(p_campaign uuid,p_op uuid,p_ops jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid();role text:=private.case_role(p_campaign);boss boolean;rights jsonb;moment timestamptz;
 saved public.case_operations%rowtype;digest text:=md5(p_ops::text);results jsonb:='[]'::jsonb;lost uuid[]:='{}';
 op jsonb;v jsonb;act text;target_kind text;target uuid;fault text;seen uuid[];mine boolean;
 it public.case_items%rowtype;ln public.case_links%rowtype;mk public.case_marks%rowtype;cm public.case_comments%rowtype;
 geometry constant text[]:=array['x','y','w','h','rot','z','group','lock'];
begin
 if role is null then raise exception 'Mural indisponível' using errcode='42501'; end if;
 if p_op is null or jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) not between 1 and 400
  or length(p_ops::text)>600000 then raise exception 'Operação inválida' using errcode='22023'; end if;
 moment:=private.case_begin(p_campaign);
 select * into saved from public.case_operations o where o.actor_id=actor and o.op_id=p_op;
 if found then
  if saved.hash<>digest or saved.campaign_id<>p_campaign then raise exception 'Operação repetida com outro conteúdo' using errcode='22023'; end if;
  return jsonb_build_object('results',saved.result,'repeated',true);
 end if;
 boss:=role='master';
 select private.case_rights(b.permissions,actor) into rights from public.case_boards b where b.campaign_id=p_campaign;
 select coalesce(array_agg(s.delivery_id),'{}') into seen from private.case_seen(p_campaign,actor,boss) s;

 for op in select value from jsonb_array_elements(p_ops) loop
  fault:=null;
  begin
   act:=op->>'op';target_kind:=op->>'t';target:=(op->>'id')::uuid;v:=coalesce(op->'v','{}'::jsonb);
   if target is null or jsonb_typeof(v)<>'object' or act is null or act not in ('add','set','del','undel') then raise exception 'invalid' using errcode='22023'; end if;

   if target_kind='item' then
    select * into it from public.case_items i where i.id=target and i.campaign_id=p_campaign
     and (not i.personal or i.author_id=actor) and (i.delivery_id is null or i.delivery_id=any(seen)) for update;
    if act='add' then
     if not boss and not (rights->>(case when v->>'kind' in ('shape','stroke') then 'draw' else 'create' end))::boolean then fault:='denied';
     elsif exists(select 1 from public.case_items where id=target) then fault:='exists';
     elsif (select count(*) from public.case_items i where i.campaign_id=p_campaign and i.deleted_at is null)>=2500 then fault:='limit';
     elsif (v->>'delivery') is not null and not ((v->>'delivery')::uuid=any(seen)) then fault:='missing';
     elsif (v->>'page') is not null and not exists(select 1 from public.case_delivery_pages p
       where p.id=(v->>'page')::uuid and p.delivery_id=(v->>'delivery')::uuid) then fault:='missing';
     else
      insert into public.case_items(id,campaign_id,author_id,kind,personal,delivery_id,page_id,x,y,w,h,rot,z,locked,group_id,data,changed_at,shown_at)
      values(target,p_campaign,actor,v->>'kind',coalesce((v->>'private')::boolean,false),(v->>'delivery')::uuid,(v->>'page')::uuid,
       (v->>'x')::float8,(v->>'y')::float8,(v->>'w')::float8,(v->>'h')::float8,coalesce((v->>'rot')::float8,0),coalesce((v->>'z')::float8,0),
       case when boss then coalesce((v->>'lock')::int,0) else 0 end,(v->>'group')::uuid,coalesce(v->'data','{}'::jsonb),moment,moment);
     end if;
    elsif it.id is null then fault:='missing';
    else
     mine:=boss or it.author_id=actor;
     if act='undel' then
      if it.deleted_at is null then null;
      elsif not mine and it.updated_by is distinct from actor then fault:='denied';
      else update public.case_items set deleted_at=null,changed_at=moment,shown_at=moment,revision=revision+1,updated_by=actor where id=target; end if;
     elsif it.deleted_at is not null then fault:='missing';
     elsif act='del' then
      if not mine and not (rights->>'delete_others')::boolean then fault:='denied';
      elsif (it.locked=2 and not boss) or (it.locked=1 and not mine) then fault:='locked';
      else update public.case_items set deleted_at=moment,changed_at=moment,revision=revision+1,updated_by=actor where id=target; end if;
     else
      if not boss and v ?| geometry and (not (it.author_id=actor or (rights->>'move')::boolean)
        or exists(select 1 from public.case_deliveries d where d.id=it.delivery_id and d.movers is not null and not (actor=any(d.movers)))) then fault:='denied';
      elsif not boss and (it.locked=2 or coalesce((v->>'lock')::int,0)=2) then fault:='locked';
      elsif it.locked>0 and v ?| array['x','y','w','h','rot','data'] and coalesce((v->>'lock')::int,1)<>0 then fault:='locked';
      elsif v ?| array['data','page'] and not mine and not (rights->>'edit_others')::boolean then fault:='denied';
      elsif v ? 'private' and it.author_id<>actor then fault:='denied';
      elsif (v->>'page') is not null and not exists(select 1 from public.case_delivery_pages p
       where p.id=(v->>'page')::uuid and p.delivery_id=it.delivery_id) then fault:='missing';
      elsif (op->>'rev')::bigint is distinct from it.revision and private.case_stale(jsonb_build_object('x',it.x,'y',it.y,'w',it.w,'h',it.h,
        'rot',it.rot,'z',it.z,'lock',it.locked,'group',it.group_id,'private',it.personal,'page',it.page_id,'data',it.data),v,op->'was') then fault:='conflict';
      else
       update public.case_items i set
        x=case when v ? 'x' then (v->>'x')::float8 else i.x end,y=case when v ? 'y' then (v->>'y')::float8 else i.y end,
        w=case when v ? 'w' then (v->>'w')::float8 else i.w end,h=case when v ? 'h' then (v->>'h')::float8 else i.h end,
        rot=case when v ? 'rot' then (v->>'rot')::float8 else i.rot end,z=case when v ? 'z' then (v->>'z')::float8 else i.z end,
        locked=case when v ? 'lock' then (v->>'lock')::int else i.locked end,
        group_id=case when v ? 'group' then (v->>'group')::uuid else i.group_id end,
        page_id=case when v ? 'page' then (v->>'page')::uuid else i.page_id end,
        personal=case when v ? 'private' then (v->>'private')::boolean else i.personal end,
        shown_at=case when v ? 'private' then moment else i.shown_at end,
        data=case when v ? 'data' then jsonb_strip_nulls(i.data||(v->'data')) else i.data end,
        changed_at=moment,revision=i.revision+1,updated_by=actor where i.id=target;
       if (v->>'private')::boolean then lost:=lost||private.case_item_viewers(it,actor); end if;
      end if;
     end if;
    end if;

   elsif target_kind='link' then
    select l.* into ln from public.case_links l where l.id=target and l.campaign_id=p_campaign and (not l.personal or l.author_id=actor)
     and not exists(select 1 from public.case_items i where i.id in (l.from_item,l.to_item)
      and ((i.personal and i.author_id<>actor) or (i.delivery_id is not null and not i.delivery_id=any(seen)))) for update;
    if act='add' or (act='set' and v ?| array['from','to']) then
     if (select count(*) from public.case_items i where i.campaign_id=p_campaign and i.deleted_at is null
       and i.id in (coalesce((v->>'from')::uuid,ln.from_item),coalesce((v->>'to')::uuid,ln.to_item))
       and (not i.personal or i.author_id=actor) and (i.delivery_id is null or i.delivery_id=any(seen)))<>2 then fault:='missing'; end if;
    end if;
    if fault is not null then null;
    elsif act='add' then
     if not boss and not (rights->>'link')::boolean then fault:='denied';
     elsif exists(select 1 from public.case_links where id=target) then fault:='exists';
     elsif (select count(*) from public.case_links l where l.campaign_id=p_campaign and l.deleted_at is null)>=4000 then fault:='limit';
     else
      insert into public.case_links(id,campaign_id,author_id,personal,from_item,to_item,from_at,to_at,kind,color,width,dashed,title,note,changed_at)
      values(target,p_campaign,actor,coalesce((v->>'private')::boolean,false),(v->>'from')::uuid,(v->>'to')::uuid,
       coalesce(v->'from_at','{}'),coalesce(v->'to_at','{}'),coalesce(v->>'kind','observed'),coalesce(v->>'color','red'),
       coalesce((v->>'width')::float8,2),coalesce((v->>'dashed')::boolean,false),coalesce(v->>'title',''),coalesce(v->>'note',''),moment);
     end if;
    elsif ln.id is null then fault:='missing';
    else
     mine:=boss or ln.author_id=actor;
     if act='undel' then
      if ln.deleted_at is null then null;
      elsif not mine and ln.updated_by is distinct from actor then fault:='denied';
      else update public.case_links set deleted_at=null,changed_at=moment,revision=revision+1,updated_by=actor where id=target; end if;
     elsif ln.deleted_at is not null then fault:='missing';
     elsif act='del' then
      if not mine and not (rights->>'delete_others')::boolean then fault:='denied';
      else update public.case_links set deleted_at=moment,changed_at=moment,revision=revision+1,updated_by=actor where id=target; end if;
     elsif (not mine and not (rights->>'edit_others')::boolean) or (v ? 'private' and ln.author_id<>actor) then fault:='denied';
     elsif (op->>'rev')::bigint is distinct from ln.revision and private.case_stale(jsonb_build_object('from',ln.from_item,'to',ln.to_item,
       'from_at',ln.from_at,'to_at',ln.to_at,'kind',ln.kind,'color',ln.color,'width',ln.width,'dashed',ln.dashed,'title',ln.title,'note',ln.note,
       'private',ln.personal),v,op->'was') then fault:='conflict';
     else
      update public.case_links l set from_item=coalesce((v->>'from')::uuid,l.from_item),to_item=coalesce((v->>'to')::uuid,l.to_item),
       from_at=coalesce(v->'from_at',l.from_at),to_at=coalesce(v->'to_at',l.to_at),kind=coalesce(v->>'kind',l.kind),
       color=coalesce(v->>'color',l.color),width=coalesce((v->>'width')::float8,l.width),dashed=coalesce((v->>'dashed')::boolean,l.dashed),
       title=coalesce(v->>'title',l.title),note=coalesce(v->>'note',l.note),personal=coalesce((v->>'private')::boolean,l.personal),
       changed_at=moment,revision=l.revision+1,updated_by=actor where l.id=target;
      -- Virou pessoal, ou passou a apontar para algo que outra pessoa não vê.
      if (coalesce((v->>'private')::boolean,false) and not ln.personal) or v ?| array['from','to'] then
       select lost||coalesce(array_agg(f.viewer_id),'{}') into lost from public.case_feed f join public.campaigns c on c.id=f.campaign_id
        where f.campaign_id=p_campaign and f.viewer_id<>actor and not ln.personal
        and not exists(select 1 from public.case_items i where i.id in (ln.from_item,ln.to_item)
         and not (f.viewer_id=any(private.case_item_viewers(i,actor))))
        and ((v->>'private')::boolean is true or exists(select 1 from public.case_links l join public.case_items i on i.id in (l.from_item,l.to_item)
         where l.id=target and not (f.viewer_id=any(private.case_item_viewers(i,actor)))));
      end if;
     end if;
    end if;

   elsif target_kind='mark' then
    select m.* into mk from public.case_marks m join public.case_delivery_pages p on p.id=m.page_id
     where m.id=target and m.campaign_id=p_campaign and (not m.personal or m.author_id=actor) and p.delivery_id=any(seen) for update of m;
    if act='add' then
     if not boss and not (rights->>'mark')::boolean then fault:='denied';
     elsif exists(select 1 from public.case_marks where id=target) then fault:='exists';
     elsif not exists(select 1 from public.case_delivery_pages p where p.id=(v->>'page')::uuid and p.delivery_id=any(seen)) then fault:='missing';
     elsif (select count(*) from public.case_marks m where m.campaign_id=p_campaign and m.deleted_at is null)>=5000 then fault:='limit';
     else
      insert into public.case_marks(id,campaign_id,author_id,personal,page_id,kind,color,shape,note,changed_at)
      values(target,p_campaign,actor,coalesce((v->>'private')::boolean,false),(v->>'page')::uuid,coalesce(v->>'kind','highlight'),
       coalesce(v->>'color','amber'),v->'shape',coalesce(v->>'note',''),moment);
     end if;
    elsif mk.id is null then fault:='missing';
    else
     mine:=boss or mk.author_id=actor;
     if act='undel' then
      if not mine then fault:='denied'; else update public.case_marks set deleted_at=null,changed_at=moment,revision=revision+1 where id=target; end if;
     elsif mk.deleted_at is not null then fault:='missing';
     elsif act='del' then
      if not mine and not (rights->>'delete_others')::boolean then fault:='denied';
      else update public.case_marks set deleted_at=moment,changed_at=moment,revision=revision+1,updated_by=actor where id=target; end if;
     elsif v ? 'private' or (not mine and not (rights->>'edit_others')::boolean) then fault:='denied';
     elsif (op->>'rev')::bigint is distinct from mk.revision
      and private.case_stale(jsonb_build_object('color',mk.color,'note',mk.note,'shape',mk.shape,'kind',mk.kind),v,op->'was') then fault:='conflict';
     else update public.case_marks m set color=coalesce(v->>'color',m.color),note=coalesce(v->>'note',m.note),shape=coalesce(v->'shape',m.shape),
       changed_at=moment,revision=m.revision+1,updated_by=actor where m.id=target;
     end if;
    end if;

   elsif target_kind='comment' then
    select c.* into cm from public.case_comments c where c.id=target and c.campaign_id=p_campaign for update;
    if act<>'add' and cm.id is not null then
     v:=(v-array['item','mark','page'])||jsonb_strip_nulls(jsonb_build_object('item',cm.item_id,'mark',cm.mark_id,'page',cm.page_id));
    end if;
    -- O alvo precisa estar visível para quem comenta.
    if not exists(select 1 from public.case_items i where i.id=(v->>'item')::uuid and i.campaign_id=p_campaign and i.deleted_at is null
       and (not i.personal or i.author_id=actor) and (i.delivery_id is null or i.delivery_id=any(seen)))
     and not exists(select 1 from public.case_marks m join public.case_delivery_pages p on p.id=m.page_id where m.id=(v->>'mark')::uuid
       and m.deleted_at is null and (not m.personal or m.author_id=actor) and p.delivery_id=any(seen))
     and not exists(select 1 from public.case_delivery_pages p where p.id=(v->>'page')::uuid and p.delivery_id=any(seen)) then fault:='missing';
    elsif not boss and not (rights->>'comment')::boolean then fault:='denied';
    elsif act='add' then
     if exists(select 1 from public.case_comments where id=target) then fault:='exists';
     elsif (v->>'parent') is not null and not exists(select 1 from public.case_comments c where c.id=(v->>'parent')::uuid and c.campaign_id=p_campaign
       and c.parent_id is null and c.deleted_at is null and c.item_id is not distinct from (v->>'item')::uuid
       and c.mark_id is not distinct from (v->>'mark')::uuid and c.page_id is not distinct from (v->>'page')::uuid) then fault:='missing';
     elsif (select count(*) from public.case_comments c where c.campaign_id=p_campaign and c.deleted_at is null)>=8000 then fault:='limit';
     else
      insert into public.case_comments(id,campaign_id,author_id,item_id,mark_id,page_id,parent_id,body,mentions,changed_at)
      values(target,p_campaign,actor,(v->>'item')::uuid,(v->>'mark')::uuid,(v->>'page')::uuid,(v->>'parent')::uuid,v->>'body',
       coalesce((select array_agg(distinct x::uuid) from jsonb_array_elements_text(coalesce(v->'mentions','[]')) x
        where exists(select 1 from public.campaign_members m where m.campaign_id=p_campaign and m.user_id=x::uuid)
         or exists(select 1 from public.campaigns c where c.id=p_campaign and c.owner_id=x::uuid)),'{}'),moment);
     end if;
    elsif cm.id is null then fault:='missing';
    elsif act='undel' then
     if cm.author_id<>actor and not boss then fault:='denied';
     else update public.case_comments set deleted_at=null,changed_at=moment,revision=revision+1 where id=target; end if;
    elsif cm.deleted_at is not null then fault:='missing';
    elsif act='del' then
     if cm.author_id<>actor and not boss then fault:='denied';
     else update public.case_comments set deleted_at=moment,changed_at=moment,revision=revision+1,updated_by=actor where id=target; end if;
    elsif v ? 'body' and cm.author_id<>actor then fault:='denied';
    else update public.case_comments c set body=coalesce(v->>'body',c.body),resolved=coalesce((v->>'resolved')::boolean,c.resolved),
      changed_at=moment,revision=c.revision+1,updated_by=actor where c.id=target;
    end if;
   else fault:='invalid';
   end if;
  exception when data_exception or check_violation or not_null_violation or foreign_key_violation or unique_violation then fault:='invalid';
  end;
  results:=results||jsonb_build_array(case when fault is null then jsonb_build_object('id',op->'id','ok',true)
   else jsonb_build_object('id',op->'id','error',fault) end);
 end loop;

 insert into public.case_operations(actor_id,op_id,campaign_id,hash,result) values(actor,p_op,p_campaign,digest,results);
 return jsonb_build_object('results',results)||private.case_publish(p_campaign,moment,lost);
end $$;

-- ---------------------------------------------------------------- funções do mestre
create function private.case_master(p_campaign uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if private.case_role(p_campaign) is distinct from 'master' then raise exception 'Documento indisponível' using errcode='42501'; end if;
end $$;

create function public.case_settings(p_campaign uuid,p_patch jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare moment timestamptz;lost uuid[]:='{}';
begin
 perform private.case_master(p_campaign);
 moment:=private.case_begin(p_campaign);
 update public.case_boards b set title=coalesce(p_patch->>'title',b.title),enabled=coalesce((p_patch->>'enabled')::boolean,b.enabled),
  permissions=coalesce(p_patch->'permissions',b.permissions),changed_at=moment where b.campaign_id=p_campaign;
 if p_patch ? 'enabled' then select coalesce(array_agg(user_id),'{}') into lost from public.campaign_members where campaign_id=p_campaign; end if;
 return private.case_publish(p_campaign,moment,lost);
end $$;

create function private.case_check_asset(p_campaign uuid,p_asset uuid) returns uuid
 language plpgsql security definer set search_path='' as $$
begin
 if p_asset is not null and not exists(select 1 from public.media_assets a where a.id=p_asset and a.campaign_id=p_campaign
  and a.slot='image' and a.visibility='private') then raise exception 'Imagem indisponível' using errcode='22023'; end if;
 return p_asset;
end $$;

-- Acrescenta páginas, recortes, versos ou uma nova versão. A versão anterior e o que já foi
-- entregue não mudam.
create function public.case_save_pages(p_document uuid,p_pages jsonb,p_new_version boolean default false) returns setof public.case_pages
 language plpgsql security definer set search_path='' as $$
declare doc public.case_documents%rowtype;page jsonb;place integer;
begin
 select * into doc from public.case_documents where id=p_document for update;
 perform private.case_master(doc.campaign_id);
 if jsonb_typeof(p_pages) is distinct from 'array' or jsonb_array_length(p_pages) not between 1 and 200 then
  raise exception 'Páginas inválidas' using errcode='22023'; end if;
 if p_new_version then doc.version:=doc.version+1; end if;
 update public.case_documents set version=doc.version,updated_at=now() where id=p_document;
 select coalesce(max(c.position),0) into place from public.case_pages c where c.document_id=p_document and c.version=doc.version;
 for page in select value from jsonb_array_elements(p_pages) loop
  place:=place+1;
  return query insert into public.case_pages(id,campaign_id,document_id,version,position,side,origin,source_page_id,label,asset_id,preview_asset_id,width,height,body)
   values(coalesce((page->>'id')::uuid,gen_random_uuid()),doc.campaign_id,p_document,doc.version,place,coalesce(page->>'side','front'),coalesce(page->>'origin','original'),
    (select s.id from public.case_pages s where s.id=(page->>'source')::uuid and s.document_id=p_document),coalesce(page->>'label',''),
    private.case_check_asset(doc.campaign_id,(page->>'asset')::uuid),private.case_check_asset(doc.campaign_id,(page->>'preview')::uuid),
    (page->>'w')::int,(page->>'h')::int,coalesce(page->>'body','')) returning *;
 end loop;
end $$;

create function private.case_fill_delivery(p_delivery public.case_deliveries,p_pages jsonb) returns void
 language plpgsql security definer set search_path='' as $$
declare entry jsonb;source public.case_pages%rowtype;place integer;
begin
 if jsonb_typeof(p_pages) is distinct from 'array' or jsonb_array_length(p_pages) not between 1 and 200 then
  raise exception 'Escolha ao menos uma página' using errcode='22023'; end if;
 select coalesce(max(position),0) into place from public.case_delivery_pages where delivery_id=p_delivery.id;
 for entry in select value from jsonb_array_elements(p_pages) loop
  select * into source from public.case_pages where id=(entry->>'page')::uuid and document_id=p_delivery.document_id;
  if not found then raise exception 'Página indisponível' using errcode='22023'; end if;
  if exists(select 1 from public.case_delivery_pages where delivery_id=p_delivery.id and page_id=source.id) then continue; end if;
  -- O texto só acompanha a imagem quando o mestre marca; sem imagem, o texto é a página.
  if source.asset_id is null and not coalesce((entry->>'text')::boolean,false) then raise exception 'Página sem conteúdo' using errcode='22023'; end if;
  place:=place+1;
  insert into public.case_delivery_pages(campaign_id,delivery_id,page_id,position,side,label,asset_id,preview_asset_id,width,height,body)
   values(p_delivery.campaign_id,p_delivery.id,source.id,place,source.side,coalesce(entry->>'label',''),source.asset_id,source.preview_asset_id,
    source.width,source.height,case when coalesce((entry->>'text')::boolean,false) then source.body else '' end);
 end loop;
end $$;

create function private.case_set_readers(p_delivery uuid,p_campaign uuid,p_readers jsonb,p_at timestamptz) returns void
 language plpgsql security definer set search_path='' as $$
declare chosen uuid[];
begin
 select coalesce(array_agg(distinct x::uuid),'{}') into chosen from jsonb_array_elements_text(coalesce(p_readers,'[]')) x;
 if exists(select 1 from unnest(chosen) c where not exists(select 1 from public.campaign_members m where m.campaign_id=p_campaign and m.user_id=c)) then
  raise exception 'Participante indisponível' using errcode='22023'; end if;
 delete from public.case_delivery_readers where delivery_id=p_delivery and not user_id=any(chosen);
 insert into public.case_delivery_readers(delivery_id,user_id,campaign_id,granted_at) select p_delivery,c,p_campaign,p_at from unnest(chosen) c on conflict do nothing;
end $$;

create function private.case_uuids(p_list jsonb) returns uuid[] language sql immutable set search_path='' as $$
 select case when jsonb_typeof(p_list)='array' then (select coalesce(array_agg(x::uuid),'{}') from jsonb_array_elements_text(p_list) x) end;
$$;

-- Cria a entrega e, se pedido, já fixa no mural. Repetir o mesmo id não duplica.
create function public.case_deliver(p_document uuid,p_delivery uuid,p_spec jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare doc public.case_documents%rowtype;sent public.case_deliveries%rowtype;moment timestamptz;place jsonb:=p_spec->'place';
begin
 select * into doc from public.case_documents where id=p_document;
 perform private.case_master(doc.campaign_id);
 moment:=private.case_begin(doc.campaign_id);
 select * into sent from public.case_deliveries where id=p_delivery;
 if found then
  if sent.document_id<>p_document then raise exception 'Entrega indisponível' using errcode='22023'; end if;
  return jsonb_build_object('repeated',true);
 end if;
 insert into public.case_deliveries(id,campaign_id,document_id,document_version,kind,title,description,audience,allow_download,movers,access_at,changed_at,master_at)
  values(p_delivery,doc.campaign_id,doc.id,doc.version,doc.kind,coalesce(nullif(trim(p_spec->>'title'),''),doc.title),coalesce(p_spec->>'description',''),
   coalesce(p_spec->>'audience','some'),coalesce((p_spec->>'download')::boolean,false),private.case_uuids(p_spec->'movers'),
   moment,moment,moment) returning * into sent;
 perform private.case_set_readers(sent.id,sent.campaign_id,case when sent.audience='some' then p_spec->'readers' end,moment);
 perform private.case_fill_delivery(sent,p_spec->'pages');
 if jsonb_typeof(place)='object' then
  insert into public.case_items(id,campaign_id,author_id,kind,delivery_id,x,y,w,h,rot,z,changed_at,shown_at)
   values((place->>'id')::uuid,doc.campaign_id,auth.uid(),'evidence',sent.id,(place->>'x')::float8,(place->>'y')::float8,(place->>'w')::float8,(place->>'h')::float8,
    coalesce((place->>'rot')::float8,0),coalesce((place->>'z')::float8,0),moment,moment);
 end if;
 return private.case_publish(doc.campaign_id,moment,'{}');
end $$;

-- Ajusta uma entrega: texto, leitores, revogar, reabrir, acrescentar ou retirar página.
create function public.case_update_delivery(p_delivery uuid,p_patch jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare old_row public.case_deliveries%rowtype;new_row public.case_deliveries%rowtype;moment timestamptz;had uuid[];lost uuid[];opened boolean;
begin
 select * into old_row from public.case_deliveries where id=p_delivery;
 perform private.case_master(old_row.campaign_id);
 moment:=private.case_begin(old_row.campaign_id);
 select * into old_row from public.case_deliveries where id=p_delivery for update;
 if not found then raise exception 'Entrega indisponível' using errcode='22023'; end if;
 select coalesce(array_agg(m.user_id),'{}') into had from public.campaign_members m where m.campaign_id=old_row.campaign_id
  and exists(select 1 from private.case_seen(old_row.campaign_id,m.user_id,false) s where s.delivery_id=p_delivery);
 opened:=(old_row.revoked_at is not null and (p_patch->>'revoked')::boolean is false) or (old_row.audience='some' and p_patch->>'audience'='all');
 update public.case_deliveries d set
  title=coalesce(nullif(trim(p_patch->>'title'),''),d.title),description=coalesce(p_patch->>'description',d.description),
  allow_download=coalesce((p_patch->>'download')::boolean,d.allow_download),
  movers=case when p_patch ? 'movers' then private.case_uuids(p_patch->'movers') else d.movers end,
  audience=coalesce(p_patch->>'audience',d.audience),
  revoked_at=case when not p_patch ? 'revoked' then d.revoked_at when (p_patch->>'revoked')::boolean then coalesce(d.revoked_at,moment) end,
  access_at=case when opened then moment else d.access_at end,
  changed_at=case when p_patch ?| array['title','description','download','movers','add_pages','remove_pages','audience'] then moment else d.changed_at end,
  master_at=moment where d.id=p_delivery returning * into new_row;
 if new_row.audience='all' then delete from public.case_delivery_readers where delivery_id=p_delivery;
 elsif p_patch ? 'readers' then perform private.case_set_readers(p_delivery,new_row.campaign_id,p_patch->'readers',moment); end if;
 if jsonb_typeof(p_patch->'remove_pages')='array' then
  delete from public.case_delivery_pages where delivery_id=p_delivery and id=any(private.case_uuids(p_patch->'remove_pages'));
  if not exists(select 1 from public.case_delivery_pages where delivery_id=p_delivery) then raise exception 'A entrega precisa de ao menos uma página' using errcode='22023'; end if;
 end if;
 if p_patch ? 'add_pages' then perform private.case_fill_delivery(new_row,p_patch->'add_pages'); end if;
 select coalesce(array_agg(u),'{}') into lost from unnest(had) u where p_patch ? 'remove_pages'
  or not exists(select 1 from private.case_seen(new_row.campaign_id,u,false) s where s.delivery_id=p_delivery);
 return private.case_publish(new_row.campaign_id,moment,lost);
end $$;

-- Apagar o original exige que nada esteja entregue. Cartão apagado no mural nunca chega aqui.
create function public.case_delete_document(p_document uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare doc public.case_documents%rowtype;assets uuid[];item uuid;moment timestamptz;
begin
 select * into doc from public.case_documents where id=p_document;
 perform private.case_master(doc.campaign_id);
 moment:=private.case_begin(doc.campaign_id);
 if exists(select 1 from public.case_deliveries where document_id=p_document and revoked_at is null) then
  raise exception 'Revogue as entregas deste documento antes de apagar' using errcode='22023'; end if;
 select coalesce(array_agg(distinct x.a),'{}') into assets from (
  select unnest(array[c.asset_id,c.preview_asset_id]) a from public.case_pages c where c.document_id=p_document
  union select unnest(array[p.asset_id,p.preview_asset_id]) from public.case_delivery_pages p join public.case_deliveries d on d.id=p.delivery_id where d.document_id=p_document) x where x.a is not null;
 delete from public.case_documents where id=p_document;
 foreach item in array assets loop perform private.retire_tabletop_image(doc.campaign_id,item); end loop;
 perform private.case_publish(doc.campaign_id,moment,array[auth.uid()]);
end $$;

create function public.case_delete_page(p_page uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare page public.case_pages%rowtype;
begin
 select * into page from public.case_pages where id=p_page for update;
 perform private.case_master(page.campaign_id);
 if exists(select 1 from public.case_delivery_pages where page_id=p_page) then
  raise exception 'Esta página já foi entregue; retire da entrega antes' using errcode='22023'; end if;
 delete from public.case_pages where id=p_page;
 perform private.retire_tabletop_image(page.campaign_id,page.asset_id);
 perform private.retire_tabletop_image(page.campaign_id,page.preview_asset_id);
end $$;

-- Envio que falhou no meio: devolve à fila de limpeza as imagens que ninguém usa.
create function public.case_discard_uploads(p_campaign uuid,p_assets uuid[]) returns void
 language plpgsql security definer set search_path='' as $$
declare item uuid;
begin
 perform private.case_master(p_campaign);
 if p_assets is null or cardinality(p_assets)>800 then raise exception 'Lista inválida' using errcode='22023'; end if;
 foreach item in array p_assets loop perform private.retire_tabletop_image(p_campaign,item,auth.uid()); end loop;
end $$;

-- Pistas antigas da Central entram no acervo, sem mexer nelas nem nas revelações já feitas.
create function public.case_import_clues(p_campaign uuid) returns integer
 language plpgsql security definer set search_path='' as $$
declare clue record;doc uuid;total integer:=0;
begin
 perform private.case_master(p_campaign);
 perform private.case_begin(p_campaign);
 for clue in select c.* from public.campaign_clues c where c.campaign_id=p_campaign
  and not exists(select 1 from public.case_documents d where d.clue_id=c.id) order by c.created_at limit 500 loop
  insert into public.case_documents(campaign_id,clue_id,kind,title,master_note,category,status)
   values(p_campaign,clue.id,case when clue.media_asset_id is null then 'note' else 'photo' end,clue.title,clue.source_note,'Pistas da campanha',
    case when clue.status='archived' then 'archived' else 'active' end) returning id into doc;
  if clue.media_asset_id is not null or trim(clue.description)<>'' then
   insert into public.case_pages(campaign_id,document_id,position,asset_id,body) values(p_campaign,doc,1,
    (select a.id from public.media_assets a where a.id=clue.media_asset_id and a.campaign_id=p_campaign and a.slot='image' and a.visibility='private'),
    case when trim(clue.description)='' and not exists(select 1 from public.media_assets a where a.id=clue.media_asset_id and a.campaign_id=p_campaign
     and a.slot='image' and a.visibility='private') then clue.title else clue.description end);
  end if;
  total:=total+1;
 end loop;
 return total;
end $$;

-- ---------------------------------------------------------------- leitura e busca
create function public.case_read_delivery(p_delivery uuid,p_as uuid default null) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare target_campaign uuid;role text;
begin
 select campaign_id into target_campaign from public.case_deliveries where id=p_delivery;
 role:=private.case_role(target_campaign);
 if role is null or (p_as is not null and role<>'master') or not exists(
  select 1 from private.case_seen(target_campaign,coalesce(p_as,auth.uid()),role='master' and p_as is null) s where s.delivery_id=p_delivery)
 then raise exception 'Documento indisponível' using errcode='42501'; end if;
 return (select coalesce(jsonb_object_agg(p.id,p.body),'{}'::jsonb) from public.case_delivery_pages p where p.delivery_id=p_delivery and p.body<>'');
end $$;

create function private.case_fold(p text) returns text language sql immutable parallel safe set search_path='' as $$
 select translate(lower(p),'áàâãäåéèêëíìîïóòôõöúùûüçñ','aaaaaaeeeeiiiiooooouuuucn');
$$;

-- Filtra o acesso antes de procurar: nada fora do alcance conta, aparece ou atrasa a resposta.
create function public.case_search(p_campaign uuid,p_text text) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare role text:=private.case_role(p_campaign);needle text:=private.case_fold(trim(coalesce(p_text,'')));
begin
 if role is null then raise exception 'Mural indisponível' using errcode='42501'; end if;
 if length(needle) not between 2 and 80 then return '[]'::jsonb; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('delivery',f.delivery_id,'page',f.id,'excerpt',
   substr(f.body,greatest(1,strpos(private.case_fold(f.body),needle)-40),length(needle)+110))),'[]'::jsonb)
  from (select p.* from private.case_seen(p_campaign,auth.uid(),role='master') s
   join public.case_delivery_pages p on p.delivery_id=s.delivery_id
   where p.body<>'' and strpos(private.case_fold(p.body),needle)>0 order by p.delivery_id,p.position limit 60) f);
end $$;

-- ---------------------------------------------------------------- limpeza de arquivos
-- Mesma fila do Tabletop, agora sem descartar imagem usada pelo acervo ou por uma entrega.
create or replace function private.retire_tabletop_image(p_campaign uuid,p_asset uuid,p_uploader uuid default null)
 returns void language plpgsql security definer set search_path='' as $$
declare asset public.media_assets%rowtype;
begin
 if p_asset is null then return; end if;
 -- O lock serializa a verificação com os vínculos que usam as chaves estrangeiras.
 select * into asset from public.media_assets a where a.id=p_asset and a.campaign_id=p_campaign
  and a.slot in ('image','scene_cover') and a.visibility='private'
  and (p_uploader is null or a.uploaded_by=p_uploader) for update;
 if not found then return; end if;
 if exists(select 1 from public.tabletop_scenes where map_asset_id=p_asset or cover_asset_id=p_asset)
  or exists(select 1 from public.campaign_clues where media_asset_id=p_asset)
  or exists(select 1 from public.clue_revelations where media_asset_id=p_asset)
  or exists(select 1 from public.tabletop_tokens where image_asset_id=p_asset or automatic_image_asset_id=p_asset)
  or exists(select 1 from public.narrative_npcs where portrait_asset_id=p_asset or token_asset_id=p_asset)
  or exists(select 1 from public.case_pages where asset_id=p_asset or preview_asset_id=p_asset)
  or exists(select 1 from public.case_delivery_pages where asset_id=p_asset or preview_asset_id=p_asset)
 then return; end if;
 insert into private.tabletop_image_cleanup(object_path,campaign_id,owner_id)
  select asset.object_path,c.id,c.owner_id from public.campaigns c where c.id=p_campaign;
 delete from public.media_assets where id=p_asset;
end $$;

-- ---------------------------------------------------------------- canal efêmero
-- Presença, seleção, sinais e câmera seguida. Nada disso é gravado. Canal privado: só entra
-- quem participa da campanha.
create function private.case_channel(p_topic text) returns boolean
 language plpgsql stable security definer set search_path='' as $$
begin
 if p_topic is null or p_topic !~ '^case:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return false; end if;
 return private.case_role(substr(p_topic,6)::uuid) is not null;
end $$;
do $$ begin
 if to_regclass('realtime.messages') is not null then
  execute $p$create policy case_channel_read on realtime.messages for select to authenticated
   using(extension in ('broadcast','presence') and private.case_channel((select realtime.topic())))$p$;
  execute $p$create policy case_channel_write on realtime.messages for insert to authenticated
   with check(extension in ('broadcast','presence') and private.case_channel((select realtime.topic())))$p$;
 end if;
end $$;

-- ---------------------------------------------------------------- permissões
do $$ declare routine regprocedure;begin
 for routine in select p.oid::regprocedure from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and (p.proname like 'case\_%' or p.proname like 'check\_case\_%') loop
  execute format('revoke all on function %s from public,anon,authenticated',routine);
 end loop;
end $$;
grant execute on function public.case_sync(uuid,timestamptz,uuid),public.case_apply(uuid,uuid,jsonb),public.case_settings(uuid,jsonb),
 public.case_save_pages(uuid,jsonb,boolean),public.case_deliver(uuid,uuid,jsonb),public.case_update_delivery(uuid,jsonb),
 public.case_delete_document(uuid),public.case_delete_page(uuid),public.case_discard_uploads(uuid,uuid[]),public.case_import_clues(uuid),
 public.case_read_delivery(uuid,uuid),public.case_search(uuid,text) to authenticated;
grant execute on function private.case_can_read_asset(uuid),private.case_channel(text) to authenticated;
revoke all on function private.retire_tabletop_image(uuid,uuid,uuid),private.can_read_asset(public.media_assets) from public,anon,authenticated;
grant execute on function private.can_read_asset(public.media_assets) to authenticated;

commit;
