'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, LogOut } from 'lucide-react';

import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';

export function ProLogoutButton() {
  const t = useTranslations('pro');
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await createClient().auth.signOut();
        router.push('/pro');
        router.refresh();
      }}
      className="btn-ghost cursor-pointer !px-4 !py-2 text-sm disabled:opacity-60"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LogOut className="h-4 w-4 rtl:-scale-x-100" aria-hidden />}
      {t('logout')}
    </button>
  );
}
