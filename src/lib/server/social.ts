import type { createClient } from '@/lib/supabase/server';
import { defaultPosterAudience, posterOf, posterPath, type PosterAudience } from '@/lib/poster';
import { SITE } from '@/lib/site';
import type { Car } from '@/lib/types';
import {
  buildCaption,
  decryptToken,
  GraphError,
  metaConfigured,
  publishToFacebook,
  publishToInstagram,
  socialImageUrls,
} from '@/lib/server/meta';

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

export type SocialSettings = {
  auto_post: boolean;
  fb_page_id: string | null;
  fb_page_name: string | null;
  fb_page_token: string | null;
  ig_user_id: string | null;
  ig_username: string | null;
  connected_at: string | null;
  pending_pages: { id: string; name: string; token: string; ig_user_id: string | null; ig_username: string | null }[] | null;
};

/** Null when the migration is missing or the row is unreadable. */
export async function loadSocialSettings(supabase: ServerSupabase): Promise<SocialSettings | null> {
  const { data, error } = await supabase.from('social_settings').select('*').eq('id', 1).maybeSingle();
  if (error || !data) return null;
  return data as SocialSettings;
}

export type NetworkOutcome = { network: 'facebook' | 'instagram'; ok: boolean; message: string; permalink?: string | null };

/**
 * Publish one car to the connected Page and Instagram account, and log each
 * attempt in social_posts. Never throws: failures are returned and logged.
 */
/**
 * What leads the post: a poster (« affiche », src/lib/poster.ts) for that
 * audience, or 'none' for photos only. Omitted: the default audience.
 */
export type PostPoster = PosterAudience | 'none';

/** Poster URL (absolute, JPEG, fetched by Meta) or null when none applies. */
function posterUrlFor(car: Car, choice: PostPoster | undefined): string | null {
  const audience = choice === undefined ? defaultPosterAudience(car) : choice === 'none' ? null : choice;
  if (!audience) return null;
  const poster = posterOf(car, audience);
  if (!poster || poster.missing.length) return null;
  return `${SITE.url.replace(/\/$/, '')}${posterPath(car, audience, 'feed')}`;
}

export async function publishCar(
  supabase: ServerSupabase,
  car: Car,
  options: { poster?: PostPoster } = {}
): Promise<NetworkOutcome[]> {
  const settings = await loadSocialSettings(supabase);
  if (!metaConfigured() || !settings?.fb_page_id || !settings.fb_page_token) {
    return [{ network: 'facebook', ok: false, message: 'Aucun compte Facebook connecté.' }];
  }
  // Poster first, then the photos (Instagram carousels stop at 10 items).
  const poster = posterUrlFor(car, options.poster);
  const images = [...(poster ? [poster] : []), ...socialImageUrls(car)].slice(0, 10);
  if (!images.length) {
    return [{ network: 'facebook', ok: false, message: 'Ajoutez au moins une photo avant de publier.' }];
  }

  let token: string;
  try {
    token = decryptToken(settings.fb_page_token);
  } catch (e) {
    return [{ network: 'facebook', ok: false, message: (e as Error).message }];
  }

  const caption = buildCaption(car);
  const jobs: { network: 'facebook' | 'instagram'; run: () => ReturnType<typeof publishToFacebook> }[] = [
    { network: 'facebook', run: () => publishToFacebook(settings.fb_page_id!, token, caption, images) },
  ];
  if (settings.ig_user_id) {
    jobs.push({ network: 'instagram', run: () => publishToInstagram(settings.ig_user_id!, token, caption, images) });
  }

  // Both networks in parallel: they are independent and each takes seconds.
  const outcomes = await Promise.all(
    jobs.map(async ({ network, run }): Promise<NetworkOutcome> => {
      try {
        const res = await run();
        await supabase.from('social_posts').insert({
          car_id: car.id,
          network,
          status: 'ok',
          external_id: res.id,
          permalink: res.permalink,
        });
        return { network, ok: true, message: 'Publié', permalink: res.permalink };
      } catch (e) {
        const message =
          e instanceof GraphError && e.needsReconnect
            ? `Connexion expirée ou révoquée — reconnectez Facebook. (${e.message})`
            : e instanceof Error
              ? e.message
              : String(e);
        await supabase.from('social_posts').insert({ car_id: car.id, network, status: 'error', error: message });
        console.error(`[social] ${network} publish failed for car ${car.id}:`, message);
        return { network, ok: false, message };
      }
    })
  );
  return outcomes;
}
