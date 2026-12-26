import type { Car } from '@/lib/types';
import { dzRoutes, type DzRoute } from '@/lib/eligibility';
import { promoOf } from '@/lib/promo';

/** Client-safe filtering helpers shared by the server data layer and CarList. */

export interface CarFilters {
  make?: string;
  fuel?: string;
  gearbox?: string;
  maxPrice?: number;
  minYear?: number;
  maxKm?: number;
  /** 'neuf' (never registered, < 100 km) or 'occasion'. */
  condition?: string;
  /** Only cars in transit ("en arrivage"). */
  incoming?: boolean;
  exportDz?: boolean;
  /** Algerian import route the car must qualify for. */
  dz?: string;
  q?: string;
  sort?: string;
}

/** Sold cars are hidden from the listing and paged in this many at a time. */
export const SOLD_PAGE_SIZE = 12;

/** The fields a CarCard needs — keeps the listing payload small. */
export type CarSummary = CarSummaryFields & { dzRoutes: DzRoute[] };

type CarSummaryFields = Pick<
  Car,
  | 'id'
  | 'slug'
  | 'make'
  | 'model'
  | 'version'
  | 'year'
  | 'price_eur'
  | 'price_ht'
  | 'vat_recoverable'
  | 'old_price_eur'
  | 'mileage_km'
  | 'fuel'
  | 'gearbox'
  | 'power_hp'
  | 'title_fr'
  | 'title_ar'
  | 'title_en'
  | 'first_registration'
  | 'engine_cc'
  | 'images'
  | 'featured'
  | 'export_dz'
  | 'status'
  | 'created_at'
>;

export function toSummary(car: Car): CarSummary {
  return {
    id: car.id,
    slug: car.slug,
    make: car.make,
    model: car.model,
    version: car.version,
    year: car.year,
    price_eur: car.price_eur,
    price_ht: car.price_ht,
    vat_recoverable: car.vat_recoverable,
    old_price_eur: car.old_price_eur ?? null,
    mileage_km: car.mileage_km,
    fuel: car.fuel,
    gearbox: car.gearbox,
    power_hp: car.power_hp,
    title_fr: car.title_fr,
    title_ar: car.title_ar,
    title_en: car.title_en ?? null,
    first_registration: car.first_registration,
    engine_cc: car.engine_cc,
    dzRoutes: dzRoutes(car),
    images: car.images.slice(0, 2), // cover + hover photo
    featured: car.featured,
    export_dz: car.export_dz,
    status: car.status,
    created_at: car.created_at,
  };
}

/** New = never registered and under 100 km (same rule as the customs age bracket). */
export function isNewCar(car: Pick<Car, 'mileage_km' | 'first_registration'>): boolean {
  return car.mileage_km < 100 && !car.first_registration;
}

export function filterCars<T extends CarSummaryFields>(cars: T[], f: CarFilters): T[] {
  const q = f.q?.trim().toLowerCase();
  const out = cars.filter(
    (car) =>
      (!f.make || car.make === f.make) &&
      (!f.fuel || car.fuel === f.fuel) &&
      (!f.gearbox || car.gearbox === f.gearbox) &&
      (!f.maxPrice || car.price_eur <= f.maxPrice) &&
      (!f.minYear || car.year >= f.minYear) &&
      (!f.maxKm || car.mileage_km <= f.maxKm) &&
      (!f.condition || (f.condition === 'neuf') === isNewCar(car)) &&
      (!f.incoming || car.status === 'en_arrivage') &&
      (!f.exportDz || car.export_dz) &&
      (!f.dz || (f.dz === 'any' ? car.export_dz : dzRoutes(car).includes(f.dz as DzRoute))) &&
      (!q ||
        `${car.make} ${car.model} ${car.version ?? ''}`.toLowerCase().includes(q))
  );

  switch (f.sort) {
    case 'price-asc':
      out.sort((a, b) => a.price_eur - b.price_eur);
      break;
    case 'price-desc':
      out.sort((a, b) => b.price_eur - a.price_eur);
      break;
    case 'km-asc':
      out.sort((a, b) => a.mileage_km - b.mileage_km);
      break;
    case 'year-desc':
      out.sort((a, b) => b.year - a.year);
      break;
    case 'promo':
      // Biggest discount (in %) first; cars without a promo keep their order.
      out.sort((a, b) => (promoOf(b)?.percent ?? 0) - (promoOf(a)?.percent ?? 0));
      break;
  }
  // Sold cars stay listed (with a "Vendu" stamp) but always after the others.
  // Array#sort is stable, so the order chosen above is kept within each group.
  return out.sort((a, b) => Number(a.status === 'vendu') - Number(b.status === 'vendu'));
}
