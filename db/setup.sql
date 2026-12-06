-- ============================================================================
-- nfa — Complete Minimal Setup Script (4 tables · Schema v5)
-- Tables: flows, tasks, boards, app_state
-- Safe to re-run anytime. Never drops data or overwrites flow-taste.
-- ============================================================================

create or replace function public.nfa_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'task_status' and n.nspname = 'public'
  ) then
    create type public.task_status as enum ('now', 'next', 'later', 'waiting');
  end if;
end $$;

-- 1. flows — visual AI workflow graphs + embedded undo history
create table if not exists public.flows (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 160),
  slug text unique,
  cards jsonb not null default '[]'::jsonb,
  edges jsonb not null default '[]'::jsonb,
  viewport jsonb not null default '{"x":0,"y":0,"zoom":1}'::jsonb,
  position double precision not null default 1000,
  version integer not null default 1,
  history jsonb not null default '[]'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.flows add column if not exists slug text;
alter table public.flows add column if not exists version integer not null default 1;
alter table public.flows add column if not exists history jsonb not null default '[]'::jsonb;
alter table public.flows add column if not exists deleted_at timestamptz;
alter table public.flows add column if not exists position double precision not null default 1000;

create unique index if not exists flows_slug_uidx on public.flows (slug) where slug is not null;
create index if not exists flows_active_pos_idx on public.flows (position) where deleted_at is null;

drop trigger if exists flows_touch_updated_at on public.flows;
create trigger flows_touch_updated_at
  before update on public.flows
  for each row execute function public.nfa_touch_updated_at();

-- 2. tasks — personal todo list
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 500),
  status public.task_status not null default 'now',
  position double precision not null default 1000,
  mode text check (mode is null or mode in ('working', 'thinking')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.tasks add column if not exists mode text;
create index if not exists tasks_open_idx on public.tasks (position) where completed_at is null;
create index if not exists tasks_done_idx on public.tasks (completed_at desc) where completed_at is not null;

drop trigger if exists tasks_touch_updated_at on public.tasks;
create trigger tasks_touch_updated_at
  before update on public.tasks
  for each row execute function public.nfa_touch_updated_at();

-- 3. boards — agenda boards with embedded canvas records
create table if not exists public.boards (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  position double precision not null default 1000,
  schema jsonb not null default '{}'::jsonb,
  records jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.boards add column if not exists schema jsonb not null default '{}'::jsonb;
alter table public.boards add column if not exists records jsonb not null default '{}'::jsonb;
create index if not exists boards_pos_idx on public.boards (position);

drop trigger if exists boards_touch_updated_at on public.boards;
create trigger boards_touch_updated_at
  before update on public.boards
  for each row execute function public.nfa_touch_updated_at();

-- 4. app_state — settings, flow-taste + history, accounts, schema & MCP state
create table if not exists public.app_state (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

drop trigger if exists app_state_touch_updated_at on public.app_state;
create trigger app_state_touch_updated_at
  before update on public.app_state
  for each row execute function public.nfa_touch_updated_at();

-- Seed default flow-taste once (never overwrites user edits)
insert into public.app_state (key, value)
values (
  'flow_taste',
  jsonb_build_object(
    'version', 1,
    'updatedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'content', $taste$---
name: flow-taste
description: >-
  Personal preferences for how I build nfa flows: which AI tools and accounts I
  prefer for which work, how I like cards worded, and habits I've picked up. Load
  alongside nfa-flows whenever creating or updating flows, and suggest additions when you
  notice new preferences.
---

# My flow taste

This file is mine and grows over time. Default rules below — add my preferences as you
learn them.

## Tool & account habits
- Prefer claude-code for codebase changes and claude-chat or brain for thinking and specs.
- Keep parallel branches clean and independent; merge them with an output or hand card.

## Wording
- Keep card tasks short and scannable in one glance (under 8 words when possible).
- Put concrete prompts or instructions in actionable_step instead of bloating the task title.

## Structure
- Every branch should name a clear output artifact when it hands off to the next step.
- Use hand cards for quick human glue steps (copying outputs, sending messages, deploying).
$taste$,
    'history', jsonb_build_array(
      jsonb_build_object(
        'version', 1,
        'summary', 'Default taste',
        'createdAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'content', $taste$---
name: flow-taste
description: >-
  Personal preferences for how I build nfa flows: which AI tools and accounts I
  prefer for which work, how I like cards worded, and habits I've picked up. Load
  alongside nfa-flows whenever creating or updating flows, and suggest additions when you
  notice new preferences.
---

# My flow taste

This file is mine and grows over time. Default rules below — add my preferences as you
learn them.

## Tool & account habits
- Prefer claude-code for codebase changes and claude-chat or brain for thinking and specs.
- Keep parallel branches clean and independent; merge them with an output or hand card.

## Wording
- Keep card tasks short and scannable in one glance (under 8 words when possible).
- Put concrete prompts or instructions in actionable_step instead of bloating the task title.

## Structure
- Every branch should name a clear output artifact when it hands off to the next step.
- Use hand cards for quick human glue steps (copying outputs, sending messages, deploying).
$taste$
      )
    )
  )
)
on conflict (key) do nothing;

-- Record schema v5 while preserving onboardingCompleted if already true
insert into public.app_state (key, value)
values ('schema', jsonb_build_object('version', 5, 'onboardingCompleted', false))
on conflict (key) do update
set value = jsonb_set(coalesce(public.app_state.value, '{}'::jsonb), '{version}', '5'::jsonb, true),
    updated_at = now();

-- Row-Level Security (server routes & MCP use service_role)
alter table public.flows enable row level security;
alter table public.tasks enable row level security;
alter table public.boards enable row level security;
alter table public.app_state enable row level security;

grant all on table public.flows, public.tasks, public.boards, public.app_state to service_role;
revoke all on table public.flows, public.tasks, public.boards, public.app_state from anon;

-- Realtime for live canvas sync
alter table public.flows replica identity full;
do $$
declare
  tbl text;
begin
  foreach tbl in array array['flows', 'tasks', 'boards', 'app_state'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
exception when undefined_object then
  null;
end $$;

-- Storage bucket for agenda board images (optional)
insert into storage.buckets (id, name, public)
values ('board-assets', 'board-assets', true)
on conflict (id) do nothing;
