import { NextResponse, type NextRequest } from 'next/server';

import { digitsOnly, isAutomotiveNaf, isValidSiret } from '@/lib/pro';
import { lookupSiret } from '@/lib/server/registry';
import { clientIp, rateLimited } from '@/lib/server/rate-limit';

/**
 * Signup helper: checks a SIRET against the public company register and
 * returns what the form pre-fills (company name, address, activity).
 */
export async function GET(request: NextRequest) {
  const siret = digitsOnly(request.nextUrl.searchParams.get('siret') ?? '');
  if (!isValidSiret(siret)) {
    return NextResponse.json({ status: 'invalid' }, { status: 400 });
  }
  if (rateLimited(`siret:${clientIp(request)}`, 30, 10 * 60_000)) {
    return NextResponse.json({ status: 'unavailable' }, { status: 429 });
  }

  const result = await lookupSiret(siret);
  if (result.kind !== 'found') {
    return NextResponse.json({ status: result.kind });
  }
  const r = result.data;
  return NextResponse.json({
    status: r.active && r.establishmentActive !== false ? 'ok' : 'closed',
    name: r.name,
    address: r.address,
    naf: r.naf,
    automotive: isAutomotiveNaf(r.naf),
  });
}
