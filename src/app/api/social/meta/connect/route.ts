import { randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';

import { createClient } from '@/lib/supabase/server';
import { loginDialogUrl, metaConfigured, publicOrigin } from '@/lib/server/meta';

const STATE_COOKIE = 'skh_meta_oauth_state';

/** Start Facebook Login (admin only). */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL('/admin/login', publicOrigin(request)));
  if (!metaConfigured()) {
    return NextResponse.redirect(new URL('/admin/social?error=config', publicOrigin(request)));
  }

  const state = randomBytes(24).toString('base64url');
  const redirectUri = new URL('/api/social/meta/callback', publicOrigin(request)).toString();
  const res = NextResponse.redirect(loginDialogUrl(redirectUri, state));
  res.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: request.nextUrl.protocol === 'https:',
    sameSite: 'lax',
    path: '/api/social/meta',
    maxAge: 600,
  });
  return res;
}
