'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AlertTriangle, CheckCircle2, Loader2, Send, Upload } from 'lucide-react';

import { Link, useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { digitsOnly, isValidSiret, PRO_DOC_ACCEPT, PRO_DOC_MAX_BYTES } from '@/lib/pro';
import { PhoneField } from '@/components/PhoneField';

type SiretState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'ok'; name: string; naf: string | null; automotive: boolean }
  | { kind: 'closed' | 'unknown' | 'invalid' | 'unavailable' };

function FileField({
  name,
  label,
  hint,
  required,
}: {
  name: string;
  label: string;
  hint: string;
  required?: boolean;
}) {
  const [fileName, setFileName] = useState<string | null>(null);
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-white">
        {label} {required && <span aria-hidden className="text-accent">*</span>}
      </span>
      <span className="field flex cursor-pointer items-center gap-3 focus-within:border-accent">
        <Upload className="h-4 w-4 shrink-0 text-accent" aria-hidden />
        <span className={`min-w-0 flex-1 truncate text-sm ${fileName ? 'text-white' : 'text-muted'}`}>
          {fileName ?? hint}
        </span>
        <input
          type="file"
          name={name}
          accept={PRO_DOC_ACCEPT}
          required={required}
          className="sr-only"
          onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)}
        />
      </span>
    </label>
  );
}

export function ProSignupForm() {
  const t = useTranslations('pro');
  const locale = useLocale();
  const router = useRouter();
  const [siret, setSiret] = useState('');
  const [company, setCompany] = useState('');
  const [check, setCheck] = useState<SiretState>({ kind: 'idle' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const lastChecked = useRef('');

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  async function lookup(value: string) {
    const digits = digitsOnly(value);
    if (digits === lastChecked.current) return;
    lastChecked.current = digits;
    if (digits.length === 0) return setCheck({ kind: 'idle' });
    if (!isValidSiret(digits)) return setCheck({ kind: 'invalid' });
    setCheck({ kind: 'checking' });
    try {
      const res = await fetch(`/api/pro/siret?siret=${digits}`);
      const json = (await res.json()) as {
        status: 'ok' | 'closed' | 'not_found' | 'unavailable' | 'invalid';
        name?: string;
        naf?: string | null;
        automotive?: boolean;
      };
      if (json.status === 'ok') {
        setCheck({ kind: 'ok', name: json.name ?? '', naf: json.naf ?? null, automotive: Boolean(json.automotive) });
        setCompany((c) => c || json.name || '');
      } else if (json.status === 'not_found') {
        setCheck({ kind: 'unknown' });
      } else {
        setCheck({ kind: json.status });
      }
    } catch {
      setCheck({ kind: 'unavailable' });
    }
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = e.currentTarget;
    const fd = new FormData(form);

    for (const key of ['kbis', 'id_front', 'id_back', 'franchise']) {
      const file = fd.get(key);
      if (file instanceof File && file.size > PRO_DOC_MAX_BYTES) {
        setError(t('errors.doc_too_large'));
        return;
      }
    }
    fd.set('siret', digitsOnly(siret));
    fd.set('locale', locale);

    setPending(true);
    try {
      const res = await fetch('/api/pro/signup', { method: 'POST', body: fd });
      const json = (await res.json().catch(() => ({ ok: false, error: 'failed' }))) as { ok: boolean; error?: string };
      if (!json.ok) {
        const key = `errors.${json.error ?? 'failed'}`;
        setError(t.has(key) ? t(key) : t('errors.failed'));
        setPending(false);
        return;
      }
      // Sign in right away so the pro lands on their (pending) account.
      const { error: signInError } = await createClient().auth.signInWithPassword({
        email: String(fd.get('email') ?? '').trim().toLowerCase(),
        password: String(fd.get('password') ?? ''),
      });
      if (!signInError) {
        router.push('/pro/compte');
        router.refresh();
        return;
      }
      setDone(true);
    } catch {
      setError(t('errors.failed'));
    }
    setPending(false);
  }

  if (done) {
    return (
      <div ref={doneRef} tabIndex={-1} role="status" className="flex flex-col items-center py-10 text-center outline-none">
        <span className="grid h-16 w-16 place-items-center rounded-full bg-accent/15 text-accent">
          <CheckCircle2 className="h-8 w-8" aria-hidden />
        </span>
        <p className="font-display mt-5 text-xl font-semibold text-white">{t('successTitle')}</p>
        <p className="mt-2 max-w-md text-sm text-muted">{t('successText')}</p>
        <Link href="/pro/connexion" className="btn-primary mt-6">
          {t('ctaLogin')}
        </Link>
      </div>
    );
  }

  const legend = 'font-display text-lg font-semibold text-white';
  const lbl = 'mb-1.5 block text-sm font-medium text-white';
  const req = <span aria-hidden className="text-accent">*</span>;

  return (
    <form onSubmit={onSubmit} className="space-y-10">
      <fieldset className="space-y-4">
        <legend className={legend}>{t('sectionCompany')}</legend>
        <label className="block">
          <span className={lbl}>
            {t('siret')} {req}
          </span>
          <input
            name="siret_display"
            value={siret}
            onChange={(e) => setSiret(e.target.value)}
            onBlur={(e) => void lookup(e.target.value)}
            required
            inputMode="numeric"
            autoComplete="off"
            maxLength={20}
            pattern="[0-9 ]{14,20}"
            className="field"
            dir="ltr"
            aria-describedby="siret-status"
          />
          <span id="siret-status" className="mt-1 block text-xs" aria-live="polite">
            {check.kind === 'idle' && <span className="text-muted">{t('siretHint')}</span>}
            {check.kind === 'checking' && (
              <span className="inline-flex items-center gap-1.5 text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> {t('siretChecking')}
              </span>
            )}
            {check.kind === 'ok' && (
              <>
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> {t('siretOk', { name: check.name })}
                </span>
                {!check.automotive && check.naf && (
                  <span className="mt-1 block text-amber-300">{t('siretNotAuto', { naf: check.naf })}</span>
                )}
              </>
            )}
            {(check.kind === 'closed' || check.kind === 'unknown' || check.kind === 'invalid') && (
              <span className="inline-flex items-center gap-1.5 text-red-300">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                {t(check.kind === 'closed' ? 'siretClosed' : check.kind === 'unknown' ? 'siretUnknown' : 'siretInvalid')}
              </span>
            )}
            {check.kind === 'unavailable' && <span className="text-amber-300">{t('siretUnavailable')}</span>}
          </span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={lbl}>
              {t('companyName')} {req}
            </span>
            <input
              name="company_name"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              required
              minLength={2}
              maxLength={200}
              autoComplete="organization"
              className="field"
            />
          </label>
          <label className="block">
            <span className={lbl}>{t('vatNumber')}</span>
            <input name="vat_number" maxLength={20} className="field" dir="ltr" placeholder="FR00123456789" />
          </label>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className={legend}>{t('sectionManager')}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={lbl}>
              {t('firstName')} {req}
            </span>
            <input name="first_name" required maxLength={80} autoComplete="given-name" className="field" />
          </label>
          <label className="block">
            <span className={lbl}>
              {t('lastName')} {req}
            </span>
            <input name="last_name" required maxLength={80} autoComplete="family-name" className="field" />
          </label>
          <label className="block">
            <span className={lbl}>
              {t('email')} {req}
            </span>
            <input name="email" type="email" required maxLength={200} autoComplete="email" className="field" dir="ltr" />
          </label>
          <PhoneField defaultIso="FR" />
          <label className="block sm:col-span-2">
            <span className={lbl}>
              {t('password')} {req}
            </span>
            <input
              name="password"
              type="password"
              required
              minLength={10}
              maxLength={72}
              autoComplete="new-password"
              className="field"
              dir="ltr"
              aria-describedby="password-hint"
            />
            <span id="password-hint" className="mt-1 block text-xs text-muted">
              {t('passwordHint')}
            </span>
          </label>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className={legend}>{t('sectionDocs')}</legend>
        <FileField name="kbis" label={t('kbis')} hint={t('fileHint')} required />
        <div className="grid gap-4 sm:grid-cols-2">
          <FileField name="id_front" label={t('idFront')} hint={t('fileHint')} required />
          <FileField name="id_back" label={t('idBack')} hint={t('fileHint')} />
        </div>
        <div className="rounded-2xl border border-accent/25 bg-accent/[0.06] p-4">
          <FileField name="franchise" label={t('franchise')} hint={t('fileHint')} />
          <p className="mt-2 text-xs leading-relaxed text-muted">
            <strong className="font-semibold text-white">{t('htTitle')}.</strong> {t('htText')}
          </p>
        </div>
        <p className="text-xs text-muted">{t('docsNote')}</p>
      </fieldset>

      {/* Honeypot */}
      <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />

      <label className="flex items-start gap-3 text-sm text-muted">
        <input type="checkbox" name="terms" required className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-accent-600)]" />
        <span>
          {t.rich('terms', {
            terms: (chunks) => (
              <Link href="/conditions-utilisation" className="underline underline-offset-2 hover:text-accent">
                {chunks}
              </Link>
            ),
            privacy: (chunks) => (
              <Link href="/confidentialite" className="underline underline-offset-2 hover:text-accent">
                {chunks}
              </Link>
            ),
          })}
        </span>
      </label>

      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300 outline-none">
          {error}
        </p>
      )}

      <button type="submit" disabled={pending} className="btn-primary w-full cursor-pointer disabled:opacity-60">
        {pending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Send className="h-4 w-4 rtl:-scale-x-100" aria-hidden />}
        {pending ? t('submitting') : t('submit')}
      </button>
      <p className="text-center text-sm text-muted">
        {t('haveAccount')}{' '}
        <Link href="/pro/connexion" className="font-medium text-accent underline-offset-2 hover:underline">
          {t('ctaLogin')}
        </Link>
      </p>
    </form>
  );
}
