'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, LogIn } from 'lucide-react';

import { Link, useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';

export function ProLoginForm() {
  const t = useTranslations('pro');
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const fd = new FormData(e.currentTarget);
    const { error: signInError } = await createClient().auth.signInWithPassword({
      email: String(fd.get('email') ?? '').trim().toLowerCase(),
      password: String(fd.get('password') ?? ''),
    });
    if (signInError) {
      setError(t('loginError'));
      setPending(false);
      return;
    }
    router.push('/pro/compte');
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-white">{t('email')}</span>
        <input name="email" type="email" required autoComplete="email" className="field" dir="ltr" />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-white">{t('password')}</span>
        <input name="password" type="password" required autoComplete="current-password" className="field" dir="ltr" />
      </label>
      {error && (
        <p role="alert" className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn-primary w-full cursor-pointer disabled:opacity-60">
        {pending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <LogIn className="h-4 w-4 rtl:-scale-x-100" aria-hidden />}
        {t('loginSubmit')}
      </button>
      <p className="text-xs leading-relaxed text-muted">
        {t.rich('forgot', {
          link: (chunks) => (
            <Link href="/contact" className="underline underline-offset-2 hover:text-accent">
              {chunks}
            </Link>
          ),
        })}
      </p>
      <p className="border-t border-white/[0.07] pt-4 text-center text-sm text-muted">
        {t('noAccount')}{' '}
        <Link href="/pro/inscription" className="font-medium text-accent underline-offset-2 hover:underline">
          {t('ctaSignup')}
        </Link>
      </p>
    </form>
  );
}
