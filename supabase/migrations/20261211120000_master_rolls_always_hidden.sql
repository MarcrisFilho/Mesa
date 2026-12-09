-- Rolagens do mestre sempre ocultas: qualquer rolagem feita pelo dono da
-- campanha (mestre) é gravada com visibilidade 'master', venha de onde vier
-- (dados, ficha de jogador, criatura, NPC, ritual, ataque). A política
-- dice_rolls_read já entrega essas linhas só ao mestre, inclusive no Realtime.
-- Também converte as rolagens antigas do mestre que ficaram públicas.
begin;

create function private.force_master_roll_hidden() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.campaign_id is not null and new.visibility='campaign' and exists(
  select 1 from public.campaigns c where c.id=new.campaign_id and c.owner_id=new.actor_id)
 then new.visibility:='master'; end if;
 return new;
end $$;
revoke all on function private.force_master_roll_hidden() from public,anon,authenticated;

create trigger dice_rolls_master_hidden before insert on public.dice_rolls
 for each row execute function private.force_master_roll_hidden();

update public.dice_rolls r set visibility='master'
 from public.campaigns c
 where c.id=r.campaign_id and c.owner_id=r.actor_id and r.visibility='campaign';

commit;
