'use server';

import { revalidatePath } from 'next/cache';

import { getAdminClient } from '@/lib/server/admin-auth';
import { createServiceClient } from '@/lib/supabase/admin';
import { removeDocuments } from '@/lib/server/pro-documents';
import { deleteProAccount } from '@/lib/server/pro-admin';
import { SITE } from '@/lib/site';
import type { ProAccount } from '@/lib/pro';

export type ProActionResult = { ok: boolean; error?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function revalidatePros(userId?: string) {
  revalidatePath('/admin/pros');
  if (userId) revalidatePath(`/admin/pros/${userId}`);
}

async function loadPro(userId: string) {
  if (!UUID.test(userId)) return { supabase: null, pro: null };
  const supabase = await getAdminClient();
  const { data } = await supabase.from('pro_accounts').select('*').eq('user_id', userId).maybeSingle();
  return { supabase, pro: data as ProAccount | null };
}

/**
 * Approve or refuse. Either way the manager's ID has been checked: the files
 * are deleted and only the date of the check is kept.
 */
export async function reviewPro(
  userId: string,
  decision: 'approuve' | 'refuse',
  reason?: string
): Promise<ProActionResult> {
  const { supabase, pro } = await loadPro(userId);
  if (!supabase || !pro) return { ok: false, error: 'Compte introuvable.' };
  const rejection = decision === 'refuse' ? (reason ?? '').trim().slice(0, 1000) || null : null;

  const now = new Date().toISOString();
  const { error } = await supabase
    .from('pro_accounts')
    .update({
      status: decision,
      rejection_reason: rejection,
      reviewed_at: now,
      id_verified_at: pro.id_front_path || pro.id_back_path ? now : pro.id_verified_at,
      id_front_path: null,
      id_back_path: null,
    })
    .eq('user_id', userId);
  if (error) return { ok: false, error: error.message };

  await removeDocuments(supabase, [pro.id_front_path, pro.id_back_path]);
  revalidatePros(userId);
  return { ok: true };
}

export async function setProSuspended(userId: string, suspended: boolean): Promise<ProActionResult> {
  const { supabase, pro } = await loadPro(userId);
  if (!supabase || !pro) return { ok: false, error: 'Compte introuvable.' };
  const { error } = await supabase
    .from('pro_accounts')
    .update({ status: suspended ? 'suspendu' : 'approuve' })
    .eq('user_id', userId);
  if (error) return { ok: false, error: error.message };
  revalidatePros(userId);
  return { ok: true };
}

/** End date of the checked attestation de franchise de TVA (null = HT locked). */
export async function setProFranchise(userId: string, validUntil: string | null): Promise<ProActionResult> {
  if (validUntil !== null && !/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) {
    return { ok: false, error: 'Date invalide.' };
  }
  const { supabase, pro } = await loadPro(userId);
  if (!supabase || !pro) return { ok: false, error: 'Compte introuvable.' };
  if (validUntil && !pro.franchise_path) {
    return { ok: false, error: 'Aucune attestation de franchise reçue pour ce compte.' };
  }
  const { error } = await supabase
    .from('pro_accounts')
    .update({ franchise_valid_until: validUntil })
    .eq('user_id', userId);
  if (error) return { ok: false, error: error.message };
  revalidatePros(userId);
  return { ok: true };
}

export async function saveProNote(userId: string, note: string): Promise<ProActionResult> {
  const { supabase, pro } = await loadPro(userId);
  if (!supabase || !pro) return { ok: false, error: 'Compte introuvable.' };
  const { error } = await supabase
    .from('pro_accounts')
    .update({ admin_note: note.trim().slice(0, 4000) || null })
    .eq('user_id', userId);
  if (error) return { ok: false, error: error.message };
  revalidatePros(userId);
  return { ok: true };
}

/**
 * Password-reset link to send by WhatsApp or e-mail yourself: the site has
 * no mail server, and Supabase's built-in mailer only reaches team members.
 * Valid for the project's OTP lifetime (1 hour by default), single use.
 */
export async function createProResetLink(
  userId: string
): Promise<ProActionResult & { link?: string }> {
  const { supabase, pro } = await loadPro(userId);
  if (!supabase || !pro) return { ok: false, error: 'Compte introuvable.' };
  const service = createServiceClient();
  if (!service) return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY manquant sur le serveur.' };

  const { data, error } = await service.auth.admin.generateLink({ type: 'recovery', email: pro.email });
  const token = data?.properties?.hashed_token;
  if (error || !token) return { ok: false, error: error?.message ?? 'Lien non généré.' };

  const prefix = pro.locale && pro.locale !== 'fr' ? `/${pro.locale}` : '';
  const base = SITE.url.replace(/\/$/, '');
  return { ok: true, link: `${base}${prefix}/pro/reinitialiser?token_hash=${encodeURIComponent(token)}` };
}

/** Deletes the login, the account row (cascade) and every stored document. */
export async function deletePro(userId: string): Promise<ProActionResult> {
  const { supabase, pro } = await loadPro(userId);
  if (!supabase || !pro) return { ok: false, error: 'Compte introuvable.' };
  const service = createServiceClient();
  if (!service) return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY manquant sur le serveur.' };

  const error = await deleteProAccount(service, userId);
  if (error) return { ok: false, error };
  revalidatePros();
  return { ok: true };
}
