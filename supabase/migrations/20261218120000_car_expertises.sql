-- ════════════════════════════════════════════════════════════════════
-- 20261218120000_car_expertises — full content of the imported inspection
-- report ("PDF d'expertise"), re-printed as our own branded report.
--
--   One row per car. `data` is the JSON built by lib/inspection-report.ts
--   (sections, damages, photo paths — see lib/expertise.ts). Holds the VIN,
--   the plate and the damage list: readable by admins and APPROVED pros
--   only (same rule as car_pro_prices), written by admins only.
--   Photos live in the public "car-images" bucket under expertise/.
-- ════════════════════════════════════════════════════════════════════

create table if not exists public.car_expertises (
  car_id     uuid primary key references public.cars (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  data       jsonb not null
);

alter table public.car_expertises enable row level security;

drop policy if exists "car_expertises_read"         on public.car_expertises;
drop policy if exists "car_expertises_admin_insert" on public.car_expertises;
drop policy if exists "car_expertises_admin_update" on public.car_expertises;
drop policy if exists "car_expertises_admin_delete" on public.car_expertises;
create policy "car_expertises_read"         on public.car_expertises for select to authenticated
  using (public.is_admin() or public.is_approved_pro());
create policy "car_expertises_admin_insert" on public.car_expertises for insert to authenticated with check (public.is_admin());
create policy "car_expertises_admin_update" on public.car_expertises for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "car_expertises_admin_delete" on public.car_expertises for delete to authenticated using (public.is_admin());
