import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { SITE } from '@/lib/site';
import { pageMeta } from '@/lib/seo';
import { PageHero } from '@/components/PageHero';
import { ProSignupForm } from '@/components/pro/ProSignupForm';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'pro' });
  return pageMeta(locale, '/pro/inscription', `${t('signupTitle')} — ${SITE.name}`, t('signupSubtitle'));
}

export default async function ProSignupPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('pro');

  return (
    <>
      <PageHero eyebrow={t('eyebrow')} title={t('signupTitle')} subtitle={t('signupSubtitle')} />
      <section className="container-x py-16">
        <div className="glass mx-auto max-w-3xl rounded-3xl p-6 sm:p-10">
          <ProSignupForm />
        </div>
      </section>
    </>
  );
}
