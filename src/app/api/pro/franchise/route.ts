import { NextResponse, type NextRequest } from 'next/server';

import { createServiceClient } from '@/lib/supabase/admin';
import { getProSession } from '@/lib/server/pro-session';
import { prepareDocument, removeDocuments, storeDocument } from '@/lib/server/pro-documents';
import { clientIp, rateLimited } from '@/lib/server/rate-limit';

/**
 * A signed-in professional sends a (new) attestation d'achat en franchise de
 * TVA. HT prices stay locked until an admin checks it and sets its end date.
 */
export async function POST(request: NextRequest) {
  const session = await getProSession();
  if (session.kind !== 'pro') return NextResponse.json({ ok: false, error: 'auth' }, { status: 401 });
  if (session.pro.status === 'refuse' || session.pro.status === 'suspendu') {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  if (rateLimited(`franchise:${clientIp(request)}`, 10, 60 * 60_000)) {
    return NextResponse.json({ ok: false, error: 'rate_limited' }, { status: 429 });
  }

  const service = createServiceClient();
  if (!service) return NextResponse.json({ ok: false, error: 'unavailable' }, { status: 503 });

  let fd: FormData;
  try {
    fd = await request.formData();
  } catch {
    return NextResponse.json({ ok: false, error: 'doc_bad_type' }, { status: 400 });
  }
  const doc = await prepareDocument(fd.get('franchise'));
  if (doc === 'missing' || doc === 'too_large' || doc === 'bad_type') {
    return NextResponse.json({ ok: false, error: doc === 'missing' ? 'doc_missing' : `doc_${doc}` }, { status: 400 });
  }

  const userId = session.user.id;
  const path = await storeDocument(service, userId, 'franchise', doc).catch((e: Error) => {
    console.error('franchise upload:', e.message);
    return null;
  });
  if (!path) return NextResponse.json({ ok: false, error: 'failed' }, { status: 500 });

  const { error } = await service
    .from('pro_accounts')
    .update({
      franchise_path: path,
      franchise_uploaded_at: new Date().toISOString(),
      franchise_valid_until: null,
    })
    .eq('user_id', userId);
  if (error) {
    await removeDocuments(service, [path]);
    console.error('franchise update:', error.message);
    return NextResponse.json({ ok: false, error: 'failed' }, { status: 500 });
  }
  await removeDocuments(service, [session.pro.franchise_path]);
  return NextResponse.json({ ok: true });
}
