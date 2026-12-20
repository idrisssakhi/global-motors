'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { after } from 'next/server';

import { getAdminClient } from '@/lib/server/admin-auth';
import { CARS_TAG, CUSTOMS_TAG } from '@/lib/cars';
import { DEFAULT_CUSTOMS, type CustomsSettings } from '@/lib/customs';
import { buildSlug } from '@/lib/format';
import { LEAD_STATUSES, type Car, type CarInput, type LeadStatus } from '@/lib/types';
import { expertisePhotoPaths, isExpertise, type Expertise } from '@/lib/expertise';
import { loadSocialSettings, publishCar, type NetworkOutcome, type PostPoster } from '@/lib/server/social';

export type ActionResult = { ok: boolean; error?: string };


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

/** Pro-only price of a car (table car_pro_prices). null = no pro price. */
export type ProPriceInput = { price_eur: number; price_ht: number | null } | null;

async function saveProPrice(
  supabase: Awaited<ReturnType<typeof getAdminClient>>,
  carId: string,
  pro: ProPriceInput
): Promise<string | null> {
  if (pro === null) {
    const { error } = await supabase.from('car_pro_prices').delete().eq('car_id', carId);
    return error?.message ?? null;
  }
  if (!(pro.price_eur > 0) || (pro.price_ht != null && !(pro.price_ht > 0))) {
    return 'Prix pro invalide.';
  }
  const { error } = await supabase
    .from('car_pro_prices')
    .upsert({ car_id: carId, price_eur: pro.price_eur, price_ht: pro.price_ht });
  return error?.message ?? null;
}

// ── Expertise (imported inspection report) ───────────────────────────

// The JSON of a 20-page report is ~30–80 KB; anything far above is not one.
const MAX_EXPERTISE_BYTES = 2_000_000;

async function storeExpertise(
  supabase: Awaited<ReturnType<typeof getAdminClient>>,
  carId: string,
  expertise: unknown
): Promise<string | null> {
  if (!isExpertise(expertise)) return 'Expertise invalide.';
  if (JSON.stringify(expertise).length > MAX_EXPERTISE_BYTES) return 'Expertise trop volumineuse.';

  const { data: previous } = await supabase
    .from('car_expertises')
    .select('data')
    .eq('car_id', carId)
    .maybeSingle();
  const { error } = await supabase
    .from('car_expertises')
    .upsert({ car_id: carId, data: expertise, updated_at: new Date().toISOString() });
  if (error) return error.message;

  // Photos of a replaced report are no longer referenced.
  const kept = new Set(expertisePhotoPaths(expertise));
  const stale = expertisePhotoPaths(previous?.data as Expertise | undefined).filter((p) => !kept.has(p));
  if (stale.length) await supabase.storage.from('car-images').remove(stale);
  return null;
}

/** Attach (or replace) the expertise of an existing car. */
export async function saveExpertise(carId: string, expertise: Expertise): Promise<ActionResult> {
  const supabase = await getAdminClient();
  const error = await storeExpertise(supabase, carId, expertise);
  if (error) return { ok: false, error };
  revalidatePath(`/admin/cars/${carId}/edit`);
  return { ok: true };
}

export async function createCar(
  input: CarInput,
  pro?: ProPriceInput,
  expertise?: Expertise
): Promise<ActionResult> {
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

  if (expertise && created) {
    const expertiseError = await storeExpertise(supabase, created.id as string, expertise);
    if (expertiseError) {
      return { ok: false, error: `Véhicule créé, mais l’expertise n’a pas été enregistrée : ${expertiseError}` };
    }
  }

  if (pro !== undefined && created) {
    const proError = await saveProPrice(supabase, created.id as string, pro);
    if (proError) {
      return { ok: false, error: `Véhicule créé, mais le prix pro n’a pas été enregistré : ${proError}` };
    }
  }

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
  input: CarInput,
  pro?: ProPriceInput
): Promise<ActionResult> {
  const supabase = await getAdminClient();

  // Don't overwrite the slug on edit — keep the original permalink.
  const { slug: _slug, ...rest } = input;
  void _slug;
  const { error } = await supabase.from('cars').update(rest).eq('id', id);
  if (error) return { ok: false, error: error.message };

  revalidateCars();

  if (pro !== undefined) {
    const proError = await saveProPrice(supabase, id, pro);
    if (proError) return { ok: false, error: `Prix pro : ${proError}` };
  }
  return { ok: true };
}

export async function deleteCar(
  id: string,
  images: string[] = []
): Promise<ActionResult> {
  const supabase = await getAdminClient();

  // Error = table missing (migration 20261218120000 not pushed): nothing to clean.
  const { data: expertise } = await supabase
    .from('car_expertises')
    .select('data')
    .eq('car_id', id)
    .maybeSingle();
  const paths = [...images, ...expertisePhotoPaths(expertise?.data as Expertise | undefined)];
  if (paths.length) {
    await supabase.storage.from('car-images').remove(paths);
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
  carId: string,
  poster?: PostPoster
): Promise<{ ok: boolean; error?: string; outcomes?: NetworkOutcome[] }> {
  const supabase = await getAdminClient();
  const { data: car, error } = await supabase
    .from('cars')
    .select('*')
    .eq('id', carId)
    .maybeSingle();
  if (error || !car) return { ok: false, error: error?.message ?? 'Véhicule introuvable.' };

  const choice = poster === 'france' || poster === 'export' || poster === 'none' ? poster : undefined;
  const outcomes = await publishCar(supabase, car as Car, { poster: choice });
  revalidateSocial();
  return { ok: outcomes.some((o) => o.ok), outcomes };
}
