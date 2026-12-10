-- Dados de rolagem para rituais oficiais que estavam sem nenhuma rolagem.
-- Só altera official_rituals.data.efeitos_estruturados; o dice-roll já publicado
-- lê esses dados (ritualVersions), então não precisa redeploy de função.
-- Reverter: update public.official_rituals set data = jsonb_set(data,'{efeitos_estruturados}','[]'::jsonb) where id = 'flagelo_de_sangue';

update public.official_rituals
set data = jsonb_set(
  data,
  '{efeitos_estruturados}',
  '[{"tipo":"dano","dado":"10d6","tipo_dano":"sangue","contexto":"desobediencia"}]'::jsonb
)
where id = 'flagelo_de_sangue'
  and coalesce(data->'efeitos_estruturados', '[]'::jsonb) = '[]'::jsonb;
