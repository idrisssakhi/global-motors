import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

import { createClient } from '@/lib/supabase/server';
import { normalizeCustoms } from '@/lib/cars';
import { DEFAULT_CUSTOMS } from '@/lib/customs';
import type { Car } from '@/lib/types';
import { AdminNav } from '@/components/admin/AdminNav';
import { CarForm } from '@/components/admin/CarForm';
import { ExpertisePanel, type ExpertiseSummary } from '@/components/admin/ExpertisePanel';
import { isExpertise } from '@/lib/expertise';
import { PosterPanel } from '@/components/admin/PosterPanel';
import { PublishCarButton } from '@/components/admin/PublishCarButton';
import { defaultPosterAudience, isPosterable, posterOf, POSTER_AUDIENCES } from '@/lib/poster';
import { WhatsAppShareLink } from '@/components/admin/WhatsAppShareLink';
import { whatsappShareUrl } from '@/lib/server/meta';

export const dynamic = 'force-dynamic';

export default async function EditCarPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const [{ data }, { data: customsRow }, { count: newLeads }, pro, expertiseRow] =
    await Promise.all([
      supabase.from('cars').select('*').eq('id', id).maybeSingle(),
      supabase.from('customs_settings').select('*').eq('id', 1).maybeSingle(),
      supabase
        .from('leads')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'nouveau'),
      // Errors (table missing until migration 20261217120000) hide the pro block.
      supabase
        .from('car_pro_prices')
        .select('price_eur, price_ht')
        .eq('car_id', id)
        .maybeSingle(),
      // Errors (table missing until migration 20261218120000) hide the panel.
      supabase.from('car_expertises').select('data').eq('car_id', id).maybeSingle(),
    ]);

  if (!data) notFound();
  const proPrice = pro.data
    ? {
        price_eur: Number(pro.data.price_eur),
        price_ht: pro.data.price_ht == null ? null : Number(pro.data.price_ht),
      }
    : null;
  const car = data as Car;
  const expertise = isExpertise(expertiseRow.data?.data) ? expertiseRow.data.data : null;
  const expertiseSummary: ExpertiseSummary | null = expertise && {
    importedAt: expertise.importedAt,
    sections: expertise.sections.length,
    damages: expertise.damages.length,
    photos: expertise.photos.length,
  };
  const customs = customsRow ? normalizeCustoms(customsRow) : DEFAULT_CUSTOMS;
  const posterAudiences = POSTER_AUDIENCES.filter((a) => posterOf(car, a)?.missing.length === 0);
  const posterBlocked = isPosterable(car)
    ? POSTER_AUDIENCES.filter((a) => !posterAudiences.includes(a)).map((audience) => ({
        audience,
        reason:
          audience === 'export'
            ? 'saisissez un prix HT (TVA récupérable) pour créer l’affiche export.'
            : 'saisissez le prix TTC.',
      }))
    : [];

  return (
    <div>
      <AdminNav newLeads={newLeads ?? 0} />
      <main className="container-x py-10">
        <Link
          href="/admin"
          className="inline-flex items-center gap-2 text-sm font-medium text-muted transition-colors hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Retour
        </Link>
        <div className="mb-8 mt-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-bold text-primary">
            Modifier — {car.title_fr || `${car.make} ${car.model}`}
          </h1>
          <div className="flex flex-wrap items-start gap-3">
            {car.status !== 'vendu' && <WhatsAppShareLink href={whatsappShareUrl(car)} />}
            <PublishCarButton
              carId={car.id}
              posterChoices={posterAudiences}
              defaultPoster={defaultPosterAudience(car) ?? 'none'}
            />
          </div>
        </div>
        {isPosterable(car) && (
          <PosterPanel car={car} available={posterAudiences} blocked={posterBlocked} />
        )}
        {!expertiseRow.error && <ExpertisePanel carId={car.id} summary={expertiseSummary} />}
        <CarForm car={car} customs={customs} proPrice={proPrice} proEnabled={!pro.error} />
      </main>
    </div>
  );
}
