'use client';

import { useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Search } from 'lucide-react';

import { useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { FUEL_TYPES } from '@/lib/types';
import { formatPrice } from '@/lib/format';

const BUDGETS = [10000, 15000, 20000, 25000, 30000, 40000, 50000];

/** Home search bar: sends the chosen filters to /voitures as query params. */
export function QuickSearch({ makes }: { makes: string[] }) {
  const t = useTranslations('cars');
  const th = useTranslations('home');
  const tf = useTranslations('fuel');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [values, setValues] = useState({ make: '', fuel: '', maxPrice: '', condition: '' });

  const set = (key: keyof typeof values) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  function submit(e: FormEvent) {
    e.preventDefault();
    const query = Object.fromEntries(Object.entries(values).filter(([, v]) => v));
    router.push({ pathname: '/voitures', query });
  }

  return (
    <form
      onSubmit={submit}
      role="search"
      aria-label={th('quickSearchTitle')}
      className="glass grid gap-3 rounded-2xl p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]"
    >
      <label className="block">
        <span className="sr-only">{t('make')}</span>
        <select value={values.make} onChange={set('make')} className="field">
          <option value="">{t('allMakes')}</option>
          {makes.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="sr-only">{t('fuel')}</span>
        <select value={values.fuel} onChange={set('fuel')} className="field">
          <option value="">{t('allFuels')}</option>
          {FUEL_TYPES.map((f) => (
            <option key={f} value={f}>{tf(f)}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="sr-only">{t('maxPrice')}</span>
        <select value={values.maxPrice} onChange={set('maxPrice')} className="field">
          <option value="">{t('anyBudget')}</option>
          {BUDGETS.map((b) => (
            <option key={b} value={String(b)}>{t('upTo', { price: formatPrice(b, locale) })}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="sr-only">{t('conditionLabel')}</span>
        <select value={values.condition} onChange={set('condition')} className="field">
          <option value="">{t('conditionAll')}</option>
          <option value="neuf">{t('condition.neuf')}</option>
          <option value="occasion">{t('condition.occasion')}</option>
        </select>
      </label>
      <button type="submit" className="btn-primary sm:col-span-2 lg:col-span-1">
        <Search className="h-4 w-4" aria-hidden />
        {th('quickSearchCta')}
      </button>
    </form>
  );
}
