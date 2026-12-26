import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import {
  ArrowRight,
  Calculator,
  CalendarClock,
  Car,
  FileCheck2,
  Landmark,
  MessageCircle,
  Percent,
  Ship,
  Truck,
  Wallet,
} from 'lucide-react';

import { Link } from '@/i18n/navigation';
import { PURCHASE_TERMS, SITE, whatsappLink } from '@/lib/site';
import { pageMeta } from '@/lib/seo';
import { formatPrice } from '@/lib/format';
import type { Locale } from '@/i18n/routing';
import { getCustomsSettings } from '@/lib/cars';
import { breadcrumbSchema, faqSchema } from '@/lib/structured-data';
import { PageHero } from '@/components/PageHero';
import { SectionHeading } from '@/components/SectionHeading';
import { SpotlightCard } from '@/components/SpotlightCard';
import { FadeIn } from '@/components/FadeIn';
import { Faq } from '@/components/Faq';
import { JsonLd } from '@/components/JsonLd';

export const revalidate = 86400;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'process' });
  return pageMeta(locale, '/demarche', `${t('metaTitle')} — ${SITE.name}`, t('metaDescription'));
}

export default async function ProcessPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const loc = locale as Locale;
  const [t, customs] = await Promise.all([getTranslations('process'), getCustomsSettings()]);

  const terms = {
    deposit: PURCHASE_TERMS.depositPercent,
    days: PURCHASE_TERMS.balanceDays,
  };

  const steps = [
    { icon: Car, title: t('step1Title'), desc: t('step1Desc') },
    { icon: Percent, title: t('step2Title', terms), desc: t('step2Desc', terms) },
    { icon: Wallet, title: t('step3Title', terms), desc: t('step3Desc', terms) },
    { icon: FileCheck2, title: t('step4Title'), desc: t('step4Desc') },
    { icon: Ship, title: t('step5Title'), desc: t('step5Desc') },
  ];

  const payment = [
    { icon: Percent, value: `${terms.deposit} %`, label: t('payDeposit') },
    { icon: CalendarClock, value: t('payDaysValue', terms), label: t('payBalance') },
    { icon: Landmark, value: t('payTransferValue'), label: t('payTransfer') },
  ];

  const offers = [
    {
      key: 'cargo',
      icon: Ship,
      price: customs.delivery_cargo_eur,
      title: t('cargoTitle'),
      tag: t('cargoTag'),
      points: [t('cargoP1'), t('cargoP2'), t('cargoP3')],
    },
    {
      key: 'convoy',
      icon: Truck,
      price: customs.delivery_convoy_eur,
      title: t('convoyTitle'),
      tag: t('convoyTag'),
      points: [t('convoyP1'), t('convoyP2'), t('convoyP3')],
    },
  ].filter((o) => o.price > 0);

  const faq = [1, 2, 3, 4, 5].map((i) => ({
    q: t(`faq${i}Q` as 'faq1Q', terms),
    a: t(`faq${i}A` as 'faq1A', terms),
  }));

  const wa = whatsappLink(t('whatsappMsg'));

  return (
    <>
      <JsonLd
        data={breadcrumbSchema([
          { name: SITE.name, url: SITE.url },
          { name: t('title'), url: `${SITE.url}/demarche` },
        ])}
      />
      <JsonLd data={faqSchema(faq)} />

      <PageHero eyebrow={t('eyebrow')} title={t('title')} subtitle={t('lead')}>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/voitures" className="btn-primary">
            {t('ctaStock')}
            <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
          </Link>
          {offers.length > 0 && (
            <a href="#livraison" className="btn-ghost">
              <Ship className="h-4 w-4" aria-hidden />
              {t('ctaDelivery')}
            </a>
          )}
        </div>
      </PageHero>

      {/* Steps */}
      <section className="container-x py-20">
        <SectionHeading eyebrow={t('stepsEyebrow')} title={t('stepsTitle')} />
        <ol className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-5">
          {steps.map((s, i) => (
            <FadeIn key={s.title} delay={i * 0.06} className="h-full">
              <li className="h-full list-none">
                <SpotlightCard className="h-full">
                  <div className="flex items-center justify-between">
                    <span className="grid h-11 w-11 place-items-center rounded-xl border border-accent/25 bg-accent/10 text-accent">
                      <s.icon className="h-5 w-5" aria-hidden />
                    </span>
                    <span className="font-display text-3xl font-semibold text-white/15" aria-hidden>
                      {String(i + 1).padStart(2, '0')}
                    </span>
                  </div>
                  <h3 className="font-display mt-5 text-lg font-semibold leading-snug text-white">
                    <span className="sr-only">{i + 1}. </span>
                    {s.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{s.desc}</p>
                </SpotlightCard>
              </li>
            </FadeIn>
          ))}
        </ol>
      </section>

      {/* Payment terms */}
      <section className="container-x pb-20">
        <FadeIn>
          <div className="rounded-3xl border border-white/[0.07] bg-surface p-7 sm:p-10">
            <h2 className="font-display text-2xl font-semibold text-white sm:text-3xl">{t('payTitle')}</h2>
            <p className="mt-2 max-w-2xl text-muted">{t('payLead')}</p>
            <div className="mt-8 grid gap-4 sm:grid-cols-3">
              {payment.map((p) => (
                <div key={p.label} className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-5">
                  <p.icon className="h-5 w-5 text-accent" aria-hidden />
                  <p className="font-display mt-4 text-2xl font-semibold text-white">{p.value}</p>
                  <p className="mt-1 text-sm text-muted">{p.label}</p>
                </div>
              ))}
            </div>
            <p className="mt-6 text-xs leading-relaxed text-muted">{t('payNote')}</p>
          </div>
        </FadeIn>
      </section>

      {/* Delivery offers */}
      {offers.length > 0 && (
        <section id="livraison" className="scroll-mt-24 border-y border-white/[0.06] bg-surface/60 py-20">
          <div className="container-x">
            <SectionHeading eyebrow={t('deliveryEyebrow')} title={t('deliveryTitle')} subtitle={t('deliveryLead')} />
            <div className="mt-12 grid gap-6 md:grid-cols-2">
              {offers.map((o, i) => (
                <FadeIn key={o.key} delay={i * 0.08} className="h-full">
                  <div className="flex h-full flex-col rounded-3xl border border-white/[0.08] bg-surface p-7 sm:p-8">
                    <div className="flex items-start justify-between gap-4">
                      <span className="grid h-12 w-12 place-items-center rounded-xl border border-accent/25 bg-accent/10 text-accent">
                        <o.icon className="h-5 w-5" aria-hidden />
                      </span>
                      <span className="rounded-full bg-white/[0.06] px-3 py-1 text-xs font-semibold text-white">{o.tag}</span>
                    </div>
                    <h3 className="font-display mt-6 text-2xl font-semibold text-white">{o.title}</h3>
                    <p className="mt-2">
                      <span className="font-display text-4xl font-semibold text-accent">{formatPrice(o.price, loc)}</span>
                      <span className="ms-2 text-sm text-muted">{t('perVehicle')}</span>
                    </p>
                    <ul className="mt-6 space-y-2.5 text-sm text-ink/90">
                      {o.points.map((p) => (
                        <li key={p} className="flex gap-2.5">
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
                          {p}
                        </li>
                      ))}
                    </ul>
                  </div>
                </FadeIn>
              ))}
            </div>
            <p className="mt-6 text-sm leading-relaxed text-muted">{t('deliveryNote')}</p>
            <Link href="/simulateur-dedouanement" className="btn-ghost mt-6 text-sm">
              <Calculator className="h-4 w-4" aria-hidden />
              {t('ctaSimulator')}
            </Link>
          </div>
        </section>
      )}

      {/* FAQ */}
      <section className="container-x py-20">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <SectionHeading eyebrow={t('faqEyebrow')} title={t('faqTitle')} />
          </div>
          <FadeIn>
            <Faq items={faq} />
          </FadeIn>
        </div>
      </section>

      {/* CTA */}
      <section className="container-x pb-10">
        <FadeIn>
          <div className="rounded-3xl border border-accent/20 bg-linear-to-br from-accent/[0.08] to-surface p-7 sm:p-10">
            <h2 className="font-display text-2xl font-semibold text-white sm:text-3xl">{t('ctaTitle')}</h2>
            <p className="mt-2 max-w-2xl text-muted">{t('ctaText')}</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              {wa && (
                <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-primary">
                  <MessageCircle className="h-4 w-4" aria-hidden />
                  {t('ctaWhatsapp')}
                </a>
              )}
              <Link href="/contact" className="btn-ghost">
                {t('ctaContact')}
              </Link>
            </div>
          </div>
        </FadeIn>
      </section>
    </>
  );
}
