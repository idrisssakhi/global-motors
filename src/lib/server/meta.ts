import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

import { SITE } from '@/lib/site';
import { storagePathOf } from '@/lib/server/car-image-store';
import { promoOf } from '@/lib/promo';
import type { Car, FuelType, GearboxType } from '@/lib/types';

/**
 * Meta Graph API: Facebook Login for the admin, then publishing new cars to a
 * Facebook Page and its linked Instagram professional account.
 *
 * Env: META_APP_ID, META_APP_SECRET, optional META_GRAPH_VERSION.
 */

const GRAPH_VERSION = process.env.META_GRAPH_VERSION ?? 'v27.0';
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

/** Facebook Page posting + Instagram publishing through the Page. */
export const META_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'business_management', // Pages owned through a Business portfolio
  'instagram_basic',
  'instagram_content_publish',
];

/** Instagram carousels allow more, but 10 photos is plenty for a listing. */
const MAX_PHOTOS = 10;

export function metaConfigured(): boolean {
  return Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET);
}

function appSecret(): string {
  const s = process.env.META_APP_SECRET;
  if (!s) throw new Error('META_APP_SECRET manquant');
  return s;
}

// ── Token encryption ────────────────────────────────────────────────────
// Page tokens never expire; encrypt them so a database leak alone is useless.

function tokenKey(): Buffer {
  return createHash('sha256').update(`skh-social-token:${appSecret()}`).digest();
}

export function encryptToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', tokenKey(), iv);
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), data].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
}

export function decryptToken(stored: string): string {
  const [v, iv, tag, data] = stored.split('.');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Jeton illisible — reconnectez Facebook');
  const decipher = createDecipheriv('aes-256-gcm', tokenKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

// ── Graph helpers ───────────────────────────────────────────────────────

export class GraphError extends Error {
  constructor(
    message: string,
    readonly code?: number
  ) {
    super(message);
  }
  /** Token revoked / password changed / app removed: the admin must reconnect. */
  get needsReconnect() {
    return this.code === 190 || this.code === 102;
  }
}

async function graph<T>(
  path: string,
  { token, method = 'GET', params = {} }: { token?: string; method?: 'GET' | 'POST'; params?: Record<string, string> }
): Promise<T> {
  const all = new URLSearchParams(params);
  if (token) {
    all.set('access_token', token);
    all.set('appsecret_proof', createHmac('sha256', appSecret()).update(token).digest('hex'));
  }
  const url = `${GRAPH}${path}`;
  const res =
    method === 'GET'
      ? await fetch(`${url}?${all}`, { cache: 'no-store' })
      : await fetch(url, { method: 'POST', body: all, cache: 'no-store' });
  const json = (await res.json().catch(() => ({}))) as T & {
    error?: { message?: string; code?: number; error_user_msg?: string };
  };
  if (!res.ok || json.error) {
    const e = json.error;
    throw new GraphError(e?.error_user_msg || e?.message || `Graph API HTTP ${res.status}`, e?.code);
  }
  return json;
}

// ── Login ───────────────────────────────────────────────────────────────

/**
 * Public origin of the site. Behind Railway's proxy `request.url` is the
 * internal address (https://localhost:8080), which Meta would redirect to.
 * Prefer the proxy's forwarded host, then NEXT_PUBLIC_SITE_URL in production.
 */
export function publicOrigin(request: { url: string; headers: Headers }): string {
  const host = request.headers.get('x-forwarded-host')?.split(',')[0].trim();
  if (host && !host.startsWith('localhost')) {
    const proto = request.headers.get('x-forwarded-proto')?.split(',')[0].trim() || 'https';
    return `${proto}://${host}`;
  }
  if (process.env.NODE_ENV === 'production' && process.env.NEXT_PUBLIC_SITE_URL) {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL).origin;
  }
  if (process.env.NODE_ENV === 'production') return 'https://skh-global-motors.fr';
  return new URL(request.url).origin;
}

export function loginDialogUrl(redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: process.env.META_APP_ID ?? '',
    redirect_uri: redirectUri,
    state,
    response_type: 'code',
  });
  // Apps on "Facebook Login for Business" reject a plain scope list
  // ("Invalid Scopes"): permissions come from a Login Configuration instead.
  const configId = process.env.META_CONFIG_ID?.trim();
  if (configId) {
    q.set('config_id', configId);
    q.set('override_default_response_type', 'true');
  } else {
    q.set('scope', META_SCOPES.join(','));
  }
  return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${q}`;
}

export type MetaPage = {
  id: string;
  name: string;
  /** Encrypted Page token. */
  token: string;
  ig_user_id: string | null;
  ig_username: string | null;
};

/**
 * Trade the login code for the admin's Pages. Page tokens derived from a
 * long-lived user token do not expire, so nothing needs refreshing later.
 */
export async function pagesFromLoginCode(code: string, redirectUri: string): Promise<MetaPage[]> {
  const base = { client_id: process.env.META_APP_ID ?? '', client_secret: appSecret() };
  const short = await graph<{ access_token: string }>('/oauth/access_token', {
    params: { ...base, redirect_uri: redirectUri, code },
  });
  const long = await graph<{ access_token: string }>('/oauth/access_token', {
    params: { ...base, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token },
  });
  const res = await graph<{
    data: {
      id: string;
      name: string;
      access_token: string;
      instagram_business_account?: { id: string; username?: string };
    }[];
  }>('/me/accounts', {
    token: long.access_token,
    params: { fields: 'id,name,access_token,instagram_business_account{id,username}', limit: '100' },
  });
  return res.data.map((p) => ({
    id: p.id,
    name: p.name,
    token: encryptToken(p.access_token),
    ig_user_id: p.instagram_business_account?.id ?? null,
    ig_username: p.instagram_business_account?.username ?? null,
  }));
}

// ── Post content ────────────────────────────────────────────────────────

const FUEL: Record<FuelType, string> = {
  essence: 'Essence',
  diesel: 'Diesel',
  hybride: 'Hybride',
  electrique: 'Électrique',
  gpl: 'GPL',
};
const GEARBOX: Record<GearboxType, string> = { manuelle: 'Manuelle', automatique: 'Automatique' };

const eur = (n: number) =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);
const hashtag = (s: string) => `#${s.normalize('NFD').replace(/[^A-Za-z0-9]/g, '')}`;

export function carPageUrl(car: Pick<Car, 'slug'>): string {
  return `${SITE.url.replace(/\/$/, '')}/voitures/${car.slug}`;
}

export function buildCaption(car: Car): string {
  return captionLines(car, true);
}

/**
 * Message for the WhatsApp community group: same content as the Facebook
 * caption, minus hashtags (they mean nothing on WhatsApp). The car page URL is
 * the only link, so WhatsApp builds its preview card from that page's og:image.
 */
export function buildWhatsAppMessage(car: Car): string {
  return captionLines(car, false);
}

/** WhatsApp "choose a chat" link with the message pre-filled. */
export function whatsappShareUrl(car: Car): string {
  return `https://wa.me/?text=${encodeURIComponent(buildWhatsAppMessage(car))}`;
}

function captionLines(car: Car, hashtags: boolean): string {
  const name = car.title_fr || [car.make, car.model, car.version].filter(Boolean).join(' ');
  const specs = [
    `${new Intl.NumberFormat('fr-FR').format(car.mileage_km)} km`,
    FUEL[car.fuel],
    GEARBOX[car.gearbox],
    car.power_hp ? `${car.power_hp} ch` : null,
  ].filter(Boolean);
  const price =
    car.vat_recoverable && car.price_ht
      ? `💶 ${eur(car.price_eur)} TTC · ${eur(car.price_ht)} HT (TVA récupérable)`
      : `💶 ${eur(car.price_eur)}`;
  const promo = promoOf(car);
  const promoLine = promo
    ? `🔥 PROMO −${promo.percent} % : ${eur(promo.oldTtc)} → ${eur(car.price_eur)} (−${eur(promo.savings)})`
    : null;

  return [
    `🚗 ${name} — ${car.year}`,
    `📍 ${car.location || `${SITE.showroom.city}, France`}`,
    `• ${specs.join(' · ')}`,
    car.status === 'en_arrivage'
      ? '🚢 EN ARRIVAGE : réservez-le avant son arrivée et profitez d’un prix plus avantageux'
      : null,
    promoLine,
    price,
    car.export_dz ? '✅ Éligible à l’export vers l’Algérie' : null,
    '',
    `👉 Photos, détails et simulateur de dédouanement : ${carPageUrl(car)}`,
    `📞 ${SITE.phone} (WhatsApp)`,
    ...(hashtags
      ? [
          '',
          [
            '#SKHGlobalMotors',
            hashtag(car.make),
            hashtag(`${car.make}${car.model}`),
            '#voitureoccasion',
            car.export_dz ? '#exportAlgerie' : '#France',
          ].join(' '),
        ]
      : []),
  ]
    .filter((l) => l !== null)
    .join('\n');
}

/** Public JPEG URLs Meta can fetch (Instagram rejects WebP). */
export function socialImageUrls(car: Pick<Car, 'images'>): string[] {
  const base = SITE.url.replace(/\/$/, '');
  return car.images
    .map(storagePathOf)
    .filter((p): p is string => Boolean(p))
    .slice(0, MAX_PHOTOS)
    .map((p) => `${base}/social-img/${p}`);
}

// ── Publishing ──────────────────────────────────────────────────────────

/** Prefix Graph errors with the step that failed (keeps the error code). */
async function step<T>(label: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof GraphError) throw new GraphError(`${label} : ${e.message}`, e.code);
    throw e;
  }
}

/**
 * What Meta says about a stored Page token: its type, validity and the
 * permissions actually granted. Used by the admin diagnostic route.
 */
export async function inspectPageToken(pageId: string, pageToken: string) {
  const appToken = `${process.env.META_APP_ID}|${appSecret()}`;
  const debug = await graph<{ data: Record<string, unknown> }>('/debug_token', {
    params: { input_token: pageToken, access_token: appToken },
  }).catch((e: Error) => ({ data: { error: e.message } }));
  const page = await graph<Record<string, unknown>>(`/${pageId}`, {
    token: pageToken,
    params: { fields: 'id,name,is_published,link,instagram_business_account{id,username},connected_instagram_account{id,username}' },
  }).catch((e: Error) => ({ error: e.message }));
  const d: Record<string, unknown> = debug.data;
  return {
    graph_version: GRAPH_VERSION,
    config_id_set: Boolean(process.env.META_CONFIG_ID),
    token: {
      type: d.type,
      is_valid: d.is_valid,
      app_id: d.app_id,
      profile_id: d.profile_id,
      expires_at: d.expires_at,
      scopes: d.scopes,
      granular_scopes: d.granular_scopes,
      error: d.error,
    },
    page,
  };
}

export type PublishResult = { id: string; permalink: string | null };

/** Multi-photo Page post: upload unpublished photos, then one feed post. */
export async function publishToFacebook(
  pageId: string,
  pageToken: string,
  caption: string,
  imageUrls: string[]
): Promise<PublishResult> {
  const mediaIds: string[] = [];
  for (const url of imageUrls) {
    const photo = await step('envoi des photos', () =>
      graph<{ id: string }>(`/${pageId}/photos`, {
        token: pageToken,
        method: 'POST',
        params: { url, published: 'false' },
      })
    );
    mediaIds.push(photo.id);
  }
  const params: Record<string, string> = { message: caption };
  mediaIds.forEach((id, i) => (params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id })));
  const post = await step('création de la publication', () =>
    graph<{ id: string }>(`/${pageId}/feed`, { token: pageToken, method: 'POST', params })
  );
  const info = await graph<{ permalink_url?: string }>(`/${post.id}`, {
    token: pageToken,
    params: { fields: 'permalink_url' },
  }).catch(() => ({ permalink_url: undefined }));
  return { id: post.id, permalink: info.permalink_url ?? null };
}

/** Wait until Instagram has fetched and processed a container. */
async function waitForContainer(id: string, token: string) {
  for (let i = 0; i < 20; i++) {
    const { status_code } = await graph<{ status_code?: string }>(`/${id}`, {
      token,
      params: { fields: 'status_code' },
    });
    if (status_code === 'FINISHED' || status_code === undefined) return;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') {
      throw new GraphError(`Instagram n'a pas pu traiter l'image (${status_code})`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new GraphError('Instagram met trop de temps à traiter les images');
}

/** Single photo post, or a carousel for 2+ photos. */
export async function publishToInstagram(
  igUserId: string,
  pageToken: string,
  caption: string,
  imageUrls: string[]
): Promise<PublishResult> {
  let creationId: string;
  if (imageUrls.length === 1) {
    const c = await graph<{ id: string }>(`/${igUserId}/media`, {
      token: pageToken,
      method: 'POST',
      params: { image_url: imageUrls[0], caption },
    });
    creationId = c.id;
  } else {
    const children: string[] = [];
    for (const url of imageUrls) {
      const c = await graph<{ id: string }>(`/${igUserId}/media`, {
        token: pageToken,
        method: 'POST',
        params: { image_url: url, is_carousel_item: 'true' },
      });
      children.push(c.id);
    }
    for (const id of children) await waitForContainer(id, pageToken);
    const carousel = await graph<{ id: string }>(`/${igUserId}/media`, {
      token: pageToken,
      method: 'POST',
      params: { media_type: 'CAROUSEL', children: children.join(','), caption },
    });
    creationId = carousel.id;
  }
  await waitForContainer(creationId, pageToken);
  const published = await graph<{ id: string }>(`/${igUserId}/media_publish`, {
    token: pageToken,
    method: 'POST',
    params: { creation_id: creationId },
  });
  const info = await graph<{ permalink?: string }>(`/${published.id}`, {
    token: pageToken,
    params: { fields: 'permalink' },
  }).catch(() => ({ permalink: undefined }));
  return { id: published.id, permalink: info.permalink ?? null };
}
