-- WarpBay: incremental schema, adds only the keyword qualification table. Safe to run more than once.
create table if not exists qualify (
  id bigint generated always as identity primary key,
  url text, verdict text, why text, yes int, no int, domain text, upcoming text, upcoming_page text, detail text, at timestamptz default now()
);
create index if not exists qualify_url_idx on qualify (url);
