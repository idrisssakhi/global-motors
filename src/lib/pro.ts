/**
 * Professional accounts ("Garages partenaires") — shared types and helpers,
 * safe on both server and client.
 */

export type ProStatus = 'en_attente' | 'approuve' | 'refuse' | 'suspendu';
export const PRO_STATUSES: ProStatus[] = ['en_attente', 'approuve', 'refuse', 'suspendu'];

/** Snapshot of the public company register, stored at signup. */
export interface RegistrySnapshot {
  checkedAt: string;
  siren: string;
  siret: string;
  name: string;
  /** Company still active (etat_administratif = A). */
  active: boolean;
  /** The SIRET establishment itself is open (null if not found). */
  establishmentActive: boolean | null;
  naf: string | null;
  address: string | null;
  legalFormCode: string | null;
  creationDate: string | null;
  managers: { name: string; role: string | null; type: 'person' | 'company' }[];
}

export interface ProAccount {
  user_id: string;
  created_at: string;
  updated_at: string;
  status: ProStatus;
  siret: string;
  siren: string;
  company_name: string;
  vat_number: string | null;
  manager_first_name: string;
  manager_last_name: string;
  email: string;
  phone: string;
  locale: 'fr' | 'ar' | 'en' | null;
  registry: RegistrySnapshot | null;
  kbis_path: string | null;
  id_front_path: string | null;
  id_back_path: string | null;
  id_verified_at: string | null;
  franchise_path: string | null;
  franchise_uploaded_at: string | null;
  franchise_valid_until: string | null;
  rejection_reason: string | null;
  admin_note: string | null;
  reviewed_at: string | null;
}

export interface ProPrice {
  car_id: string;
  price_eur: number; // pro TTC
  price_ht: number | null; // pro HT — only with a valid attestation de franchise
}

/** Today in Paris as YYYY-MM-DD (dates in the DB are French calendar days). */
export function parisToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
}

/**
 * A pro may buy excluding VAT only with an attestation d'achat en franchise
 * de TVA that an admin has checked and that has not expired.
 */
export function canBuyHt(pro: Pick<ProAccount, 'status' | 'franchise_valid_until'>): boolean {
  return (
    pro.status === 'approuve' &&
    pro.franchise_valid_until != null &&
    pro.franchise_valid_until >= parisToday()
  );
}

// ── SIRET / SIREN ─────────────────────────────────────────────────────

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, '');
}

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

/** SIRET = SIREN (9) + NIC (5), Luhn-checked. La Poste's establishments use their own rule. */
export function isValidSiret(value: string): boolean {
  const s = digitsOnly(value);
  if (s.length !== 14) return false;
  if (s.startsWith('356000000')) {
    const sum = [...s].reduce((acc, d) => acc + Number(d), 0);
    return sum % 5 === 0;
  }
  return luhn(s) && luhn(s.slice(0, 9));
}

/** "99112188000017" → "991 121 880 00017" */
export function formatSiret(siret: string): string {
  const s = digitsOnly(siret);
  return s.length === 14 ? `${s.slice(0, 3)} ${s.slice(3, 6)} ${s.slice(6, 9)} ${s.slice(9)}` : siret;
}

/** Garages and dealers: NAF division 45 (trade and repair of motor vehicles). */
export function isAutomotiveNaf(naf: string | null | undefined): boolean {
  return Boolean(naf && naf.startsWith('45'));
}

function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Does the declared manager appear among the registry's managers? */
export function managerMatches(
  registry: RegistrySnapshot | null,
  lastName: string
): boolean | null {
  if (!registry) return null;
  const people = registry.managers.filter((m) => m.type === 'person');
  if (people.length === 0) return null; // only legal entities (e.g. a holding)
  const wanted = normalizeName(lastName);
  if (!wanted) return false;
  return people.some((m) => {
    const name = normalizeName(m.name);
    return name.split(' ').includes(wanted) || name.includes(wanted);
  });
}

// ── Documents ─────────────────────────────────────────────────────────

export const PRO_DOC_MAX_BYTES = 10 * 1024 * 1024;
export const PRO_DOC_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp';
