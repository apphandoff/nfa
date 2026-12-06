-- =====================================================================
-- nfa — Complete Idempotent Database Setup Script
-- Schema Version: 4
--
-- Safe to run on a fresh empty Supabase project OR an existing nfa
-- database with data. Never drops tables, never deletes user data,
-- and never overwrites an existing flow-taste row.
-- =====================================================================

-- 1. Types & utility trigger function
do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'task_status'
  ) then
    create type public.task_status as enum ('now', 'next', 'later', 'waiting');
  end if;
end $$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 2. App metadata & schema version tracking
create table if not exists public.app_meta (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

drop trigger if exists app_meta_updated on public.app_meta;
create trigger app_meta_updated
  before update on public.app_meta
  for each row execute function public.set_updated_at();

-- Owner helper used by RLS policies on single-owner personal tables.
-- Once app_meta.owner_email is stored (or when only the single owner account exists),
-- only that authenticated owner email can read/write through the browser/OAuth client.
create or replace function public.nfa_is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    case
      when auth.role() = 'service_role' then true
      when auth.uid() is null then false
      when exists (
        select 1
        from public.app_meta m
        where m.key = 'owner_email'
          and coalesce(m.value->>'email', '') <> ''
      ) then exists (
        select 1
        from public.app_meta m
        where m.key = 'owner_email'
          and lower(m.value->>'email') = lower(coalesce(auth.jwt()->>'email', ''))
      )
      else true
    end;
$$;

-- 3. Core tasks, canvases, and settings tables
create table if not exists public.tasks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references auth.users(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 500),
  status       public.task_status not null default 'next',
  position     double precision not null,
  mode         text check (mode in ('working', 'thinking')),
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.tasks add column if not exists mode text check (mode in ('working', 'thinking'));
do $$
begin
  alter table public.tasks alter column user_id drop not null;
exception
  when others then null;
end $$;

create index if not exists tasks_open_idx on public.tasks (user_id, status, position) where completed_at is null;
create index if not exists tasks_done_idx on public.tasks (user_id, completed_at desc) where completed_at is not null;

drop trigger if exists tasks_updated on public.tasks;
create trigger tasks_updated
  before update on public.tasks
  for each row execute function public.set_updated_at();

create table if not exists public.canvases (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null default 'untitled' check (char_length(name) between 1 and 80),
  position   double precision not null,
  snapshot   jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists canvases_pos_idx on public.canvases (user_id, position);

drop trigger if exists canvases_updated on public.canvases;
create trigger canvases_updated
  before update on public.canvases
  for each row execute function public.set_updated_at();

create table if not exists public.user_settings (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

drop trigger if exists settings_updated on public.user_settings;
create trigger settings_updated
  before update on public.user_settings
  for each row execute function public.set_updated_at();

create table if not exists public.personal_settings (
  key        text primary key,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

drop trigger if exists personal_settings_updated on public.personal_settings;
create trigger personal_settings_updated
  before update on public.personal_settings
  for each row execute function public.set_updated_at();

-- 4. Agenda boards & tldraw records
create table if not exists public.boards (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid references auth.users(id) on delete cascade,
  name       text not null default 'Untitled',
  position   double precision not null default 1000,
  schema     jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists boards_position_idx on public.boards (position);

drop trigger if exists boards_updated on public.boards;
create trigger boards_updated
  before update on public.boards
  for each row execute function public.set_updated_at();

create table if not exists public.board_records (
  board_id   uuid not null references public.boards(id) on delete cascade,
  record_id  text not null,
  type_name  text not null,
  shape_type text,
  parent_id  text,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (board_id, record_id)
);
create index if not exists board_records_type_idx on public.board_records (board_id, type_name);
create index if not exists board_records_parent_idx on public.board_records (board_id, parent_id);

drop trigger if exists board_records_updated on public.board_records;
create trigger board_records_updated
  before update on public.board_records
  for each row execute function public.set_updated_at();

-- 5. Flows, flow version snapshots (undo), and accounts
create table if not exists public.flows (
  id         text primary key,
  owner_id   uuid references auth.users(id) on delete set null,
  name       text not null default 'untitled flow' check (char_length(name) between 1 and 80),
  slug       text not null,
  cards      jsonb not null default '[]'::jsonb,
  edges      jsonb not null default '[]'::jsonb,
  viewport   jsonb not null default '{"x":48,"y":-32,"zoom":0.88}'::jsonb,
  position   double precision not null default 1000,
  version    integer not null default 1,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.flows add column if not exists owner_id uuid references auth.users(id) on delete set null;
alter table public.flows add column if not exists version integer not null default 1;
alter table public.flows add column if not exists deleted_at timestamptz;

create index if not exists flows_position_idx on public.flows (position) where deleted_at is null;
create index if not exists flows_slug_idx on public.flows (slug);

drop trigger if exists flows_updated on public.flows;
create trigger flows_updated
  before update on public.flows
  for each row execute function public.set_updated_at();

create table if not exists public.flow_versions (
  id         uuid primary key default gen_random_uuid(),
  flow_id    text not null references public.flows(id) on delete cascade,
  version    integer not null,
  name       text not null,
  cards      jsonb not null default '[]'::jsonb,
  edges      jsonb not null default '[]'::jsonb,
  viewport   jsonb not null default '{"x":48,"y":-32,"zoom":0.88}'::jsonb,
  summary    text,
  created_at timestamptz not null default now()
);
create index if not exists flow_versions_flow_idx on public.flow_versions (flow_id, version desc, created_at desc);

create table if not exists public.flow_accounts (
  name       text primary key check (char_length(name) between 1 and 32),
  created_at timestamptz not null default now()
);

-- Backfill existing account names from existing flows or personal_settings without deleting anything
insert into public.flow_accounts (name)
select distinct btrim(card->>'account')
from public.flows f,
     jsonb_array_elements(coalesce(f.cards, '[]'::jsonb)) as card
where coalesce(btrim(card->>'account'), '') <> ''
  and char_length(btrim(card->>'account')) <= 32
on conflict (name) do nothing;

insert into public.flow_accounts (name)
select distinct btrim(acc)
from public.personal_settings ps,
     jsonb_array_elements_text(coalesce(ps.data->'accounts', '[]'::jsonb)) as acc
where ps.key = 'flows_meta'
  and coalesce(btrim(acc), '') <> ''
  and char_length(btrim(acc)) <= 32
on conflict (name) do nothing;

-- 6. Flow taste skill storage & version history
create table if not exists public.flow_taste (
  id         text primary key default 'default',
  content    text not null,
  version    integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text
);

drop trigger if exists flow_taste_updated on public.flow_taste;
create trigger flow_taste_updated
  before update on public.flow_taste
  for each row execute function public.set_updated_at();

create table if not exists public.flow_taste_versions (
  version    integer primary key,
  content    text not null,
  summary    text,
  created_at timestamptz not null default now()
);

-- Seed default flow-taste ONLY when no row exists yet (never overwrites owner edits)
insert into public.flow_taste (id, content, version, updated_by)
values (
  'default',
  $nfa_taste$---
name: flow-taste
description: The owner's way of working and structuring flows. Use before creating or restructuring any nfa flow, especially from a short or vague description.
---

# Flow taste

The owner describes work loosely. Turn it into the flow they would have drawn.

## How to read a request
- Find the final deliverables, then work backwards to what each needs.
- Their sentences are not card boundaries.
- Fill obvious missing stages. Drop one only if they say so.
- Priority: current message, then similar past flows, then this file.
- Ask one question only if a wrong guess changes the flow's shape. Otherwise list your guesses.

## Structure
- New card: the doer changes and produces something new, judgement is needed, or a branch or merge occurs.
- Same action on several items: one card with sub-steps.
- hand: mindless work. brain: real judgement, used rarely.
- Every work card names its output.
- Fork only independent work. Each branch ends in an output card before merging.
- Tasks: plain, short, verb first.

## About me
(learn)

## My words
(phrase -> meaning)

## Tools and accounts
(tool, what I use it for, account)

## Files and names
(folders, naming)

## Playbooks
(recurring pipelines: stages, tool, output, when to skip)

## Learned
(corrections and preferences)
$nfa_taste$,
  1,
  'seed'
)
on conflict (id) do nothing;

insert into public.flow_taste_versions (version, content, summary)
select version, content, 'initial default'
from public.flow_taste
where id = 'default'
on conflict (version) do nothing;

-- 7. MCP idempotency tracking
create table if not exists public.mcp_requests (
  request_id text primary key,
  tool_name  text not null,
  response   jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 8. Server-side SQL helper for upstream completion validation
create or replace function public.nfa_can_complete_card(
  p_cards jsonb,
  p_edges jsonb,
  p_card_id text
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  with recursive ancestors as (
    select e->>'source' as card_id
    from jsonb_array_elements(coalesce(p_edges, '[]'::jsonb)) as e
    where e->>'target' = p_card_id
    union
    select e->>'source' as card_id
    from jsonb_array_elements(coalesce(p_edges, '[]'::jsonb)) as e
    join ancestors a on e->>'target' = a.card_id
  ),
  blocking as (
    select c->>'id' as id
    from jsonb_array_elements(coalesce(p_cards, '[]'::jsonb)) as c
    join ancestors a on c->>'id' = a.card_id
    where coalesce(c->>'status', 'incomplete') <> 'completed'
  )
  select not exists (select 1 from blocking);
$$;

-- 9. Row Level Security on EVERY table
alter table public.app_meta            enable row level security;
alter table public.tasks               enable row level security;
alter table public.canvases            enable row level security;
alter table public.user_settings       enable row level security;
alter table public.personal_settings   enable row level security;
alter table public.boards              enable row level security;
alter table public.board_records       enable row level security;
alter table public.flows               enable row level security;
alter table public.flow_versions       enable row level security;
alter table public.flow_accounts       enable row level security;
alter table public.flow_taste          enable row level security;
alter table public.flow_taste_versions enable row level security;
alter table public.mcp_requests        enable row level security;

-- Owner-only policies for all tables
drop policy if exists "owner app_meta" on public.app_meta;
create policy "owner app_meta" on public.app_meta
  for all to authenticated
  using (public.nfa_is_owner())
  with check (public.nfa_is_owner());

drop policy if exists "own rows" on public.tasks;
drop policy if exists "owner tasks" on public.tasks;
create policy "owner tasks" on public.tasks
  for all to authenticated
  using (public.nfa_is_owner() and (user_id is null or user_id = (select auth.uid())))
  with check (public.nfa_is_owner() and (user_id is null or user_id = (select auth.uid())));

drop policy if exists "own rows" on public.canvases;
drop policy if exists "owner canvases" on public.canvases;
create policy "owner canvases" on public.canvases
  for all to authenticated
  using (public.nfa_is_owner() and user_id = (select auth.uid()))
  with check (public.nfa_is_owner() and user_id = (select auth.uid()));

drop policy if exists "own rows" on public.user_settings;
drop policy if exists "owner user_settings" on public.user_settings;
create policy "owner user_settings" on public.user_settings
  for all to authenticated
  using (public.nfa_is_owner() and user_id = (select auth.uid()))
  with check (public.nfa_is_owner() and user_id = (select auth.uid()));

drop policy if exists "owner personal_settings" on public.personal_settings;
create policy "owner personal_settings" on public.personal_settings
  for all to authenticated
  using (public.nfa_is_owner())
  with check (public.nfa_is_owner());

drop policy if exists "owner reads boards" on public.boards;
drop policy if exists "owner writes boards" on public.boards;
drop policy if exists "owner boards" on public.boards;
create policy "owner boards" on public.boards
  for all to authenticated
  using (public.nfa_is_owner() and (owner_id is null or owner_id = (select auth.uid())))
  with check (public.nfa_is_owner() and (owner_id is null or owner_id = (select auth.uid())));

drop policy if exists "owner reads records" on public.board_records;
drop policy if exists "owner writes records" on public.board_records;
drop policy if exists "owner board_records" on public.board_records;
create policy "owner board_records" on public.board_records
  for all to authenticated
  using (
    public.nfa_is_owner() and exists (
      select 1 from public.boards b
      where b.id = board_id
        and (b.owner_id is null or b.owner_id = (select auth.uid()))
    )
  )
  with check (
    public.nfa_is_owner() and exists (
      select 1 from public.boards b
      where b.id = board_id
        and (b.owner_id is null or b.owner_id = (select auth.uid()))
    )
  );

drop policy if exists "owner flows" on public.flows;
create policy "owner flows" on public.flows
  for all to authenticated
  using (public.nfa_is_owner())
  with check (public.nfa_is_owner());

drop policy if exists "owner flow_versions" on public.flow_versions;
create policy "owner flow_versions" on public.flow_versions
  for all to authenticated
  using (public.nfa_is_owner())
  with check (public.nfa_is_owner());

drop policy if exists "owner flow_accounts" on public.flow_accounts;
create policy "owner flow_accounts" on public.flow_accounts
  for all to authenticated
  using (public.nfa_is_owner())
  with check (public.nfa_is_owner());

drop policy if exists "owner flow_taste" on public.flow_taste;
create policy "owner flow_taste" on public.flow_taste
  for all to authenticated
  using (public.nfa_is_owner())
  with check (public.nfa_is_owner());

drop policy if exists "owner flow_taste_versions" on public.flow_taste_versions;
create policy "owner flow_taste_versions" on public.flow_taste_versions
  for all to authenticated
  using (public.nfa_is_owner())
  with check (public.nfa_is_owner());

drop policy if exists "owner mcp_requests" on public.mcp_requests;
create policy "owner mcp_requests" on public.mcp_requests
  for all to authenticated
  using (public.nfa_is_owner())
  with check (public.nfa_is_owner());

-- 10. Storage buckets & owner policies
insert into storage.buckets (id, name, public)
values ('canvas-assets', 'canvas-assets', false)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('board-assets', 'board-assets', false)
on conflict (id) do nothing;

drop policy if exists "own assets select" on storage.objects;
create policy "own assets select" on storage.objects
  for select to authenticated
  using (bucket_id = 'canvas-assets' and public.nfa_is_owner() and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "own assets insert" on storage.objects;
create policy "own assets insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'canvas-assets' and public.nfa_is_owner() and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "own assets update" on storage.objects;
create policy "own assets update" on storage.objects
  for update to authenticated
  using (bucket_id = 'canvas-assets' and public.nfa_is_owner() and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "own assets delete" on storage.objects;
create policy "own assets delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'canvas-assets' and public.nfa_is_owner() and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "owner board assets select" on storage.objects;
create policy "owner board assets select" on storage.objects
  for select to authenticated
  using (bucket_id = 'board-assets' and public.nfa_is_owner() and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "owner board assets insert" on storage.objects;
create policy "owner board assets insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'board-assets' and public.nfa_is_owner() and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "owner board assets update" on storage.objects;
create policy "owner board assets update" on storage.objects
  for update to authenticated
  using (bucket_id = 'board-assets' and public.nfa_is_owner() and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "owner board assets delete" on storage.objects;
create policy "owner board assets delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'board-assets' and public.nfa_is_owner() and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 11. Realtime publications (idempotent)
do $$
begin
  alter publication supabase_realtime add table public.tasks;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.flows;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.flow_accounts;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.flow_taste;
exception when duplicate_object then null;
end $$;

-- 11.5. Built-in MCP OAuth 2.1 clients & single-use PKCE authorization codes
create table if not exists public.oauth_clients (
  client_id     text primary key,
  client_name   text not null default 'MCP Client',
  redirect_uris jsonb not null default '[]'::jsonb,
  created_at    timestamptz not null default now()
);

create table if not exists public.oauth_codes (
  code                  text primary key,
  client_id             text not null references public.oauth_clients(client_id) on delete cascade,
  redirect_uri          text not null,
  code_challenge        text not null,
  code_challenge_method text not null default 'S256',
  scope                 text not null default 'mcp',
  resource              text,
  expires_at            timestamptz not null,
  used_at               timestamptz,
  created_at            timestamptz not null default now()
);
create index if not exists oauth_codes_expires_idx on public.oauth_codes (expires_at);

alter table public.oauth_clients enable row level security;
alter table public.oauth_codes   enable row level security;

-- 12. Grants & schema version stamp
grant usage on schema public to authenticated, service_role;
grant all on table
  public.app_meta,
  public.tasks,
  public.canvases,
  public.user_settings,
  public.personal_settings,
  public.boards,
  public.board_records,
  public.flows,
  public.flow_versions,
  public.flow_accounts,
  public.flow_taste,
  public.flow_taste_versions,
  public.mcp_requests,
  public.oauth_clients,
  public.oauth_codes
to authenticated, service_role;

grant execute on function public.nfa_is_owner() to authenticated, service_role;
grant execute on function public.nfa_can_complete_card(jsonb, jsonb, text) to authenticated, service_role;

insert into public.app_meta (key, value)
values ('schema_version', jsonb_build_object('version', 4, 'updated_at', now()))
on conflict (key) do update
set value = jsonb_build_object('version', 4, 'updated_at', now());
