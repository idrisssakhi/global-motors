-- Facturily → site sync (docs/facturily-integration.md).
-- cars.facturily_vehicle_id links a listing to its Facturily register entry;
-- facturily_events makes webhook deliveries idempotent and keeps a log the
-- admin can read. Written only by the webhook route (service role).

alter table public.cars
  add column if not exists facturily_vehicle_id text unique,
  -- updatedAt of the last Facturily event applied: older, out-of-order events are ignored.
  add column if not exists facturily_synced_at timestamptz;

create table if not exists public.facturily_events (
  id           text primary key,                 -- Facturily-Event-Id (evt_…)
  received_at  timestamptz not null default now(),
  type         text not null,
  vehicle_id   text,
  car_id       uuid references public.cars (id) on delete set null,
  -- applied | unchanged | unmatched | ignored | stale | todo
  outcome      text not null,
  detail       text,
  payload      jsonb not null
);
create index if not exists facturily_events_received_idx on public.facturily_events (received_at desc);

alter table public.facturily_events enable row level security;

drop policy if exists "facturily_events admin read" on public.facturily_events;
create policy "facturily_events admin read" on public.facturily_events
  for select to authenticated using (public.is_admin());
