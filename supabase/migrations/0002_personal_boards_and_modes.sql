-- =====================================================================
-- 0002_personal_boards_and_modes.sql
-- Adds:
--   1. Open-task active mode ('working' | 'thinking') on public.tasks
--   2. Personal PIN-mode compatibility (nullable user_id on tasks + personal_settings)
--   3. Exact tldraw-compatible `boards` and `board_records` tables + `board-assets`
--      storage bucket + RLS policies (tldraw-data-spec.md Section 6)
-- =====================================================================

-- 1. Open-task mode ('working' | 'thinking') & personal-mode nullable user_id
alter table public.tasks
  add column if not exists mode text check (mode in ('working', 'thinking'));

alter table public.tasks
  alter column user_id drop not null;

-- 2. Personal app settings table (used by PIN-gated personal mode)
create table if not exists public.personal_settings (
  key        text primary key,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.personal_settings enable row level security;

drop trigger if exists personal_settings_updated on public.personal_settings;
create trigger personal_settings_updated
  before update on public.personal_settings
  for each row execute function public.set_updated_at();

-- 3. tldraw-compatible boards & per-record storage (tldraw-data-spec.md Section 6.1)
create table if not exists public.boards (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid references auth.users(id) on delete cascade,
  name       text not null default 'Untitled',
  position   double precision not null default 1000,
  -- tldraw schema block (snapshot.schema), stored as-is
  schema     jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists boards_position_idx on public.boards (position);

create table if not exists public.board_records (
  board_id   uuid not null references public.boards(id) on delete cascade,
  record_id  text not null,            -- e.g. 'shape:abc', 'page:page', 'binding:xyz'
  type_name  text not null,            -- 'shape' | 'page' | 'binding' | 'asset' | 'document'
  shape_type text,                     -- 'geo','arrow',... only when type_name = 'shape'
  parent_id  text,                     -- denormalised for queries, same as record.parentId
  data       jsonb not null,           -- the full record, byte for byte
  updated_at timestamptz not null default now(),
  primary key (board_id, record_id)
);

create index if not exists board_records_type_idx on public.board_records (board_id, type_name);
create index if not exists board_records_parent_idx on public.board_records (board_id, parent_id);

drop trigger if exists boards_updated on public.boards;
create trigger boards_updated
  before update on public.boards
  for each row execute function public.set_updated_at();

drop trigger if exists board_records_updated on public.board_records;
create trigger board_records_updated
  before update on public.board_records
  for each row execute function public.set_updated_at();

-- 4. Row level security (tldraw-data-spec.md Section 6.3)
alter table public.boards enable row level security;
alter table public.board_records enable row level security;

drop policy if exists "owner reads boards" on public.boards;
create policy "owner reads boards" on public.boards
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists "owner writes boards" on public.boards;
create policy "owner writes boards" on public.boards
  for all to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "owner reads records" on public.board_records;
create policy "owner reads records" on public.board_records
  for select to authenticated
  using (exists (select 1 from public.boards b where b.id = board_id and b.owner_id = (select auth.uid())));

drop policy if exists "owner writes records" on public.board_records;
create policy "owner writes records" on public.board_records
  for all to authenticated
  using (exists (select 1 from public.boards b where b.id = board_id and b.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.boards b where b.id = board_id and b.owner_id = (select auth.uid())));

-- 5. Storage bucket for board image/video assets (tldraw-data-spec.md Section 6.4)
insert into storage.buckets (id, name, public)
values ('board-assets', 'board-assets', false)
on conflict (id) do nothing;

drop policy if exists "owner board assets select" on storage.objects;
create policy "owner board assets select" on storage.objects
  for select to authenticated
  using (bucket_id = 'board-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "owner board assets insert" on storage.objects;
create policy "owner board assets insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'board-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "owner board assets update" on storage.objects;
create policy "owner board assets update" on storage.objects
  for update to authenticated
  using (bucket_id = 'board-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "owner board assets delete" on storage.objects;
create policy "owner board assets delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'board-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 6. Explicit service_role grants for server-side personal PIN API routes
grant usage on schema public to service_role;
grant all on table
  public.tasks,
  public.canvases,
  public.user_settings,
  public.personal_settings,
  public.boards,
  public.board_records
to service_role;

