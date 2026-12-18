'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Briefcase, FileText } from 'lucide-react';

import { Link } from '@/i18n/navigation';
import { formatPrice } from '@/lib/format';
import type { Locale } from '@/i18n/routing';

type ProPriceState =
  | { status: 'unknown' }
  | {
      status: 'approuve';
      ht: boolean;
      price: { ttc: number; ht: number | null } | null;
      /** A "Rapport d'expertise" exists for this car. */
      expertise?: boolean;
    }
  | { status: 'en_attente' | 'refuse' | 'suspendu' | 'anonymous' | 'no_account' };

/** Supabase keeps the session in "sb-<project>-auth-token" cookies (readable by JS). */
function hasSession(): boolean {
  return /(?:^|;\s*)sb-[^=]+-auth-token/.test(document.cookie);
}

/**
 * Car page block for professionals. The page itself is static and shared by
 * every visitor: the pro price is fetched per user, and only when a Supabase
 * session cookie exists, so ordinary visitors cost no request at all.
 */
export function ProPriceBox({ carId, publicPrice }: { carId: string; publicPrice: number }) {
  const t = useTranslations('pro');
  const locale = useLocale() as Locale;
  const [state, setState] = useState<ProPriceState>({ status: 'unknown' });

  useEffect(() => {
    if (!hasSession()) {
      setState({ status: 'anonymous' });
      return;
    }
    let cancelled = false;
    fetch(`/api/pro/prices?car=${carId}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((json: ProPriceState) => {
        if (!cancelled) setState(json);
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'anonymous' });
      });
    return () => {
      cancelled = true;
    };
  }, [carId]);

  if (state.status === 'unknown' || state.status === 'no_account') return null;

  if (state.status === 'approuve') {
    const p = state.price;
    return (
      <div className="mt-5 rounded-2xl border border-sky-400/30 bg-sky-500/[0.07] p-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-white">
          <Briefcase className="h-4 w-4 text-sky-300" aria-hidden /> {t('boxTitle')}
        </p>
        {p ? (
          <dl className="mt-3 space-y-1.5">
            {state.ht && p.ht != null && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-sm text-muted">{t('proPrice')} {t('ht')}</dt>
                <dd className="font-display text-2xl font-semibold text-sky-200">{formatPrice(p.ht, locale)}</dd>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-sm text-muted">{t('proPrice')} {t('ttc')}</dt>
              <dd className={`font-display font-semibold ${state.ht && p.ht != null ? 'text-lg text-white/80' : 'text-2xl text-sky-200'}`}>
                {formatPrice(p.ttc, locale)}
              </dd>
            </div>
            {publicPrice > p.ttc && (
              <p className="text-xs font-medium text-emerald-300">
                {t('saving', { amount: formatPrice(publicPrice - p.ttc, locale) })}
              </p>
            )}
            {!state.ht && p.ht != null && (
              <p className="pt-1 text-xs leading-snug text-muted">
                {t('boxHtNeedsCertificate')}{' '}
                <Link href="/pro/compte" className="text-sky-300 underline underline-offset-2">
                  {t('ctaAccount')}
                </Link>
              </p>
            )}
          </dl>
        ) : (
          <p className="mt-2 text-sm text-muted">{t('onRequest')}</p>
        )}
        {state.expertise && (
          <a
            href={`/api/pro/expertise?car=${carId}`}
            target="_blank"
            rel="noopener"
            className="mt-3 inline-flex items-center gap-2 rounded-full border border-sky-400/40 px-4 py-2 text-sm font-medium text-sky-200 transition-colors hover:bg-sky-500/15"
          >
            <FileText className="h-4 w-4" aria-hidden /> {t('expertiseReport')}
          </a>
        )}
      </div>
    );
  }

  if (state.status === 'en_attente') {
    return (
      <p className="mt-5 flex gap-2 rounded-2xl border border-sky-400/30 bg-sky-500/[0.07] p-4 text-sm text-muted">
        <Briefcase className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" aria-hidden /> {t('boxPending')}
      </p>
    );
  }

  // Visitors, and refused / suspended accounts: a discreet pointer to the trade area.
  return (
    <p className="mt-5 flex items-center gap-2 text-xs text-muted">
      <Briefcase className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
      <span>
        {t.rich('teaser', {
          link: (chunks) => (
            <Link href="/pro" className="text-accent underline underline-offset-2">
              {chunks}
            </Link>
          ),
        })}
      </span>
    </p>
  );
}
