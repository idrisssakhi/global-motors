'use client';

import { useState, useTransition } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Share2 } from 'lucide-react';

import { publishCarNow } from '@/app/admin/actions';
import type { PosterAudience } from '@/lib/poster';
import type { NetworkOutcome, PostPoster } from '@/lib/server/social';

const POSTER_LABEL: Record<PostPoster, string> = {
  export: 'Affiche export (HT)',
  france: 'Affiche France (TTC)',
  none: 'Sans affiche (photos seules)',
};

/**
 * Publish (or re-publish) a saved car to the connected Facebook/Instagram,
 * led by the chosen poster (src/lib/poster.ts).
 */
export function PublishCarButton({
  carId,
  posterChoices = [],
  defaultPoster = 'none',
}: {
  carId: string;
  posterChoices?: PosterAudience[];
  defaultPoster?: PostPoster;
}) {
  const [poster, setPoster] = useState<PostPoster>(defaultPoster);
  const [pending, startTransition] = useTransition();
  const [outcomes, setOutcomes] = useState<NetworkOutcome[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  function publish() {
    if (!window.confirm('Publier ce véhicule maintenant sur Facebook et Instagram ?')) return;
    setError(null);
    setOutcomes(null);
    startTransition(async () => {
      const res = await publishCarNow(carId, poster);
      if (res.outcomes) setOutcomes(res.outcomes);
      else setError(res.error ?? 'Une erreur est survenue.');
    });
  }

  return (
    <div className="flex flex-col items-end gap-2">
      {posterChoices.length > 0 && (
        <label className="flex items-center gap-2 text-xs text-muted">
          En tête du post
          <select
            value={poster}
            onChange={(e) => setPoster(e.target.value as PostPoster)}
            className="rounded-lg border border-line bg-surface px-2 py-1 text-sm text-primary"
          >
            {[...posterChoices, 'none' as const].map((p) => (
              <option key={p} value={p}>
                {POSTER_LABEL[p]}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        onClick={publish}
        disabled={pending}
        className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-primary transition-colors hover:border-accent disabled:cursor-wait disabled:opacity-60"
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Share2 className="h-4 w-4" aria-hidden />}
        {pending ? 'Publication…' : 'Publier sur les réseaux'}
      </button>
      <p className="text-xs text-muted">Publie la version enregistrée — enregistrez d&apos;abord vos modifications.</p>
      {error && <p className="text-sm text-amber-600 dark:text-amber-300">{error}</p>}
      {outcomes?.map((o) => (
        <p key={o.network} className="flex items-center gap-1.5 text-sm" role="status">
          {o.ok ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden />
          ) : (
            <AlertTriangle className="h-4 w-4 text-amber-500" aria-hidden />
          )}
          <span className="font-medium text-primary">{o.network === 'facebook' ? 'Facebook' : 'Instagram'}</span>
          <span className="text-muted">
            {o.ok && o.permalink ? (
              <a href={o.permalink} target="_blank" rel="noopener" className="text-accent hover:underline">
                Voir le post
              </a>
            ) : (
              o.message
            )}
          </span>
        </p>
      ))}
    </div>
  );
}
