-- Promotions: optional "before" price (TTC). When it is higher than price_eur
-- the site shows the old price struck through, the saving and a promo badge.

alter table public.cars
  add column if not exists old_price_eur numeric(12, 2);

alter table public.cars drop constraint if exists cars_old_price_check;
alter table public.cars
  add constraint cars_old_price_check check (old_price_eur is null or old_price_eur > 0);
