import Link from 'next/link';
import { AlertTriangle, Briefcase, CheckCircle2, ChevronRight } from 'lucide-react';

import { createClient } from '@/lib/supabase/server';
import { formatDate } from '@/lib/format';
import { canBuyHt, formatSiret, isAutomotiveNaf, managerMatches, PRO_STATUSES, type ProAccount, type ProStatus } from '@/lib/pro';
import { isServiceRoleConfigured } from '@/lib/supabase/admin';
import { purgeRefusedPros, REFUSED_RETENTION_MONTHS } from '@/lib/server/pro-admin';
import { AdminNav } from '@/components/admin/AdminNav';
import { PRO_STATUS_BADGE, PRO_STATUS_LABEL } from '@/components/admin/pro-status';

export const dynamic = 'force-dynamic';

export default async function AdminProsPage({
  searchParams,
}: {
  searchParams: Promise<{ statut?: string }>;
}) {
  const { statut } = await searchParams;
  const filter = PRO_STATUSES.includes(statut as ProStatus) ? (statut as ProStatus) : null;

  const purged = await purgeRefusedPros();
  const supabase = await createClient();
  const [{ data, error }, { count: newLeads }] = await Promise.all([
    supabase.from('pro_accounts').select('*').order('created_at', { ascending: false }),
    supabase.from('leads').select('id', { count: 'exact', head: true }).eq('status', 'nouveau'),
  ]);
  const all = (data ?? []) as ProAccount[];
  const pros = filter ? all.filter((p) => p.status === filter) : all;
  const pending = all.filter((p) => p.status === 'en_attente').length;
  const franchiseToCheck = all.filter((p) => p.franchise_path && !p.franchise_valid_until && p.status !== 'refuse').length;

  return (
    <div>
      <AdminNav newLeads={newLeads ?? 0} pendingPros={pending} />
      <main className="container-x py-10">
        <h1 className="font-display text-2xl font-bold text-primary">Garages partenaires</h1>
        <p className="mt-1 text-sm text-muted">
          {all.length} compte(s) · {pending} à vérifier · {franchiseToCheck} attestation(s) de franchise à valider
        </p>

        {!isServiceRoleConfigured() && (
          <p role="alert" className="mt-6 flex gap-2 rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden />
            SUPABASE_SERVICE_ROLE_KEY n’est pas configuré sur le serveur : les inscriptions pro, la suppression
            de comptes et les liens de réinitialisation ne fonctionnent pas.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-6 rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error.message} — la migration 20261217120000_pro_accounts est-elle appliquée ?
          </p>
        )}
        {purged > 0 && (
          <p className="mt-6 rounded-xl bg-surface px-4 py-3 text-sm text-muted">
            {purged} dossier(s) refusé(s) depuis plus de {REFUSED_RETENTION_MONTHS} mois supprimé(s) automatiquement.
          </p>
        )}

        <nav aria-label="Filtrer par statut" className="mt-6 flex flex-wrap gap-2">
          {[null, ...PRO_STATUSES].map((s) => {
            const active = s === filter;
            const count = s ? all.filter((p) => p.status === s).length : all.length;
            return (
              <Link
                key={s ?? 'all'}
                href={s ? `/admin/pros?statut=${s}` : '/admin/pros'}
                aria-current={active ? 'page' : undefined}
                className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                  active ? 'border-accent bg-accent-600 text-white' : 'border-line text-muted hover:text-primary'
                }`}
              >
                {s ? PRO_STATUS_LABEL[s] : 'Tous'} ({count})
              </Link>
            );
          })}
        </nav>

        {pros.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-dashed border-line bg-surface p-12 text-center">
            <Briefcase className="mx-auto h-8 w-8 text-muted" aria-hidden />
            <p className="mt-3 text-sm text-muted">Aucun compte professionnel pour l’instant.</p>
          </div>
        ) : (
          <ul className="mt-6 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {pros.map((p) => {
              const flags = [
                !p.registry && 'Registre non vérifié',
                p.registry && !isAutomotiveNaf(p.registry.naf) && `NAF ${p.registry.naf ?? '?'} (hors auto)`,
                managerMatches(p.registry, p.manager_last_name) === false && 'Gérant absent du registre',
              ].filter(Boolean) as string[];
              return (
                <li key={p.user_id}>
                  <Link
                    href={`/admin/pros/${p.user_id}`}
                    className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 transition-colors hover:bg-canvas"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-primary">{p.company_name}</p>
                      <p className="text-xs text-muted">
                        SIRET {formatSiret(p.siret)} · {p.manager_first_name} {p.manager_last_name} · inscrit le{' '}
                        {formatDate(p.created_at.slice(0, 10))}
                      </p>
                      {flags.length > 0 && (
                        <p className="mt-1 flex flex-wrap gap-1.5">
                          {flags.map((f) => (
                            <span key={f} className="rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400">
                              {f}
                            </span>
                          ))}
                        </p>
                      )}
                    </div>
                    {canBuyHt(p) ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> HT jusqu’au {formatDate(p.franchise_valid_until!)}
                      </span>
                    ) : p.franchise_path && !p.franchise_valid_until ? (
                      <span className="text-xs font-medium text-sky-400">Attestation à valider</span>
                    ) : null}
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${PRO_STATUS_BADGE[p.status]}`}>
                      {PRO_STATUS_LABEL[p.status]}
                    </span>
                    <ChevronRight className="h-4 w-4 text-muted" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
