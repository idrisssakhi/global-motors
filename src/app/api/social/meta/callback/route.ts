import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';

import { createClient } from '@/lib/supabase/server';
import { pagesFromLoginCode, publicOrigin } from '@/lib/server/meta';

const STATE_COOKIE = 'skh_meta_oauth_state';

function sameState(a: string | undefined, b: string | null): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** Facebook Login redirect target: store the Page (or let the admin pick one). */
export async function GET(request: NextRequest) {
  const back = (query: string) => {
    const res = NextResponse.redirect(new URL(`/admin/social?${query}`, publicOrigin(request)));
    res.cookies.delete({ name: STATE_COOKIE, path: '/api/social/meta' });
    return res;
  };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL('/admin/login', publicOrigin(request)));

  const params = request.nextUrl.searchParams;
  if (!sameState(request.cookies.get(STATE_COOKIE)?.value, params.get('state'))) {
    return back('error=state');
  }
  const code = params.get('code');
  if (!code) return back('error=denied'); // admin cancelled the dialog

  try {
    const redirectUri = new URL('/api/social/meta/callback', publicOrigin(request)).toString();
    const pages = await pagesFromLoginCode(code, redirectUri);
    if (!pages.length) return back('error=no_page');

    if (pages.length === 1) {
      const [p] = pages;
      const { error } = await supabase
        .from('social_settings')
        .update({
          fb_page_id: p.id,
          fb_page_name: p.name,
          fb_page_token: p.token,
          ig_user_id: p.ig_user_id,
          ig_username: p.ig_username,
          connected_at: new Date().toISOString(),
          pending_pages: null,
        })
        .eq('id', 1);
      if (error) throw error;
      return back('connected=1');
    }

    const { error } = await supabase.from('social_settings').update({ pending_pages: pages }).eq('id', 1);
    if (error) throw error;
    return back('choose=1');
  } catch (e) {
    console.error('[social] Facebook login failed:', e);
    return back(`error=login&detail=${encodeURIComponent(e instanceof Error ? e.message.slice(0, 200) : 'unknown')}`);
  }
}
