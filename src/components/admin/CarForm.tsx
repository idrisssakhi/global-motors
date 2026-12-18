'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import {
  Loader2,
  Upload,
  X,
  Save,
  Calculator,
  AlertTriangle,
  Sparkles,
  Undo2,
  Tag,
  Briefcase,
} from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { carImageUrl } from '@/lib/image';
import { compressImage, extensionFor, uploadCarImage } from '@/lib/car-images';
import type { StageProgress } from '@/lib/showroom/stage';
import { createCar, updateCar, type ProPriceInput } from '@/app/admin/actions';
import type { Expertise } from '@/lib/expertise';
import {
  ageBracketFromDate,
  computeCustoms,
  toCustomsFuel,
  type CustomsSettings,
} from '@/lib/customs';
import { formatDzd, formatPrice } from '@/lib/format';
import {
  FUEL_TYPES,
  GEARBOX_TYPES,
  CAR_STATUSES,
  type Car,
  type CarInput,
  type FuelType,
} from '@/lib/types';

const SHOWROOM_PREF_KEY = 'skh-admin-showroom';

/** Lazy so the AI worker code only loads when staging is actually used. */
async function stage(photo: Blob, onProgress: (p: StageProgress) => void) {
  const { stageCarPhoto } = await import('@/lib/showroom/stage');
  return stageCarPhoto(photo, onProgress);
}

function progressLabel(p: StageProgress, step: string): string {
  if (p.phase === 'download') {
    return `Téléchargement du modèle IA (une seule fois)… ${Math.round(p.ratio * 100)} %`;
  }
  return p.phase === 'compose' ? `Mise en scène ${step}…` : `Détourage ${step}…`;
}

const FUEL_LABELS: Record<FuelType, string> = {
  essence: 'Essence',
  diesel: 'Diesel',
  hybride: 'Hybride',
  electrique: 'Électrique',
  gpl: 'GPL',
};

const STATUS_LABELS: Record<CarInput['status'], string> = {
  disponible: 'Disponible',
  en_arrivage: 'En arrivage',
  reserve: 'Réservé',
  vendu: 'Vendu',
};

// TVA France — used to derive HT ⇄ TTC automatically in the price fields.
const VAT_RATE = 0.2;
// Prices are whole euros only (no decimals on TTC / HT).
const roundEuro = (n: number) => Math.round(n);

/** Trimmed string from FormData, or null when empty. */
/** title_en / description_en, only when filled now or before (columns may not exist yet). */
function englishFields(
  fd: FormData,
  initial: Partial<CarInput> | undefined
): Pick<CarInput, 'title_en' | 'description_en'> {
  const out: Pick<CarInput, 'title_en' | 'description_en'> = {};
  const title = textOrNull(fd, 'title_en');
  const description = textOrNull(fd, 'description_en');
  if (title || initial?.title_en) out.title_en = title;
  if (description || initial?.description_en) out.description_en = description;
  return out;
}

function textOrNull(fd: FormData, name: string): string | null {
  return String(fd.get(name) ?? '').trim() || null;
}

/** Number from FormData, or null when empty. */
function numberOrNull(fd: FormData, name: string): number | null {
  const raw = String(fd.get(name) ?? '').trim();
  return raw === '' ? null : Number(raw);
}

export function CarForm({
  car,
  draft,
  expertise,
  customs,
  proPrice = null,
  proEnabled = false,
}: {
  car?: Car;
  /** Pre-filled values for a new car (e.g. from an inspection report). */
  draft?: Partial<CarInput>;
  /** Full imported report, saved with a new car. */
  expertise?: Expertise;
  customs: CustomsSettings;
  /** Current pro-only price (table car_pro_prices), if any. */
  proPrice?: { price_eur: number; price_ht: number | null } | null;
  /** False while migration 20261217120000 (pro accounts) is not pushed. */
  proEnabled?: boolean;
}) {
  const initial: Partial<CarInput> | undefined = car ?? draft;
  const router = useRouter();
  const supabase = createClient();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [images, setImages] = useState<string[]>(initial?.images ?? []);
  // Showroom staging: on by default, remembered per browser.
  const [showroom, setShowroom] = useState(true);
  const [stageStatus, setStageStatus] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  // Staged photo path → its original (storage path, or the blob not uploaded).
  const [originals, setOriginals] = useState<Record<string, string | Blob>>({});

  useEffect(() => {
    try {
      if (localStorage.getItem(SHOWROOM_PREF_KEY) === 'off') setShowroom(false);
    } catch {
      /* storage unavailable */
    }
  }, []);

  function toggleShowroom(on: boolean) {
    setShowroom(on);
    try {
      localStorage.setItem(SHOWROOM_PREF_KEY, on ? 'on' : 'off');
    } catch {
      /* storage unavailable */
    }
  }

  // Price fields are controlled so HT and TTC can be derived from each other.
  const [priceTtc, setPriceTtc] = useState(
    initial?.price_eur != null ? String(Number(initial.price_eur)) : ''
  );
  const [priceHt, setPriceHt] = useState(
    initial?.price_ht != null ? String(Number(initial.price_ht)) : ''
  );

  // Promotion: the previous TTC price, struck through on the site.
  const [promoOn, setPromoOn] = useState(initial?.old_price_eur != null);
  const [oldPrice, setOldPrice] = useState(
    initial?.old_price_eur != null ? String(Number(initial.old_price_eur)) : ''
  );
  const promoOld = Number(oldPrice);
  const promoNew = Number(priceTtc);
  const promoValid = promoOn && promoOld > 0 && promoNew > 0 && promoOld > promoNew;
  const promoPercent = promoValid
    ? Math.max(1, Math.round(((promoOld - promoNew) / promoOld) * 100))
    : null;

  // Pro price (garages partenaires): TTC ⇄ HT linked like the public price.
  const [proOn, setProOn] = useState(proPrice != null);
  const [proTtc, setProTtc] = useState(proPrice ? String(Number(proPrice.price_eur)) : '');
  const [proHt, setProHt] = useState(
    proPrice?.price_ht != null ? String(Number(proPrice.price_ht)) : ''
  );
  const proSaving = Number(priceTtc) > 0 && Number(proTtc) > 0 ? Number(priceTtc) - Number(proTtc) : null;

  function onProTtcChange(value: string) {
    setProTtc(value);
    const n = Number(value);
    setProHt(value !== '' && n > 0 ? String(roundEuro(n / (1 + VAT_RATE))) : '');
  }

  function onProHtChange(value: string) {
    setProHt(value);
    const n = Number(value);
    if (value !== '' && n > 0) setProTtc(String(roundEuro(n * (1 + VAT_RATE))));
  }

  /** Quick pro price: public TTC − x %, rounded to the 10 €. */
  function applyProDiscount(pct: number) {
    const base = Number(priceTtc);
    if (!(base > 0)) return;
    onProTtcChange(String(Math.round((base * (1 - pct / 100)) / 10) * 10));
  }

  function togglePromo(on: boolean) {
    setPromoOn(on);
    // Starting a promo: the current price becomes the "before" price, the
    // admin then lowers the TTC price (or applies a quick discount).
    if (on && oldPrice === '' && priceTtc !== '') setOldPrice(priceTtc);
  }

  /** Quick discount: new TTC = old price − pct %, rounded to the 10 €. */
  function applyDiscount(pct: number) {
    const base = Number(oldPrice) > 0 ? Number(oldPrice) : Number(priceTtc);
    if (!(base > 0)) return;
    if (oldPrice === '') setOldPrice(String(base));
    onTtcChange(String(Math.round((base * (1 - pct / 100)) / 10) * 10));
  }

  // Inputs of the live customs preview.
  const [fuel, setFuel] = useState<FuelType>(initial?.fuel ?? 'essence');
  const [engineCc, setEngineCc] = useState(
    initial?.engine_cc != null ? String(initial.engine_cc) : ''
  );
  const [firstRegistration, setFirstRegistration] = useState(
    initial?.first_registration ?? ''
  );

  // Typing the TTC price fills the HT price (and vice-versa) at 20% VAT.
  function onTtcChange(value: string) {
    setPriceTtc(value);
    const n = Number(value);
    setPriceHt(value !== '' && n > 0 ? String(roundEuro(n / (1 + VAT_RATE))) : '');
  }

  function onHtChange(value: string) {
    setPriceHt(value);
    const n = Number(value);
    if (value !== '' && n > 0) setPriceTtc(String(roundEuro(n * (1 + VAT_RATE))));
  }

  const vatAmount =
    priceTtc !== '' && priceHt !== '' && Number(priceTtc) > 0
      ? roundEuro(Number(priceTtc) - Number(priceHt))
      : null;

  // Export buyers pay the HT price when VAT is recoverable, else TTC.
  const exportPrice = Number(priceHt) > 0 ? Number(priceHt) : Number(priceTtc);
  // Age bracket from the first registration (unknown or > 5 years → treated as new).
  const ageBracket = ageBracketFromDate(firstRegistration || null);
  const underThree = ageBracket != null && ageBracket <= 3;
  const customsFuel = toCustomsFuel(fuel);
  const customsPreview =
    exportPrice > 0
      ? computeCustoms(
          {
            regime: 'standard',
            fuel: customsFuel,
            age: underThree && ageBracket != null ? ageBracket : 0,
            engineCc: Number(engineCc) || 0,
            priceEur: exportPrice,
            freightEur: customs.default_freight_eur,
            insuranceEur: customs.default_insurance_eur,
            exchangeRate: customs.exchange_rate_dzd,
          },
          customs
        )
      : null;

  async function handleUpload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    const list = Array.from(files);
    const failed: string[] = [];
    try {
      for (const [i, file] of list.entries()) {
        const { blob, ext } = await compressImage(file);
        let path: string;
        if (showroom) {
          const step = list.length > 1 ? `${i + 1}/${list.length}` : '';
          try {
            const staged = await stage(blob, (p) => setStageStatus(progressLabel(p, step)));
            path = await uploadCarImage(supabase, staged, extensionFor(staged));
            setOriginals((prev) => ({ ...prev, [path]: blob }));
          } catch {
            // Staging is best-effort: keep the plain photo.
            failed.push(file.name);
            path = await uploadCarImage(supabase, blob, ext);
          }
        } else {
          path = await uploadCarImage(supabase, blob, ext);
        }
        // Add photos one by one so progress is visible.
        setImages((prev) => [...prev, path]);
      }
      if (failed.length) {
        setNotice(
          `Fond showroom impossible pour : ${failed.join(', ')} — photo d'origine conservée.`
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Échec du téléversement');
    } finally {
      setUploading(false);
      setStageStatus(null);
    }
  }

  /** Stage an already uploaded photo (e.g. one added with the toggle off). */
  async function applyShowroom(path: string) {
    setBusyPath(path);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(carImageUrl(path));
      if (!res.ok) throw new Error('Photo introuvable');
      const staged = await stage(await res.blob(), (p) => setStageStatus(progressLabel(p, '')));
      const next = await uploadCarImage(supabase, staged, extensionFor(staged));
      setImages((prev) => prev.map((p) => (p === path ? next : p)));
      setOriginals((prev) => ({ ...prev, [next]: path }));
    } catch (e) {
      setNotice(
        `Fond showroom impossible : ${e instanceof Error ? e.message : 'erreur inconnue'}`
      );
    } finally {
      setBusyPath(null);
      setStageStatus(null);
    }
  }

  /** Swap a staged photo back to its original. */
  async function revertShowroom(path: string) {
    const original = originals[path];
    if (!original) return;
    setBusyPath(path);
    setError(null);
    try {
      const restored =
        typeof original === 'string'
          ? original
          : await uploadCarImage(supabase, original, extensionFor(original));
      setImages((prev) => prev.map((p) => (p === path ? restored : p)));
      setOriginals(({ [path]: _, ...rest }) => rest);
      await supabase.storage.from('car-images').remove([path]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Échec de la restauration');
    } finally {
      setBusyPath(null);
    }
  }

  async function removeImage(path: string) {
    setImages((prev) => prev.filter((p) => p !== path));
    setOriginals(({ [path]: _, ...rest }) => rest);
    // best-effort cleanup of the storage object
    await supabase.storage.from('car-images').remove([path]);
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    const priceHtValue = numberOrNull(fd, 'price_ht');

    const input: CarInput = {
      slug: car?.slug ?? '',
      make: String(fd.get('make') ?? '').trim(),
      model: String(fd.get('model') ?? '').trim(),
      version: textOrNull(fd, 'version'),
      year: Number(fd.get('year')),
      immatriculation:
        textOrNull(fd, 'immatriculation')?.toUpperCase() ?? null,
      first_registration: textOrNull(fd, 'first_registration'),
      price_eur: Number(fd.get('price_eur')),
      // Filling an HT price marks the car as "TVA récupérable".
      price_ht: priceHtValue,
      vat_recoverable: priceHtValue != null && priceHtValue > 0,
      mileage_km: Number(fd.get('mileage_km') ?? 0),
      fuel: fd.get('fuel') as CarInput['fuel'],
      gearbox: fd.get('gearbox') as CarInput['gearbox'],
      engine_cc: numberOrNull(fd, 'engine_cc'),
      power_hp: numberOrNull(fd, 'power_hp'),
      doors: numberOrNull(fd, 'doors'),
      seats: numberOrNull(fd, 'seats'),
      color: textOrNull(fd, 'color'),
      location: textOrNull(fd, 'location') ?? 'Montmagny, France',
      title_fr: textOrNull(fd, 'title_fr'),
      title_ar: textOrNull(fd, 'title_ar'),
      description_fr: textOrNull(fd, 'description_fr'),
      description_ar: textOrNull(fd, 'description_ar'),
      // old_price_eur comes from migration 20261130120000: only sent when a
      // promo is (or was) set, so saving works on a database without it.
      ...(promoOn || initial?.old_price_eur != null
        ? { old_price_eur: promoOn && oldPrice !== '' ? Number(oldPrice) : null }
        : {}),
      // English columns come from migration 20261112120000: only sent when
      // used, so the form keeps working on a database without them.
      ...englishFields(fd, initial),
      images,
      video_url: textOrNull(fd, 'video_url'),
      featured: fd.get('featured') === 'on',
      export_dz: fd.get('export_dz') === 'on',
      status: fd.get('status') as CarInput['status'],
    };

    if (!input.make || !input.model || !input.year || !input.price_eur) {
      setError('Marque, modèle, année et prix sont obligatoires.');
      return;
    }
    if (promoOn && !promoValid) {
      setError('Promotion : l’ancien prix doit être supérieur au prix TTC actuel (ou décochez la promotion).');
      return;
    }
    // undefined = leave car_pro_prices untouched; null = remove the pro price.
    let pro: ProPriceInput | undefined;
    if (proEnabled) {
      if (proOn) {
        if (!(Number(proTtc) > 0)) {
          setError('Prix pro : indiquez un prix TTC (ou décochez « Prix professionnel »).');
          return;
        }
        pro = { price_eur: Number(proTtc), price_ht: Number(proHt) > 0 ? Number(proHt) : null };
      } else if (proPrice) {
        pro = null;
      }
    }

    startTransition(async () => {
      const res = car
        ? await updateCar(car.id, input, pro)
        : await createCar(input, pro, expertise);
      if (!res.ok) {
        setError(res.error ?? 'Une erreur est survenue.');
        return;
      }
      // Originals replaced by a showroom version are no longer referenced.
      const replaced = Object.entries(originals)
        .filter(([staged, orig]) => images.includes(staged) && typeof orig === 'string')
        .map(([, orig]) => orig as string);
      if (replaced.length) {
        await supabase.storage.from('car-images').remove(replaced);
      }
      router.push('/admin');
      router.refresh();
    });
  }

  const field =
    'w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-muted/60 focus:border-accent';
  const label = 'mb-1 block text-sm font-medium text-primary';
  const section =
    'rounded-2xl border border-line bg-surface p-6 shadow-[var(--shadow-card)]';

  return (
    <form onSubmit={onSubmit} className="space-y-8">
      {/* Identity */}
      <section className={section}>
        <h2 className="mb-4 font-display text-lg font-semibold text-primary">
          Identité
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className={label} htmlFor="make">
              Marque *
            </label>
            <input
              id="make"
              name="make"
              defaultValue={initial?.make}
              required
              className={field}
              placeholder="Mercedes-Benz"
            />
          </div>
          <div>
            <label className={label} htmlFor="model">
              Modèle *
            </label>
            <input
              id="model"
              name="model"
              defaultValue={initial?.model}
              required
              className={field}
              placeholder="Classe A"
            />
          </div>
          <div>
            <label className={label} htmlFor="version">
              Finition
            </label>
            <input
              id="version"
              name="version"
              defaultValue={initial?.version ?? ''}
              className={field}
              placeholder="AMG Line"
            />
          </div>
          <div>
            <label className={label} htmlFor="year">
              Année *
            </label>
            <input
              id="year"
              name="year"
              type="number"
              min={1990}
              max={2035}
              defaultValue={initial?.year ?? new Date().getFullYear()}
              required
              className={field}
            />
          </div>
          <div>
            <label className={label} htmlFor="first_registration">
              1ère mise en circulation
            </label>
            <input
              id="first_registration"
              name="first_registration"
              type="date"
              value={firstRegistration}
              onChange={(e) => setFirstRegistration(e.target.value)}
              className={`${field} cursor-pointer`}
            />
          </div>
          <div>
            <label className={label} htmlFor="immatriculation">
              Immatriculation
            </label>
            <input
              id="immatriculation"
              name="immatriculation"
              defaultValue={initial?.immatriculation ?? ''}
              onChange={(e) => {
                e.target.value = e.target.value.toUpperCase();
              }}
              className={`${field} font-mono uppercase tracking-wider`}
              placeholder="AA-123-AA"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-1">
            <label className={label} htmlFor="title_fr">
              Titre (FR)
            </label>
            <input
              id="title_fr"
              name="title_fr"
              defaultValue={initial?.title_fr ?? ''}
              className={field}
              placeholder="Mercedes Classe A 200 AMG Line"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-1">
            <label className={label} htmlFor="title_en">
              Title (EN) <span className="font-normal text-muted">— facultatif, sinon titre FR</span>
            </label>
            <input
              id="title_en"
              name="title_en"
              defaultValue={initial?.title_en ?? ''}
              className={field}
              placeholder="Mercedes A-Class 200 AMG Line"
            />
          </div>
          <div dir="rtl" className="sm:col-span-2">
            <label className={label} htmlFor="title_ar">
              العنوان (AR)
            </label>
            <input
              id="title_ar"
              name="title_ar"
              defaultValue={initial?.title_ar ?? ''}
              className={`${field} font-[family-name:var(--font-cairo)]`}
              placeholder="مرسيدس الفئة A"
            />
          </div>
        </div>
      </section>

      {/* Specs */}
      <section className={section}>
        <h2 className="mb-4 font-display text-lg font-semibold text-primary">
          Caractéristiques
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className={label} htmlFor="price_eur">
              Prix TTC (€) *
            </label>
            <input
              id="price_eur"
              name="price_eur"
              type="number"
              min={0}
              step={1}
              value={priceTtc}
              onChange={(e) => onTtcChange(e.target.value)}
              required
              className={field}
            />
            <p className="mt-1 text-xs text-muted">
              Calcule automatiquement le prix HT (TVA {VAT_RATE * 100} %).
            </p>
          </div>
          <div>
            <label className={label} htmlFor="price_ht">
              Prix HT (€){' '}
              <span className="font-normal text-muted">
                — TVA récupérable
              </span>
            </label>
            <input
              id="price_ht"
              name="price_ht"
              type="number"
              min={0}
              step={1}
              value={priceHt}
              onChange={(e) => onHtChange(e.target.value)}
              className={field}
            />
            <p className="mt-1 text-xs text-muted">
              {vatAmount != null ? (
                <>TVA {VAT_RATE * 100} % : {vatAmount.toLocaleString('fr-FR')} €. </>
              ) : null}
              Renseigné → le véhicule est marqué « TVA récupérable » et les prix
              HT &amp; TTC sont affichés. Vide → « TVA non récupérable ».
            </p>
          </div>

          <div
            className={`rounded-xl border p-4 transition-colors sm:col-span-2 lg:col-span-3 ${
              promoOn ? 'border-accent/40 bg-accent-50' : 'border-line bg-canvas'
            }`}
          >
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={promoOn}
                onChange={(e) => togglePromo(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[var(--color-accent-600)]"
              />
              <span>
                <span className="flex items-center gap-2 text-sm font-semibold text-primary">
                  <Tag className="h-4 w-4 text-accent" aria-hidden /> Mettre en promotion
                </span>
                <span className="mt-0.5 block text-xs text-muted">
                  L’ancien prix est barré sur le site, avec le pourcentage de remise
                  et l’économie réalisée.
                </span>
              </span>
            </label>

            {promoOn && (
              <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                <div>
                  <label className={label} htmlFor="old_price_eur">
                    Ancien prix TTC (€)
                  </label>
                  <input
                    id="old_price_eur"
                    type="number"
                    min={0}
                    step={1}
                    value={oldPrice}
                    onChange={(e) => setOldPrice(e.target.value)}
                    className={field}
                  />
                  <p className="mt-1 text-xs text-muted">
                    Le nouveau prix est le « Prix TTC » ci-dessus.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted">Remise rapide :</span>
                    {[5, 10, 15, 20].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => applyDiscount(pct)}
                        className="cursor-pointer rounded-full border border-accent/40 px-2.5 py-1 text-xs font-semibold text-accent transition-colors hover:bg-accent-600 hover:text-white"
                      >
                        −{pct} %
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live preview of the price block shown on the site. */}
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-xs font-medium text-muted">Aperçu sur le site</p>
                  {promoValid ? (
                    <div className="mt-2 flex items-end justify-between gap-3">
                      <div>
                        <s className="text-sm text-muted decoration-accent decoration-2">
                          {formatPrice(promoOld, 'fr')}
                        </s>
                        <p className="font-display text-2xl font-semibold text-primary">
                          {formatPrice(promoNew, 'fr')}
                        </p>
                        <p className="mt-1 inline-flex rounded-md bg-accent-50 px-2 py-0.5 text-xs font-semibold text-accent ring-1 ring-accent/25">
                          Vous économisez {formatPrice(Math.round(promoOld - promoNew), 'fr')}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent-600 px-2.5 py-1 text-sm font-bold text-white">
                        <Tag className="h-3.5 w-3.5" aria-hidden /> −{promoPercent} %
                      </span>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-amber-500">
                      Saisissez un ancien prix supérieur au prix TTC actuel.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
          {proEnabled && (
            <div
              className={`rounded-xl border p-4 transition-colors sm:col-span-2 lg:col-span-3 ${
                proOn ? 'border-sky-400/40 bg-sky-500/[0.06]' : 'border-line bg-canvas'
              }`}
            >
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={proOn}
                  onChange={(e) => setProOn(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--color-accent-600)]"
                />
                <span>
                  <span className="flex items-center gap-2 text-sm font-semibold text-primary">
                    <Briefcase className="h-4 w-4 text-sky-400" aria-hidden /> Prix professionnel
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    Visible uniquement par les garages partenaires validés, connectés à leur
                    espace pro. Jamais affiché au public.
                  </span>
                </span>
              </label>

              {proOn && (
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className={label} htmlFor="pro_price_eur">
                      Prix pro TTC (€) *
                    </label>
                    <input
                      id="pro_price_eur"
                      type="number"
                      min={0}
                      step={1}
                      value={proTtc}
                      onChange={(e) => onProTtcChange(e.target.value)}
                      className={field}
                    />
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="text-xs text-muted">Depuis le prix public :</span>
                      {[3, 5, 8, 10].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => applyProDiscount(pct)}
                          className="cursor-pointer rounded-full border border-sky-400/40 px-2.5 py-1 text-xs font-semibold text-sky-400 transition-colors hover:bg-sky-500 hover:text-white"
                        >
                          −{pct} %
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className={label} htmlFor="pro_price_ht">
                      Prix pro HT (€)
                    </label>
                    <input
                      id="pro_price_ht"
                      type="number"
                      min={0}
                      step={1}
                      value={proHt}
                      onChange={(e) => onProHtChange(e.target.value)}
                      className={field}
                    />
                    <p className="mt-1 text-xs text-muted">
                      Appliqué seulement aux pros dont l’attestation de franchise de TVA est
                      validée. Vide → pas de vente HT pour ce véhicule.
                    </p>
                  </div>
                  <div className="rounded-xl border border-line bg-surface p-3 text-sm">
                    <p className="text-xs font-medium text-muted">Écart avec le prix public</p>
                    {proSaving == null ? (
                      <p className="mt-1 text-muted">—</p>
                    ) : proSaving > 0 ? (
                      <p className="mt-1 font-semibold text-emerald-500">
                        −{formatPrice(proSaving, 'fr')} TTC ({Math.round((proSaving / Number(priceTtc)) * 100)} %)
                      </p>
                    ) : (
                      <p className="mt-1 font-semibold text-amber-500">
                        Le prix pro n’est pas inférieur au prix public.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          <div>
            <label className={label} htmlFor="mileage_km">
              Kilométrage
            </label>
            <input
              id="mileage_km"
              name="mileage_km"
              type="number"
              min={0}
              defaultValue={initial?.mileage_km ?? 0}
              className={field}
            />
          </div>
          <div>
            <label className={label} htmlFor="fuel">
              Carburant
            </label>
            <select
              id="fuel"
              name="fuel"
              value={fuel}
              onChange={(e) => setFuel(e.target.value as FuelType)}
              className={`${field} cursor-pointer`}
            >
              {FUEL_TYPES.map((f) => (
                <option key={f} value={f}>
                  {FUEL_LABELS[f]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="gearbox">
              Boîte
            </label>
            <select
              id="gearbox"
              name="gearbox"
              defaultValue={initial?.gearbox ?? 'automatique'}
              className={`${field} cursor-pointer`}
            >
              {GEARBOX_TYPES.map((g) => (
                <option key={g} value={g}>
                  {g === 'manuelle' ? 'Manuelle' : 'Automatique'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="engine_cc">
              Cylindrée (cm³)
            </label>
            <input
              id="engine_cc"
              name="engine_cc"
              type="number"
              min={0}
              step={1}
              value={engineCc}
              onChange={(e) => setEngineCc(e.target.value)}
              aria-describedby="engine_cc_hint"
              className={field}
              placeholder="1332"
            />
            <p id="engine_cc_hint" className="mt-1 text-xs text-muted">
              Utilisée par le simulateur de dédouanement Algérie
            </p>
          </div>
          <div>
            <label className={label} htmlFor="power_hp">
              Puissance (ch)
            </label>
            <input
              id="power_hp"
              name="power_hp"
              type="number"
              min={0}
              defaultValue={initial?.power_hp ?? ''}
              className={field}
            />
          </div>
          <div>
            <label className={label} htmlFor="doors">
              Portes
            </label>
            <input
              id="doors"
              name="doors"
              type="number"
              min={0}
              defaultValue={initial?.doors ?? ''}
              className={field}
            />
          </div>
          <div>
            <label className={label} htmlFor="seats">
              Places
            </label>
            <input
              id="seats"
              name="seats"
              type="number"
              min={0}
              defaultValue={initial?.seats ?? ''}
              className={field}
            />
          </div>
          <div>
            <label className={label} htmlFor="color">
              Couleur
            </label>
            <input
              id="color"
              name="color"
              defaultValue={initial?.color ?? ''}
              className={field}
              placeholder="Noir cosmos"
            />
          </div>
          <div>
            <label className={label} htmlFor="location">
              Localisation
            </label>
            <input
              id="location"
              name="location"
              defaultValue={initial?.location ?? 'Montmagny, France'}
              className={field}
            />
          </div>
        </div>

        {/* Live customs preview — same engine as the public simulator. */}
        <div
          className="mt-6 rounded-xl border border-accent/25 bg-accent-50 p-4"
          aria-live="polite"
        >
          <p className="flex items-center gap-2 text-sm font-semibold text-primary">
            <Calculator className="h-4 w-4 text-accent" aria-hidden />
            Aperçu dédouanement Algérie
          </p>
          {customsPreview ? (
            <>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-muted">Droits &amp; taxes nets</p>
                  <p className="font-display text-xl font-bold text-accent">
                    {formatDzd(customsPreview.netTaxes, 'fr')}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted">Coût total rendu (CIF + taxes)</p>
                  <p className="font-display text-xl font-bold text-primary">
                    {formatDzd(customsPreview.totalDzd, 'fr')}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted">Soit environ</p>
                  <p className="font-display text-xl font-bold text-primary">
                    {formatPrice(customsPreview.totalEur, 'fr')}
                  </p>
                </div>
              </div>
              <p className="mt-3 text-xs text-muted">
                Base {formatPrice(exportPrice, 'fr')}{' '}
                {Number(priceHt) > 0 ? 'HT' : 'TTC'} · {FUEL_LABELS[fuel]}
                {customsFuel !== 'electrique' && Number(engineCc) > 0
                  ? ` · ${Number(engineCc).toLocaleString('fr-FR')} cm³`
                  : ''}{' '}
                · fret {formatPrice(customs.default_freight_eur, 'fr')} + assurance{' '}
                {formatPrice(customs.default_insurance_eur, 'fr')} · 1 € ={' '}
                {customs.exchange_rate_dzd.toLocaleString('fr-FR')} DA ·{' '}
                {underThree
                  ? `occasion < 3 ans, abattement ${Math.round(customsPreview.abattementRate * 100)} %`
                  : 'sans abattement (neuf ou ≥ 3 ans)'}
              </p>
              {customsFuel !== 'electrique' && !(Number(engineCc) > 0) && (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                  Renseignez la cylindrée pour un calcul précis.
                </p>
              )}
              {customsPreview.issues.includes('diesel') && (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                  Diesel : importation interdite aux particuliers.
                </p>
              )}
            </>
          ) : (
            <p className="mt-2 text-xs text-muted">
              Saisissez un prix pour afficher l’estimation.
            </p>
          )}
        </div>
      </section>

      {/* Descriptions */}
      <section className={section}>
        <h2 className="mb-4 font-display text-lg font-semibold text-primary">
          Descriptions
        </h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <label className={label} htmlFor="description_fr">
              Description (FR)
            </label>
            <textarea
              id="description_fr"
              name="description_fr"
              rows={6}
              defaultValue={initial?.description_fr ?? ''}
              className={field}
            />
          </div>
          <div dir="rtl">
            <label className={label} htmlFor="description_ar">
              الوصف (AR)
            </label>
            <textarea
              id="description_ar"
              name="description_ar"
              rows={6}
              defaultValue={initial?.description_ar ?? ''}
              className={`${field} font-[family-name:var(--font-cairo)]`}
            />
          </div>
          <div className="lg:col-span-2">
            <label className={label} htmlFor="description_en">
              Description (EN) <span className="font-normal text-muted">— facultatif, sinon description FR</span>
            </label>
            <textarea
              id="description_en"
              name="description_en"
              rows={4}
              defaultValue={initial?.description_en ?? ''}
              className={field}
            />
          </div>
        </div>
      </section>

      {/* Media */}
      <section className={section}>
        <h2 className="mb-1 font-display text-lg font-semibold text-primary">
          Photos &amp; vidéo
        </h2>
        <p className="mb-4 text-sm text-muted">
          La première photo sert de couverture.
        </p>

        {images.length > 0 && (
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {images.map((path, i) => (
              <div
                key={path}
                className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-line bg-primary-50"
              >
                <Image
                  src={carImageUrl(path)}
                  alt=""
                  fill
                  sizes="200px"
                  className="object-cover"
                />
                {i === 0 && (
                  <span className="absolute left-2 top-2 rounded-full bg-accent-600 px-2 py-0.5 text-xs font-semibold text-white">
                    Couverture
                  </span>
                )}
                {busyPath === path && (
                  <div className="absolute inset-0 grid place-items-center bg-black/50">
                    <Loader2 className="h-6 w-6 animate-spin text-white" aria-hidden />
                  </div>
                )}
                <button
                  type="button"
                  disabled={busyPath != null || uploading}
                  onClick={() =>
                    originals[path] ? revertShowroom(path) : applyShowroom(path)
                  }
                  className="absolute bottom-2 left-2 inline-flex cursor-pointer items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-xs font-medium text-white opacity-100 transition-opacity focus-visible:opacity-100 disabled:cursor-wait sm:opacity-0 sm:group-hover:opacity-100"
                >
                  {originals[path] ? (
                    <>
                      <Undo2 className="h-3.5 w-3.5" aria-hidden />
                      Photo d&apos;origine
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" aria-hidden />
                      Showroom
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => removeImage(path)}
                  className="absolute right-2 top-2 grid h-7 w-7 cursor-pointer place-items-center rounded-full bg-black/60 text-white opacity-100 transition-opacity focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                  aria-label="Supprimer la photo"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            ))}
          </div>
        )}

        <label className="mb-3 flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-canvas px-4 py-3">
          <input
            type="checkbox"
            checked={showroom}
            onChange={(e) => toggleShowroom(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[var(--color-accent-600)]"
          />
          <span className="text-sm">
            <span className="flex items-center gap-1.5 font-medium text-primary">
              <Sparkles className="h-4 w-4 text-accent" aria-hidden />
              Fond showroom SKH automatique
            </span>
            <span className="text-muted">
              Détoure la voiture et la place dans le showroom avec le logo.
              Idéal pour les vues extérieures ; désactivez pour l&apos;intérieur.
              Chaque photo garde un bouton pour revenir à l&apos;original.
            </span>
          </span>
        </label>

        {stageStatus && (
          <p className="mb-3 flex items-center gap-2 text-sm text-muted" role="status">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {stageStatus}
          </p>
        )}
        {notice && (
          <p className="mb-3 flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {notice}
          </p>
        )}

        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line px-4 py-6 text-sm font-medium text-muted transition-colors hover:border-accent hover:text-primary">
          {uploading ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
          ) : (
            <Upload className="h-5 w-5" aria-hidden />
          )}
          {uploading ? 'Téléversement…' : 'Ajouter des photos'}
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            disabled={uploading}
            onChange={(e) => handleUpload(e.target.files)}
          />
        </label>

        <div className="mt-5">
          <label className={label} htmlFor="video_url">
            URL vidéo{' '}
            <span className="font-normal text-muted">
              — YouTube ou MP4, optionnel
            </span>
          </label>
          <input
            id="video_url"
            name="video_url"
            type="url"
            defaultValue={initial?.video_url ?? ''}
            className={field}
            placeholder="https://www.youtube.com/watch?v=…"
          />
        </div>
      </section>

      {/* Status & flags */}
      <section className={section}>
        <h2 className="mb-4 font-display text-lg font-semibold text-primary">
          Statut
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className={label} htmlFor="status">
              Disponibilité
            </label>
            <select
              id="status"
              name="status"
              defaultValue={initial?.status ?? 'disponible'}
              className={`${field} cursor-pointer`}
            >
              {CAR_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted">
              « En arrivage » : véhicule en transit, affiché avec la mention « prix plus avantageux ».
            </p>
          </div>
          <label className="flex items-center gap-2 self-end pb-2 text-sm text-primary">
            <input
              type="checkbox"
              name="featured"
              defaultChecked={initial?.featured ?? false}
              className="h-4 w-4 cursor-pointer accent-accent"
            />
            En vedette (page d’accueil)
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm text-primary">
            <input
              type="checkbox"
              name="export_dz"
              defaultChecked={initial?.export_dz ?? true}
              className="h-4 w-4 cursor-pointer accent-accent"
            />
            Éligible export Algérie
          </label>
        </div>
      </section>

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || uploading}
          className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-accent-600 px-6 py-3 font-semibold text-white transition-colors hover:bg-accent-700 disabled:opacity-60"
        >
          {pending ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
          ) : (
            <Save className="h-5 w-5" aria-hidden />
          )}
          {car ? 'Enregistrer' : 'Ajouter le véhicule'}
        </button>
        <button
          type="button"
          onClick={() => router.push('/admin')}
          className="cursor-pointer rounded-full border border-line px-6 py-3 font-medium text-primary transition-colors hover:bg-primary-50"
        >
          Annuler
        </button>
      </div>
    </form>
  );
}
