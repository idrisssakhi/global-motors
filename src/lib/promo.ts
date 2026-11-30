import type { Car } from '@/lib/types';

/** A price drop shown on the site: old price struck through + saving. */
export interface Promo {
  /** Previous TTC price. */
  oldTtc: number;
  /** Previous HT price (same TTC/HT ratio as today), when the car is sold HT. */
  oldHt: number | null;
  /** Saving on the TTC price, in euros. */
  savings: number;
  /** Saving on the HT price, when the car is sold HT. */
  savingsHt: number | null;
  /** Saving as a whole percentage (e.g. 12 for −12 %). */
  percent: number;
}

type PromoFields = Pick<Car, 'price_eur' | 'price_ht' | 'vat_recoverable' | 'status' | 'old_price_eur'>;

/**
 * The car's promotion, or null. Requires an old price strictly above the
 * current one; sold cars never show a promo. Postgres numerics may arrive as
 * strings, hence the Number() coercions.
 */
export function promoOf(car: PromoFields): Promo | null {
  if (car.status === 'vendu' || car.old_price_eur == null) return null;
  const oldTtc = Number(car.old_price_eur);
  const price = Number(car.price_eur);
  if (!(oldTtc > price) || !(price > 0)) return null;
  const ht = car.vat_recoverable && car.price_ht != null ? Number(car.price_ht) : null;
  const oldHt = ht != null && ht > 0 ? Math.round((oldTtc * ht) / price) : null;
  return {
    oldTtc,
    oldHt,
    savings: Math.round(oldTtc - price),
    savingsHt: oldHt != null && ht != null ? Math.round(oldHt - ht) : null,
    percent: Math.max(1, Math.round(((oldTtc - price) / oldTtc) * 100)),
  };
}

/** Old price + saving on the basis shown as the headline price (HT or TTC). */
export function promoDisplay(promo: Promo, showHT: boolean): { old: number; savings: number; ht: boolean } {
  return showHT && promo.oldHt != null && promo.savingsHt != null
    ? { old: promo.oldHt, savings: promo.savingsHt, ht: true }
    : { old: promo.oldTtc, savings: promo.savings, ht: false };
}
