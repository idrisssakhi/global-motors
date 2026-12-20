import { revalidatePath, revalidateTag } from 'next/cache';

import { CARS_TAG } from '@/lib/cars';
import { applyEvent, verifySignature, type FacturilyEvent } from '@/lib/server/facturily';
import { createServiceClient } from '@/lib/supabase/admin';

/**
 * Facturily webhook receiver (contract: docs/facturily-integration.md).
 * Answers 2xx once the event is handled or known; 4xx for a bad request (no
 * retry); 5xx when we could not write (Facturily retries later).
 */

export const runtime = 'nodejs';

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function POST(req: Request) {
  const secret = process.env.FACTURILY_WEBHOOK_SECRET;
  const db = createServiceClient();
  if (!secret || !db) return json({ error: 'Intégration Facturily non configurée.' }, 503);

  const raw = await req.text();
  if (raw.length > 512_000) return json({ error: 'Payload too large' }, 413);
  if (!verifySignature(raw, req.headers.get('facturily-signature'), secret)) {
    return json({ error: 'Invalid signature' }, 401);
  }

  let event: FacturilyEvent;
  try {
    event = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }
  if (!event?.id || !event.type) return json({ error: 'Missing id or type' }, 400);

  const seen = await db.from('facturily_events').select('id').eq('id', event.id).maybeSingle();
  if (seen.error) return json({ error: seen.error.message }, 500);
  if (seen.data) return json({ ok: true, outcome: 'duplicate' });

  let result: Awaited<ReturnType<typeof applyEvent>>;
  try {
    result = await applyEvent(db, event);
  } catch (e) {
    console.error('[facturily] apply failed', event.id, e);
    return json({ error: 'Temporary failure' }, 500);
  }

  await db.from('facturily_events').insert({
    id: event.id,
    type: event.type,
    vehicle_id: event.data?.vehicle?.id ?? null,
    car_id: result.carId ?? null,
    outcome: result.outcome,
    detail: result.detail ?? null,
    payload: event,
  });
  // Best effort housekeeping: the log keeps 6 months.
  await db
    .from('facturily_events')
    .delete()
    .lt('received_at', new Date(Date.now() - 183 * 864e5).toISOString());

  if (result.outcome === 'applied') {
    // A reserved / sold car must change on the site now, not after the ISR window.
    revalidateTag(CARS_TAG, { expire: 0 });
    revalidatePath('/', 'layout');
  }
  return json({ ok: true, outcome: result.outcome });
}
