-- Social publishing (Facebook Page + linked Instagram professional account).
-- Admin-only: no anon access at all. The Page token is stored encrypted by the
-- app (AES-256-GCM keyed from META_APP_SECRET), never in clear text.

create table if not exists public.social_settings (
  id smallint primary key default 1 check (id = 1),
  -- Global switch: publish every new car automatically.
  auto_post boolean not null default false,
  fb_page_id text,
  fb_page_name text,
  fb_page_token text, -- encrypted
  ig_user_id text,
  ig_username text,
  connected_at timestamptz,
  -- Pages returned by the last Meta login when there were several to pick
  -- from: [{ id, name, token (encrypted), ig_user_id, ig_username }].
  pending_pages jsonb,
  updated_at timestamptz not null default now()
);

insert into public.social_settings (id) values (1) on conflict (id) do nothing;

drop trigger if exists social_settings_updated_at on public.social_settings;
create trigger social_settings_updated_at
  before update on public.social_settings
  for each row execute function public.set_updated_at();

alter table public.social_settings enable row level security;

drop policy if exists "social_settings_auth_read" on public.social_settings;
drop policy if exists "social_settings_auth_update" on public.social_settings;
create policy "social_settings_auth_read" on public.social_settings
  for select to authenticated using (true);
create policy "social_settings_auth_update" on public.social_settings
  for update to authenticated using (true) with check (true);

-- One row per publish attempt and network.
create table if not exists public.social_posts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  car_id uuid references public.cars (id) on delete cascade,
  network text not null check (network in ('facebook', 'instagram')),
  status text not null check (status in ('ok', 'error')),
  external_id text,
  permalink text,
  error text
);

create index if not exists social_posts_created_at_idx on public.social_posts (created_at desc);
create index if not exists social_posts_car_id_idx on public.social_posts (car_id);

alter table public.social_posts enable row level security;

drop policy if exists "social_posts_auth_read" on public.social_posts;
drop policy if exists "social_posts_auth_insert" on public.social_posts;
drop policy if exists "social_posts_auth_delete" on public.social_posts;
create policy "social_posts_auth_read" on public.social_posts
  for select to authenticated using (true);
create policy "social_posts_auth_insert" on public.social_posts
  for insert to authenticated with check (true);
create policy "social_posts_auth_delete" on public.social_posts
  for delete to authenticated using (true);
