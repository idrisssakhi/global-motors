'use client';

import { useState } from 'react';

import type { CustomsSettings } from '@/lib/customs';
import type { Expertise } from '@/lib/expertise';
import type { CarInput } from '@/lib/types';
import { CarForm } from '@/components/admin/CarForm';
import { InspectionImport } from '@/components/admin/InspectionImport';

/** New-car page body: optional PDF import that pre-fills the car form. */
export function NewCarEditor({
  customs,
  proEnabled = false,
}: {
  customs: CustomsSettings;
  proEnabled?: boolean;
}) {
  const [draft, setDraft] = useState<{
    key: number;
    values: Partial<CarInput>;
    expertise: Expertise;
  }>();

  return (
    <>
      <InspectionImport
        onImport={(values, expertise) =>
          setDraft((d) => ({ key: (d?.key ?? 0) + 1, values, expertise }))
        }
      />
      {/* Remount so the uncontrolled inputs pick up the imported defaults. */}
      <CarForm
        key={draft?.key ?? 0}
        draft={draft?.values}
        expertise={draft?.expertise}
        customs={customs}
        proEnabled={proEnabled}
      />
    </>
  );
}
