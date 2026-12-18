import { type NextRequest } from 'next/server';

import { expertisePdfResponse } from '@/lib/server/expertise-pdf';
import { getProSession } from '@/lib/server/pro-session';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/pro/expertise?car=<id> → the car's "Rapport d'expertise" (PDF)
 * for an APPROVED professional. Linked from the pro block of the car page.
 * ?download=1 saves it instead of opening it.
 */
export async function GET(request: NextRequest) {
  const carId = request.nextUrl.searchParams.get('car') ?? '';
  if (!UUID.test(carId)) return new Response('Bad request', { status: 400 });

  const session = await getProSession();
  if (session.kind !== 'pro') return new Response('Réservé aux professionnels', { status: 401 });
  if (session.pro.status !== 'approuve') {
    return new Response('Compte professionnel non validé', { status: 403 });
  }
  return expertisePdfResponse(carId, request.nextUrl.searchParams.has('download'));
}
