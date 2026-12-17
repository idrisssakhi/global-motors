import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Check, ExternalLink, FileText, Mail, MessageCircle, Phone, ShieldCheck, X } from 'lucide-react';

import { createClient } from '@/lib/supabase/server';
import { formatDate } from '@/lib/format';
import { formatSiret, isAutomotiveNaf, managerMatches, type ProAccount } from '@/lib/pro';
import { PRO_DOCS_BUCKET } from '@/lib/server/pro-documents';
import { AdminNav } from '@/components/admin/AdminNav';
import { ProReviewPanel } from '@/components/admin/ProReviewPanel';
import { PRO_STATUS_BADGE, PRO_STATUS_LABEL } from '@/components/admin/pro-status';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sameName(a: string, b: string): boolean {
  const n = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return n(a) === n(b) || n(a).includes(n(b)) || n(b).includes(n(a));
}

export default async function AdminProPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const [{ data }, { count: newLeads }, { count: pendingPros }] = await Promise.all([
    supabase.from('pro_accounts').select('*').eq('user_id', id).maybeSingle(),
    supabase.from('leads').select('id', { count: 'exact', head: true }).eq('status', 'nouveau'),
    supabase.from('pro_accounts').select('user_id', { count: 'exact', head: true }).eq('status', 'en_attente'),
  ]);
  if (!data) notFound();
  const pro = data as ProAccount;
  const r = pro.registry;

  // Private documents: short-lived signed links, through the admin's session.
  const docs = [
    { label: 'Extrait KBIS', path: pro.kbis_path },
    { label: 'Pièce d’identité — recto', path: pro.id_front_path },
    { label: 'Pièce d’identité — verso', path: pro.id_back_path },
    { label: 'Attestation de franchise de TVA', path: pro.franchise_path },
  ];
  const links = await Promise.all(
    docs.map(async (d) => {
      if (!d.path) return null;
      const { data: signed } = await supabase.storage.from(PRO_DOCS_BUCKET).createSignedUrl(d.path, 600);
      return signed?.signedUrl ?? null;
    })
  );

  const managerOk = managerMatches(r, pro.manager_last_name);
  const checks = r
    ? [
        { ok: r.active, label: r.active ? 'Entreprise active' : 'Entreprise cessée' },
        {
          ok: r.establishmentActive !== false,
          label:
            r.establishmentActive === null
              ? 'Établissement non trouvé (SIRET à vérifier sur le KBIS)'
              : r.establishmentActive
                ? 'Établissement ouvert'
                : 'Établissement fermé',
        },
        { ok: isAutomotiveNaf(r.naf), label: `Activité NAF ${r.naf ?? '—'}${isAutomotiveNaf(r.naf) ? ' (commerce / réparation automobile)' : ' — hors secteur automobile'}` },
        { ok: sameName(r.name, pro.company_name), label: `Raison sociale au registre : ${r.name}` },
        {
          ok: managerOk !== false,
          label:
            managerOk === null
              ? 'Dirigeants : personnes morales uniquement — vérifier le gérant sur le KBIS'
              : managerOk
                ? `${pro.manager_last_name} figure parmi les dirigeants`
                : `${pro.manager_last_name} ne figure pas parmi les dirigeants`,
        },
      ]
    : [];

  const phoneDigits = pro.phone.replace(/\D/g, '');
  const card = 'rounded-2xl border border-line bg-surface p-6 shadow-[var(--shadow-card)]';

  return (
    <div>
      <AdminNav newLeads={newLeads ?? 0} pendingPros={pendingPros ?? 0} />
      <main className="container-x py-10">
        <Link href="/admin/pros" className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-primary">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Garages partenaires
        </Link>
        <div className="mb-8 mt-4 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl font-bold text-primary">{pro.company_name}</h1>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${PRO_STATUS_BADGE[pro.status]}`}>
            {PRO_STATUS_LABEL[pro.status]}
          </span>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-6">
            <section className={card}>
              <h2 className="font-display text-lg font-semibold text-primary">Entreprise déclarée</h2>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <div><dt className="text-muted">Raison sociale</dt><dd className="font-medium text-primary">{pro.company_name}</dd></div>
                <div>
                  <dt className="text-muted">SIRET</dt>
                  <dd className="font-medium text-primary">
                    <a
                      href={`https://annuaire-entreprises.data.gouv.fr/etablissement/${pro.siret}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 hover:text-accent"
                    >
                      {formatSiret(pro.siret)} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    </a>
                  </dd>
                </div>
                <div><dt className="text-muted">N° TVA intracommunautaire</dt><dd className="font-medium text-primary">{pro.vat_number ?? '—'}</dd></div>
                <div><dt className="text-muted">Inscription</dt><dd className="font-medium text-primary">{formatDate(pro.created_at.slice(0, 10))}</dd></div>
                <div><dt className="text-muted">Gérant</dt><dd className="font-medium text-primary">{pro.manager_first_name} {pro.manager_last_name}</dd></div>
                <div><dt className="text-muted">Langue</dt><dd className="font-medium uppercase text-primary">{pro.locale ?? 'fr'}</dd></div>
              </dl>
              <div className="mt-5 flex flex-wrap gap-2">
                <a href={`mailto:${pro.email}`} className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-sm text-primary hover:border-accent">
                  <Mail className="h-4 w-4" aria-hidden /> {pro.email}
                </a>
                <a href={`tel:+${phoneDigits}`} className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-sm text-primary hover:border-accent">
                  <Phone className="h-4 w-4" aria-hidden /> {pro.phone}
                </a>
                <a href={`https://wa.me/${phoneDigits}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-sm text-primary hover:border-accent">
                  <MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp
                </a>
              </div>
            </section>

            <section className={card}>
              <h2 className="font-display text-lg font-semibold text-primary">Registre officiel</h2>
              {r ? (
                <>
                  <p className="mt-1 text-xs text-muted">
                    Recherche d’entreprises (INSEE / RNE), vérifié le {formatDate(r.checkedAt.slice(0, 10))}
                    {r.creationDate ? ` · créée le ${formatDate(r.creationDate)}` : ''}
                  </p>
                  <ul className="mt-4 space-y-2 text-sm">
                    {checks.map((c) => (
                      <li key={c.label} className="flex items-start gap-2">
                        {c.ok ? (
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-label="OK" />
                        ) : (
                          <X className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-label="À vérifier" />
                        )}
                        <span className={c.ok ? 'text-primary' : 'text-amber-300'}>{c.label}</span>
                      </li>
                    ))}
                  </ul>
                  {r.address && <p className="mt-4 text-sm text-muted">Adresse : {r.address}</p>}
                  {r.managers.length > 0 && (
                    <div className="mt-4">
                      <p className="text-sm font-medium text-primary">Dirigeants</p>
                      <ul className="mt-1 space-y-0.5 text-sm text-muted">
                        {r.managers.map((m) => (
                          <li key={`${m.name}-${m.role}`}>
                            {m.name}
                            {m.role ? ` — ${m.role}` : ''}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : (
                <p className="mt-3 text-sm text-amber-300">
                  Le registre était indisponible lors de l’inscription : vérifiez le SIRET sur{' '}
                  <a className="underline" href={`https://annuaire-entreprises.data.gouv.fr/etablissement/${pro.siret}`} target="_blank" rel="noopener noreferrer">
                    l’annuaire des entreprises
                  </a>
                  .
                </p>
              )}
            </section>

            <section className={card}>
              <h2 className="font-display text-lg font-semibold text-primary">Documents</h2>
              <p className="mt-1 text-xs text-muted">Liens privés valables 10 minutes. La pièce d’identité est supprimée dès la validation ou le refus.</p>
              <ul className="mt-4 space-y-2">
                {docs.map((d, i) => {
                  const isId = d.label.startsWith('Pièce');
                  if (!d.path) {
                    if (isId && pro.id_verified_at) {
                      return i === 1 ? (
                        <li key={d.label} className="flex items-center gap-2 text-sm text-emerald-400">
                          <ShieldCheck className="h-4 w-4" aria-hidden /> Pièce d’identité vérifiée le {formatDate(pro.id_verified_at.slice(0, 10))} — fichiers supprimés
                        </li>
                      ) : null;
                    }
                    return (
                      <li key={d.label} className="text-sm text-muted">
                        {d.label} : non fourni{d.label.startsWith('Attestation') ? ' (pas de vente HT)' : ''}
                      </li>
                    );
                  }
                  return (
                    <li key={d.label}>
                      {links[i] ? (
                        <a
                          href={links[i]!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm font-medium text-primary hover:border-accent"
                        >
                          <FileText className="h-4 w-4 text-accent" aria-hidden /> {d.label}
                          {d.label.startsWith('Attestation') && pro.franchise_uploaded_at
                            ? ` (reçue le ${formatDate(pro.franchise_uploaded_at.slice(0, 10))})`
                            : ''}
                          <ExternalLink className="h-3.5 w-3.5 text-muted" aria-hidden />
                        </a>
                      ) : (
                        <span className="text-sm text-red-300">{d.label} : lien indisponible</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>

          <ProReviewPanel pro={pro} />
        </div>
      </main>
    </div>
  );
}
