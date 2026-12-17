import type { Metadata } from 'next';
import Image from 'next/image';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Briefcase, Clock, Receipt, ShieldAlert, ShieldCheck, ArrowUpRight } from 'lucide-react';

import { Link, redirect } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { SITE, whatsappLink } from '@/lib/site';
import { getListedCars, carImageUrl } from '@/lib/cars';
import { carTitle } from '@/lib/car-i18n';
import { formatLongDate, formatNumber, formatPrice } from '@/lib/format';
import { canBuyHt, formatSiret, parisToday } from '@/lib/pro';
import { getProSession, getVisibleProPrices } from '@/lib/server/pro-session';
import { PageHero } from '@/components/PageHero';
import { ProLogoutButton } from '@/components/pro/ProLogoutButton';
import { FranchiseUpload } from '@/components/pro/FranchiseUpload';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'pro' });
  return { title: `${t('accountTitle')} — ${SITE.name}`, robots: { index: false, follow: false } };
}

export default async function ProAccountPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const loc = locale as Locale;
  const [t, session] = await Promise.all([getTranslations('pro'), getProSession()]);

  if (session.kind === 'anonymous') {
    redirect({ href: '/pro/connexion', locale: loc });
    return null;
  }

  if (session.kind === 'no_account') {
    return (
      <>
        <PageHero eyebrow={t('eyebrow')} title={t('accountTitle')} />
        <section className="container-x py-16">
          <div className="glass mx-auto max-w-xl space-y-5 rounded-3xl p-8 text-center">
            <p className="text-muted">{t('notPro')}</p>
            <div className="flex flex-wrap justify-center gap-3">
              <Link href="/pro/inscription" className="btn-primary text-sm">{t('ctaSignup')}</Link>
              <ProLogoutButton />
            </div>
          </div>
        </section>
      </>
    );
  }

  const { pro } = session;
  const approved = pro.status === 'approuve';
  const ht = canBuyHt(pro);
  const expired = pro.franchise_valid_until != null && pro.franchise_valid_until < parisToday();
  const [cars, prices] = approved
    ? await Promise.all([getListedCars(), getVisibleProPrices()])
    : [[], new Map()];
  // Cars with a pro price first.
  const sorted = [...cars].sort((a, b) => Number(prices.has(b.id)) - Number(prices.has(a.id)));
  const wa = whatsappLink();

  const StatusIcon = approved ? ShieldCheck : pro.status === 'en_attente' ? Clock : ShieldAlert;

  return (
    <>
      <PageHero eyebrow={t('accountTitle')} title={t('hello', { name: pro.manager_first_name })}>
        <div className="animate-fade-up mt-6 flex flex-wrap items-center gap-3" style={{ animationDelay: '0.2s' }}>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 px-4 py-2 text-sm text-ink">
            <Briefcase className="h-4 w-4 text-accent" aria-hidden />
            {pro.company_name} · <span dir="ltr">SIRET {formatSiret(pro.siret)}</span>
          </span>
          <ProLogoutButton />
        </div>
      </PageHero>

      <section className="container-x grid gap-6 py-12 lg:grid-cols-2">
        <div
          className={`rounded-3xl border p-6 sm:p-7 ${
            approved
              ? 'border-emerald-400/30 bg-emerald-500/[0.06]'
              : pro.status === 'en_attente'
                ? 'border-sky-400/30 bg-sky-500/[0.06]'
                : 'border-red-400/30 bg-red-500/[0.06]'
          }`}
        >
          <p className="flex items-center gap-2 font-display text-lg font-semibold text-white">
            <StatusIcon className="h-5 w-5" aria-hidden /> {t(`status.${pro.status}`)}
          </p>
          {!approved && <p className="mt-2 text-sm leading-relaxed text-muted">{t(`status.${pro.status}Text`)}</p>}
          {pro.status === 'refuse' && pro.rejection_reason && (
            <p className="mt-2 text-sm text-ink">{t('reason', { reason: pro.rejection_reason })}</p>
          )}
          {!approved && wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-ghost mt-4 text-sm">
              {t('contactCar')}
            </a>
          )}
        </div>

        {pro.status !== 'refuse' && pro.status !== 'suspendu' && (
          <div className="rounded-3xl border border-white/[0.08] bg-surface p-6 sm:p-7">
            <p className="flex items-center gap-2 font-display text-lg font-semibold text-white">
              <Receipt className="h-5 w-5 text-accent" aria-hidden /> {t('htTitle')}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {ht
                ? t('htOn', { date: formatLongDate(pro.franchise_valid_until!, loc) })
                : expired
                  ? t('htExpired', { date: formatLongDate(pro.franchise_valid_until!, loc) })
                  : pro.franchise_path && pro.franchise_uploaded_at
                    ? t('htPending', { date: formatLongDate(pro.franchise_uploaded_at.slice(0, 10), loc) })
                    : t('htOff')}
            </p>
            {!ht && <p className="mt-2 text-xs leading-relaxed text-muted">{t('htText')}</p>}
            <FranchiseUpload />
          </div>
        )}
      </section>

      {approved && (
        <section className="container-x pb-20">
          <h2 className="font-display text-2xl font-semibold text-white">{t('catalogueTitle')}</h2>
          {sorted.length === 0 ? (
            <p className="mt-6 text-muted">{t('catalogueEmpty')}</p>
          ) : (
            <ul className="mt-6 divide-y divide-white/[0.06] overflow-hidden rounded-3xl border border-white/[0.08] bg-surface">
              {sorted.map((car) => {
                const price = prices.get(car.id);
                const title = carTitle(car, loc);
                const photo = car.images[0];
                const proShown = price && (ht && price.price_ht != null ? price.price_ht : price.price_eur);
                return (
                  <li key={car.id}>
                    <Link
                      href={`/voitures/${car.slug}`}
                      className="group flex flex-wrap items-center gap-4 p-4 transition-colors hover:bg-white/[0.03] sm:flex-nowrap sm:p-5"
                    >
                      <span className="relative h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-canvas">
                        {photo && (
                          <Image src={carImageUrl(photo)} alt="" fill sizes="96px" quality={68} className="object-cover" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-white group-hover:text-accent">{title}</span>
                        <span className="block text-xs text-muted">
                          {car.year} · {formatNumber(car.mileage_km, loc)} km
                        </span>
                      </span>
                      <span className="text-end">
                        <span className="block text-xs text-muted">{t('publicPrice')}</span>
                        <span className="block text-sm text-white/70">{formatPrice(car.price_eur, loc)} {t('ttc')}</span>
                      </span>
                      <span className="min-w-[9rem] text-end">
                        {price && proShown ? (
                          <>
                            <span className="block text-xs text-sky-300">
                              {t('proPrice')} {ht && price.price_ht != null ? t('ht') : t('ttc')}
                            </span>
                            <span className="font-display block text-xl font-semibold text-sky-200">
                              {formatPrice(proShown, loc)}
                            </span>
                            {car.price_eur > price.price_eur && (
                              <span className="block text-[11px] font-medium text-emerald-300">
                                {t('saving', { amount: formatPrice(car.price_eur - price.price_eur, loc) })} ({t('ttc')})
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-sm text-muted">{t('onRequest')}</span>
                        )}
                      </span>
                      <ArrowUpRight className="hidden h-4 w-4 text-muted sm:block rtl:-scale-x-100" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </>
  );
}
