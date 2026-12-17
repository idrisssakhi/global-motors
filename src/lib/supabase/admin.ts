import { createClient as createSupabaseClient } from '@supabase/supabase-js';

/**
 * Service-role Supabase client: bypasses RLS. SERVER ONLY — used to create
 * professional accounts (user + private documents), to delete them, and to
 * generate password-reset links. Never import it from a client component:
 * SUPABASE_SERVICE_ROLE_KEY has no NEXT_PUBLIC_ prefix, so it is never
 * inlined in the browser bundle, and this guard fails loudly if it is.
 */
export function createServiceClient() {
  if (typeof window !== 'undefined') {
    throw new Error('createServiceClient() must only run on the server.');
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function isServiceRoleConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}
