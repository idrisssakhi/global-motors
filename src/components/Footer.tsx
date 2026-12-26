import { useTranslations } from 'next-intl';
import { Phone, Mail, MapPin, MessageCircle, BellRing } from 'lucide-react';

import { Link } from '@/i18n/navigation';
import { SITE, MAPS_URL, whatsappLink } from '@/lib/site';
import { Logo } from './Logo';
import { SocialLinks } from './SocialLinks';
import { CookieSettingsButton } from './CookieConsent';
import { MotionToggle } from './MotionToggle';

export function Footer() {
  const t = useTranslations();
  const wa = whatsappLink();
  const year = 2026;

  const explore = [
    { href: '/voitures', label: t('nav.cars') },
    { href: '/blog', label: t('nav.blog') },
    { href: '/a-propos', label: t('nav.about') },
    { href: '/contact', label: t('nav.contact') },
  ];
  const legal = [
    { href: '/mentions-legales', label: t('footer.legal') },
    { href: '/conditions-utilisation', label: t('footer.terms') },
    { href: '/confidentialite', label: t('footer.privacy') },
    { href: '/cookies', label: t('footer.cookies') },
    { href: '/suppression-donnees', label: t('footer.dataDeletion') },
  ];
  const services = [
    { href: '/simulateur-dedouanement', label: t('footer.serviceCustoms') },
    { href: '/demarche', label: t('footer.serviceProcess') },
    { href: '/contact', label: t('footer.serviceSearch') },
    { href: '/voitures', label: t('footer.serviceExport') },
    { href: '/pro', label: t('footer.pro') },
  ];

  return (
    <footer className="relative mt-24 overflow-hidden border-t border-white/[0.06] bg-surface">
      <div
        className="pointer-events-none absolute -top-40 start-1/2 h-80 w-[40rem] -translate-x-1/2 rounded-full bg-accent/10 blur-3xl rtl:translate-x-1/2"
        aria-hidden
      />

      <div className="container-x relative grid gap-12 py-16 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
        <div>
          <Logo height={44} />
          <p className="mt-5 max-w-xs text-sm leading-relaxed text-muted">
            {t('footer.tagline')}
          </p>
          <SocialLinks className="mt-6" label={t('common.followUs')} />
        </div>

        <FooterCol title={t('footer.explore')} links={explore} />
        <FooterCol title={t('footer.services')} links={services} />

        <div>
          <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">
            {t('footer.contact')}
          </h2>
          <ul className="mt-5 space-y-3 text-sm">
            {SITE.phone && (
              <li>
                <a href={SITE.phoneHref} className="flex items-center gap-2 text-ink/80 hover:text-accent">
                  <Phone className="h-4 w-4" aria-hidden /> <span dir="ltr">{SITE.phone}</span>
                </a>
              </li>
            )}
            {wa && (
              <li>
                <a href={wa} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-ink/80 hover:text-accent">
                  <MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp
                </a>
              </li>
            )}
            {SITE.whatsappGroup && (
              <li>
                <a href={SITE.whatsappGroup} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-ink/80 hover:text-accent">
                  <BellRing className="h-4 w-4" aria-hidden /> {t('common.waGroupShort')}
                </a>
              </li>
            )}
            {SITE.email && (
              <li>
                <a href={`mailto:${SITE.email}`} className="flex items-center gap-2 text-ink/80 hover:text-accent">
                  <Mail className="h-4 w-4" aria-hidden /> {SITE.email}
                </a>
              </li>
            )}
            <li>
              <a href={MAPS_URL} target="_blank" rel="noopener noreferrer" className="flex items-start gap-2 text-ink/80 hover:text-accent">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>
                  {SITE.showroom.street}
                  <br />
                  {SITE.showroom.postalCode} {SITE.showroom.city}, {SITE.showroom.country}
                </span>
              </a>
            </li>
          </ul>
        </div>
      </div>

      {/* Oversized outlined wordmark */}
      <div className="container-x relative select-none" aria-hidden>
        <p
          className="font-display whitespace-nowrap text-center text-[13vw] font-extrabold leading-none tracking-tighter text-transparent lg:text-[10.5rem]"
          style={{ WebkitTextStroke: '1px rgb(255 255 255 / 0.07)' }}
          dir="ltr"
        >
          GLOBAL MOTORS
        </p>
      </div>

      <div className="border-t border-white/[0.06]">
        <div className="container-x space-y-3 py-6 text-xs text-muted">
          <p>
            {SITE.legal.name} · {SITE.legal.legalForm} · SIREN {SITE.legal.siren} · TVA{' '}
            {SITE.legal.vat} · {SITE.address.street}, {SITE.address.postalCode}{' '}
            {SITE.address.city}
          </p>
          <p>
            {t('footer.credits')} :{' '}
            {SITE.credits.map((c, i) => (
              <span key={c.href}>
                <a href={c.href} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
                  {c.label}
                </a>{' '}
                ({c.license}){i < SITE.credits.length - 1 ? ' · ' : ''}
              </span>
            ))}
          </p>
          <div className="flex flex-col justify-between gap-2 border-t border-white/[0.06] pt-4 sm:flex-row">
            <div>
              <p>
                © {year} {SITE.name}. {t('footer.rights')}
              </p>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                {legal.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="underline-offset-2 hover:text-accent hover:underline">
                      {l.label}
                    </Link>
                  </li>
                ))}
                <li>
                  <CookieSettingsButton className="underline-offset-2 hover:text-accent hover:underline" />
                </li>
              </ul>
            </div>
            <div className="flex flex-col gap-3 sm:items-end">
              {/* Pause looping animations (WCAG 2.2.2) — moved here from the header. */}
              <MotionToggle withLabel />
              <p>
                {t('footer.developedBy')}{' '}
                <span className="font-semibold text-ink/80">{SITE.developer.name}</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({
  title,
  links,
}: {
  title: string;
  links: { href: string; label: string }[];
}) {
  return (
    <div>
      <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">{title}</h2>
      <ul className="mt-5 space-y-3 text-sm">
        {links.map((l) => (
          <li key={l.label}>
            <Link href={l.href} className="text-ink/80 transition-colors hover:text-accent">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
