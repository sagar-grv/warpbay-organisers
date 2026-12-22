Warning: truncated output (original token count: 2145)
Total output lines: 124

-- New screening queue. Legacy jobs/job_tasks remain available for historical reads.
-- Apply in an isolated Supabase project before enabling the new worker.
create table if not exists screen_jobs (
 id uuid primary key, name text not null, depth int not null check (depth between 1 and 3),
 conditions text not null, fields jsonb not null, mode text not null check(mode in ('rules','hybrid','ai')),
 total int not null check(total between 1 and 10000), state text not null default 'active', at timestamptz not null default now()
);
create table if not exists screen_tasks (
 job_id uuid references screen_jobs(id) not null, url text not null, status text not null default 'queued',
 attempts int not null default 0, result jsonb, error text, at timestamptz not null default now(),
 ready_at timestamptz not null default now(), lease_until timestamptz, lease_token uuid,
 primary key(job_id,url)
);
create index if not exists screen_tasks_ready on screen_tasks(status,ready_at,lease_until);
create table if not exists screen_pages (
 job_id uuid not null, url text not null, source text not null, external boolean not null, hash text not null, evidence jsonb not null,
 primary key(job_id,url,source,external), foreign key(job_id,url) references screen_tasks(job_id,url)
);
create table if not exists screen_history (
 id bigint generated always as identity primary key,job_id uuid not null,url text not null,result jsonb not null,at timestamptz not null default now(),
 foreign key(job_id,url) references screen_tasks(job_id,url)
);
create table if not exists screen_worker_lease (
 name text primary key,owner uuid not null,lease_until timestamptz not null
);
alter table screen_jobs enable row level security;
alter table screen_tasks enable row level security;
alter table screen_pages enable row level security;
alter table screen_history enable row level security;
alter table screen_worker_lease enable row level security;
create or replace function screen_worker_acquire(p_name text,p_owner uuid,p_ttl_seconds int default 180)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare affected integer;
begin
 if p_name<>'screening' or p_ttl_seconds<30 or p_ttl_seconds>300 then return false; end if;
 insert into screen_worker_lease(name,owner,lease_until)
 values(p_name,p_owner,now()+make_interval(secs=>p_ttl_seconds))
 on conflict(name) do update set owner=excluded.owner,lease_until=excluded.lease_until
 where screen_worker_lease.lease_until<=now() or screen_worker_lease.owner=excluded.owner;
 get diagnostics affected = row_count;
 return affected>0;
end; $$;
create or replace function screen_worker_release(p_name text,p_owner uuid)
returns boolean language sql security definer set search_path=public,pg_temp as $$
 delete from screen_worker_lease where name=p_name and owner=p_owner returning true;
$$;
create or replace function screen_create(p_id uuid,p_name text,p_depth int,p_conditions text,p_fields jsonb,p_mode text,p_urls text[])
returns uuid language plpgsql as $$
begin
 insert into screen_jobs (id,name,depth,conditions,fields,mode,total) values(p_id,p_name,p_depth,p_conditions,p_fields,p_mode,cardinality(p_urls));
 insert into screen_tasks(job_id,url) select p_id,u from unnest(p_urls) as u;
 return p_id;
end; $$;
create or replace function screen_claim(p_limit int,p_id uuid default null)
returns table(job_id uuid,url text,status text,attempts integer,lease_token uuid,depth integer,conditions text,fields jsonb,mode text)
language plpgsql as $$
begin
 update screen_tasks t set status='failed',error='Worker lease expired',lease_token=null,at=now() where t.status='running' and t.lease_until<=now() and t.attempts>=3;
 return query with candidates as (
  select t.job_id,t.url from screen_tasks t join screen_jobs j on j.id=t.job_id
  where j.state='active' and (p_id is null or j.id=p_id) and t.attempts<3 and ((t.status in ('queued','retry') and t.ready_at<=now()) or (t.status='running' and t.lease_until<=now()))
  order…145 tokens truncated…ror text)
returns boolean language plpgsql as $$
declare n int; s text; pg jsonb;
begin
 select attempts into n from screen_tasks where job_id=p_id and url=p_url and status='running' and lease_token=p_token and lease_until>now() for update;
 if not found then return false; end if;
 s:=case when p_error is null then 'done' when n>=3 then 'failed' else 'retry' end;
 for pg in select value from jsonb_array_elements(p_pages) loop
  insert into screen_pages values(p_id,p_url,pg->>'url',coalesce((pg->>'external')::boolean,false),coalesce(pg->>'hash',''),pg)
  on conflict(job_id,url,source,external) do update set hash=excluded.hash,evidence=excluded.evidence;
 end loop;
 if s='done' then insert into screen_history(job_id,url,result) values(p_id,p_url,p_result); end if;
 update screen_tasks set status=s,result=case when s in ('done','failed') then p_result else null end,error=p_error,ready_at=now()+make_interval(secs=>power(2,n)::int),lease_token=null,lease_until=null,at=now()
 where job_id=p_id and url=p_url;
 return true;
end; $$;
create or replace function screen_state(p_id uuid,p_action text)
returns boolean language plpgsql as $$
declare old_state text; next_state text;
begin
 select state into old_state from screen_jobs where id=p_id for update;
 if not found then return false; end if;
 next_state:=case p_action when 'pause' then 'paused' when 'resume' then 'active' when 'cancel' then 'cancelled' when 'hide' then 'hidden' end;
 if next_state is null or (old_state in ('cancelled','hidden') and p_action<>'hide') then return false; end if;
 if p_action in ('cancel','hide') then update screen_tasks set status='cancelled',lease_token=null,at=now() where job_id=p_id and status in ('queued','retry','running'); end if;
 update screen_jobs set state=next_state where id=p_id;
 return true;
end; $$;
create or replace function screen_review(p_id uuid,p_url text,p_organizer jsonb,p_reason text)
returns boolean language plpgsql as $$
declare r jsonb;
begin
 select result into r from screen_tasks where job_id=p_id and url=p_url and status='done' for update;
 if not found then return false; end if;
 r:=r||jsonb_build_object('organizer',p_organizer,'reason',p_reason,'engine','human','confidence',null);
 insert into screen_history(job_id,url,result) values(p_id,p_url,r);
 update screen_tasks set result=r,at=now() where job_id=p_id and url=p_url;
 return true;
end; $$;
revoke all on screen_jobs,screen_tasks,screen_pages,screen_history from anon,authenticated;
revoke all on screen_worker_lease from public,anon,authenticated,service_role;
revoke execute on function screen_create(uuid,text,int,text,jsonb,text,text[]),screen_claim(int,uuid),screen_finish(uuid,text,uuid,jsonb,jsonb,text),screen_state(uuid,text),screen_review(uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function screen_create(uuid,text,int,text,jsonb,text,text[]),screen_claim(int,uuid),screen_finish(uuid,text,uuid,jsonb,jsonb,text),screen_state(uuid,text),screen_review(uuid,text,jsonb,text) to service_role;
create or replace function screen_save_evaluation(p_id uuid,p_url text,p_expected_at timestamptz,p_result jsonb)
returns boolean language plpgsql as $$
begin
 update screen_tasks set result=p_result,at=now() where job_id=p_id and url=p_url and status='done' and at=p_expected_at;
 if not found then return false; end if;
 insert into screen_history(job_id,url,result) values(p_id,p_url,p_result);
 return true;
end; $$;
revoke execute on function screen_save_evaluation(uuid,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function screen_save_evaluation(uuid,text,timestamptz,jsonb) to service_role;
revoke execute on function screen_worker_acquire(text,uuid,int),screen_worker_release(text,uuid) from public,anon,authenticated;
grant execute on function screen_worker_acquire(text,uuid,int),screen_worker_release(text,uuid) to service_role;
grant select,insert,update on screen_jobs,screen_tasks,screen_pages,screen_history to service_role;

