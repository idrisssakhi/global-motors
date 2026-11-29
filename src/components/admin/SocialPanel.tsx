'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, ExternalLink, Link2, Loader2, Unlink } from 'lucide-react';

import { chooseSocialPage, disconnectSocial, setSocialAutoPost } from '@/app/admin/actions';
import { formatDate } from '@/lib/format';

export type SocialPostRow = {
  id: string;
  created_at: string;
  network: 'facebook' | 'instagram';
  status: 'ok' | 'error';
  permalink: string | null;
  error: string | null;
  cars: { make: string; model: string; year: number } | null;
};

type PublicSettings = {
  auto_post: boolean;
  fb_page_name: string | null;
  ig_username: string | null;
  connected: boolean;
  connected_at: string | null;
  pending_pages: { id: string; name: string; ig_username: string | null }[] | null;
};

const NETWORK_LABEL = { facebook: 'Facebook', instagram: 'Instagram' } as const;

const section = 'rounded-2xl border border-line bg-surface p-6 shadow-[var(--shadow-card)]';
const button =
  'inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60';

export function SocialPanel({
  migrated,
  configured,
  settings,
  posts,
  flash,
  chooseOpen,
}: {
  migrated: boolean;
  configured: boolean;
  settings: PublicSettings | null;
  posts: SocialPostRow[];
  flash: { kind: 'ok' | 'error'; text: string } | null;
  chooseOpen: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (!res.ok) setError(res.error ?? 'Une erreur est survenue.');
      router.replace('/admin/social');
      router.refresh();
    });
  }

  if (!migrated) {
    return (
      <Notice kind="error">
        La table <code>social_settings</code> est absente : appliquez la migration{' '}
        <code>20261120120000_social.sql</code> (<code>npm run db:push</code>).
      </Notice>
    );
  }

  const choosing = chooseOpen && settings?.pending_pages?.length;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-6">
        {flash && <Notice kind={flash.kind}>{flash.text}</Notice>}
        {error && <Notice kind="error">{error}</Notice>}
        {!configured && (
          <Notice kind="error">
            L&apos;application Meta n&apos;est pas configurée : ajoutez <code>META_APP_ID</code> et{' '}
            <code>META_APP_SECRET</code> aux variables d&apos;environnement du serveur.
          </Notice>
        )}

        {/* Account */}
        <section className={section}>
          <h2 className="font-display text-lg font-semibold text-primary">Compte connecté</h2>

          {choosing ? (
            <div className="mt-4">
              <p className="mb-3 text-sm text-muted">
                Plusieurs Pages sont accessibles. Choisissez celle où publier :
              </p>
              <ul className="space-y-2">
                {settings!.pending_pages!.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => chooseSocialPage(p.id))}
                      className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-line bg-canvas px-4 py-3 text-left text-sm transition-colors hover:border-accent"
                    >
                      <span className="font-medium text-primary">{p.name}</span>
                      <span className="text-muted">
                        {p.ig_username ? `Instagram @${p.ig_username}` : 'Sans Instagram lié'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : settings?.connected ? (
            <div className="mt-4 space-y-3">
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="rounded-xl border border-line bg-canvas px-4 py-3">
                  <dt className="text-muted">Page Facebook</dt>
                  <dd className="mt-0.5 font-semibold text-primary">{settings.fb_page_name}</dd>
                </div>
                <div className="rounded-xl border border-line bg-canvas px-4 py-3">
                  <dt className="text-muted">Instagram</dt>
                  <dd className="mt-0.5 font-semibold text-primary">
                    {settings.ig_username ? `@${settings.ig_username}` : '—'}
                  </dd>
                </div>
              </dl>
              {!settings.ig_username && (
                <p className="text-sm text-muted">
                  Aucun compte Instagram professionnel n&apos;est lié à cette Page : seules les
                  publications Facebook seront faites. Liez-le dans les paramètres de la Page, puis
                  reconnectez.
                </p>
              )}
              <div className="flex flex-wrap gap-3 pt-1">
                <a
                  href="/api/social/meta/connect"
                  className={`${button} border border-line bg-canvas text-primary hover:border-accent`}
                >
                  <Link2 className="h-4 w-4" aria-hidden />
                  Reconnecter
                </a>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(disconnectSocial)}
                  className={`${button} border border-line bg-canvas text-muted hover:text-primary`}
                >
                  <Unlink className="h-4 w-4" aria-hidden />
                  Déconnecter
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4">
              <p className="mb-4 text-sm text-muted">
                Connectez-vous avec le compte Facebook qui gère la Page. Cochez la Page et le compte
                Instagram lié quand Facebook le demande.
              </p>
              <a
                href={configured ? '/api/social/meta/connect' : undefined}
                aria-disabled={!configured}
                className={`${button} bg-accent-600 text-white hover:bg-accent-700 ${configured ? '' : 'pointer-events-none opacity-60'}`}
              >
                <Link2 className="h-4 w-4" aria-hidden />
                Connecter Facebook &amp; Instagram
              </a>
            </div>
          )}
        </section>

        {/* Global switch */}
        <section className={section}>
          <label className="flex cursor-pointer items-start justify-between gap-4">
            <span>
              <span className="block font-display text-lg font-semibold text-primary">
                Publier automatiquement les nouveaux véhicules
              </span>
              <span className="mt-1 block text-sm text-muted">
                À chaque véhicule ajouté (hors « vendu »), un post est créé sur Facebook et Instagram
                avec ses photos (10 max), son prix et le lien vers sa fiche. Les véhicules existants
                se publient depuis leur page d&apos;édition.
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={settings?.auto_post ?? false}
              disabled={pending || !settings?.connected}
              onChange={(e) => {
                const on = e.target.checked;
                run(() => setSocialAutoPost(on));
              }}
              className="mt-1 h-5 w-5 shrink-0 accent-[var(--color-accent-600)]"
            />
          </label>
          {pending && (
            <p className="mt-3 flex items-center gap-2 text-sm text-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Enregistrement…
            </p>
          )}
        </section>
      </div>

      {/* Log */}
      <section className={section}>
        <h2 className="font-display text-lg font-semibold text-primary">Dernières publications</h2>
        {posts.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Aucune publication pour l&apos;instant.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {posts.map((p) => (
              <li key={p.id} className="text-sm">
                <div className="flex items-center gap-2">
                  {p.status === 'ok' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-label="Publié" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" aria-label="Échec" />
                  )}
                  <span className="font-medium text-primary">
                    {p.cars ? `${p.cars.make} ${p.cars.model} ${p.cars.year}` : 'Véhicule supprimé'}
                  </span>
                </div>
                <div className="ml-6 text-muted">
                  {NETWORK_LABEL[p.network]} · {formatDate(p.created_at)}
                  {p.permalink && (
                    <>
                      {' · '}
                      <a
                        href={p.permalink}
                        target="_blank"
                        rel="noopener"
                        className="inline-flex items-center gap-1 text-accent hover:underline"
                      >
                        Voir <ExternalLink className="h-3 w-3" aria-hidden />
                      </a>
                    </>
                  )}
                </div>
                {p.error && <p className="ml-6 mt-0.5 text-xs text-amber-600 dark:text-amber-300">{p.error}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Notice({ kind, children }: { kind: 'ok' | 'error'; children: React.ReactNode }) {
  return (
    <p
      role={kind === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${
        kind === 'ok'
          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
      }`}
    >
      {kind === 'ok' ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      ) : (
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      )}
      <span>{children}</span>
    </p>
  );
}
