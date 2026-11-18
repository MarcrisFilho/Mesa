-- A ficha original de um vínculo ativo precisa emitir avisos também para o mestre.
-- As políticas SELECT já limitam o acesso ao dono e aos mestres vinculados.
begin;
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime')
  and not exists(select 1 from pg_publication_tables
   where pubname='supabase_realtime' and schemaname='public' and tablename='characters')
 then
  alter publication supabase_realtime add table public.characters;
 end if;
end $$;
commit;
