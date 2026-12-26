-- ════════════════════════════════════════════════════════════════════
-- 20261226120000_delivery_parallel_rate — delivery offers + parallel rate
--   • delivery_cargo_eur / delivery_convoy_eur: flat prices of the two
--     delivery offers to Algeria, shown on car cards, car pages and the
--     "Démarche d'achat" page.
--   • parallel_rate_dzd: informal-market DZD per € so the simulator can
--     show what the duties really cost a buyer who changes euros
--     (0 hides it).
-- ════════════════════════════════════════════════════════════════════

alter table public.customs_settings
  add column if not exists delivery_cargo_eur  numeric(10,2) not null default 900,
  add column if not exists delivery_convoy_eur numeric(10,2) not null default 1200,
  add column if not exists parallel_rate_dzd   numeric(10,2) not null default 278;

comment on column public.customs_settings.delivery_cargo_eur is 'Prix forfaitaire de la livraison cargo (maritime) vers l''Algérie, en €';
comment on column public.customs_settings.delivery_convoy_eur is 'Prix forfaitaire de la livraison par convoyeur vers l''Algérie, en €';
comment on column public.customs_settings.parallel_rate_dzd is 'Dinars pour 1 € au marché parallèle (0 = non affiché)';
