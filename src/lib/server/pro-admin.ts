import type { SupabaseClient } from '@supabase/supabase-js';

import { SITE } from '@/lib/site';
import { createServiceClient } from '@/lib/supabase/admin';
import { PRO_DOCS_BUCKET, removeDocuments } from '@/lib/server/pro-documents';

/** Refused applications are deleted this long after the refusal (privacy policy). */
export const REFUSED_RETENTION_MONTHS = SITE.proRefusedRetentionMonths;

/** Deletes the login, the account row (cascade) and every stored document. */
export async function deleteProAccount(service: SupabaseClient, userId: string): Promise<string | null> {
  const { data: files } = await service.storage.from(PRO_DOCS_BUCKET).list(userId, { limit: 100 });
  await removeDocuments(service, (files ?? []).map((f) => `${userId}/${f.name}`));
  const { error } = await service.auth.admin.deleteUser(userId);
  return error?.message ?? null;
}

/**
 * Storage objects can't be deleted from SQL, so instead of a pg_cron job the
 * purge of old refused applications runs whenever the admin opens the list.
 */
export async function purgeRefusedPros(): Promise<number> {
  const service = createServiceClient();
  if (!service) return 0;
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - REFUSED_RETENTION_MONTHS);
  const { data, error } = await service
    .from('pro_accounts')
    .select('user_id')
    .eq('status', 'refuse')
    .lt('reviewed_at', cutoff.toISOString());
  if (error || !data) return 0;
  let purged = 0;
  for (const row of data) {
    if (!(await deleteProAccount(service, row.user_id as string))) purged++;
  }
  return purged;
}
