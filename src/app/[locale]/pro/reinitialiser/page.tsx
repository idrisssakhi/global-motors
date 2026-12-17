import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { SITE } from '@/lib/site';
import { PageHero } from '@/components/PageHero';
import { ProResetForm } from '@/components/pro/ProResetForm';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'pro' });
  return { title: `${t('resetTitle')} — ${SITE.name}`, robots: { index: false, follow: false } };
}

export default async function ProResetPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('pro');

  return (
    <>
      <PageHero eyebrow={t('eyebrow')} title={t('resetTitle')} />
      <section className="container-x py-16">
        <div className="glass mx-auto max-w-md rounded-3xl p-6 sm:p-8">
          <ProResetForm />
        </div>
      </section>
    </>
  );
}
