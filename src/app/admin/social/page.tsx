import { createClient } from '@/lib/supabase/server';
import { metaConfigured } from '@/lib/server/meta';
import { loadSocialSettings } from '@/lib/server/social';
import { AdminNav } from '@/components/admin/AdminNav';
import { SocialPanel, type SocialPostRow } from '@/components/admin/SocialPanel';

export const dynamic = 'force-dynamic';

const ERRORS: Record<string, string> = {
  config: 'META_APP_ID et META_APP_SECRET ne sont pas configurés sur le serveur.',
  state: 'La connexion a expiré ou a été interrompue. Réessayez.',
  denied: 'Connexion annulée.',
  no_page:
    "Aucune Page Facebook n'a été partagée avec l'application. Reconnectez-vous et cochez votre Page.",
  login: 'La connexion Facebook a échoué.',
};

export default async function AdminSocialPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const q = await searchParams;
  const supabase = await createClient();
  const [settings, { data: posts }, { count: newLeads }] = await Promise.all([
    loadSocialSettings(supabase),
    supabase
      .from('social_posts')
      .select('id, created_at, network, status, permalink, error, cars(make, model, year)')
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('leads')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'nouveau'),
  ]);

  const error = q.error ? `${ERRORS[q.error] ?? 'Erreur.'}${q.detail ? ` (${q.detail})` : ''}` : null;

  return (
    <div>
      <AdminNav newLeads={newLeads ?? 0} />
      <main className="container-x py-10">
        <h1 className="font-display text-2xl font-bold text-primary">Réseaux sociaux</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Publiez automatiquement chaque nouveau véhicule sur votre Page Facebook et votre
          compte Instagram : photos, prix, caractéristiques et lien vers la fiche.
        </p>
        <div className="mt-8">
          <SocialPanel
            migrated={settings != null}
            configured={metaConfigured()}
            settings={
              settings && {
                auto_post: settings.auto_post,
                fb_page_name: settings.fb_page_name,
                ig_username: settings.ig_username,
                connected: Boolean(settings.fb_page_id),
                connected_at: settings.connected_at,
                // Never send tokens to the browser.
                pending_pages: settings.pending_pages?.map(({ id, name, ig_username }) => ({ id, name, ig_username })) ?? null,
              }
            }
            posts={(posts ?? []) as unknown as SocialPostRow[]}
            flash={error ? { kind: 'error', text: error } : q.connected ? { kind: 'ok', text: 'Compte connecté.' } : null}
            chooseOpen={q.choose === '1'}
          />
        </div>
      </main>
    </div>
  );
}
