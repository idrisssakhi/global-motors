import { createHmac, timingSafeEqual } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import type { CarStatus } from '@/lib/types';

/**
 * Facturily → site sync, receiver side (contract: docs/facturily-integration.md).
 * Facturily POSTs signed events; we verify, dedupe, match the vehicle to a
 * listing, and apply the status. Env: FACTURILY_WEBHOOK_SECRET.
 */

export type FacturilyStatus = 'in_stock' | 'reserved' | 'sold' | 'returned' | 'voided';

export interface FacturilyVehicle {
  id: string;
  status: FacturilyStatus;
  updatedAt: string;
  vin?: string | null;
  registration?: string | null;
  make?: string;
  model?: string;
}

export interface FacturilyEvent {
  id: string;
  type: string;
  createdAt: string;
  data?: { vehicle?: FacturilyVehicle; previousStatus?: FacturilyStatus | null };
}

/** Max age of a signature: refuses replays of a captured request. */
export const SIGNATURE_TOLERANCE_S = 5 * 60;

/**
 * Checks `Facturily-Signature: t=<unix>,v1=<hex>` where
 * v1 = HMAC-SHA256(secret, `${t}.${rawBody}`). Several v1 are accepted
 * (secret rotation). Constant-time comparison.
 */
export function verifySignature(
  rawBody: string,
  header: string | null,
  secret: string,
  nowS = Math.floor(Date.now() / 1000)
): boolean {
  if (!header || !secret) return false;
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!Number.isFinite(t) || !signatures.length || Math.abs(nowS - t) > SIGNATURE_TOLERANCE_S) return false;

  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest();
  return signatures.some((hex) => {
    if (!/^[0-9a-f]{64}$/i.test(hex)) return false;
    return timingSafeEqual(Buffer.from(hex, 'hex'), expected);
  });
}

/** Builds the header — used by tests and by any sender implementing the contract. */
export function signPayload(rawBody: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex')}`;
}

/**
 * Facturily status → listing status. null: leave the listing as is (the site
 * has no "withdrawn" state; returned/voided need a human).
 */
export function siteStatusFor(status: FacturilyStatus, current: CarStatus): CarStatus | null {
  switch (status) {
    case 'in_stock':
      // In Facturily's register, a car in transit is already "in stock".
      return current === 'en_arrivage' ? 'en_arrivage' : 'disponible';
    case 'reserved':
      return 'reserve';
    case 'sold':
      return 'vendu';
    default:
      return null;
  }
}

/** "AB-123 cd" → "AB123CD": plates and VINs are typed with or without separators. */
export const compactId = (v?: string | null) => (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export type Outcome = 'applied' | 'unchanged' | 'unmatched' | 'ignored' | 'stale' | 'todo' | 'duplicate';

type CarRow = { id: string; status: CarStatus; immatriculation: string | null; facturily_vehicle_id: string | null; facturily_synced_at: string | null };

/** The listing for this Facturily vehicle: linked id, else VIN (expertise), else plate. */
async function findCar(db: SupabaseClient, v: FacturilyVehicle): Promise<{ car: CarRow; linkedBy: string } | null> {
  const cols = 'id, status, immatriculation, facturily_vehicle_id, facturily_synced_at';
  const linked = await db.from('cars').select(cols).eq('facturily_vehicle_id', v.id).maybeSingle();
  if (linked.data) return { car: linked.data as CarRow, linkedBy: 'id' };

  const vin = compactId(v.vin);
  if (vin.length >= 11) {
    const { data } = await db.from('car_expertises').select('car_id, vin:data->>vin').limit(1000);
    const hit = (data as { car_id: string; vin: string | null }[] | null)?.find((r) => compactId(r.vin) === vin);
    if (hit) {
      const car = await db.from('cars').select(cols).eq('id', hit.car_id).is('facturily_vehicle_id', null).maybeSingle();
      if (car.data) return { car: car.data as CarRow, linkedBy: 'vin' };
    }
  }

  const plate = compactId(v.registration);
  if (plate.length >= 5) {
    const { data } = await db.from('cars').select(cols).is('facturily_vehicle_id', null).not('immatriculation', 'is', null);
    const hits = ((data ?? []) as CarRow[]).filter((c) => compactId(c.immatriculation) === plate);
    if (hits.length === 1) return { car: hits[0], linkedBy: 'plate' };
  }
  return null;
}

/** Applies one verified event. Never throws on business cases: returns the outcome. */
export async function applyEvent(db: SupabaseClient, event: FacturilyEvent): Promise<{ outcome: Outcome; carId?: string; detail?: string }> {
  const vehicle = event.data?.vehicle;
  if (event.type === 'ping' || !event.type.startsWith('vehicle.') || !vehicle?.id) {
    return { outcome: 'ignored', detail: event.type };
  }

  const match = await findCar(db, vehicle);
  if (!match) return { outcome: 'unmatched', detail: `${vehicle.make ?? ''} ${vehicle.model ?? ''} ${vehicle.registration ?? ''}`.trim() };
  const { car, linkedBy } = match;

  if (car.facturily_synced_at && vehicle.updatedAt && new Date(vehicle.updatedAt) < new Date(car.facturily_synced_at)) {
    return { outcome: 'stale', carId: car.id };
  }

  const next = siteStatusFor(vehicle.status, car.status);
  const patch: Record<string, unknown> = { facturily_vehicle_id: vehicle.id, facturily_synced_at: vehicle.updatedAt ?? new Date().toISOString() };
  if (next && next !== car.status) patch.status = next;

  const { error } = await db.from('cars').update(patch).eq('id', car.id);
  if (error) throw new Error(error.message);

  const linkNote = linkedBy === 'id' ? '' : ` (rattaché par ${linkedBy === 'vin' ? 'VIN' : 'immatriculation'})`;
  if (!next) return { outcome: 'todo', carId: car.id, detail: `Facturily : ${vehicle.status} — à traiter à la main${linkNote}` };
  if (next === car.status) return { outcome: 'unchanged', carId: car.id, detail: linkNote || undefined };
  return { outcome: 'applied', carId: car.id, detail: `${car.status} → ${next}${linkNote}` };
}
