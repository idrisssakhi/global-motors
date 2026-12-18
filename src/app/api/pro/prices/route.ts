import { NextResponse, type NextRequest } from 'next/server';

import { canBuyHt } from '@/lib/pro';
import { getProSession, getVisibleProPrices, hasVisibleExpertise } from '@/lib/server/pro-session';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRIVATE = { 'Cache-Control': 'private, no-store' };

/**
 * Pro price of one car, for the signed-in professional. Car pages are static
 * and shared by every visitor, so the pro price is fetched here, per user,
 * and never rendered into the cached HTML.
 */
export async function GET(request: NextRequest) {
  const carId = request.nextUrl.searchParams.get('car') ?? '';
  if (!UUID.test(carId)) return NextResponse.json({ status: 'invalid' }, { status: 400, headers: PRIVATE });

  const session = await getProSession();
  if (session.kind !== 'pro') {
    return NextResponse.json({ status: session.kind }, { headers: PRIVATE });
  }
  if (session.pro.status !== 'approuve') {
    return NextResponse.json({ status: session.pro.status }, { headers: PRIVATE });
  }

  const [prices, expertise] = await Promise.all([getVisibleProPrices([carId]), hasVisibleExpertise(carId)]);
  const price = prices.get(carId) ?? null;
  return NextResponse.json(
    {
      status: 'approuve',
      ht: canBuyHt(session.pro),
      price: price && { ttc: price.price_eur, ht: price.price_ht },
      expertise,
    },
    { headers: PRIVATE }
  );
}
