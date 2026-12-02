import { useTranslations } from 'next-intl';
import { BellRing } from 'lucide-react';
import { SITE } from '@/lib/site';
import { WhatsAppIcon } from './WhatsAppButton';

/** Invitation to the WhatsApp group where every new car is announced. */
export function WhatsAppGroupCta({ className = '' }: { className?: string }) {
  const t = useTranslations('common');
  const href: string = SITE.whatsappGroup;
  if (!href) return null;

  return (
    <div
      className={`flex flex-col gap-5 rounded-3xl border border-[#25D366]/25 bg-[#25D366]/[0.06] p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8 ${className}`}
    >
      <div className="flex items-start gap-4">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#25D366]/15 text-[#25D366]">
          <BellRing className="h-5 w-5" aria-hidden />
        </span>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#25D366] rtl:tracking-normal">{t('waGroupEyebrow')}</p>
          <h2 className="font-display mt-1 text-xl font-semibold text-white sm:text-2xl">{t('waGroupTitle')}</h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">{t('waGroupText')}</p>
        </div>
      </div>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[#25D366] px-6 py-3 text-sm font-semibold text-[#07130b] transition-transform duration-300 hover:scale-[1.03]"
      >
        <WhatsAppIcon className="h-5 w-5" />
        {t('waGroupCta')}
      </a>
    </div>
  );
}
