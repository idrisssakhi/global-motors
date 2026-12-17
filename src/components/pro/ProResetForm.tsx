'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { CheckCircle2, KeyRound, Loader2 } from 'lucide-react';

import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';

/**
 * Password reset from a link generated in the admin (no mail server: the
 * admin sends it by WhatsApp or e-mail). The one-time token opens a session,
 * then the pro picks a new password.
 */
export function ProResetForm() {
  const t = useTranslations('pro');
  const [state, setState] = useState<'checking' | 'ready' | 'invalid' | 'done'>('checking');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    // Strict mode runs effects twice; the token is single-use.
    if (started.current) return;
    started.current = true;
    const tokenHash = new URLSearchParams(window.location.search).get('token_hash');
    if (!tokenHash) {
      setState('invalid');
      return;
    }
    createClient()
      .auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
      .then(({ error: otpError }) => {
        // Drop the token from the address bar once used.
        window.history.replaceState(null, '', window.location.pathname);
        setState(otpError ? 'invalid' : 'ready');
      });
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const password = String(new FormData(e.currentTarget).get('password') ?? '');
    if (password.length < 10 || password.length > 72) {
      setError(t('errors.password'));
      return;
    }
    setPending(true);
    const { error: updateError } = await createClient().auth.updateUser({ password });
    setPending(false);
    if (updateError) setError(t('resetError'));
    else setState('done');
  }

  if (state === 'checking') {
    return (
      <p className="flex items-center gap-2 text-sm text-muted" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t('resetChecking')}
      </p>
    );
  }
  if (state === 'invalid') {
    return (
      <div className="space-y-4">
        <p role="alert" className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {t('resetInvalid')}
        </p>
        <Link href="/contact" className="btn-ghost text-sm">
          {t('contactCar')}
        </Link>
      </div>
    );
  }
  if (state === 'done') {
    return (
      <div className="space-y-4" role="status">
        <p className="flex items-center gap-2 text-sm text-emerald-300">
          <CheckCircle2 className="h-5 w-5" aria-hidden /> {t('resetDone')}
        </p>
        <Link href="/pro/compte" className="btn-primary text-sm">
          {t('backToAccount')}
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-white">{t('password')}</span>
        <input name="password" type="password" required minLength={10} maxLength={72} autoComplete="new-password" className="field" dir="ltr" />
        <span className="mt-1 block text-xs text-muted">{t('passwordHint')}</span>
      </label>
      {error && (
        <p role="alert" className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn-primary w-full cursor-pointer disabled:opacity-60">
        {pending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <KeyRound className="h-4 w-4" aria-hidden />}
        {t('resetSubmit')}
      </button>
    </form>
  );
}
