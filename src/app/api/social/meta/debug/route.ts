import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';
import { decryptToken, inspectPageToken, metaConfigured } from '@/lib/server/meta';
import { loadSocialSettings } from '@/lib/server/social';

/**
 * Admin-only diagnostic: what Meta says about the stored Page token
 * (type, validity, granted permissions). Never returns the token itself.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!metaConfigured()) return NextResponse.json({ error: 'META_APP_ID / META_APP_SECRET manquants' });

  const settings = await loadSocialSettings(supabase);
  if (!settings?.fb_page_id || !settings.fb_page_token) {
    return NextResponse.json({ error: 'Aucune Page Facebook connectée' });
  }
  try {
    const report = await inspectPageToken(settings.fb_page_id, decryptToken(settings.fb_page_token));
    return NextResponse.json(
      { page_id: settings.fb_page_id, page_name: settings.fb_page_name, ...report },
      { headers: { 'cache-control': 'no-store' } }
    );
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message });
  }
}
