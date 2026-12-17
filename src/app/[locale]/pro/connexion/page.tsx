import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { SITE } from '@/lib/site';
import { pageMeta } from '@/lib/seo';
import { PageHero } from '@/components/PageHero';
import { ProLoginForm } from '@/components/pro/ProLoginForm';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'pro' });
  return {
    ...pageMeta(locale, '/pro/connexion', `${t('loginTitle')} — ${SITE.name}`, t('loginSubtitle')),
    robots: { index: false, follow: true },
  };
}

export default async function ProLoginPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('pro');

  return (
    <>
      <PageHero eyebrow={t('eyebrow')} title={t('loginTitle')} subtitle={t('loginSubtitle')} />
      <section className="container-x py-16">
        <div className="glass mx-auto max-w-md rounded-3xl p-6 sm:p-8">
          <ProLoginForm />
        </div>
      </section>
    </>
  );
}
