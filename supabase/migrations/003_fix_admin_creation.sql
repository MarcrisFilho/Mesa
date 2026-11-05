begin;

drop trigger if exists mesa_managed_creation on auth.users;

drop function if exists private.require_managed_creation();

commit;