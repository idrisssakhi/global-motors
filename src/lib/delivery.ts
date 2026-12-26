import type { Car } from '@/lib/types';
import type { CustomsSettings } from '@/lib/customs';

/**
 * Flat-price delivery offers to Algeria (edited in /admin/customs).
 * Client-safe: used by CarCard inside the client-side listing.
 */
export interface DeliveryRates {
  cargo: number;
  convoy: number;
}

export function deliveryRates(customs: CustomsSettings): DeliveryRates {
  return { cargo: customs.delivery_cargo_eur, convoy: customs.delivery_convoy_eur };
}

type PriceFields = Pick<Car, 'price_eur' | 'price_ht' | 'vat_recoverable'>;

/** Export price: HT when VAT is recoverable, TTC otherwise. */
export function exportPrice(car: PriceFields): number {
  return car.vat_recoverable && car.price_ht ? car.price_ht : car.price_eur;
}

/** Export price + each delivery offer (0 or missing rates → no offer). */
export function deliveredPrices(car: PriceFields, rates: DeliveryRates) {
  const base = exportPrice(car);
  return {
    cargo: rates.cargo > 0 ? base + rates.cargo : null,
    convoy: rates.convoy > 0 ? base + rates.convoy : null,
  };
}
