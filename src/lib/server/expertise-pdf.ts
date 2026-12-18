import { isExpertise } from '@/lib/expertise';
import { renderExpertiseReport } from '@/lib/server/expertise-report';
import { createClient } from '@/lib/supabase/server';
import type { Car } from '@/lib/types';

/**
 * PDF response for a car's "Rapport d'expertise". Callers check who is
 * asking (admin or approved pro) first; the read also goes through RLS
 * (car_expertises: admins + approved pros), so nobody else gets a row.
 *
 * Rendering embeds every photo, so finished PDFs are kept in a small
 * in-memory cache keyed by the car, its expertise version and the day
 * (the PDF prints its issue date).
 */

const MAX_CACHED = 12;
const cache = new Map<string, Buffer>();
const inflight = new Map<string, Promise<Buffer>>();

export async function expertisePdfResponse(carId: string, download: boolean): Promise<Response> {
  const supabase = await createClient();
  const [{ data: car }, { data: row }] = await Promise.all([
    supabase.from('cars').select('*').eq('id', carId).maybeSingle(),
    supabase.from('car_expertises').select('data, updated_at').eq('car_id', carId).maybeSingle(),
  ]);
  if (!car) return new Response('Véhicule introuvable', { status: 404 });
  if (!row || !isExpertise(row.data)) {
    return new Response('Aucune expertise pour ce véhicule', { status: 404 });
  }

  const c = car as Car;
  const day = new Date().toISOString().slice(0, 10);
  const key = `${c.id}:${row.updated_at}:${c.updated_at}:${day}`;
  let pdf = cache.get(key);
  if (!pdf) {
    let pending = inflight.get(key);
    if (!pending) {
      pending = renderExpertiseReport(c, row.data).finally(() => inflight.delete(key));
      inflight.set(key, pending);
    }
    try {
      pdf = await pending;
    } catch (err) {
      console.error('[expertise] PDF generation failed', err);
      return new Response('Rapport indisponible', { status: 500 });
    }
    cache.set(key, pdf);
    while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  }

  const name = `expertise-skh-${c.slug}.pdf`;
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Length': String(pdf.byteLength),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}
