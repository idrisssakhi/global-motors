'use client';

import { useState } from 'react';
import { Download, ImageIcon } from 'lucide-react';

import { POSTER_FORMATS, posterPath, type PosterAudience, type PosterFormat } from '@/lib/poster';
import type { Car } from '@/lib/types';

const FORMAT_LABEL: Record<PosterFormat, string> = {
  feed: 'Fil Instagram / Facebook · 1080 × 1350',
  square: 'Carré · 1080 × 1080',
  story: 'Story · 1080 × 1920',
};
const AUDIENCE_LABEL: Record<PosterAudience, string> = { france: 'France (TTC)', export: 'Export (HT)' };

/**
 * Edit page: preview and download the car's posters (« affiches »), the same
 * images that lead its Facebook / Instagram posts. `available` lists the
 * audiences whose price is filled in; `blocked` explains the others.
 */
export function PosterPanel({
  car,
  available,
  blocked,
}: {
  car: Pick<Car, 'id' | 'updated_at'>;
  available: PosterAudience[];
  blocked: { audience: PosterAudience; reason: string }[];
}) {
  const [audience, setAudience] = useState<PosterAudience | undefined>(available[0]);
  const [format, setFormat] = useState<PosterFormat>('feed');
  const pill = (active: boolean) =>
    `cursor-pointer rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
      active ? 'border-accent bg-accent text-white' : 'border-line text-primary hover:border-accent'
    }`;

  return (
    <section className="mb-8 rounded-2xl border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-primary">
        <ImageIcon className="h-5 w-5 text-accent" aria-hidden />
        Affiches réseaux sociaux
      </h2>
      <p className="mt-1 text-sm text-muted">
        L’affiche ouvre chaque publication Facebook / Instagram, suivie des photos. Prix TTC pour la France ;
        prix HT pour l’export hors UE (exonération de TVA, art. 262 I du CGI). Elle reprend la version
        enregistrée du véhicule.
      </p>
      {blocked.map((b) => (
        <p key={b.audience} className="mt-2 text-sm text-amber-600 dark:text-amber-300">
          {AUDIENCE_LABEL[b.audience]} : {b.reason}
        </p>
      ))}

      {audience && (
        <div className="mt-5 grid gap-6 md:grid-cols-[minmax(0,320px)_1fr]">
          {/* eslint-disable-next-line @next/next/no-img-element -- generated JPEG, already sized */}
          <img
            key={`${audience}-${format}`}
            src={posterPath(car, audience, format)}
            alt={`Affiche ${AUDIENCE_LABEL[audience]}, format ${FORMAT_LABEL[format]}`}
            className="w-full rounded-xl border border-line bg-black"
            loading="lazy"
          />
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Public">
              {available.map((a) => (
                <button key={a} type="button" className={pill(a === audience)} onClick={() => setAudience(a)} aria-pressed={a === audience}>
                  {AUDIENCE_LABEL[a]}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Format">
              {POSTER_FORMATS.map((f) => (
                <button key={f} type="button" className={pill(f === format)} onClick={() => setFormat(f)} aria-pressed={f === format}>
                  {FORMAT_LABEL[f]}
                </button>
              ))}
            </div>
            <a
              href={posterPath(car, audience, format, { download: '1' })}
              className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent/90"
            >
              <Download className="h-4 w-4" aria-hidden />
              Télécharger (JPEG)
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
