/**
 * Full content of an imported inspection report ("PDF d'expertise"), kept so
 * the shop can print it again as its own branded "Rapport d'expertise".
 *
 * Built in the browser by lib/inspection-report.ts, stored as JSON in
 * public.car_expertises (admin-only), rendered by lib/server/expertise-report.tsx.
 * Photos are copies in the "car-images" bucket under expertise/ — separate
 * from the listing photos, so editing the listing never breaks the report.
 */

export type ExpertiseBlock =
  /** "Label : valeur" rows, in reading order. */
  | { type: 'fields'; rows: { label: string; value: string }[] }
  | { type: 'table'; head: string[]; rows: string[][] }
  | { type: 'list'; items: string[] }
  /** Sub-heading inside a section ("PNEUS MONTÉS"). */
  | { type: 'heading'; text: string }
  | { type: 'text'; text: string };

export interface ExpertiseSection {
  title: string;
  blocks: ExpertiseBlock[];
}

export interface ExpertiseDamage {
  group: string;
  label: string;
}

export interface ExpertisePhoto {
  /** Path in the "car-images" bucket (expertise/<uuid>.webp). */
  path: string;
  caption: string;
  /** Index in `damages` for a damage photo, null for a vehicle photo. */
  damage: number | null;
}

export interface Expertise {
  version: 1;
  /** Report layout it was read from — internal, never printed. */
  source: string;
  importedAt: string;
  vehicle: string;
  plate: string | null;
  vin: string | null;
  reportNumber: string | null;
  inspectedAt: string | null;
  mileageKm: number | null;
  firstRegistration: string | null;
  sections: ExpertiseSection[];
  damages: ExpertiseDamage[];
  photos: ExpertisePhoto[];
}

/** Every storage path an expertise references (for cleanup). */
export function expertisePhotoPaths(e: Pick<Expertise, 'photos'> | null | undefined): string[] {
  return (e?.photos ?? []).map((p) => p.path).filter((p) => typeof p === 'string' && p.startsWith('expertise/'));
}

/** "DÉTAILS DE L'INSPECTION" → "Détails de l'inspection"; mixed case is kept. */
export function displayTitle(title: string): string {
  if (title !== title.toUpperCase() || !/\p{Lu}{3}/u.test(title)) return title;
  const lower = title.toLocaleLowerCase('fr-FR');
  return lower.charAt(0).toLocaleUpperCase('fr-FR') + lower.slice(1);
}

/** Light shape check for data coming back from the browser or the database. */
export function isExpertise(value: unknown): value is Expertise {
  const e = value as Expertise | null;
  return (
    !!e &&
    typeof e === 'object' &&
    e.version === 1 &&
    typeof e.vehicle === 'string' &&
    Array.isArray(e.sections) &&
    Array.isArray(e.damages) &&
    Array.isArray(e.photos) &&
    e.sections.every((s) => typeof s?.title === 'string' && Array.isArray(s.blocks)) &&
    e.photos.every((p) => typeof p?.path === 'string' && typeof p.caption === 'string')
  );
}
