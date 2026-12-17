import { redirect } from 'next/navigation';

import { createClient } from '@/lib/supabase/server';

/**
 * Returns the admin's Supabase client, or redirects to login. Writes go
 * through the admin's own session: RLS restricts them to public.admins
 * members (is_admin()), so no service-role key is needed for them.
 *
 * Kept out of the 'use server' files: everything exported there becomes a
 * server action callable from the browser.
 */
export async function getAdminClient() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/admin/login');
  // PGRST202: is_admin() not created yet (migration 20261217120000 not pushed).
  const { data: admin, error } = await supabase.rpc('is_admin');
  if (error ? error.code !== 'PGRST202' : admin !== true) redirect('/admin/login?forbidden=1');
  return supabase;
}
