-- WarpBay: URL screening jobs and the one-URL-one-task queue. Safe to run more than once.
create table if not exists jobs (
  id bigint generated always as identity primary key,
  job_id text, status text, depth text, conditions text, fields text, total text, name text, at timestamptz default now()
);
create index if not exists jobs_job_idx on jobs (job_id);
-- Append-only: every state change of a URL is a new row, the newest row per (job_id, url) wins. Duplicate deliveries cannot create duplicate results.
create table if not exists job_tasks (
  id bigint generated always as identity primary key,
  job_id text, url text, status text, attempts text, result text, error text, at timestamptz default now()
);
create index if not exists job_tasks_job_idx on job_tasks (job_id, url);
