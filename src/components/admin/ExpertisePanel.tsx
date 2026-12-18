'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, Eye, FileCheck2, RefreshCw } from 'lucide-react';

import { saveExpertise } from '@/app/admin/actions';
import { InspectionImport } from '@/components/admin/InspectionImport';

export interface ExpertiseSummary {
  importedAt: string;
  sections: number;
  damages: number;
  photos: number;
}

/**
 * Edit page: download our branded "Rapport d'expertise" built from the
 * imported inspection report, or import / replace that report.
 */
export function ExpertisePanel({ carId, summary }: { carId: string; summary: ExpertiseSummary | null }) {
  const router = useRouter();
  const [replacing, setReplacing] = useState(!summary);
  const href = `/admin/cars/${carId}/expertise`;
  const button =
    'inline-flex cursor-pointer items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition-colors';

  return (
    <div className="mb-8 space-y-4">
      {summary && (
        <section className="rounded-2xl border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-primary">
            <FileCheck2 className="h-5 w-5 text-accent" aria-hidden />
            Rapport d’expertise SKH
          </h2>
          <p className="mt-1 text-sm text-muted">
            Importé le {new Date(summary.importedAt).toLocaleDateString('fr-FR')} · {summary.sections} section(s) ·{' '}
            {summary.damages} dommage(s) · {summary.photos} photo(s). Visible aussi par les garages partenaires
            approuvés (lien dans leur encart pro sur la fiche du véhicule) — le PDF contient le VIN et
            l’immatriculation.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <a href={href} target="_blank" rel="noopener" className={`${button} bg-accent-600 text-white hover:bg-accent-700`}>
              <Eye className="h-4 w-4" aria-hidden />
              Voir le PDF
            </a>
            <a href={`${href}?download=1`} className={`${button} border border-line text-primary hover:bg-primary-50`}>
              <Download className="h-4 w-4" aria-hidden />
              Télécharger
            </a>
            {!replacing && (
              <button
                type="button"
                onClick={() => setReplacing(true)}
                className={`${button} border border-line text-primary hover:bg-primary-50`}
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
                Remplacer le rapport
              </button>
            )}
          </div>
        </section>
      )}

      {replacing && (
        <InspectionImport
          mode="expertise"
          onImport={async (_draft, expertise) => {
            const res = await saveExpertise(carId, expertise);
            if (!res.ok) throw new Error(res.error ?? 'Enregistrement impossible.');
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
