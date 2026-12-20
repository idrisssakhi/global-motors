import { dzRoutes } from '@/lib/eligibility';
import { promoOf } from '@/lib/promo';
import type { Car } from '@/lib/types';

/**
 * A car's poster for Instagram / Facebook (same rules as Facturily's
 * `vehiclePosterOf`): the photo, the price, and what sells (version, mileage,
 * first registration, gearbox, fuel).
 *
 * Only for a car that is still for sale: available or "en arrivage". Reserved
 * or sold, it is no longer advertised. Two audiences, two prices:
 * - **france**: TTC price — every price advertised to a consumer includes all
 *   taxes (art. L112-1 Code de la consommation; arrêté du 3 décembre 1987).
 * - **export**: HT price — a delivery shipped outside the EU is VAT-exempt
 *   (art. 262 I CGI). The poster says so (« Prix export HT ») and is not aimed
 *   at French consumers. Needs `price_ht` (cars sold with recoverable VAT).
 *
 * | Status                  | France | Export            |
 * | ----------------------- | ------ | ----------------- |
 * | disponible · en_arrivage | yes    | yes, if price_ht  |
 * | reserve · vendu         | no     | no                |
 *
 * « Moins de 3 ans » is printed only when true today (from first registration,
 * never guessed from the model year).
 */

export type PosterAudience = 'france' | 'export';
export const POSTER_AUDIENCES: PosterAudience[] = ['france', 'export'];

export const POSTER_FORMATS = ['feed', 'square', 'story'] as const;
export type PosterFormat = (typeof POSTER_FORMATS)[number];

/** Feed = Instagram / Facebook 4:5 portrait; square = listing sites; story = 9:16. */
export const POSTER_SIZES: Record<PosterFormat, { width: number; height: number }> = {
  feed: { width: 1080, height: 1350 },
  square: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
};

export const isPosterAudience = (v: unknown): v is PosterAudience => v === 'france' || v === 'export';
export const isPosterFormat = (v: unknown): v is PosterFormat =>
  typeof v === 'string' && (POSTER_FORMATS as readonly string[]).includes(v);

export interface CarPoster {
  audience: PosterAudience;
  make: string;
  model: string;
  version: string | null;
  /** TTC (france) or HT (export); null while missing. */
  price: number | null;
  priceBasis: 'TTC' | 'HT';
  /** Struck-through previous price, on the same basis, when the car is on promo. */
  oldPrice: number | null;
  promoPercent: number | null;
  /** YYYY-MM-DD */
  firstRegistration: string | null;
  mileageKm: number;
  fuel: Car['fuel'];
  gearbox: Car['gearbox'];
  powerHp: number | null;
  color: string | null;
  underThreeYears: boolean;
  arriving: boolean;
  /** Export destinations shown as chips (« Algérie », « Algérie (CCR) »); empty in France. */
  destinations: string[];
  missing: 'price'[];
}

const positive = (v: unknown) => {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? n : null;
};

/** Adds months, clamping to the month's last day (29 Feb + 36 months → 28 Feb). */
function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/** Can this car get a poster at all (still for sale)? */
export const isPosterable = (car: Pick<Car, 'status'>) => car.status === 'disponible' || car.status === 'en_arrivage';

/** The car's poster for this audience, or null when it is no longer for sale. */
export function posterOf(car: Car, audience: PosterAudience, today = new Date().toISOString().slice(0, 10)): CarPoster | null {
  if (!isPosterable(car)) return null;

  const isExport = audience === 'export';
  const price = isExport ? (car.vat_recoverable ? positive(car.price_ht) : null) : positive(car.price_eur);
  const promo = promoOf(car);
  const oldPrice = promo ? (isExport ? promo.oldHt : promo.oldTtc) : null;
  const firstRegistration = car.first_registration?.slice(0, 10) ?? null;

  const routes = isExport ? dzRoutes(car) : [];
  const destinations = [
    ...(routes.includes('res3') ? ['Algérie'] : []),
    ...(routes.includes('ccr5') ? ['Algérie (CCR)'] : []),
  ];

  return {
    audience,
    make: car.make,
    model: car.model,
    version: car.version?.trim() || null,
    price,
    priceBasis: isExport ? 'HT' : 'TTC',
    oldPrice: price != null && oldPrice != null && oldPrice > price ? oldPrice : null,
    promoPercent: promo && price != null ? promo.percent : null,
    firstRegistration,
    mileageKm: Number(car.mileage_km) || 0,
    fuel: car.fuel,
    gearbox: car.gearbox,
    powerHp: positive(car.power_hp),
    color: car.color?.trim() || null,
    underThreeYears: !!firstRegistration && addMonths(firstRegistration, 36) > today,
    arriving: car.status === 'en_arrivage',
    destinations,
    missing: price == null ? ['price'] : [],
  };
}

/**
 * The audience used when publishing to the networks: export HT for cars
 * eligible for Algeria that have an HT price (the shop's main market), else
 * France TTC. Null when no poster can be made.
 */
export function defaultPosterAudience(car: Car): PosterAudience | null {
  const exportPoster = car.export_dz ? posterOf(car, 'export') : null;
  if (exportPoster && !exportPoster.missing.length) return 'export';
  const fr = posterOf(car, 'france');
  return fr && !fr.missing.length ? 'france' : null;
}

/** Cache-busting version: the poster changes whenever the car is saved. */
export const posterVersion = (car: Pick<Car, 'updated_at'>) =>
  String(new Date(car.updated_at).getTime() || 0);

/** Same-origin path of the poster JPEG (served by /social-poster/[id]). */
export function posterPath(
  car: Pick<Car, 'id' | 'updated_at'>,
  audience: PosterAudience,
  format: PosterFormat = 'feed',
  extra: Record<string, string> = {}
): string {
  const q = new URLSearchParams({ audience, format, v: posterVersion(car), ...extra });
  return `/social-poster/${car.id}?${q}`;
}
