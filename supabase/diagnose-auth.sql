-- Read-only investigation for oauth_database in Supabase SQL Editor.
-- No user records, emails, OAuth credentials, or session tokens are selected.
select t.tgname as trigger_name,t.tgenabled as enabled,p.proname as function_name,
       p.prosecdef as security_definer,r.rolname as function_owner,p.proconfig as configuration
from pg_trigger t join pg_proc p on p.oid=t.tgfoid join pg_roles r on r.oid=p.proowner
where t.tgrelid='auth.users'::regclass and not t.tgisinternal;

select column_name,data_type,is_nullable,column_default
from information_schema.columns where table_schema='public' and table_name='profiles'
order by ordinal_position;

select conname as constraint_name,pg_get_constraintdef(oid) as definition
from pg_constraint where conrelid='public.profiles'::regclass;
