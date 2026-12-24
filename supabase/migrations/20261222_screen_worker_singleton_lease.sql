-- Add a single database-backed lease for hosted screening workers.
-- Apply with a privileged Supabase migration role; the worker login only needs function execution.
create table if not exists public.screen_worker_lease (
  name text primary key,
  owner uuid not null,
  lease_until timestamptz not null
);

alter table public.screen_worker_lease enable row level security;
revoke all on public.screen_worker_lease from public, anon, authenticated, service_role, warpbay_screen_preview_20261221;

create or replace function public.screen_worker_acquire(
  p_name text,
  p_owner uuid,
  p_ttl_seconds int default 180
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  affected integer;
begin
  if p_name <> 'screening' or p_ttl_seconds < 30 or p_ttl_seconds > 300 then
    return false;
  end if;

  insert into public.screen_worker_lease(name, owner, lease_until)
  values (p_name, p_owner, now() + make_interval(secs => p_ttl_seconds))
  on conflict (name) do update
    set owner = excluded.owner, lease_until = excluded.lease_until
    where public.screen_worker_lease.lease_until <= now()
       or public.screen_worker_lease.owner = excluded.owner;

  get diagnostics affected = row_count;
  return affected > 0;
end;
$$;

create or replace function public.screen_worker_release(p_name text, p_owner uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  affected integer;
begin
  delete from public.screen_worker_lease
  where name = p_name and owner = p_owner;

  get diagnostics affected = row_count;
  return affected > 0;
end;
$$;

revoke all on function public.screen_worker_acquire(text, uuid, int) from public, anon, authenticated;
revoke all on function public.screen_worker_release(text, uuid) from public, anon, authenticated;
grant execute on function public.screen_worker_acquire(text, uuid, int) to warpbay_screen_preview_20261221;
grant execute on function public.screen_worker_release(text, uuid) to warpbay_screen_preview_20261221;
