'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { redirect } from 'next/navigation';
import { after } from 'next/server';

import { createClient } from '@/lib/supabase/server';
import { CARS_TAG, CUSTOMS_TAG } from '@/lib/cars';
import { DEFAULT_CUSTOMS, type CustomsSettings } from '@/lib/customs';
import { buildSlug } from '@/lib/format';
import { LEAD_STATUSES, type Car, type CarInput, type LeadStatus } from '@/lib/types';
import { loadSocialSettings, publishCar, type NetworkOutcome } from '@/lib/server/social';

export type ActionResult = { ok: boolean; error?: string };

/**
 * Returns an authenticated Supabase client, or redirects to login.
 * Writes go through the admin's own session — RLS already restricts
 * insert/update/delete to authenticated users, so no service-role key needed.
 */
async function getAdminClient() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/admin/login');
  return supabase;
}

function revalidateCars() {
  updateTag(CARS_TAG); // drop the cached inventory query (lib/cars.ts)
  revalidatePath('/', 'layout'); // refresh public listing in both locales
  revalidatePath('/admin');
}

/** Lead changes only affect the back office (lists + "nouveau" badge). */
function revalidateLeads() {
  revalidatePath('/admin', 'layout');
}

// ── Cars ─────────────────────────────────────────────────────────────

export async function createCar(input: CarInput): Promise<ActionResult> {
  const supabase = await getAdminClient();

  const slug = buildSlug(
    input.make,
    input.model,
    input.year,
    crypto.randomUUID()
  );

  const { data: created, error } = await supabase
    .from('cars')
    .insert({ ...input, slug })
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };

  revalidateCars();

  // Global "publish new cars" switch: post after the response so saving
  // stays instant (Meta takes a few seconds per photo).
  const social = await loadSocialSettings(supabase);
  if (social?.auto_post && social.fb_page_id && created && input.status !== 'vendu') {
    after(async () => {
      await publishCar(supabase, created as Car);
    });
  }
  return { ok: true };
}

export async function updateCar(
  id: string,
  input: CarInput
): Promise<ActionResult> {
  const supabase = await getAdminClient();

  // Don't overwrite the slug on edit — keep the original permalink.
  const { slug: _slug, ...rest } = input;
  void _slug;
  const { error } = await supabase.from('cars').update(rest).eq('id', id);
  if (error) return { ok: false, error: error.message };

  revalidateCars();
  return { ok: true };
}

export async function deleteCar(
  id: string,
  images: string[] = []
): Promise<ActionResult> {
  const supabase = await getAdminClient();

  if (images.length) {
    await supabase.storage.from('car-images').remove(images);
  }
  const { error } = await supabase.from('cars').delete().eq('id', id);
  if (error) return { ok: false, error: error.message };

  revalidateCars();
  return { ok: true };
}

// ── Leads ────────────────────────────────────────────────────────────

export async function updateLeadStatus(
  id: string,
  status: LeadStatus
): Promise<ActionResult> {
  if (!LEAD_STATUSES.includes(status)) {
    return { ok: false, error: 'Statut invalide.' };
  }
  const supabase = await getAdminClient();

  const { error } = await supabase
    .from('leads')
    .update({ status })
    .eq('id', id);
  if (error) return { ok: false, error: error.message };

  revalidateLeads();
  return { ok: true };
}

export async function deleteLead(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();

  const { error } = await supabase.from('leads').delete().eq('id', id);
  if (error) return { ok: false, error: error.message };

  revalidateLeads();
  return { ok: true };
}

// ── Customs settings ─────────────────────────────────────────────────

export async function updateCustomsSettings(
  values: CustomsSettings
): Promise<ActionResult> {
  // Only persist known keys, and only finite non-negative numbers.
  const row = {} as CustomsSettings;
  for (const key of Object.keys(DEFAULT_CUSTOMS) as (keyof CustomsSettings)[]) {
    const n = Number(values[key]);
    if (!Number.isFinite(n) || n < 0) {
      return { ok: false, error: `Valeur invalide pour « ${key} ».` };
    }
    row[key] = n;
  }

  const supabase = await getAdminClient();

  const { error } = await supabase
    .from('customs_settings')
    .update(row)
    .eq('id', 1);
  if (error) return { ok: false, error: error.message };

  updateTag(CUSTOMS_TAG); // drop the cached settings (lib/cars.ts)
  revalidatePath('/', 'layout'); // simulator + car pages in both locales
  revalidatePath('/admin', 'layout');
  return { ok: true };
}

// ── Social networks ──────────────────────────────────────────────────

function revalidateSocial() {
  revalidatePath('/admin/social');
}

export async function setSocialAutoPost(enabled: boolean): Promise<ActionResult> {
  const supabase = await getAdminClient();
  const { error } = await supabase
    .from('social_settings')
    .update({ auto_post: enabled })
    .eq('id', 1);
  if (error) return { ok: false, error: error.message };
  revalidateSocial();
  return { ok: true };
}

/** After a Meta login returning several Pages: keep the chosen one. */
export async function chooseSocialPage(pageId: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  const settings = await loadSocialSettings(supabase);
  const page = settings?.pending_pages?.find((p) => p.id === pageId);
  if (!page) return { ok: false, error: 'Page introuvable — reconnectez Facebook.' };

  const { error } = await supabase
    .from('social_settings')
    .update({
      fb_page_id: page.id,
      fb_page_name: page.name,
      fb_page_token: page.token,
      ig_user_id: page.ig_user_id,
      ig_username: page.ig_username,
      connected_at: new Date().toISOString(),
      pending_pages: null,
    })
    .eq('id', 1);
  if (error) return { ok: false, error: error.message };
  revalidateSocial();
  return { ok: true };
}

export async function disconnectSocial(): Promise<ActionResult> {
  const supabase = await getAdminClient();
  const { error } = await supabase
    .from('social_settings')
    .update({
      auto_post: false,
      fb_page_id: null,
      fb_page_name: null,
      fb_page_token: null,
      ig_user_id: null,
      ig_username: null,
      connected_at: null,
      pending_pages: null,
    })
    .eq('id', 1);
  if (error) return { ok: false, error: error.message };
  revalidateSocial();
  return { ok: true };
}

/** Manual "Publier maintenant" from a car's edit page. */
export async function publishCarNow(
  carId: string
): Promise<{ ok: boolean; error?: string; outcomes?: NetworkOutcome[] }> {
  const supabase = await getAdminClient();
  const { data: car, error } = await supabase
    .from('cars')
    .select('*')
    .eq('id', carId)
    .maybeSingle();
  if (error || !car) return { ok: false, error: error?.message ?? 'Véhicule introuvable.' };

  const outcomes = await publishCar(supabase, car as Car);
  revalidateSocial();
  return { ok: outcomes.some((o) => o.ok), outcomes };
}
