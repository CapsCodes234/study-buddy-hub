-- Run once in a NEW, empty project, before the migrations. Never run it against production.
-- A new project can give every signed-in or anonymous visitor direct write access to each table that is
-- created later. The app writes through version-checked functions, so restrict that first.
do $guard$ begin
  if exists (select from auth.users) or to_regclass('public.profiles') is not null then
    raise exception 'This project is already in use. Prepare only a new, empty project.';
  end if;
end $guard$;

alter default privileges in schema public revoke select, insert, update, delete on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke usage, select on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke execute on functions from anon, authenticated, service_role;
