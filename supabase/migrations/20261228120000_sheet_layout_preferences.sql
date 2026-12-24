-- Layouts da ficha: a organização visual que cada pessoa escolhe para uma ficha.
-- Uma linha por (usuário, ficha lógica). O vínculo vivo usa a ficha pessoal; a cópia de campanha tem a
-- própria linha. O documento guarda só posições e ids de blocos, nunca dado de personagem.
-- Só cria objetos novos. Reversão: supabase/rollbacks/20261228120000_sheet_layout_preferences.sql.
begin;
set local lock_timeout='5s';

-- Confere o invólucro. O conteúdo de cada layout é validado por quem lê, para que um formato mais novo
-- continue guardado; aqui ficam os limites e a recusa de HTML, endereço e texto longo.
create function private.valid_sheet_layout_document(p jsonb) returns boolean
 language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(p)='object'
  and octet_length(p::text)<=98304
  and jsonb_typeof(p->'format')='number'
  and jsonb_typeof(p->'active')='object'
  and jsonb_typeof(p->'layouts')='array'
  and not exists(select 1 from jsonb_object_keys(case when jsonb_typeof(p)='object' then p else '{}'::jsonb end) k
   where k not in ('format','active','layouts'))
  and jsonb_array_length(case when jsonb_typeof(p->'layouts')='array' then p->'layouts' else '[]'::jsonb end)<=20
  and p::text !~ '[<>]|://'
  and not exists(select 1 from jsonb_path_query(p,'strict $.**') v where jsonb_typeof(v)='string' and char_length(v#>>'{}')>80),false);
$$;

create table public.sheet_layout_preferences(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 character_id uuid references public.characters(id) on delete cascade,
 campaign_character_id uuid references public.campaign_characters(id) on delete cascade,
 revision integer not null default 1,
 document jsonb not null check(private.valid_sheet_layout_document(document)),
 updated_at timestamptz not null default now(),
 check(num_nonnulls(character_id,campaign_character_id)=1),
 unique(user_id,character_id),
 unique(user_id,campaign_character_id)
);
create index sheet_layout_preferences_character on public.sheet_layout_preferences(character_id);
create index sheet_layout_preferences_campaign_character on public.sheet_layout_preferences(campaign_character_id);

-- A revisão anda sempre um passo, qualquer que seja o caminho da gravação.
create function private.sheet_layout_preferences_touch() returns trigger
 language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then new.revision:=1; else new.revision:=old.revision+1; end if;
 new.updated_at:=now();
 return new;
end $$;
create trigger sheet_layout_preferences_touch before insert or update on public.sheet_layout_preferences
 for each row execute function private.sheet_layout_preferences_touch();

-- Cada um vê e grava só a própria linha, e só enquanto puder ler a ficha. O mestre não enxerga a dos outros.
alter table public.sheet_layout_preferences enable row level security;
create policy sheet_layout_preferences_read on public.sheet_layout_preferences for select to authenticated
 using (user_id=(select auth.uid()) and private.can_read_sheet(character_id,campaign_character_id));
create policy sheet_layout_preferences_insert on public.sheet_layout_preferences for insert to authenticated
 with check (user_id=(select auth.uid()) and private.can_read_sheet(character_id,campaign_character_id));
create policy sheet_layout_preferences_update on public.sheet_layout_preferences for update to authenticated
 using (user_id=(select auth.uid()) and private.can_read_sheet(character_id,campaign_character_id))
 with check (user_id=(select auth.uid()) and private.can_read_sheet(character_id,campaign_character_id));
revoke all on public.sheet_layout_preferences from public,anon,authenticated;
grant select on public.sheet_layout_preferences to authenticated;
grant insert(character_id,campaign_character_id,document),update(document) on public.sheet_layout_preferences to authenticated;

-- Grava composição e layout ativo juntos. p_revision é a revisão lida (0 quando ainda não havia linha).
-- Roda com as permissões de quem chama: a autorização é a da RLS acima.
create function public.save_sheet_layout_preferences(p_character uuid,p_campaign_character uuid,p_revision integer,p_document jsonb)
 returns jsonb language plpgsql security invoker set search_path='' as $$
declare saved public.sheet_layout_preferences%rowtype;
begin
 if auth.uid() is null or not private.account_ready() or num_nonnulls(p_character,p_campaign_character)<>1
  or not private.can_read_sheet(p_character,p_campaign_character)
 then raise exception 'Acesso não autorizado' using errcode='42501'; end if;
 if p_revision is null or p_revision<0 or not private.valid_sheet_layout_document(p_document)
 then raise exception 'Layout inválido' using errcode='22023'; end if;
 if p_revision=0 then
  insert into public.sheet_layout_preferences(character_id,campaign_character_id,document)
   values(p_character,p_campaign_character,p_document) on conflict do nothing returning * into saved;
 else
  update public.sheet_layout_preferences set document=p_document
   where user_id=auth.uid() and revision=p_revision
    and character_id is not distinct from p_character and campaign_character_id is not distinct from p_campaign_character
   returning * into saved;
 end if;
 if saved.id is null then raise exception 'Os layouts mudaram em outra aba' using errcode='40001'; end if;
 return jsonb_build_object('revision',saved.revision,'document',saved.document);
end $$;

revoke all on function private.valid_sheet_layout_document(jsonb),private.sheet_layout_preferences_touch() from public,anon,authenticated;
grant execute on function private.valid_sheet_layout_document(jsonb) to authenticated;
revoke all on function public.save_sheet_layout_preferences(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.save_sheet_layout_preferences(uuid,uuid,integer,jsonb) to authenticated;
commit;
