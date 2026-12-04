-- =====================================================================
-- 0003_flows.sql
-- Adds minimal workflow chain storage (`public.flows`) storing each
-- card in the exact minimal JSON schema (`tool`, `task`, `status`,
-- `type`, `account`, `input`, `output`, `actionable_step`, `id`, `x`, `y`).
-- =====================================================================

create table if not exists public.flows (
  id         text primary key,
  name       text not null default 'untitled flow' check (char_length(name) between 1 and 80),
  slug       text not null,
  cards      jsonb not null default '[]'::jsonb,
  edges      jsonb not null default '[]'::jsonb,
  viewport   jsonb not null default '{"x":48,"y":80,"zoom":0.85}'::jsonb,
  position   double precision not null default 1000,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists flows_position_idx on public.flows (position);

alter table public.flows enable row level security;

drop trigger if exists flows_updated on public.flows;
create trigger flows_updated
  before update on public.flows
  for each row execute function public.set_updated_at();

grant all on table public.flows to service_role;
