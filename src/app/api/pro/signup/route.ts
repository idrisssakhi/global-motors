import { NextResponse, type NextRequest } from 'next/server';

import { routing } from '@/i18n/routing';
import { digitsOnly, isValidSiret } from '@/lib/pro';
import { createServiceClient } from '@/lib/supabase/admin';
import { lookupSiret } from '@/lib/server/registry';
import { prepareDocument, removeDocuments, storeDocument, type PreparedDoc } from '@/lib/server/pro-documents';
import { clientIp, rateLimited } from '@/lib/server/rate-limit';

export type SignupError =
  | 'invalid'
  | 'password'
  | 'terms'
  | 'siret_invalid'
  | 'siret_unknown'
  | 'siret_closed'
  | 'siret_taken'
  | 'email_taken'
  | 'doc_kbis'
  | 'doc_id'
  | 'doc_too_large'
  | 'doc_bad_type'
  | 'rate_limited'
  | 'unavailable'
  | 'failed';

const fail = (error: SignupError, status = 400) => NextResponse.json({ ok: false, error }, { status });

const text = (fd: FormData, key: string, max: number): string =>
  String(fd.get(key) ?? '').trim().slice(0, max);

/**
 * Professional signup: account + company details + documents (KBIS, manager's
 * ID, optional VAT-free purchase certificate). The account starts
 * "en_attente" and sees no pro price until an admin approves it.
 *
 * Users are created with the service role and a pre-confirmed e-mail: an
 * admin checks every file by hand anyway, and Supabase's built-in mailer
 * only delivers to the project's team members.
 */
export async function POST(request: NextRequest) {
  const service = createServiceClient();
  if (!service) return fail('unavailable', 503);

  if (rateLimited(`signup:${clientIp(request)}`, 5, 60 * 60_000)) {
    return fail('rate_limited', 429);
  }

  let fd: FormData;
  try {
    fd = await request.formData();
  } catch {
    return fail('invalid');
  }

  // Honeypot: bots get a silent success.
  if (text(fd, 'website', 200)) return NextResponse.json({ ok: true });

  const siret = digitsOnly(text(fd, 'siret', 40));
  const company = text(fd, 'company_name', 200);
  const vat = text(fd, 'vat_number', 20).replace(/\s/g, '').toUpperCase() || null;
  const firstName = text(fd, 'first_name', 80);
  const lastName = text(fd, 'last_name', 80);
  const email = text(fd, 'email', 200).toLowerCase();
  const phone = text(fd, 'phone', 40);
  const password = String(fd.get('password') ?? '');
  const localeRaw = text(fd, 'locale', 5);
  const locale = (routing.locales as readonly string[]).includes(localeRaw) ? localeRaw : 'fr';

  const phoneDigits = phone.replace(/\D/g, '').length;
  if (
    company.length < 2 ||
    !firstName ||
    !lastName ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    phoneDigits < 6 ||
    phoneDigits > 16 ||
    !/^\+?[\d\s().-]+$/.test(phone)
  ) {
    return fail('invalid');
  }
  if (password.length < 10 || password.length > 72) return fail('password');
  if (fd.get('terms') !== 'on') return fail('terms');
  if (!isValidSiret(siret)) return fail('siret_invalid');

  // Documents first: cheap to reject before touching the register or auth.
  const docs: Partial<Record<'kbis' | 'id-recto' | 'id-verso' | 'franchise', PreparedDoc>> = {};
  for (const [field, kind, required] of [
    ['kbis', 'kbis', 'doc_kbis'],
    ['id_front', 'id-recto', 'doc_id'],
    ['id_back', 'id-verso', null],
    ['franchise', 'franchise', null],
  ] as const) {
    const doc = await prepareDocument(fd.get(field));
    if (doc === 'missing') {
      if (required) return fail(required);
      continue;
    }
    if (doc === 'too_large') return fail('doc_too_large');
    if (doc === 'bad_type') return fail('doc_bad_type');
    docs[kind] = doc;
  }

  // One account per establishment.
  const { data: existing, error: existingError } = await service
    .from('pro_accounts')
    .select('user_id')
    .eq('siret', siret)
    .maybeSingle();
  if (existingError) {
    console.error('pro signup (siret check):', existingError.message);
    return fail('failed', 500);
  }
  if (existing) return fail('siret_taken', 409);

  const registry = await lookupSiret(siret);
  if (registry.kind === 'not_found') return fail('siret_unknown');
  if (registry.kind === 'found' && (!registry.data.active || registry.data.establishmentActive === false)) {
    return fail('siret_closed');
  }

  const { data: created, error: createError } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { kind: 'pro', company_name: company },
  });
  if (createError || !created.user) {
    const msg = createError?.message ?? '';
    if (/already|registered|exists/i.test(msg)) return fail('email_taken', 409);
    console.error('pro signup (createUser):', msg);
    return fail('failed', 500);
  }
  const userId = created.user.id;

  const stored: string[] = [];
  try {
    const paths: Record<string, string | null> = {};
    for (const [kind, doc] of Object.entries(docs)) {
      const path = await storeDocument(service, userId, kind as keyof typeof docs, doc!);
      stored.push(path);
      paths[kind] = path;
    }
    const now = new Date().toISOString();
    const { error: insertError } = await service.from('pro_accounts').insert({
      user_id: userId,
      siret,
      company_name: company,
      vat_number: vat,
      manager_first_name: firstName,
      manager_last_name: lastName,
      email,
      phone,
      locale,
      registry: registry.kind === 'found' ? registry.data : null,
      kbis_path: paths.kbis ?? null,
      id_front_path: paths['id-recto'] ?? null,
      id_back_path: paths['id-verso'] ?? null,
      franchise_path: paths.franchise ?? null,
      franchise_uploaded_at: paths.franchise ? now : null,
    });
    if (insertError) {
      if (insertError.code === '23505') throw Object.assign(new Error('siret_taken'), { code: 'siret_taken' });
      throw new Error(insertError.message);
    }
  } catch (e) {
    // Roll back: no half-created account, no orphan documents.
    await removeDocuments(service, stored);
    await service.auth.admin.deleteUser(userId);
    if ((e as { code?: string }).code === 'siret_taken') return fail('siret_taken', 409);
    console.error('pro signup:', (e as Error).message);
    return fail('failed', 500);
  }

  return NextResponse.json({ ok: true });
}
