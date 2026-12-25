-- Desfaz 20261229120000_campaign_clock. Desligue VITE_CALENDARIO_CAMPANHA e publique o site antes:
-- o canal de cenas do Tabletop escuta esta tabela enquanto a flag está ligada.
begin;
-- Cópia das datas, fora da API. Apague o esquema quando não precisar mais.
create schema campaign_clock_backup;
revoke all on schema campaign_clock_backup from public,anon,authenticated;
create table campaign_clock_backup.campaign_clocks as table public.campaign_clocks;
drop function public.save_campaign_clock(uuid,integer,timestamp without time zone,boolean);
alter publication supabase_realtime drop table public.campaign_clocks;
drop table public.campaign_clocks;
commit;
