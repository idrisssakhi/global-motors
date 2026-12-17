-- ════════════════════════════════════════════════════════════════════
-- 20261217120000_pro_accounts — admin role + "Garages partenaires"
--
--   1. Admin role. Until now every write policy said "to authenticated":
--      any signed-in user was an admin. Professional accounts are signed-in
--      users too, so every policy now checks public.is_admin() instead.
--      Every account that exists when this runs is the shop's own admin
--      account and is copied into public.admins.
--   2. pro_accounts   : one row per professional (garage / dealer), created
--                       by the server (service role) at signup, approved by
--                       an admin after checking the KBIS and ID.
--   3. car_pro_prices : pro-only prices, readable by approved pros and
--                       admins only — never by the public anon key.
--   4. Storage bucket "pro-documents" (PRIVATE): KBIS, ID, VAT-free
--      purchase certificate (attestation de franchise de TVA).
-- ════════════════════════════════════════════════════════════════════

-- 1. Admins -------------------------------------------------------------
create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
-- No policy: only readable through is_admin() (security definer) and the
-- service role. Add another admin with:
--   insert into public.admins (user_id) select id from auth.users where email = '…';

-- Seeded only while empty (20261120120000_social may have seeded it already).
insert into public.admins (user_id)
select id from auth.users
where not exists (select 1 from public.admins)
on conflict (user_id) do nothing;

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Rewrite every admin policy ---------------------------------------------
-- cars
drop policy if exists "cars_auth_insert" on public.cars;
drop policy if exists "cars_auth_update" on public.cars;
drop policy if exists "cars_auth_delete" on public.cars;
create policy "cars_admin_insert" on public.cars for insert to authenticated with check (public.is_admin());
create policy "cars_admin_update" on public.cars for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "cars_admin_delete" on public.cars for delete to authenticated using (public.is_admin());

-- leads (visitors keep their insert-only policy)
drop policy if exists "leads_auth_read"   on public.leads;
drop policy if exists "leads_auth_update" on public.leads;
drop policy if exists "leads_auth_delete" on public.leads;
create policy "leads_admin_read"   on public.leads for select to authenticated using (public.is_admin());
create policy "leads_admin_update" on public.leads for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "leads_admin_delete" on public.leads for delete to authenticated using (public.is_admin());

-- customs settings
drop policy if exists "customs_auth_update" on public.customs_settings;
create policy "customs_admin_update" on public.customs_settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- car photos
drop policy if exists "car_images_auth_write"  on storage.objects;
drop policy if exists "car_images_auth_delete" on storage.objects;
create policy "car_images_admin_write" on storage.objects for insert to authenticated
  with check (bucket_id = 'car-images' and public.is_admin());
create policy "car_images_admin_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'car-images' and public.is_admin());

-- social publishing (tables exist only once 20261120120000 is pushed)
do $$ begin
  if to_regclass('public.social_settings') is not null then
    drop policy if exists "social_settings_auth_read"   on public.social_settings;
    drop policy if exists "social_settings_auth_update" on public.social_settings;
    create policy "social_settings_admin_read"   on public.social_settings for select to authenticated using (public.is_admin());
    create policy "social_settings_admin_update" on public.social_settings for update to authenticated using (public.is_admin()) with check (public.is_admin());
  end if;
  if to_regclass('public.social_posts') is not null then
    drop policy if exists "social_posts_auth_read"   on public.social_posts;
    drop policy if exists "social_posts_auth_insert" on public.social_posts;
    drop policy if exists "social_posts_auth_delete" on public.social_posts;
    create policy "social_posts_admin_read"   on public.social_posts for select to authenticated using (public.is_admin());
    create policy "social_posts_admin_insert" on public.social_posts for insert to authenticated with check (public.is_admin());
    create policy "social_posts_admin_delete" on public.social_posts for delete to authenticated using (public.is_admin());
  end if;
end $$;

-- 2. Professional accounts ----------------------------------------------
do $$ begin
  create type pro_status as enum ('en_attente', 'approuve', 'refuse', 'suspendu');
exception when duplicate_object then null; end $$;

create table if not exists public.pro_accounts (
  user_id            uuid primary key references auth.users (id) on delete cascade,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  status             pro_status not null default 'en_attente',

  siret              text not null unique check (siret ~ '^[0-9]{14}$'),
  siren              text generated always as (left(siret, 9)) stored,
  company_name       text not null check (char_length(company_name) between 2 and 200),
  vat_number         text check (vat_number is null or char_length(vat_number) <= 20),
  manager_first_name text not null check (char_length(manager_first_name) between 1 and 80),
  manager_last_name  text not null check (char_length(manager_last_name) between 1 and 80),
  email              text not null check (char_length(email) <= 200),
  phone              text not null check (char_length(phone) between 6 and 40),
  locale             text check (locale in ('fr', 'ar', 'en')),

  -- Snapshot of the public company register (recherche-entreprises.api.gouv.fr)
  -- taken at signup: name, status, NAF code, managers. Null if it was down.
  registry           jsonb,

  -- Storage paths in the private "pro-documents" bucket.
  kbis_path          text,
  id_front_path      text,
  id_back_path       text,
  -- The ID files are deleted once checked (approval or refusal); this keeps
  -- the trace that the check was done.
  id_verified_at     timestamptz,

  -- Attestation d'achat en franchise de TVA (art. 275 CGI): required to buy
  -- excluding VAT. HT prices apply only while franchise_valid_until >= today,
  -- a date the admin sets after checking the certificate.
  franchise_path        text,
  franchise_uploaded_at timestamptz,
  franchise_valid_until date,

  rejection_reason   text check (rejection_reason is null or char_length(rejection_reason) <= 1000),
  admin_note         text check (admin_note is null or char_length(admin_note) <= 4000),
  reviewed_at        timestamptz
);

create index if not exists pro_accounts_status_idx  on public.pro_accounts (status);
create index if not exists pro_accounts_created_idx on public.pro_accounts (created_at desc);

drop trigger if exists pro_accounts_set_updated_at on public.pro_accounts;
create trigger pro_accounts_set_updated_at
  before update on public.pro_accounts
  for each row execute function public.set_updated_at();

alter table public.pro_accounts enable row level security;

-- Rows are created by the server with the service role (no insert policy).
drop policy if exists "pro_accounts_self_read"    on public.pro_accounts;
drop policy if exists "pro_accounts_admin_read"   on public.pro_accounts;
drop policy if exists "pro_accounts_admin_update" on public.pro_accounts;
drop policy if exists "pro_accounts_admin_delete" on public.pro_accounts;
create policy "pro_accounts_self_read"    on public.pro_accounts for select to authenticated using (user_id = (select auth.uid()));
create policy "pro_accounts_admin_read"   on public.pro_accounts for select to authenticated using (public.is_admin());
create policy "pro_accounts_admin_update" on public.pro_accounts for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "pro_accounts_admin_delete" on public.pro_accounts for delete to authenticated using (public.is_admin());

create or replace function public.is_approved_pro()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.pro_accounts
    where user_id = (select auth.uid()) and status = 'approuve'
  );
$$;

revoke all on function public.is_approved_pro() from public;
grant execute on function public.is_approved_pro() to authenticated;

-- 3. Pro prices -----------------------------------------------------------
create table if not exists public.car_pro_prices (
  car_id     uuid primary key references public.cars (id) on delete cascade,
  updated_at timestamptz not null default now(),
  price_eur  numeric(12,2) not null check (price_eur > 0),                 -- prix pro TTC
  price_ht   numeric(12,2) check (price_ht is null or price_ht > 0)        -- prix pro HT (avec attestation de franchise)
);

drop trigger if exists car_pro_prices_set_updated_at on public.car_pro_prices;
create trigger car_pro_prices_set_updated_at
  before update on public.car_pro_prices
  for each row execute function public.set_updated_at();

alter table public.car_pro_prices enable row level security;

drop policy if exists "car_pro_prices_read"         on public.car_pro_prices;
drop policy if exists "car_pro_prices_admin_insert" on public.car_pro_prices;
drop policy if exists "car_pro_prices_admin_update" on public.car_pro_prices;
drop policy if exists "car_pro_prices_admin_delete" on public.car_pro_prices;
create policy "car_pro_prices_read" on public.car_pro_prices for select to authenticated
  using (public.is_admin() or public.is_approved_pro());
create policy "car_pro_prices_admin_insert" on public.car_pro_prices for insert to authenticated with check (public.is_admin());
create policy "car_pro_prices_admin_update" on public.car_pro_prices for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "car_pro_prices_admin_delete" on public.car_pro_prices for delete to authenticated using (public.is_admin());

-- 4. Private bucket for the documents --------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pro-documents', 'pro-documents', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Uploads go through the server (service role). Admins read and delete.
drop policy if exists "pro_documents_admin_read"   on storage.objects;
drop policy if exists "pro_documents_admin_delete" on storage.objects;
create policy "pro_documents_admin_read" on storage.objects for select to authenticated
  using (bucket_id = 'pro-documents' and public.is_admin());
create policy "pro_documents_admin_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'pro-documents' and public.is_admin());
