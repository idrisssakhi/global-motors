import { type NextRequest, NextResponse } from 'next/server';
import createMiddleware from 'next-intl/middleware';
import { createServerClient } from '@supabase/ssr';
import { routing } from './i18n/routing';

const intlMiddleware = createMiddleware(routing);

const SUPABASE_CONFIGURED = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

/** Refresh the Supabase auth cookie and gate /admin behind an admin session. */
async function handleAdmin(request: NextRequest) {
  const isLoginPage = request.nextUrl.pathname === '/admin/login';

  if (!SUPABASE_CONFIGURED) {
    if (isLoginPage) return NextResponse.next({ request });
    const url = request.nextUrl.clone();
    url.pathname = '/admin/login';
    return NextResponse.redirect(url);
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Professional accounts are signed-in users too: only members of
  // public.admins get in. PGRST202 = is_admin() missing, i.e. migration
  // 20261217120000 not pushed yet — the database then still treats every
  // signed-in user as admin, and no pro account can exist.
  let admin = false;
  if (user) {
    const { data, error } = await supabase.rpc('is_admin');
    admin = error ? error.code === 'PGRST202' : data === true;
  }

  if (!admin && !isLoginPage) {
    const url = request.nextUrl.clone();
    url.pathname = '/admin/login';
    url.search = user ? '?forbidden=1' : '';
    return NextResponse.redirect(url);
  }
  if (admin && isLoginPage) {
    const url = request.nextUrl.clone();
    url.pathname = '/admin';
    url.search = '';
    return NextResponse.redirect(url);
  }

  return response;
}

/** "/pro/…", "/en/pro/…", "/ar/pro/…" */
const PRO_PATH = /^\/(?:(?:ar|en)\/)?pro(?:\/|$)/;

/**
 * Pro pages read the session from cookies. Server Components can't write
 * cookies, so the refreshed auth token is written here.
 */
async function refreshSession(request: NextRequest, response: NextResponse) {
  if (!SUPABASE_CONFIGURED) return response;
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );
  await supabase.auth.getUser();
  return response;
}

export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith('/admin')) {
    return handleAdmin(request);
  }
  const response = intlMiddleware(request);
  if (PRO_PATH.test(request.nextUrl.pathname) && !response.headers.has('location')) {
    return refreshSession(request, response);
  }
  return response;
}

export const config = {
  // Everything except Next internals, API routes, static files and the
  // generated metadata images (share card, icons) served at the root.
  matcher: ['/((?!api|_next|_vercel|opengraph-image|twitter-image|apple-icon|social-poster|.*\\..*).*)'],
};
