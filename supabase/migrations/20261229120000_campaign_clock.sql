-- Calendário da campanha: a data e a hora em que a história está. Uma linha por campanha.
-- Mestre e jogadores leem; só o mestre da campanha grava, por save_campaign_clock.
-- Só cria objetos novos. Reversão: supabase/rollbacks/20261229120000_campaign_clock.sql.
begin;
set local lock_timeout='5s';

-- moment é a hora da ficção: não tem fuso e não anda sozinha.
create table public.campaign_clocks(
 campaign_id uuid primary key references public.campaigns(id) on delete cascade,
 moment timestamp without time zone not null check(moment>='0001-01-01' and moment<'10000-01-01'),
 approximate boolean not null default true,
 revision integer not null default 1 check(revision>0),
 updated_at timestamptz not null default now()
);

alter table public.campaign_clocks enable row level security;
revoke all on public.campaign_clocks from public,anon,authenticated;
grant select on public.campaign_clocks to authenticated;
create policy campaign_clocks_read on public.campaign_clocks for select to authenticated
 using(private.account_ready() and (private.is_campaign_master(campaign_id) or private.is_campaign_member(campaign_id)));

-- p_revision é a revisão lida (0 quando a campanha ainda não tinha data).
create function public.save_campaign_clock(p_campaign uuid,p_revision integer,p_moment timestamp without time zone,p_approximate boolean)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare saved public.campaign_clocks%rowtype;
begin
 if auth.uid() is null or not private.account_ready() or not coalesce(private.is_campaign_master(p_campaign),false)
 then raise exception 'Só o mestre muda a data da campanha' using errcode='42501'; end if;
 if p_revision is null or p_revision<0 or p_approximate is null or p_moment is null
  or p_moment<'0001-01-01' or p_moment>='10000-01-01'
 then raise exception 'Data inválida' using errcode='22023'; end if;
 if p_revision=0 then
  insert into public.campaign_clocks(campaign_id,moment,approximate)
   values(p_campaign,pg_catalog.date_trunc('minute',p_moment),p_approximate)
   on conflict do nothing returning * into saved;
 else
  update public.campaign_clocks set moment=pg_catalog.date_trunc('minute',p_moment),approximate=p_approximate,
    revision=revision+1,updated_at=now()
   where campaign_id=p_campaign and revision=p_revision returning * into saved;
 end if;
 if saved.campaign_id is null then raise exception 'A data mudou em outra aba' using errcode='40001'; end if;
 return jsonb_build_object('moment',saved.moment,'approximate',saved.approximate,'revision',saved.revision);
end $$;
revoke all on function public.save_campaign_clock(uuid,integer,timestamp without time zone,boolean) from public,anon,authenticated;
grant execute on function public.save_campaign_clock(uuid,integer,timestamp without time zone,boolean) to authenticated;

alter publication supabase_realtime add table public.campaign_clocks;
commit;
