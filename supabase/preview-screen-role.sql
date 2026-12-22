-- Apply after screening.sql. The preview login receives scoped access
-- to new screening tables only; existing database roles and tables are unchanged.
grant connect on database postgres to warpbay_screen_preview_20261221;
grant usage on schema public to warpbay_screen_preview_20261221;
grant select, insert, update on public.screen_jobs,public.screen_tasks,public.screen_pages,public.screen_history to warpbay_screen_preview_20261221;
grant usage, select on sequence public.screen_history_id_seq to warpbay_screen_preview_20261221;
create policy preview_role_access on public.screen_jobs for all to warpbay_screen_preview_20261221 using(true) with check(true);
create policy preview_role_access on public.screen_tasks for all to warpbay_screen_preview_20261221 using(true) with check(true);
create policy preview_role_access on public.screen_pages for all to warpbay_screen_preview_20261221 using(true) with check(true);
create policy preview_role_access on public.screen_history for all to warpbay_screen_preview_20261221 using(true) with check(true);
grant execute on function public.screen_create(uuid,text,int,text,jsonb,text,text[]),public.screen_claim(int,uuid),public.screen_finish(uuid,text,uuid,jsonb,jsonb,text),public.screen_state(uuid,text),public.screen_review(uuid,text,jsonb,text),public.screen_save_evaluation(uuid,text,timestamptz,jsonb),public.screen_worker_acquire(text,uuid,int),public.screen_worker_release(text,uuid) to warpbay_screen_preview_20261221;

