import { isSupabaseConfigured } from '@/lib/cars';
import { createPublicClient } from '@/lib/supabase/public';
import type { Car } from '@/lib/types';
import { loadCarImages } from '@/lib/server/car-image-store';
import { carPageUrl } from '@/lib/server/meta';
import { renderPosterJpeg } from '@/lib/server/poster-image';
import { isPosterAudience, isPosterFormat, posterOf, posterVersion } from '@/lib/poster';

/**
 * A car's poster (« affiche ») as a JPEG — the first image of Facebook /
 * Instagram posts, and downloadable from the admin car page.
 *
 *   /social-poster/<car id>?audience=france|export&format=feed|square|story&v=<version>
 *
 * Public on purpose: Meta downloads image_url itself. It only shows what the
 * public car page already shows, and only for cars still for sale. With the
 * current `v` (posterVersion) the response is immutable; a stale or missing
 * `v` is cached briefly.
 */

export const runtime = 'nodejs';

const notFound = (msg = 'Not found', status = 404) =>
  new Response(msg, { status, headers: { 'Cache-Control': 'public, max-age=60' } });

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const params = new URL(req.url).searchParams;
  const audience = params.get('audience') ?? 'france';
  const format = params.get('format') ?? 'feed';
  if (!isPosterAudience(audience) || !isPosterFormat(format)) return notFound('Bad request', 400);

  // Read fresh, not from the cached inventory: a poster must never show a stale
  // price (the local admin cannot invalidate prod's cache). Renders are rare:
  // the result is cached by the browser / Meta under its version.
  if (!/^[0-9a-f-]{36}$/i.test(id) || !isSupabaseConfigured()) return notFound();
  const { data } = await createPublicClient().from('cars').select('*').eq('id', id).maybeSingle();
  const car = data as Car | null;
  if (!car) return notFound();
  const poster = posterOf(car, audience);
  if (!poster) return notFound('Ce véhicule n’est plus en vente : pas d’affiche.');
  if (poster.missing.length) {
    return notFound(audience === 'export' ? 'Saisissez le prix HT du véhicule.' : 'Saisissez le prix TTC du véhicule.', 422);
  }

  const photos = (await loadCarImages(car.images.slice(0, 4))).map((p) => p.body);
  const jpeg = await renderPosterJpeg({ poster, format, photos, url: carPageUrl(car) });
  const current = params.get('v') === posterVersion(car);
  const download = params.get('download') === '1';

  return new Response(new Uint8Array(jpeg), {
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(jpeg.byteLength),
      'Cache-Control': current ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      ...(download
        ? { 'Content-Disposition': `attachment; filename="affiche-${audience}-${format}-${car.slug}.jpg"` }
        : {}),
    },
  });
}
