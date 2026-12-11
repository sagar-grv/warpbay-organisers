-- WarpBay organisers: Supabase schema (Phase A). Apply once in the Supabase SQL editor.
-- The Google Sheet stays the source of truth until the read-cutover is verified.

create table if not exists organisers (
  input_url text primary key,
  status text,
  scanned_at timestamptz,
  name text default '',
  url text default '',
  org text default '',
  type text default '',
  email_v text default '',
  email_c int default 0,
  phone_v text default '',
  phone_c int default 0,
  address_v text default '',
  address_c int default 0,
  events jsonb default '[]',
  events_c int default 0,
  overall int default 0,
  completeness int default 0,
  description text default '',
  error text default '',
  ai text default '',
  assoc boolean default false
);

create table if not exists inputs (
  url text primary key,
  name text default '',
  source text default '',
  at timestamptz default now()
);

create table if not exists edits (
  id bigint generated always as identity primary key,
  input_url text, field text, value text, at timestamptz default now()
);
create table if not exists history (
  id bigint generated always as identity primary key,
  at timestamptz, input_url text, field text, old text, new text
);
create table if not exists merges (
  id bigint generated always as identity primary key,
  url text, kept_as text, snapshot text, at timestamptz, action text
);
create table if not exists views (
  id bigint generated always as identity primary key,
  kind text, name text, payload text, action text, at timestamptz
);
create table if not exists settings (
  id bigint generated always as identity primary key,
  key text, value text, at timestamptz default now()
);
create table if not exists imports (
  id bigint generated always as identity primary key,
  url text, name text, source text, at timestamptz
);
create table if not exists discovery (
  id bigint generated always as identity primary key,
  url text, name text, topic text, status text, source text, at timestamptz
);
create table if not exists outreach (
  id bigint generated always as identity primary key,
  url text, stage text, at timestamptz, note text, by text
);
create table if not exists activity (
  id bigint generated always as identity primary key,
  at timestamptz, user_name text, role text, action text, area text, target text, detail text
);

-- Phase B (whr-parity): events, editions, participants, alerts.
create table if not exists events (
  id bigint generated always as identity primary key,
  organiser_url text,
  name text,
  date_text text default '',
  start_date date,
  city text default '',
  country text default '',
  source text default '',
  unique (organiser_url, name, start_date)
);
create table if not exists participants (
  id bigint generated always as identity primary key,
  event_key text, company text, role text default 'exhibitor', source text default '', at timestamptz default now()
);
create table if not exists alerts (
  id bigint generated always as identity primary key,
  kind text, entity text, payload jsonb default '{}', at timestamptz default now(), sent boolean default false
);

create index if not exists organisers_org_idx on organisers (org);
create index if not exists activity_at_idx on activity (at desc);
create index if not exists edits_url_idx on edits (input_url);
create index if not exists views_kind_name_idx on views (kind, name);
create index if not exists events_name_idx on events (name);
create index if not exists participants_company_idx on participants (company);

-- Keyword qualification (Sagar's ICP flow): one row per scan, newest wins at read time.
create table if not exists qualify (
  id bigint generated always as identity primary key,
  url text, verdict text, why text, yes int, no int, domain text, upcoming text, upcoming_page text, detail text, at timestamptz default now()
);
create index if not exists qualify_url_idx on qualify (url);

-- Access list: who is allowed to sign in with Google. Mirrors the App Users sheet tab.
create table if not exists users (
  id bigserial primary key,
  email text not null,
  action text not null default 'add',
  "by" text,
  at timestamptz not null default now()
);

-- Geocoded addresses for the map view (App Geo tab).
create table if not exists geo (
  id bigserial primary key,
  address text not null,
  lat text, lon text, precision text,
  at timestamptz not null default now()
);
create unique index if not exists geo_address_idx on geo (address);
