begin;

create table public.tabletop_scene_fog (
 scene_id uuid primary key references public.tabletop_scenes(id) on delete cascade,
 revision integer not null check (revision > 0),
 areas jsonb not null check (jsonb_typeof(areas) = 'object')
);

alter table public.tabletop_scene_fog enable row level security;
revoke all on public.tabletop_scene_fog from public,anon,authenticated;
grant select on public.tabletop_scene_fog to authenticated;
create policy tabletop_scene_fog_read on public.tabletop_scene_fog
 for select to authenticated using (private.can_view_tabletop_scene(scene_id));

create function public.save_tabletop_fog_area(p_scene_id uuid,p_area_id uuid,p_area jsonb,p_revision integer)
 returns public.tabletop_scene_fog language plpgsql security definer set search_path='' as $$
declare
 current_row public.tabletop_scene_fog;
 next_areas jsonb;
 x numeric; y numeric; w numeric; h numeric;
begin
 if auth.uid() is null or not private.account_ready() or not exists (
  select 1 from public.tabletop_scenes s where s.id=p_scene_id and private.is_campaign_master(s.campaign_id)
  for update
 ) then raise exception 'Scene unavailable' using errcode='42501'; end if;

 if p_area_id is null or p_revision is null or p_revision<0 then
  raise exception 'Invalid fog operation' using errcode='22023';
 end if;
 select * into current_row from public.tabletop_scene_fog where scene_id=p_scene_id;
 if coalesce(current_row.revision,0)<>p_revision then
  raise exception 'Fog revision changed' using errcode='40001';
 end if;
 next_areas:=coalesce(current_row.areas,'{}'::jsonb);
 if p_area is null then
  next_areas:=next_areas-p_area_id::text;
 else
  if jsonb_typeof(p_area) is distinct from 'object'
   or jsonb_typeof(p_area->'x') is distinct from 'number'
   or jsonb_typeof(p_area->'y') is distinct from 'number'
   or jsonb_typeof(p_area->'width') is distinct from 'number'
   or jsonb_typeof(p_area->'height') is distinct from 'number'
   or jsonb_typeof(p_area->'hidden') is distinct from 'boolean'
   or octet_length(p_area::text)>180
  then raise exception 'Invalid fog area' using errcode='22023'; end if;
  x:=(p_area->>'x')::numeric; y:=(p_area->>'y')::numeric;
  w:=(p_area->>'width')::numeric; h:=(p_area->>'height')::numeric;
  if x<0 or y<0 or w<0.002 or h<0.002 or x+w>1 or y+h>1
  then raise exception 'Fog area is outside the map' using errcode='22023'; end if;
  if not next_areas ? p_area_id::text and (select count(*) from jsonb_object_keys(next_areas))>=64
  then raise exception 'Fog area limit reached' using errcode='22023'; end if;
  next_areas:=jsonb_set(next_areas,array[p_area_id::text],
   jsonb_build_object('x',x,'y',y,'width',w,'height',h,'hidden',p_area->'hidden'),true);
 end if;
 if next_areas=coalesce(current_row.areas,'{}'::jsonb) then return current_row; end if;
 insert into public.tabletop_scene_fog(scene_id,revision,areas) values(p_scene_id,p_revision+1,next_areas)
  on conflict(scene_id) do update set revision=excluded.revision,areas=excluded.areas
  returning * into current_row;
 return current_row;
end $$;
revoke all on function public.save_tabletop_fog_area(uuid,uuid,jsonb,integer) from public,anon,authenticated;
grant execute on function public.save_tabletop_fog_area(uuid,uuid,jsonb,integer) to authenticated;
alter publication supabase_realtime add table public.tabletop_scene_fog;

commit;
