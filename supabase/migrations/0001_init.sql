create type public.task_status as enum ('now', 'next', 'later', 'waiting');

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

create table public.tasks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 500),
  status       public.task_status not null default 'next',
  position     double precision not null,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index tasks_open_idx on public.tasks (user_id, status, position) where completed_at is null;
create index tasks_done_idx on public.tasks (user_id, completed_at desc) where completed_at is not null;

create table public.canvases (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null default 'untitled' check (char_length(name) between 1 and 80),
  position   double precision not null,
  snapshot   jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index canvases_pos_idx on public.canvases (user_id, position);

create table public.user_settings (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create trigger tasks_updated    before update on public.tasks         for each row execute function public.set_updated_at();
create trigger canvases_updated before update on public.canvases      for each row execute function public.set_updated_at();
create trigger settings_updated before update on public.user_settings for each row execute function public.set_updated_at();

alter table public.tasks         enable row level security;
alter table public.canvases      enable row level security;
alter table public.user_settings enable row level security;

create policy "own rows" on public.tasks         for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.canvases      for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.user_settings for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter publication supabase_realtime add table public.tasks;

insert into storage.buckets (id, name, public) values ('canvas-assets', 'canvas-assets', false) on conflict (id) do nothing;
create policy "own assets select" on storage.objects for select to authenticated using (bucket_id = 'canvas-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own assets insert" on storage.objects for insert to authenticated with check (bucket_id = 'canvas-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own assets update" on storage.objects for update to authenticated using (bucket_id = 'canvas-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own assets delete" on storage.objects for delete to authenticated using (bucket_id = 'canvas-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
