import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { BadgePercent, FileCheck2, IdCard, Receipt, ShieldCheck, Ship, FileText, LogIn, UserPlus } from 'lucide-react';

import { Link } from '@/i18n/navigation';
import { SITE } from '@/lib/site';
import { pageMeta } from '@/lib/seo';
import { PageHero } from '@/components/PageHero';
import { FadeIn } from '@/components/FadeIn';
import { SectionHeading } from '@/components/SectionHeading';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'pro' });
  return pageMeta(locale, '/pro', `${t('metaTitle')} — ${SITE.name}`, t('metaDescription'));
}

export default async function ProLandingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('pro');

  const benefits = [
    { icon: BadgePercent, title: t('b1Title'), text: t('b1Text') },
    { icon: ShieldCheck, title: t('b2Title'), text: t('b2Text') },
    { icon: Receipt, title: t('b3Title'), text: t('b3Text') },
    { icon: Ship, title: t('b4Title'), text: t('b4Text') },
  ];
  const steps = [
    { title: t('step1Title'), text: t('step1Text') },
    { title: t('step2Title'), text: t('step2Text') },
    { title: t('step3Title'), text: t('step3Text') },
  ];
  const docs = [
    { icon: FileText, text: t('docsKbis') },
    { icon: IdCard, text: t('docsId') },
    { icon: FileCheck2, text: t('docsFranchise') },
  ];

  return (
    <>
      <PageHero eyebrow={t('eyebrow')} title={t('title')} subtitle={t('subtitle')}>
        <div className="animate-fade-up mt-8 flex flex-wrap gap-3" style={{ animationDelay: '0.24s' }}>
          <Link href="/pro/inscription" className="btn-primary">
            <UserPlus className="h-4 w-4" aria-hidden /> {t('ctaSignup')}
          </Link>
          <Link href="/pro/compte" className="btn-ghost">
            <LogIn className="h-4 w-4 rtl:-scale-x-100" aria-hidden /> {t('ctaLogin')}
          </Link>
        </div>
      </PageHero>

      <section className="container-x py-20">
        <SectionHeading title={t('benefitsTitle')} />
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {benefits.map((b, i) => (
            <FadeIn key={b.title} delay={i * 0.06}>
              <div className="h-full rounded-3xl border border-white/[0.07] bg-surface p-6">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-accent/10 text-accent">
                  <b.icon className="h-5 w-5" aria-hidden />
                </span>
                <h3 className="font-display mt-5 text-lg font-semibold text-white">{b.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{b.text}</p>
              </div>
            </FadeIn>
          ))}
        </div>
      </section>

      <section className="border-y border-white/[0.06] bg-surface/60 py-20">
        <div className="container-x grid gap-12 lg:grid-cols-2">
          <div>
            <SectionHeading title={t('stepsTitle')} />
            <ol className="mt-8 space-y-6">
              {steps.map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span className="font-display grid h-10 w-10 shrink-0 place-items-center rounded-full border border-accent/40 text-lg font-semibold text-accent">
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-semibold text-white">{s.title}</p>
                    <p className="mt-1 text-sm leading-relaxed text-muted">{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <SectionHeading title={t('docsTitle')} />
            <ul className="mt-8 space-y-3">
              {docs.map((d) => (
                <li key={d.text} className="flex items-start gap-3 rounded-2xl border border-white/[0.07] bg-surface p-4">
                  <d.icon className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden />
                  <span className="text-sm text-ink">{d.text}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs leading-relaxed text-muted">{t('docsNote')}</p>
          </div>
        </div>
      </section>

      <section className="container-x py-20">
        <FadeIn>
          <div className="rounded-3xl border border-accent/25 bg-accent/[0.06] p-8 sm:p-10">
            <div className="flex items-start gap-4">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-accent/15 text-accent">
                <Receipt className="h-6 w-6" aria-hidden />
              </span>
              <div>
                <h2 className="font-display text-2xl font-semibold text-white">{t('htTitle')}</h2>
                <p className="mt-3 max-w-3xl leading-relaxed text-ink/90">{t('htText')}</p>
                <p className="mt-3 text-sm text-muted">{t('htNote')}</p>
              </div>
            </div>
          </div>
        </FadeIn>
        <div className="mt-12 flex flex-wrap justify-center gap-3">
          <Link href="/pro/inscription" className="btn-primary">
            <UserPlus className="h-4 w-4" aria-hidden /> {t('ctaSignup')}
          </Link>
          <Link href="/pro/compte" className="btn-ghost">
            <LogIn className="h-4 w-4 rtl:-scale-x-100" aria-hidden /> {t('ctaAccount')}
          </Link>
        </div>
      </section>
    </>
  );
}
