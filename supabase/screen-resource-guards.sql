-- Additive free-tier circuit breakers. Existing jobs, pages and history are retained.
-- Only the existing screening role and server service role can access these tables.
begin;
create table if not exists public.screen_resource_policy (
 singleton boolean primary key default true check(singleton),
 paused boolean not null default false,
 daily_attempts int not null default 2000 check(daily_attempts between 0 and 2000),
 monthly_attempts int not null default 20000 check(monthly_attempts between 0 and 20000),
 max_pending int not null default 10000 check(max_pending between 1 and 10000),
 max_db_bytes bigint not null default 350000000 check(max_db_bytes between 1000000 and 350000000),
 daily_requests int not null default 3000 check(daily_requests between 0 and 3000),
 monthly_requests int not null default 60000 check(monthly_requests between 0 and 60000),
 monthly_response_bytes bigint not null default 1500000000 check(monthly_response_bytes between 0 and 1500000000),
 changed_at timestamptz not null default now(),
 changed_by text not null default 'initial free-tier policy'
);
insert into public.screen_resource_policy(singleton) values(true) on conflict do nothing;
create table if not exists public.screen_resource_usage(
 day date primary key, attempts bigint not null default 0 check(attempts>=0),
 requests bigint not null default 0 check(requests>=0),
 reserved_bytes bigint not null default 0 check(reserved_bytes>=0)
);
alter table public.screen_resource_policy enable row level security;
alter table public.screen_resource_usage enable row level security;
revoke all on public.screen_resource_policy,public.screen_resource_usage from public,anon,authenticated;
grant select,insert,update on public.screen_resource_policy,public.screen_resource_usage to warpbay_screen_preview_20261221,service_role;
do $$begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='screen_resource_policy' and policyname='screening_resource_role') then
 create policy screening_resource_role on public.screen_resource_policy to warpbay_screen_preview_20261221 using(true) with check(true);
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='screen_resource_usage' and policyname='screening_resource_role') then
 create policy screening_resource_role on public.screen_resource_usage to warpbay_screen_preview_20261221 using(true) with check(true);
 end if;
end$$;
-- Conservative seed for existing attempts in this UTC month. Includes hidden jobs.
insert into public.screen_resource_usage(day,attempts)
select (t.at at time zone 'UTC')::date,sum(t.attempts)::bigint from public.screen_tasks t
where t.at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC' and t.attempts>0 group by 1
on conflict(day) do nothing;

create or replace function public.screen_resource_status()
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare p public.screen_resource_policy%rowtype; d date:=(now() at time zone 'UTC')::date;
 da bigint; ma bigint; dr bigint; mr bigint; mb bigint; db bigint; pend bigint; reasons text[]:=array[]::text[]; can_scan boolean; can_read boolean;
begin
 select * into strict p from public.screen_resource_policy where singleton;
 select coalesce(sum(attempts) filter(where day=d),0),coalesce(sum(attempts),0),coalesce(sum(requests) filter(where day=d),0),coalesce(sum(requests),0),coalesce(sum(reserved_bytes),0)
 into da,ma,dr,mr,mb from public.screen_resource_usage where day>=date_trunc('month',d)::date and day<=d;
 db:=pg_database_size(current_database());select count(*) into pend from public.screen_tasks where status in ('queued','retry','running');
 can_scan:=not p.paused and da<p.daily_attempts and ma<p.monthly_attempts and db+1000000<p.max_db_bytes;
 can_read:=dr<p.daily_requests and mr<p.monthly_requests and mb<p.monthly_response_bytes;
 if p.paused then reasons:=array_append(reasons,'Scanning paused by administrator');end if;
 if da>=p.daily_attempts then reasons:=array_append(reasons,'Daily scan budget reached; resets at UTC midnight');end if;
 if ma>=p.monthly_attempts then reasons:=array_append(reasons,'Monthly scan budget reached; resets on the first UTC day');end if;
 if db+1000000>=p.max_db_bytes then reasons:=array_append(reasons,'Database safety ceiling reached; new processing paused');end if;
 if pend>=p.max_pending then reasons:=array_append(reasons,'Pending queue is full; wait for existing scans');end if;
 if not can_read then reasons:=array_append(reasons,'API usage reserve exhausted; wait for reset');end if;
 return jsonb_build_object('policy',jsonb_build_object('paused',p.paused,'dailyAttempts',p.daily_attempts,'monthlyAttempts',p.monthly_attempts,'maxPending',p.max_pending,'maxDbBytes',p.max_db_bytes,'dailyRequests',p.daily_requests,'monthlyRequests',p.monthly_requests,'monthlyResponseBytes',p.monthly_response_bytes,'changedAt',p.changed_at),
 'usage',jsonb_build_object('dailyAttempts',da,'monthlyAttempts',ma,'dailyRequests',dr,'monthlyRequests',mr,'monthlyResponseBytes',mb,'dbBytes',db,'pending',pend),
 'blocked',to_jsonb(reasons),'canScan',can_scan,'canRead',can_read,'aiEnabled',false);
end;$$;
create or replace function public.screen_update_resource_policy(p_patch jsonb,p_actor text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 update public.screen_resource_policy set
 paused=coalesce((p_patch->>'paused')::boolean,paused),
 daily_attempts=coalesce((p_patch->>'dailyAttempts')::int,daily_attempts),
 monthly_attempts=coalesce((p_patch->>'monthlyAttempts')::int,monthly_attempts),
 max_pending=coalesce((p_patch->>'maxPending')::int,max_pending),
 max_db_bytes=coalesce((p_patch->>'maxDbBytes')::bigint,max_db_bytes),
 daily_requests=coalesce((p_patch->>'dailyRequests')::int,daily_requests),
 monthly_requests=coalesce((p_patch->>'monthlyRequests')::int,monthly_requests),
 monthly_response_bytes=coalesce((p_patch->>'monthlyResponseBytes')::bigint,monthly_response_bytes),
 changed_at=now(),changed_by=left(p_actor,254) where singleton;
 return public.screen_resource_status();
end;$$;

-- Reserve conservatively before expensive data queries. The reserve is not a provider billing meter.
create or replace function public.screen_reserve_api(p_bytes bigint)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.screen_resource_policy%rowtype; d date:=(now() at time zone 'UTC')::date; dr bigint;mr bigint; mb bigint;
begin
 if p_bytes<1 or p_bytes>3500000 then return false;end if;
 select * into strict p from public.screen_resource_policy where singleton for update;
 select coalesce(sum(requests) filter(where day=d),0),coalesce(sum(requests),0),coalesce(sum(reserved_bytes),0)
 into dr,mr,mb from public.screen_resource_usage where day>=date_trunc('month',d)::date and day<=d;
 if dr>=p.daily_requests or mr>=p.monthly_requests or mb+p_bytes>p.monthly_response_bytes then return false;end if;
 insert into public.screen_resource_usage(day,requests,reserved_bytes) values(d,1,p_bytes)
 on conflict(day) do update set requests=screen_resource_usage.requests+1,reserved_bytes=screen_resource_usage.reserved_bytes+p_bytes;
 return true;
end;$$;

-- Replace the existing RPCs, retaining their signatures and existing callers/rollback compatibility.
create or replace function public.screen_create(p_id uuid,p_name text,p_depth int,p_conditions text,p_fields jsonb,p_mode text,p_urls text[])
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.screen_resource_policy%rowtype; pend bigint; n int:=cardinality(p_urls);
begin
 select * into strict p from public.screen_resource_policy where singleton for update;
 if n is null or n<1 or n>10000 or exists(select 1 from unnest(p_urls) u where octet_length(u)>4096) then raise exception 'Invalid or too-large website list';end if;
 if pg_database_size(current_database())+n::bigint*4096>p.max_db_bytes then raise exception 'Free resource limit: database storage ceiling';end if;
 select count(*) into pend from public.screen_tasks where status in ('queued','retry','running');
 if pend+n>p.max_pending then raise exception 'Free resource limit: pending queue capacity; wait for current jobs to finish';end if;
 insert into public.screen_jobs(id,name,depth,conditions,fields,mode,total) values(p_id,p_name,p_depth,p_conditions,p_fields,p_mode,n);
 insert into public.screen_tasks(job_id,url) select p_id,u from unnest(p_urls) as u;
 return p_id;
end;$$;

create or replace function public.screen_claim(p_limit int,p_id uuid default null)
returns table(job_id uuid,url text,status text,attempts integer,lease_token uuid,depth integer,conditions text,fields jsonb,mode text)
language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.screen_resource_policy%rowtype; d date:=(now() at time zone 'UTC')::date; da bigint; ma bigint; allowed int; claimed int;
begin
 select * into strict p from public.screen_resource_policy where singleton for update;
 if p.paused then return;end if;
 select coalesce(sum(u.attempts) filter(where u.day=d),0),coalesce(sum(u.attempts),0) into da,ma from public.screen_resource_usage u where u.day>=date_trunc('month',d)::date and u.day<=d;
 allowed:=greatest(0,least(p_limit,20,p.daily_attempts-da,p.monthly_attempts-ma,(p.max_db_bytes-pg_database_size(current_database()))/1000000));
 if allowed<=0 then return;end if;
 update public.screen_tasks t set status='failed',error='Worker lease expired',lease_token=null,at=now() where t.status='running' and t.lease_until<=now() and t.attempts>=3;
 return query with candidates as (
  select t.job_id,t.url from public.screen_tasks t join public.screen_jobs j on j.id=t.job_id
  where j.state='active' and (p_id is null or j.id=p_id) and t.attempts<3 and ((t.status in ('queued','retry') and t.ready_at<=now()) or (t.status='running' and t.lease_until<=now()))
  order by t.ready_at,t.job_id,t.url limit allowed for update of t skip locked
 ),claimed_rows as (
   update public.screen_tasks t set status='running',attempts=t.attempts+1,lease_until=now()+interval '3 minutes',lease_token=gen_random_uuid(),at=now()
   from candidates c where t.job_id=c.job_id and t.url=c.url returning t.*
 )
 select t.job_id,t.url,t.status,t.attempts,t.lease_token,j.depth,j.conditions,j.fields,j.mode from claimed_rows t join public.screen_jobs j on j.id=t.job_id;
 get diagnostics claimed=row_count;
 if claimed>0 then insert into public.screen_resource_usage(day,attempts) values(d,claimed)
 on conflict(day) do update set attempts=screen_resource_usage.attempts+claimed;end if;
end;$$;

-- Bound pathological pages/results without deleting previously stored evidence.
create or replace function public.screen_finish(p_id uuid,p_url text,p_token uuid,p_result jsonb,p_pages jsonb,p_error text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare n int; s text; pg jsonb; cap bigint; payload bigint;
begin
 select attempts into n from public.screen_tasks where job_id=p_id and url=p_url and status='running' and lease_token=p_token and lease_until>now() for update;
 if not found then return false;end if;
 select max_db_bytes into strict cap from public.screen_resource_policy where singleton;
 payload:=octet_length(p_result::text)::bigint+octet_length(p_pages::text)::bigint;
 if payload>800000 or pg_database_size(current_database())+payload*3+65536>cap then
  p_pages:='[]'::jsonb;p_error:=null;
  p_result:=jsonb_build_object('organizer',null,'reason','Evidence exceeded the free-resource storage budget. Review the original website or retry at lower depth.','errorCategory','resource','evidenceLimited',true,'fields',jsonb_build_object('website',p_url),'keywordQualification',case when jsonb_typeof(p_result->'keywordQualification')='object' and octet_length((p_result->'keywordQualification')::text)<32000 then p_result->'keywordQualification' else jsonb_build_object('version','event-keywords-v1','matched',false,'matches','[]'::jsonb) end);
 end if;
 s:=case when p_error is null then 'done' when n>=3 then 'failed' else 'retry' end;
 for pg in select value from jsonb_array_elements(p_pages) loop
  insert into public.screen_pages values(p_id,p_url,pg->>'url',coalesce((pg->>'external')::boolean,false),coalesce(pg->>'hash',''),pg)
  on conflict(job_id,url,source,external) do update set hash=excluded.hash,evidence=excluded.evidence;
 end loop;
 if s='done' then insert into public.screen_history(job_id,url,result) values(p_id,p_url,p_result);end if;
 update public.screen_tasks set status=s,result=case when s in ('done','failed') then p_result else null end,error=p_error,ready_at=now()+make_interval(secs=>power(2,n)::int),lease_token=null,lease_until=null,at=now()
 where job_id=p_id and url=p_url;
 return true;
end;$$;

create or replace function public.screen_save_evaluation(p_id uuid,p_url text,p_expected_at timestamptz,p_result jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare cap bigint;
begin
 select max_db_bytes into strict cap from public.screen_resource_policy where singleton;
 if octet_length(p_result::text)>800000 or pg_database_size(current_database())+octet_length(p_result::text)*3::bigint+65536>cap then raise exception 'Free resource limit: database storage ceiling';end if;
 update public.screen_tasks set result=p_result,at=now() where job_id=p_id and url=p_url and status='done' and at=p_expected_at;
 if not found then return false;end if;
 insert into public.screen_history(job_id,url,result) values(p_id,p_url,p_result);
 return true;
end;$$;

revoke execute on function public.screen_resource_status(),public.screen_update_resource_policy(jsonb,text),public.screen_reserve_api(bigint) from public,anon,authenticated;
grant execute on function public.screen_resource_status(),public.screen_update_resource_policy(jsonb,text),public.screen_reserve_api(bigint) to warpbay_screen_preview_20261221,service_role;
commit;
