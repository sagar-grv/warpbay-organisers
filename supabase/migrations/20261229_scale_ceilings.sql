-- Raise site-attempt ceilings for 1,000-site batches: 200/day -> 2000/day,
-- 2500/month -> 20000/month. Apply with a privileged Supabase migration role;
-- the worker login only needs function/table access it already has. Until this
-- is applied, lib/resource-guard.js effectivePolicy + the worker claim path in
-- lib/screen-postgres.js enforce the raised ceilings in code.
begin;
alter table public.screen_resource_policy drop constraint if exists screen_resource_policy_daily_attempts_check;
alter table public.screen_resource_policy drop constraint if exists screen_resource_policy_monthly_attempts_check;
alter table public.screen_resource_policy
  add constraint screen_resource_policy_daily_attempts_check check(daily_attempts between 0 and 2000),
  add constraint screen_resource_policy_monthly_attempts_check check(monthly_attempts between 0 and 20000),
  alter column daily_attempts set default 2000,
  alter column monthly_attempts set default 20000;
update public.screen_resource_policy
set daily_attempts=greatest(daily_attempts,2000),
    monthly_attempts=greatest(monthly_attempts,20000),
    changed_at=now(),changed_by='scale ceilings 2026-12-29'
where singleton;
commit;
