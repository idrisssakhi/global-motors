'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy, KeyRound, Loader2, PauseCircle, PlayCircle, Receipt, Save, Trash2, X } from 'lucide-react';

import {
  createProResetLink,
  deletePro,
  reviewPro,
  saveProNote,
  setProFranchise,
  setProSuspended,
  type ProActionResult,
} from '@/app/admin/pro-actions';
import { canBuyHt, parisToday, type ProAccount } from '@/lib/pro';
import { formatDate } from '@/lib/format';

/** Default end date: attestations de franchise are usually issued per calendar year. */
function endOfYear(): string {
  return `${parisToday().slice(0, 4)}-12-31`;
}

export function ProReviewPanel({ pro }: { pro: ProAccount }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reason, setReason] = useState(pro.rejection_reason ?? '');
  const [refusing, setRefusing] = useState(false);
  const [validUntil, setValidUntil] = useState(pro.franchise_valid_until ?? endOfYear());
  const [note, setNote] = useState(pro.admin_note ?? '');
  const [resetLink, setResetLink] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function run(action: () => Promise<ProActionResult>, done?: string, after?: () => void) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const res = await action();
      if (!res.ok) {
        setError(res.error ?? 'Une erreur est survenue.');
        return;
      }
      if (done) setNotice(done);
      after?.();
      router.refresh();
    });
  }

  const card = 'rounded-2xl border border-line bg-surface p-6 shadow-[var(--shadow-card)]';
  const field =
    'w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-muted/60 focus:border-accent';
  const btn =
    'inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60';
  const ht = canBuyHt(pro);

  return (
    <aside className="space-y-6 lg:sticky lg:top-32 lg:self-start">
      {(error || notice) && (
        <p
          role={error ? 'alert' : 'status'}
          className={`rounded-xl px-4 py-3 text-sm ${error ? 'bg-red-500/10 text-red-300' : 'bg-emerald-500/10 text-emerald-300'}`}
        >
          {error ?? notice}
        </p>
      )}

      <section className={card}>
        <h2 className="font-display text-lg font-semibold text-primary">Décision</h2>
        {pro.reviewed_at && (
          <p className="mt-1 text-xs text-muted">Dernière décision le {formatDate(pro.reviewed_at.slice(0, 10))}</p>
        )}

        {(pro.status === 'en_attente' || pro.status === 'refuse') && (
          <div className="mt-4 space-y-3">
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => reviewPro(pro.user_id, 'approuve'), 'Compte validé. Pensez à prévenir le garage.')}
              className={`${btn} w-full bg-emerald-600 text-white hover:bg-emerald-700`}
            >
              <Check className="h-4 w-4" aria-hidden /> Valider le compte
            </button>
            {pro.status === 'en_attente' &&
              (refusing ? (
                <div className="space-y-2">
                  <label className="block text-sm font-medium text-primary" htmlFor="reason">
                    Motif du refus (visible par le garage)
                  </label>
                  <textarea
                    id="reason"
                    rows={3}
                    maxLength={1000}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className={`${field} resize-none`}
                    placeholder="KBIS de plus de 3 mois, pièce d’identité illisible…"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => reviewPro(pro.user_id, 'refuse', reason), 'Compte refusé.', () => setRefusing(false))}
                      className={`${btn} flex-1 bg-red-600 text-white hover:bg-red-700`}
                    >
                      <X className="h-4 w-4" aria-hidden /> Confirmer le refus
                    </button>
                    <button type="button" onClick={() => setRefusing(false)} className={`${btn} border border-line text-muted`}>
                      Annuler
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setRefusing(true)}
                  className={`${btn} w-full border border-red-500/40 text-red-300 hover:bg-red-500/10`}
                >
                  <X className="h-4 w-4" aria-hidden /> Refuser…
                </button>
              ))}
            <p className="text-xs text-muted">
              Valider ou refuser supprime la pièce d’identité (seule la date de vérification est conservée).
            </p>
          </div>
        )}

        {pro.status === 'approuve' && (
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => setProSuspended(pro.user_id, true), 'Compte suspendu : il ne voit plus les prix pros.')}
            className={`${btn} mt-4 w-full border border-line text-primary hover:border-accent`}
          >
            <PauseCircle className="h-4 w-4" aria-hidden /> Suspendre l’accès aux prix pros
          </button>
        )}
        {pro.status === 'suspendu' && (
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => setProSuspended(pro.user_id, false), 'Compte réactivé.')}
            className={`${btn} mt-4 w-full bg-emerald-600 text-white hover:bg-emerald-700`}
          >
            <PlayCircle className="h-4 w-4" aria-hidden /> Réactiver
          </button>
        )}
        {pro.status === 'refuse' && pro.rejection_reason && (
          <p className="mt-3 text-sm text-muted">Motif : {pro.rejection_reason}</p>
        )}
      </section>

      <section className={card}>
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-primary">
          <Receipt className="h-5 w-5 text-accent" aria-hidden /> Vente HT
        </h2>
        <p className="mt-1 text-sm text-muted">
          Les prix pros HT ne s’appliquent qu’avec une attestation d’achat en franchise de TVA (art. 275 du CGI)
          vérifiée et en cours de validité.
        </p>
        {ht ? (
          <p className="mt-3 text-sm font-medium text-emerald-400">
            Achat HT autorisé jusqu’au {formatDate(pro.franchise_valid_until!)}.
          </p>
        ) : pro.franchise_valid_until ? (
          <p className="mt-3 text-sm font-medium text-amber-400">
            Attestation expirée le {formatDate(pro.franchise_valid_until)}.
          </p>
        ) : null}
        {pro.franchise_path ? (
          <div className="mt-4 space-y-3">
            <label className="block text-sm font-medium text-primary" htmlFor="valid_until">
              Attestation valable jusqu’au
            </label>
            <input
              id="valid_until"
              type="date"
              value={validUntil}
              min={parisToday()}
              onChange={(e) => setValidUntil(e.target.value)}
              className={field}
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pending || !validUntil}
                onClick={() => run(() => setProFranchise(pro.user_id, validUntil), 'Attestation validée : prix HT débloqués.')}
                className={`${btn} flex-1 bg-accent-600 text-white hover:bg-accent-700`}
              >
                <Check className="h-4 w-4" aria-hidden /> Valider l’attestation
              </button>
              {pro.franchise_valid_until && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => setProFranchise(pro.user_id, null), 'Vente HT désactivée.')}
                  className={`${btn} border border-line text-muted hover:text-primary`}
                >
                  Retirer
                </button>
              )}
            </div>
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted">Aucune attestation reçue : le garage peut l’envoyer depuis son espace pro.</p>
        )}
      </section>

      <section className={card}>
        <h2 className="font-display text-lg font-semibold text-primary">Note interne</h2>
        <textarea
          rows={3}
          maxLength={4000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className={`${field} mt-3 resize-none`}
          aria-label="Note interne"
          placeholder="Visible uniquement dans l’administration"
        />
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => saveProNote(pro.user_id, note), 'Note enregistrée.')}
          className={`${btn} mt-2 border border-line text-primary hover:border-accent`}
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />} Enregistrer
        </button>
      </section>

      <section className={card}>
        <h2 className="font-display text-lg font-semibold text-primary">Compte</h2>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            run(async () => {
              const res = await createProResetLink(pro.user_id);
              if (res.ok && res.link) setResetLink(res.link);
              return res;
            })
          }
          className={`${btn} mt-3 w-full border border-line text-primary hover:border-accent`}
        >
          <KeyRound className="h-4 w-4" aria-hidden /> Lien de nouveau mot de passe
        </button>
        {resetLink && (
          <div className="mt-3 space-y-2">
            <p className="text-xs text-muted">
              Envoyez ce lien au garage (WhatsApp ou e-mail). Usage unique, valable 1 heure.
            </p>
            <div className="flex gap-2">
              <input readOnly value={resetLink} className={`${field} text-xs`} aria-label="Lien de réinitialisation" onFocus={(e) => e.target.select()} />
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(resetLink);
                  setNotice('Lien copié.');
                }}
                className={`${btn} border border-line text-primary`}
                aria-label="Copier le lien"
              >
                <Copy className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>
        )}

        {confirmDelete ? (
          <div className="mt-4 space-y-2 rounded-xl border border-red-500/40 p-3">
            <p className="text-sm text-red-300">
              Supprimer définitivement ce compte, ses documents et son accès ? Cette action est irréversible.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  run(
                    () => deletePro(pro.user_id),
                    undefined,
                    () => router.push('/admin/pros')
                  )
                }
                className={`${btn} flex-1 bg-red-600 text-white hover:bg-red-700`}
              >
                <Trash2 className="h-4 w-4" aria-hidden /> Supprimer
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className={`${btn} border border-line text-muted`}>
                Annuler
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className={`${btn} mt-3 w-full text-red-300 hover:bg-red-500/10`}
          >
            <Trash2 className="h-4 w-4" aria-hidden /> Supprimer le compte…
          </button>
        )}
      </section>
    </aside>
  );
}
