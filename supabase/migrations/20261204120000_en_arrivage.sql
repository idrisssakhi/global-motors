-- "En arrivage": vehicle bought but not yet in the showroom (in transit).
-- Shown publicly with a note that its price is more advantageous than
-- once it is in stock.
alter type public.car_status add value if not exists 'en_arrivage' after 'disponible';
