'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Upload } from 'lucide-react';

import { useRouter } from '@/i18n/navigation';
import { PRO_DOC_ACCEPT, PRO_DOC_MAX_BYTES } from '@/lib/pro';

/** Lets a signed-in pro send a (new) attestation d'achat en franchise de TVA. */
export function FranchiseUpload() {
  const t = useTranslations('pro');
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function send() {
    if (!file) return;
    if (file.size > PRO_DOC_MAX_BYTES) {
      setMessage({ ok: false, text: t('franchiseError') });
      return;
    }
    setPending(true);
    setMessage(null);
    const fd = new FormData();
    fd.set('franchise', file);
    const res = await fetch('/api/pro/franchise', { method: 'POST', body: fd }).catch(() => null);
    const json = res ? ((await res.json().catch(() => ({}))) as { ok?: boolean }) : {};
    setPending(false);
    if (json.ok) {
      setFile(null);
      setMessage({ ok: true, text: t('franchiseSent') });
      router.refresh();
    } else {
      setMessage({ ok: false, text: t('franchiseError') });
    }
  }

  return (
    <div className="mt-4">
      <p className="text-sm font-medium text-white">{t('franchiseUpload')}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <label className="field flex min-w-0 flex-1 cursor-pointer items-center gap-3 focus-within:border-accent">
          <Upload className="h-4 w-4 shrink-0 text-accent" aria-hidden />
          <span className={`min-w-0 flex-1 truncate text-sm ${file ? 'text-white' : 'text-muted'}`}>
            {file?.name ?? t('fileHint')}
          </span>
          <input
            type="file"
            accept={PRO_DOC_ACCEPT}
            className="sr-only"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <button type="button" onClick={send} disabled={!file || pending} className="btn-primary cursor-pointer !px-5 text-sm disabled:opacity-50">
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {t('franchiseSend')}
        </button>
      </div>
      {message && (
        <p role={message.ok ? 'status' : 'alert'} className={`mt-2 text-sm ${message.ok ? 'text-emerald-300' : 'text-red-300'}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
