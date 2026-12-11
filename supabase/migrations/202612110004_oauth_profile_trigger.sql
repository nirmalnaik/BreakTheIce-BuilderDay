-- Apply only once in Supabase SQL Editor if OAuth reports oauth_database.
-- Repairs our trigger without dropping tables, changing RLS, or overwriting
-- profiles. Another installed trigger may already have created the same row.
begin;
create or replace function public.create_profile_for_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id,name) values(new.id,'') on conflict(id) do nothing;
  return new;
exception when others then
  -- SQLSTATE is a fixed database error category, never a credential or user value.
  raise log 'BreakTheIce signup profile trigger failed: SQLSTATE %', SQLSTATE;
  raise;
end;
$$;
revoke all on function public.create_profile_for_user() from public, anon, authenticated;
do $$
begin
  if not exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and tgname='on_auth_user_created' and not tgisinternal) then
    create trigger on_auth_user_created after insert on auth.users for each row execute function public.create_profile_for_user();
  end if;
end;
$$;
alter table auth.users enable trigger on_auth_user_created;
insert into public.profiles(id,name) select id,'' from auth.users on conflict(id) do nothing;
commit;
