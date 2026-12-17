import type { RegistrySnapshot } from '@/lib/pro';

/**
 * French public company register — API Recherche d'entreprises (free, no key,
 * ~7 requests/s): https://recherche-entreprises.api.gouv.fr
 */
const API = 'https://recherche-entreprises.api.gouv.fr/search';

type ApiEstablishment = {
  siret?: string;
  adresse?: string | null;
  etat_administratif?: string | null;
  activite_principale?: string | null;
};

type ApiCompany = {
  siren: string;
  nom_complet?: string;
  nom_raison_sociale?: string | null;
  etat_administratif?: string | null;
  activite_principale?: string | null;
  nature_juridique?: string | null;
  date_creation?: string | null;
  siege?: ApiEstablishment;
  matching_etablissements?: ApiEstablishment[];
  dirigeants?: {
    nom?: string | null;
    prenoms?: string | null;
    denomination?: string | null;
    qualite?: string | null;
    type_dirigeant?: string | null;
  }[];
};

async function search(q: string): Promise<ApiCompany[] | null> {
  try {
    const res = await fetch(`${API}?q=${encodeURIComponent(q)}&page=1&per_page=1`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { results?: ApiCompany[] };
    return json.results ?? [];
  } catch {
    return null;
  }
}

export type RegistryLookup =
  | { kind: 'found'; data: RegistrySnapshot }
  | { kind: 'not_found' }
  | { kind: 'unavailable' };

/**
 * Looks a SIRET up. Closed establishments don't match a SIRET search, so a
 * miss is retried with the SIREN to tell "closed / wrong NIC" from "unknown".
 */
export async function lookupSiret(siret: string): Promise<RegistryLookup> {
  const siren = siret.slice(0, 9);
  let results = await search(siret);
  if (results === null) return { kind: 'unavailable' };
  let company = results.find((r) => r.siren === siren);
  if (!company) {
    results = await search(siren);
    if (results === null) return { kind: 'unavailable' };
    company = results.find((r) => r.siren === siren);
  }
  if (!company) return { kind: 'not_found' };

  const establishment =
    company.matching_etablissements?.find((e) => e.siret === siret) ??
    (company.siege?.siret === siret ? company.siege : undefined);

  return {
    kind: 'found',
    data: {
      checkedAt: new Date().toISOString(),
      siren,
      siret,
      name: company.nom_raison_sociale || company.nom_complet || '',
      active: company.etat_administratif === 'A',
      establishmentActive: establishment ? establishment.etat_administratif === 'A' : null,
      naf: establishment?.activite_principale ?? company.activite_principale ?? null,
      address: establishment?.adresse ?? company.siege?.adresse ?? null,
      legalFormCode: company.nature_juridique ?? null,
      creationDate: company.date_creation ?? null,
      // Names and roles only: the register also returns birth dates, which
      // we have no use for.
      managers: (company.dirigeants ?? []).slice(0, 12).map((d) =>
        d.type_dirigeant === 'personne morale'
          ? { name: d.denomination ?? '', role: d.qualite ?? null, type: 'company' as const }
          : {
              name: [d.prenoms, d.nom].filter(Boolean).join(' '),
              role: d.qualite ?? null,
              type: 'person' as const,
            }
      ),
    },
  };
}
