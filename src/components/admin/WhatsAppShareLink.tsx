import { MessageCircle } from 'lucide-react';

/**
 * Opens WhatsApp (app on phone, WhatsApp Web on desktop) with the car's
 * announcement pre-filled; the admin picks the community group and sends.
 * WhatsApp offers no API to post into large groups, so this stays one tap.
 */
export function WhatsAppShareLink({ href, compact = false }: { href: string; compact?: boolean }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener"
      title="Ouvrir WhatsApp avec l’annonce prête à envoyer dans le groupe"
      className={
        compact
          ? 'inline-flex cursor-pointer items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-primary transition-colors hover:border-emerald-500 hover:text-emerald-600'
          : 'inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-primary transition-colors hover:border-emerald-500'
      }
    >
      <MessageCircle className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} aria-hidden />
      {compact ? 'WhatsApp' : 'Partager sur WhatsApp'}
    </a>
  );
}
