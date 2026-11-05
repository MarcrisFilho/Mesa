-- Read-only catalog inventory; deliberately excludes user rows, emails and secrets.
select jsonb_build_object(
 'tables',(select jsonb_agg(jsonb_build_object('name',c.relname,'rls',c.relrowsecurity)) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'),
 'columns',(select jsonb_agg(to_jsonb(x)) from (select table_name,column_name,data_type,is_nullable,column_default from information_schema.columns where table_schema='public' order by table_name,ordinal_position) x),
 'constraints',(select jsonb_agg(jsonb_build_object('table',c.conrelid::regclass::text,'name',c.conname,'definition',pg_get_constraintdef(c.oid))) from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public'),
 'policies',(select jsonb_agg(to_jsonb(p)) from pg_policies p where schemaname in ('public','storage')),
 'functions',(select jsonb_agg(jsonb_build_object('schema',n.nspname,'name',p.proname,'definer',p.prosecdef,'config',p.proconfig,'acl',p.proacl,'hash',md5(pg_get_functiondef(p.oid)))) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f'),
 'creation_trigger',(select count(*) from pg_trigger where tgname='mesa_managed_creation'),
 'table_acls',(select jsonb_agg(jsonb_build_object('table',c.relname,'acl',c.relacl)) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'),
 'attribute_acls',(select jsonb_agg(jsonb_build_object('table',c.relname,'column',a.attname,'acl',a.attacl)) from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and a.attacl is not null),
 'grants',(select jsonb_agg(to_jsonb(x)) from (select grantee,table_name,privilege_type from information_schema.table_privileges where table_schema='public' and grantee in ('anon','authenticated','PUBLIC')) x),
 'column_grants',(select jsonb_agg(to_jsonb(x)) from (select grantee,table_name,column_name,privilege_type from information_schema.column_privileges where table_schema='public' and grantee in ('anon','authenticated','PUBLIC')) x)
) as audit;
