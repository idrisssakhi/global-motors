/**
 * Reads a vehicle inspection PDF in the browser: vehicle data, equipment
 * highlights, damage list and the embedded photos (with captions).
 *
 * Supported layouts (detected from the first page):
 * - Macadam "Rapport d'inspection du véhicule" (» section banners)
 * - Macadam appraisal ("AppraisalPdf", photos linked to their originals)
 * - Macadam "Rapport d'évaluation" (Leasys…) and its "Rapport d'inspection"
 *   twin printed from the Macadam portal (Ayvens…)
 * - Openlane "CarReport"
 * - DEKRA Automotive Solutions "Rapport d'évaluation" (Arval…)
 *
 * Parsing happens client-side on purpose — reports weigh 5–15 MB, well above
 * server-action / serverless body limits, and photos go straight to Storage.
 */
import type { PDFPageProxy } from 'pdfjs-dist';

import { encodeCanvas } from '@/lib/car-images';
import type { ExpertiseBlock, ExpertiseSection } from '@/lib/expertise';
import type { CarInput, FuelType } from '@/lib/types';

export interface ReportPhoto {
  id: string;
  section: 'commercial' | 'damage';
  caption: string;
  /** Index in `damages` of the damage a damage photo shows. */
  damage: number | null;
  /** Pre-selected for the public listing (exterior 3/4 views, interior…). */
  suggested: boolean;
  /** Copy embedded in the PDF — used for previews and as upload fallback. */
  blob: Blob;
  /** Link to the original photo on Macadam's servers, when the PDF has one. */
  sourceUrl: string | null;
}

export interface ReportDamage {
  group: string;
  label: string;
}

export interface InspectionReport {
  /** Layout the report was read with (internal). */
  source: string;
  reportNumber: string | null;
  inspectedAt: string | null;
  vin: string | null;
  car: Partial<CarInput>;
  photos: ReportPhoto[];
  damages: ReportDamage[];
  /** Everything else the report says, section by section. */
  sections: ExpertiseSection[];
}

type Item = { str: string; x: number; y: number; w: number };
type Matrix = [number, number, number, number, number, number];

/** Where an image is drawn on the page (PDF points, origin bottom-left). */
type Placement = { id: string; name: string; x: number; y: number; w: number; h: number };

type PageData = { num: number; items: Item[]; images: Placement[] };

/** A drawn image the layout parser wants extracted, and how to label it. */
type PhotoSpec = {
  image: Placement;
  section: ReportPhoto['section'];
  caption: string;
  suggested: boolean;
  /** Index in `damages`, for damage photos. */
  damage?: number | null;
  /** Drop the image unless it links to an original (skips "no photo" icons). */
  requireLink?: boolean;
};

interface LayoutParser {
  /** Called for every page in order; returns the photos to extract from it. */
  page(page: PageData): PhotoSpec[];
  finish(fileName: string): Omit<InspectionReport, 'photos' | 'source' | 'sections'>;
  /** Full report content collected while reading the pages. */
  sheet: SheetBuilder;
  source: string;
}

// Smaller drawings are logos/icons, not photos.
const MIN_PHOTO_WIDTH = 60;
const MIN_PHOTO_HEIGHT = 40;
// Galleries without captions open with the exterior views.
const UNCAPTIONED_SUGGESTED = 4;

/** Lowercase, accent-free, no trailing colon — used to match labels. */
function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/:\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function multiply(a: Matrix, b: number[]): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

/** Group text items into visual rows (top to bottom, left to right). */
function toRows(items: Item[], tolerance = 2): Item[][] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Item[][] = [];
  for (const item of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - item.y) <= tolerance) row.push(item);
    else rows.push([item]);
  }
  return rows.map((row) => row.sort((a, b) => a.x - b.x));
}

const rowText = (row: Item[]) => row.map((it) => it.str).join(' ');

/**
 * Read "label  value" rows laid out in columns starting at `columns` (x).
 * A label without value is stored as '' (e.g. an option that is present).
 */
function collectFields(row: Item[], columns: number[], fields: Map<string, string>) {
  const buckets = new Map<number, Item[]>();
  for (const it of row) {
    const col = columns.findLast((c) => it.x >= c - 1) ?? columns[0];
    buckets.set(col, [...(buckets.get(col) ?? []), it]);
  }
  for (const [label, ...value] of buckets.values()) {
    const key = norm(label.str);
    if (!fields.has(key)) fields.set(key, rowText(value));
  }
}

// ── Full report content (sections) ──────────────────────────────────
// Besides the car fields, every layout records everything it reads into a
// SheetBuilder, so the whole report can be re-printed under our brand.

/** A field column: labels start at `from`, wrapped values at `valueFrom`. */
type FieldColumn = { from: number; valueFrom: number };
type ReadOptions = {
  columns: FieldColumn[];
  /** A row with at least this many items is a table header. */
  tableMin: number;
  /** Lines closer than this are one wrapped line (default WRAP_GAP). */
  wrapGap?: number;
};

// Wrapped lines sit ~10pt apart, separate rows ~17pt.
const WRAP_GAP = 13;
const TABLE_ROW_GAP = 25;

type FieldRow = { label: string; value: string };

const joinWrapped = (a: string, b: string, wrapped: boolean) =>
  !a ? b : !b ? a : wrapped ? (a.endsWith('-') ? a + b : `${a} ${b}`) : `${a}\n${b}`;

/** All caps, no digits ("PNEUS MONTÉS") — but not a VIN or a plate. */
const isHeadingText = (s: string) =>
  s === s.toUpperCase() && !/\d/.test(s) && (s.match(/\p{Lu}/gu)?.length ?? 0) >= 4;

/**
 * Multi-line table headers ("Profondeur" / "profil") are separate rows a few
 * points above and below the header row: fold them into it.
 */
function mergeHeaderFragments(rows: Item[][], tableMin: number): Item[][] {
  const out = rows.map((r) => [...r]);
  const dropped = new Set<number>();
  rows.forEach((row, i) => {
    if (row.length < tableMin) return;
    for (const j of [i - 1, i + 1]) {
      const n = rows[j];
      if (!n || dropped.has(j) || n.length >= tableMin) continue;
      if (Math.abs(n[0].y - row[0].y) <= 7 && n.every((it) => it.x > row[0].x + 20)) {
        out[i].push(...n);
        dropped.add(j);
      }
    }
  });
  return out.filter((_, i) => !dropped.has(i)).map((r) => r.sort((a, b) => a.x - b.x));
}

class SheetBuilder {
  readonly sections: ExpertiseSection[] = [];
  private current: ExpertiseSection | null = null;
  private lastY = Infinity;
  private table: { cols: number[]; rows: string[][] } | null = null;
  private lastFields: (FieldRow | null)[] = [];

  /** Switch to a section, reusing it when the report repeats its title. */
  section(title: string) {
    const clean = title.replace(/^»\s*/, '').replace(/\s+/g, ' ').trim() || 'Informations';
    if (this.current?.title === clean) return;
    this.current = this.sections.find((s) => s.title === clean) ?? null;
    if (!this.current) {
      this.current = { title: clean, blocks: [] };
      this.sections.push(this.current);
    }
    this.table = null;
    this.lastFields = [];
  }

  /** Vertical gaps don't carry over a page break. */
  newPage() {
    this.lastY = Infinity;
  }

  private get blocks(): ExpertiseBlock[] {
    if (!this.current) this.section('Informations');
    return this.current!.blocks;
  }

  private lastBlock<T extends ExpertiseBlock['type']>(type: T) {
    const last = this.blocks.at(-1);
    return last?.type === type ? (last as Extract<ExpertiseBlock, { type: T }>) : null;
  }

  field(label: string, value: string, column = 0): FieldRow {
    const row = { label: label.trim(), value: value.trim() };
    const block = this.lastBlock('fields') ?? { type: 'fields' as const, rows: [] };
    if (!this.lastBlock('fields')) this.blocks.push(block);
    block.rows.push(row);
    this.lastFields[column] = row;
    return row;
  }

  list(items: string[]) {
    const clean = items.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!clean.length) return;
    const block = this.lastBlock('list');
    if (block) block.items.push(...clean);
    else this.blocks.push({ type: 'list', items: clean });
  }

  text(text: string, wrapped = false) {
    const block = this.lastBlock('text');
    if (block && wrapped) block.text = joinWrapped(block.text, text, true);
    else this.blocks.push({ type: 'text', text });
  }

  heading(text: string, wrapped = false) {
    const block = this.lastBlock('heading');
    if (block && wrapped) block.text += ` ${text}`;
    else this.blocks.push({ type: 'heading', text });
    this.lastFields = [];
  }

  /** Feed the rows of one section (on one page), top to bottom. */
  rows(rows: Item[][], opts: ReadOptions) {
    for (const row of mergeHeaderFragments(rows, opts.tableMin)) this.row(row, opts);
  }

  row(row: Item[], opts: ReadOptions) {
    if (!row.length) return;
    const top = Math.max(...row.map((it) => it.y));
    const gap = this.lastY - top;
    this.lastY = Math.min(...row.map((it) => it.y));
    const wrapped = gap < (opts.wrapGap ?? WRAP_GAP);
    const text = rowText(row);

    if (this.table) {
      const { cols } = this.table;
      if (
        row.length >= 2 &&
        gap < TABLE_ROW_GAP &&
        Math.abs(row[0].x - cols[0]) < 8 &&
        !/:\s*$/.test(row[0].str)
      ) {
        this.table.rows.push(this.cells(row, cols));
        return;
      }
      this.table = null;
    }

    // Header cells are words: a row of numbers is data, not a header.
    if (row.length >= opts.tableMin && !row.some((it) => /^\d/.test(it.str))) {
      const cols: number[] = [];
      for (const it of row) if (!cols.some((c) => Math.abs(c - it.x) < 4)) cols.push(it.x);
      cols.sort((a, b) => a - b);
      const block = { type: 'table' as const, head: this.cells(row, cols), rows: [] as string[][] };
      this.blocks.push(block);
      this.table = { cols, rows: block.rows };
      this.lastFields = [];
      return;
    }

    if (row.length === 1 && isHeadingText(text)) {
      this.heading(text, wrapped);
      return;
    }

    // "label  value" pairs, one per column.
    const buckets = new Map<number, Item[]>();
    for (const it of row) {
      const col = Math.max(0, opts.columns.findLastIndex((c) => it.x >= c.from - 1));
      buckets.set(col, [...(buckets.get(col) ?? []), it]);
    }
    let labelOnly: FieldRow | null = null; // a label of this row still waiting for its value
    for (const [col, items] of [...buckets].sort((a, b) => a[0] - b[0])) {
      const last = this.lastFields[col] ?? null;
      if (items[0].x >= opts.columns[col].valueFrom) {
        // A lone value far right belongs to the label on its left…
        if (labelOnly && col > 0) {
          labelOnly.value = rowText(items);
          labelOnly = null;
          continue;
        }
        // …otherwise the previous value continues on this line.
        if (last) last.value = joinWrapped(last.value, rowText(items), wrapped);
        else this.text(rowText(items), wrapped);
        continue;
      }
      const [label, ...value] = items;
      const valueText = rowText(value);
      if (!valueText) {
        if (last && wrapped && last.label === label.str) continue; // repeated label
        if (last && wrapped && !/:\s*$/.test(last.label)) {
          last.label = joinWrapped(last.label, label.str, true); // wrapped label
          continue;
        }
        if (!/:\s*$/.test(label.str) && label.str.length > 45) {
          this.text(label.str, wrapped && !!this.lastBlock('text'));
          this.lastFields[col] = null;
          continue;
        }
      } else if (last && wrapped && last.value && !/:\s*$/.test(last.label)) {
        // Label and value both wrapped onto this line.
        last.label = joinWrapped(last.label, label.str, true);
        last.value = joinWrapped(last.value, valueText, true);
        continue;
      }
      const added = this.field(label.str, valueText, col);
      labelOnly = valueText ? null : added;
    }
  }

  private cells(row: Item[], cols: number[]): string[] {
    const cells: Item[][] = cols.map(() => []);
    for (const it of row) {
      const i = Math.max(0, cols.findLastIndex((c) => it.x >= c - 3));
      cells[i].push(it);
    }
    return cells.map((c) =>
      c
        .sort((a, b) => b.y - a.y || a.x - b.x)
        .map((it) => it.str)
        .join(' ')
    );
  }

  /** Two-column list (equipment): wrapped lines are merged per column. */
  columnList(items: Item[], splitX: number) {
    const entries: string[] = [];
    for (const column of [items.filter((it) => it.x < splitX), items.filter((it) => it.x >= splitX)]) {
      let prev: Item | null = null;
      for (const it of [...column].sort((a, b) => b.y - a.y || a.x - b.x)) {
        if (prev && Math.abs(prev.y - it.y) <= 2) entries[entries.length - 1] += ` ${it.str}`;
        else if (prev && prev.y - it.y < WRAP_GAP) entries[entries.length - 1] = joinWrapped(entries[entries.length - 1], it.str, true);
        else entries.push(it.str);
        prev = it;
      }
    }
    this.list(entries);
  }
}

/** Items printed right under a photo (its caption) — not report text. */
function captionFilter(images: Placement[]) {
  return (it: Item) =>
    !images.some(
      (img) =>
        it.y < img.y && it.y > img.y - 30 && it.x + it.w / 2 > img.x && it.x + it.w / 2 < img.x + img.w
    );
}

type PdfImage = {
  width: number;
  height: number;
  kind?: number;
  data?: Uint8Array | Uint8ClampedArray;
  bitmap?: ImageBitmap;
};

/** Draw a decoded PDF image object onto a canvas. */
function imageToCanvas(img: PdfImage): HTMLCanvasElement | null {
  const { width, height } = img;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (img.bitmap) {
    ctx.drawImage(img.bitmap, 0, 0);
    return canvas;
  }
  if (!img.data) return null;

  const pixels = width * height;
  const rgba = new Uint8ClampedArray(pixels * 4);
  if (img.kind === 3) {
    rgba.set(img.data.subarray(0, pixels * 4));
  } else if (img.kind === 2) {
    for (let i = 0, j = 0; i < pixels; i++, j += 3) {
      rgba[i * 4] = img.data[j];
      rgba[i * 4 + 1] = img.data[j + 1];
      rgba[i * 4 + 2] = img.data[j + 2];
      rgba[i * 4 + 3] = 255;
    }
  } else {
    return null; // 1-bit masks — never photos
  }
  ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
  return canvas;
}

const IMAGE_TIMEOUT_MS = 15_000;

/**
 * Resolve a decoded image object. In browsers pdf.js decodes images off the
 * main thread, so they are usually NOT ready when the operator list returns —
 * wait for them instead of reading synchronously.
 */
function getImageObject(page: PDFPageProxy, name: string): Promise<PdfImage | null> {
  const store = name.startsWith('g_') ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), IMAGE_TIMEOUT_MS);
    try {
      store.get(name, (data: PdfImage) => {
        clearTimeout(timer);
        resolve(data ?? null);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

// ── Field mapping ────────────────────────────────────────────────────

/** "25.11.2020", "28/06/2024" or "6/12/2023" (day first) → ISO date. */
function isoDate(value?: string): string | null {
  const m = value?.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

function integer(value?: string): number | null {
  const digits = value?.replace(/\D/g, '');
  return digits ? Number(digits) : null;
}

function toFuel(value?: string): FuelType | undefined {
  if (!value) return undefined;
  const v = norm(value);
  if (v.includes('hybride')) return 'hybride';
  if (v.includes('electrique')) return 'electrique';
  if (v.includes('diesel') || v.includes('gazole')) return 'diesel';
  if (v.includes('gpl')) return 'gpl';
  return 'essence';
}

function toGearbox(value?: string): CarInput['gearbox'] | undefined {
  if (!value) return undefined;
  return /auto|bva|dsg|edc|eat|cvt/i.test(value) ? 'automatique' : 'manuelle';
}

/** "MAN 6 VIT" → "Boîte manuelle 6 vitesses". */
function gearboxLabel(value?: string): string | null {
  const gearbox = toGearbox(value);
  if (!gearbox) return null;
  const speeds = value?.match(/(\d+)/)?.[1];
  return `Boîte ${gearbox}${speeds ? ` ${speeds} vitesses` : ''}`;
}

function toPowerHp(value?: string): number | null {
  if (!value) return null;
  const cv = value.match(/(\d+)\s*(?:CV|ch)\b/i);
  if (cv) return Number(cv[1]);
  const kw = value.match(/(\d+)\s*kW/i);
  return kw ? Math.round(Number(kw[1]) * 1.36) : null;
}

/** "OPEL" → "Opel", "MERCEDES-BENZ" → "Mercedes-Benz"; BMW, DS, VW stay. */
function brandCase(make: string): string {
  if (make !== make.toUpperCase() || make.length <= 3) return make;
  return make.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());
}

const MULTI_WORD_MAKES = /^(land rover|alfa romeo|aston martin|mercedes benz|rolls royce)\b/i;

/** "Volkswagen Polo 1.0 TSI Life" → make, model and the rest as version. */
function splitName(name: string): { make: string; model?: string; version?: string } {
  const words = name.trim().split(/\s+/);
  const makeWords = MULTI_WORD_MAKES.test(name) ? 2 : 1;
  return {
    make: brandCase(words.slice(0, makeWords).join(' ')),
    model: words[makeWords],
    version: words.slice(makeWords + 1).join(' ') || undefined,
  };
}

function cleanVin(value?: string): string | null {
  const vin = value?.replace(/\s+/g, '');
  return vin && /^[A-HJ-NPR-Z0-9]{11,17}$/i.test(vin) ? vin.toUpperCase() : null;
}

/** Equipment worth advertising, matched against the report's equipment list. */
const HIGHLIGHTS: [RegExp, string | ((m: RegExpMatchArray) => string)][] = [
  [/phares principaux à (?:del|led)|phares - phares led/i, 'Phares LED'],
  [/phares x[ée]non\/led/i, 'Phares Xénon / LED'],
  [/cam[ée]ra (?:de recul|arri[èe]re)/i, 'Caméra de recul'],
  [/aide au stationnement à l'avant et à l'arrière/i, 'Radars de stationnement avant et arrière'],
  [/capteurs arri[èe]re/i, 'Radars de stationnement arrière'],
  [/appareil de navigation|syst[èe]me de navigation|\bgps oui\b/i, 'GPS / navigation'],
  [/full link|mirror ?link|carplay|android auto/i, 'Apple CarPlay / Android Auto'],
  [/climatronic|clim(?:atisation|\.)? automatique/i, 'Climatisation automatique'],
  [/r[ée]gulateur de vitesse adaptatif/i, 'Régulateur de vitesse adaptatif'],
  [/r[ée]gulateur de vitesse(?! adaptatif)/i, 'Régulateur de vitesse'],
  [/cockpit num[ée]rique/i, 'Cockpit numérique'],
  [/recharge par induction/i, 'Recharge smartphone sans fil'],
  [/commande vocale/i, 'Commande vocale'],
  [/d[ée]tecteur de lumi[èe]re\/pluie/i, 'Allumage automatique des feux et essuie-glaces'],
  [/r[ée]tro(?:viseur)?\.? ext[^,]*rabattable [ée]lectr/i, 'Rétroviseurs électriques rabattables'],
  [/volant cuir multifonction|volant en cuir\s*•\s*multifonction/i, 'Volant cuir multifonction'],
  [/palettes de changement de vitesse/i, 'Palettes au volant'],
  [/si[èe]ges? chauffants?/i, 'Sièges chauffants'],
  [/jantes en alliage l[ée]ger\s*[\d,]+J\s*x\s*(\d+)/i, (m) => `Jantes alliage ${m[1]}"`],
  [/roues en alliage/i, 'Jantes alliage'],
];

function equipmentHighlights(text: string): string[] {
  const found: string[] = [];
  for (const [pattern, label] of HIGHLIGHTS) {
    // Reports also list what the car does NOT have ("Sans siège chauffant").
    const re = new RegExp(`(?<!sans\\s)(?<!sans\\s\\S+\\s)${pattern.source}`, 'i');
    const m = text.match(re);
    if (m) found.push(typeof label === 'string' ? label : label(m));
  }
  return found;
}

function buildDescription(
  car: Partial<CarInput>,
  specs: { fuel?: string; gearbox?: string | null; keys?: number | null },
  highlights: string[]
): string | null {
  if (!car.make) return null;
  const reg = car.first_registration?.split('-');
  const head = [
    [car.make, car.model, car.version].filter(Boolean).join(' '),
    reg ? `mise en circulation ${reg[1]}/${reg[0]}` : null,
    car.mileage_km ? `${car.mileage_km.toLocaleString('fr-FR')} km` : null,
  ]
    .filter(Boolean)
    .join(' — ');

  const line = [
    specs.fuel,
    car.engine_cc ? `${car.engine_cc.toLocaleString('fr-FR')} cm³` : null,
    car.power_hp ? `${car.power_hp} ch` : null,
    specs.gearbox,
    car.doors ? `${car.doors} portes` : null,
    car.seats ? `${car.seats} places` : null,
    specs.keys ? `${specs.keys} clés` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const parts = [`${head}.`, line];
  if (highlights.length) {
    parts.push(`Équipements :\n${highlights.map((h) => `• ${h}`).join('\n')}`);
  }
  return parts.filter(Boolean).join('\n\n');
}

function withDescription(
  car: Partial<CarInput>,
  specs: Parameters<typeof buildDescription>[1],
  equipmentText: string
): Partial<CarInput> {
  return { ...car, description_fr: buildDescription(car, specs, equipmentHighlights(equipmentText)) };
}

const yearOf = (iso: string | null) => (iso ? Number(iso.slice(0, 4)) : undefined);

/** Caption of the nearest heading at or above the photo's bottom edge. */
function headingFor<H extends { y: number }>(image: Placement, headings: H[]): H | null {
  const candidates = headings.filter((h) => h.y >= image.y);
  return candidates.length ? candidates.reduce((a, b) => (b.y < a.y ? b : a)) : null;
}

// ── Macadam "Rapport d'inspection du véhicule" ───────────────────────

// Page body limits (PDF points, origin bottom-left) — skips header & footer.
const INSPECTION_BODY_TOP = 780;
const INSPECTION_BODY_BOTTOM = 30;
const SUGGESTED_CAPTION = /3\/4|int[ée]rieur|console|moteur|cam[ée]ra|gps|kilom[ée]trage/i;
const DAMAGE_HEADING = /^\d+\s+-\s+/;

function macadamInspection(): LayoutParser {
  const fields = new Map<string, string>();
  const damages: ReportDamage[] = [];
  let equipmentText = '';
  // Carried across pages: sections and damage blocks flow onto the next page.
  let section = '';
  let damageGroup = '';
  let damageCaption = '';
  let damageIndex: number | null = null;
  const sheet = new SheetBuilder();
  const titles = new Map<string, string>();
  const readOpts: ReadOptions = { columns: [{ from: 0, valueFrom: 150 }], tableMin: 3 };

  return {
    sheet,
    source: 'macadam-inspection',
    page({ items: all, images }) {
      const items = all.filter(
        (it) => it.y > INSPECTION_BODY_BOTTOM && it.y < INSPECTION_BODY_TOP
      );

      // "» Section" banners, and the section in effect at a given height.
      const banners = items
        .filter((it) => it.str.startsWith('»'))
        .map((it) => {
          const title = it.str.replace(/^»\s*/, '').trim();
          titles.set(norm(title), title);
          return { y: it.y, name: norm(title) };
        });
      const pageStartSection = section;
      const sectionAt = (y: number) => {
        const above = banners.filter((b) => b.y > y);
        return above.length
          ? above.reduce((a, b) => (b.y < a.y ? b : a)).name
          : pageStartSection;
      };
      const isCommercial = (s: string) => s.includes('photos commerciales');
      const isDamage = (s: string) => s.includes('photos des dommages');

      // Full content: consecutive rows of one section, fed as a chunk.
      sheet.newPage();
      const notCaption = captionFilter(images);
      const chunks: { name: string; rows: Item[][] }[] = [];
      for (const row of toRows(items.filter(notCaption))) {
        if (row[0].str.startsWith('»')) continue;
        const name = sectionAt(row[0].y + 1);
        if (chunks.at(-1)?.name !== name) chunks.push({ name, rows: [] });
        chunks.at(-1)!.rows.push(row);
      }
      for (const { name, rows } of chunks) {
        if (isCommercial(name) || isDamage(name)) continue; // photos, kept apart
        sheet.section(titles.get(name) ?? (name || "Vue d'ensemble"));
        if (name.includes('equipement')) sheet.columnList(rows.flat(), 300);
        else sheet.rows(rows, readOpts);
      }

      // Text: label/value rows, equipment list, damage headings.
      const pageStartDamageCaption = damageCaption;
      const pageStartDamageIndex = damageIndex;
      const damageHeadings: { item: Item; text: string; index: number }[] = [];
      for (const row of toRows(items)) {
        const rowSection = sectionAt(row[0].y + 1);
        const text = rowText(row);

        if (isDamage(rowSection)) {
          if (DAMAGE_HEADING.test(text)) {
            damages.push({ group: damageGroup, label: text.replace(DAMAGE_HEADING, '') });
            damageIndex = damages.length - 1;
            damageHeadings.push({ item: row[0], text, index: damageIndex });
            damageCaption = text;
          } else if (norm(row[0].str) === 'commentaire' && row.length > 1 && damages.length) {
            const last = damages[damages.length - 1];
            last.label += ` (${rowText(row.slice(1))})`;
          } else if (text === text.toUpperCase() && /[A-Z]{4}/.test(text)) {
            damageGroup = text;
          }
        } else if (rowSection.includes('equipement')) {
          equipmentText += ` ${text}`;
        } else if (!isCommercial(rowSection) && !row[0].str.startsWith('»') && row.length > 1) {
          const label = norm(row[0].str);
          if (!fields.has(label)) fields.set(label, rowText(row.slice(1)));
        }
      }

      const photos: PhotoSpec[] = [];
      for (const image of images) {
        const { x, y, w, h } = image;
        // Skip the page-header logo.
        if (y + h / 2 > INSPECTION_BODY_TOP) continue;
        const photoSection = sectionAt(y + h);
        const commercial = isCommercial(photoSection);
        if (!commercial && !isDamage(photoSection)) continue; // e.g. cover duplicates

        let caption: string;
        let damage: number | null = null;
        if (commercial) {
          // Caption sits just below the photo, possibly on two lines.
          caption = items
            .filter((it) => it.y < y && it.y > y - 30 && it.x + it.w / 2 > x && it.x + it.w / 2 < x + w)
            .sort((a, b) => b.y - a.y || a.x - b.x)
            .map((it) => it.str)
            .join(' ');
        } else {
          // Damage photos belong to the nearest numbered heading above them.
          const above = damageHeadings.filter((d) => d.item.y > y + h);
          const nearest = above.length ? above.reduce((a, b) => (b.item.y < a.item.y ? b : a)) : null;
          caption = nearest?.text ?? pageStartDamageCaption;
          damage = nearest ? nearest.index : pageStartDamageIndex;
        }
        photos.push({
          image,
          section: commercial ? 'commercial' : 'damage',
          caption: caption || 'Photo',
          suggested: commercial && SUGGESTED_CAPTION.test(caption),
          damage,
        });
      }

      if (banners.length) section = banners.reduce((a, b) => (b.y < a.y ? b : a)).name;
      return photos;
    },

    finish() {
      if (!fields.has('marque')) {
        throw new Error("Ce PDF ne ressemble pas à un rapport d'inspection (marque introuvable).");
      }
      const firstRegistration = isoDate(fields.get('date de 1ere immatriculation'));
      const gearbox = fields.get('boite de vitesse');
      const color = fields
        .get('couleur exterieure')
        ?.split('/')[0]
        .replace(/["“”]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      const car: Partial<CarInput> = {
        make: fields.get('marque'),
        model: fields.get('modele'),
        year: yearOf(firstRegistration),
        first_registration: firstRegistration,
        mileage_km: integer(fields.get('kilometrage')) ?? undefined,
        fuel: toFuel(fields.get('carburant')),
        gearbox: toGearbox(gearbox),
        engine_cc: integer(fields.get('cylindree')),
        power_hp: toPowerHp(fields.get('puissance')),
        doors: integer(fields.get('nombre de portes')),
        seats: integer(fields.get('nombre de sieges')),
        color: color || null,
      };
      return {
        reportNumber: fields.get('n° de rapport') ?? null,
        inspectedAt: fields.get('inspecte le') ?? null,
        vin: fields.get('n° de chassis') ?? null,
        car: withDescription(
          car,
          {
            fuel: fields.get('carburant'),
            gearbox: gearbox?.replace(/(\d+)-Vitesses?/i, '$1 vitesses'),
            keys: integer(fields.get('nombre de cles')),
          },
          equipmentText
        ),
        damages,
      };
    },
  };
}

// ── Macadam appraisal ("AppraisalPdf") ───────────────────────────────
// Page 1: photos above the "<Make Model>: <plate>" bar, then two columns of
// "label  value". Damages are "Part, Damage, Repair" bars followed by photos.

const APPRAISAL_COLUMNS = [0, 310];
const APPRAISAL_DAMAGE = /^[^,]+,\s*[^,]+,\s*\S/;

function macadamAppraisal(): LayoutParser {
  const fields = new Map<string, string>();
  const damages: ReportDamage[] = [];
  let title = '';
  let equipmentText = '';
  let damageCaption = '';
  let damageIndex: number | null = null;
  const sheet = new SheetBuilder();
  const readOpts: ReadOptions = {
    columns: [
      { from: 0, valueFrom: 180 },
      { from: 310, valueFrom: 440 },
    ],
    tableMin: 6,
    wrapGap: 1, // rows are only ~4pt apart across the two columns: never wrap
  };

  return {
    sheet,
    source: 'macadam-appraisal',
    page({ num, items, images }) {
      const pageStartCaption = damageCaption;
      const pageStartIndex = damageIndex;
      const headings: { y: number; text: string; index: number }[] = [];
      let section = '';
      let titleY = Infinity;
      sheet.newPage();
      if (num === 1) sheet.section('Véhicule');

      for (const row of toRows(items, 3)) {
        const text = rowText(row);
        if (row[0].x > 150 && APPRAISAL_DAMAGE.test(text)) {
          damages.push({ group: '', label: text });
          damageIndex = damages.length - 1;
          headings.push({ y: row[0].y, text, index: damageIndex });
          damageCaption = text;
        } else if (num === 1 && !title && /:\s*\S+$/.test(text) && row[0].x < 92) {
          title = text; // "Opel Grandland-X-2017: GS221WT"
          titleY = row[0].y;
        } else if (num === 1 && row.length === 1 && row[0].x < 92) {
          section = norm(text); // "Options", "Pneu", "Matériel de secours"
          sheet.section(text);
        } else if (num === 1) {
          if (section === 'options') equipmentText += ` ${text}`;
          collectFields(row, APPRAISAL_COLUMNS, fields);
          if (row[0].y < titleY) sheet.row(row, readOpts);
        }
      }

      const photos: PhotoSpec[] = [];
      for (const image of images) {
        if (image.y > titleY) {
          photos.push({ image, section: 'commercial', caption: 'Photo', suggested: true });
          continue;
        }
        // Damage photos sit below their bar, possibly on the next page.
        const above = headings.filter((h) => h.y > image.y + image.h);
        const nearest = above.length ? above.reduce((a, b) => (b.y < a.y ? b : a)) : null;
        const caption = nearest?.text ?? pageStartCaption;
        const damage = nearest ? nearest.index : pageStartIndex;
        if (caption) photos.push({ image, section: 'damage', caption, suggested: false, damage });
      }
      return photos;
    },

    finish(fileName) {
      const version = fields.get('version') ?? '';
      if (!title && !version) {
        throw new Error("Ce PDF ne ressemble pas à un rapport Macadam (véhicule introuvable).");
      }
      // Version: "OPEL Grandland / 2021 / 5P / SUV 1.2 TURBO 130ch"
      const segments = version.split('/').map((s) => s.trim());
      const [titleName, plate] = title.split(/:\s*/);
      const name = splitName(segments[0] || titleName.replace(/-\d{4}$/, ''));
      const make = titleName ? splitName(titleName).make : name.make;
      const firstRegistration = isoDate(fields.get('1iere mec'));
      const gearbox = fields.get('boite');

      const car: Partial<CarInput> = {
        make,
        model: [name.model, name.version].filter(Boolean).join(' ') || undefined,
        version: segments.at(-1) && segments.length > 1 ? segments.at(-1) : null,
        year: yearOf(firstRegistration),
        first_registration: firstRegistration,
        immatriculation: plate?.trim() || null,
        mileage_km: integer(fields.get('kilometrage inspection')) ?? undefined,
        fuel: toFuel(fields.get('carburant')),
        gearbox: toGearbox(gearbox),
        power_hp: toPowerHp(version) ?? toPowerHp(`${fields.get('puissance kw') ?? ''} kW`),
        doors: integer(fields.get('nbre portes')),
        seats: integer(fields.get('nbre sieges')),
        color: fields.get('couleur carrosserie') || null,
      };
      return {
        reportNumber: fileName.match(/AppraisalPdf_\w*?_?(\d+)/i)?.[1] ?? null,
        inspectedAt: null,
        vin: cleanVin(fields.get('n° chassis')),
        car: withDescription(
          car,
          {
            fuel: fields.get('carburant'),
            gearbox: gearboxLabel(gearbox),
            keys: integer(fields.get('nbre cles total')),
          },
          equipmentText
        ),
        damages,
      };
    },
  };
}

// ── Macadam "Rapport d'évaluation" (Leasys…) ─────────────────────────
// Two columns of "label  value" under CAPS headings; damages are numbered
// "N | Part" blocks to the right of their photos; commercial photos last.
// The "Rapport d'inspection" printed from the Macadam portal (Ayvens…) is the
// same template with plain "Part" headings and no fuel/gearbox/power fields.

const EVALUATION_COLUMNS = [0, 298];
const EVALUATION_HEADER = 790;
const EVALUATION_FOOTER = 20;
const EVALUATION_DAMAGE = /^\d+\s*\|\s*/;

function macadamEvaluation({ plainDamageHeadings = false } = {}): LayoutParser {
  const fields = new Map<string, string>();
  const damages: ReportDamage[] = [];
  let section = '';
  let damageGroup = '';
  let damageCaption = '';
  let equipmentText = '';
  let commercialCount = 0;
  let damageIndex: number | null = null;
  const sheet = new SheetBuilder();
  const readOpts: ReadOptions = {
    columns: [
      { from: 0, valueFrom: 200 },
      { from: 298, valueFrom: 440 },
    ],
    tableMin: 5,
  };

  return {
    sheet,
    source: plainDamageHeadings ? 'macadam-portal' : 'macadam-evaluation',
    page({ num, items: all, images }) {
      const items = all.filter((it) => it.y > EVALUATION_FOOTER && it.y < EVALUATION_HEADER);
      const pageStartSection = section;
      const pageStartCaption = damageCaption;
      const pageStartIndex = damageIndex;
      const headings: { y: number; text: string; index: number }[] = [];
      const sectionStarts: { y: number; name: string }[] = [];
      sheet.newPage();
      if (num === 1) sheet.section('Synthèse');

      const rows = mergeHeaderFragments(toRows(items), readOpts.tableMin);
      for (const [i, row] of rows.entries()) {
        const text = rowText(row);
        const key = norm(text);
        // Plain headings are recognised by the "Type de dommage" row below them.
        const plainHeading =
          plainDamageHeadings &&
          row.length === 1 &&
          norm(rows[i + 1]?.[0].str ?? '') === 'type de dommage';
        if (row.length === 1 && row[0].x < 40 && (text === text.toUpperCase() || key === 'photos commerciales')) {
          section = key;
          sectionStarts.push({ y: row[0].y, name: key });
          if (key !== 'dommages' && key !== 'photos commerciales') sheet.section(text);
        } else if (section === 'dommages') {
          if (row.length === 1 && row[0].x < 40) {
            damageGroup = text; // "Intérieur", "Extérieur"…
          } else if (plainHeading || EVALUATION_DAMAGE.test(text)) {
            damageCaption = text.replace(EVALUATION_DAMAGE, '');
            damages.push({ group: damageGroup, label: damageCaption });
            damageIndex = damages.length - 1;
            headings.push({ y: row[0].y, text: damageCaption, index: damageIndex });
          } else if (damages.length && row.length > 1) {
            const last = damages[damages.length - 1];
            const value = rowText(row.slice(1));
            if (norm(row[0].str) === 'type de dommage') last.label += ` : ${value}`;
            else if (norm(row[0].str) === 'mode de reparation') last.label += ` (${value})`;
          }
        } else if (section !== 'photos commerciales') {
          if (section === 'options') equipmentText += ` ${text}`;
          collectFields(row, EVALUATION_COLUMNS, fields);
          sheet.row(row, readOpts);
        }
      }

      const sectionAt = (y: number) => {
        const above = sectionStarts.filter((s) => s.y > y);
        return above.length ? above.reduce((a, b) => (b.y < a.y ? b : a)).name : pageStartSection;
      };

      const photos: PhotoSpec[] = [];
      for (const image of images) {
        if (image.y + image.h / 2 > EVALUATION_HEADER) continue; // header logo
        const imageSection = sectionAt(image.y + image.h);
        if (imageSection === 'photos commerciales') {
          commercialCount++;
          photos.push({
            image,
            section: 'commercial',
            caption: `Photo ${commercialCount}`,
            suggested: commercialCount <= UNCAPTIONED_SUGGESTED,
          });
        } else if (imageSection === 'dommages') {
          const heading = headingFor(image, headings);
          const caption = heading?.text ?? pageStartCaption;
          const damage = heading ? heading.index : pageStartIndex;
          if (caption) photos.push({ image, section: 'damage', caption, suggested: false, damage });
        }
        // Cover photo (page 1) duplicates the first commercial one.
      }
      return photos;
    },

    finish() {
      if (!fields.has('marque')) {
        throw new Error("Ce PDF ne ressemble pas à un rapport d'évaluation (marque introuvable).");
      }
      const firstRegistration = isoDate(fields.get('premiere immatriculation'));
      const gearbox = fields.get('boite de vitesses');
      const color = fields.get('couleur carrosserie');
      const metallic = norm(fields.get('nature de peinture') ?? '').startsWith('metal');
      const car: Partial<CarInput> = {
        make: brandCase(fields.get('marque')!),
        model: fields.get('modele'),
        year: yearOf(firstRegistration),
        first_registration: firstRegistration,
        mileage_km: integer(fields.get('kilometrage')) ?? undefined,
        fuel: toFuel(fields.get('type de carburant')),
        gearbox: toGearbox(gearbox),
        engine_cc: integer(fields.get('cylindree')),
        power_hp: toPowerHp(fields.get('puissance')),
        doors: integer(fields.get('nbre portes')),
        seats: integer(fields.get('nbre sieges')),
        color: color ? `${color}${metallic ? ' métallisé' : ''}` : null,
        immatriculation: fields.get('immatriculation') || null,
      };
      return {
        reportNumber: null,
        inspectedAt: fields.get("date de l'inspection")?.split(' ')[0] ?? null,
        vin: cleanVin(fields.get('vin')),
        car: withDescription(
          car,
          {
            fuel: fields.get('type de carburant'),
            gearbox: gearboxLabel(gearbox),
            keys: integer(fields.get('nbre cles total')),
          },
          equipmentText
        ),
        damages,
      };
    },
  };
}

// ── Openlane "CarReport" ─────────────────────────────────────────────
// Title "Make Model Version - Fuel - Gearbox - hp - km", "label  value" rows,
// an options list, a numbered damage list and an uncaptioned photo gallery.

// Labels on the left, values from here on; the damage list also starts here.
const OPENLANE_VALUES_X = 300;
const OPENLANE_DAMAGE = /^\d+\.\s*(.+?)\s*:?$/;

function openlane(): LayoutParser {
  const fields = new Map<string, string>();
  const damages: ReportDamage[] = [];
  let title = '';
  let plate: string | null = null;
  let section = '';
  let damageGroup = '';
  let equipmentText = '';
  let galleryCount = 0;
  const sheet = new SheetBuilder();
  const readOpts: ReadOptions = { columns: [{ from: 0, valueFrom: OPENLANE_VALUES_X }], tableMin: 99 };

  return {
    sheet,
    source: 'openlane',
    page({ num, items, images }) {
      let galleryY = Infinity;
      sheet.newPage();
      if (num === 1) sheet.section('Caractéristiques');
      for (const row of toRows(items)) {
        const text = rowText(row);
        const key = norm(text);
        if (key === 'toutes les options' || key === 'vos notes' || key === 'dommages a la voiture') {
          section = key;
          if (key !== 'dommages a la voiture') sheet.section(text);
        } else if (key === 'galerie photo') {
          section = key;
          galleryY = row[0].y;
        } else if (num === 1 && !title) {
          title = text;
        } else if (section === 'toutes les options') {
          equipmentText += ` ${text}`;
          sheet.list(row.map((it) => it.str));
        } else if (section === 'vos notes') {
          sheet.text(text);
        } else if (section === 'dommages a la voiture') {
          // The car diagram's numbers sit on the left; the list on the right.
          const list = row.filter((it) => it.x >= OPENLANE_VALUES_X);
          const m = list[0]?.str.match(OPENLANE_DAMAGE);
          if (m) damages.push({ group: damageGroup, label: `${m[1]} : ${rowText(list.slice(1))}` });
          else if (list.length === 1) damageGroup = list[0].str; // "Dégâts courants"
        } else if (num === 1) {
          const immat = text.match(/^Immatriculation\s*:\s*(\S+)/i);
          if (immat) plate = immat[1];
          else collectFields(row, [0], fields);
          sheet.row(row, readOpts);
        }
      }

      if (section !== 'galerie photo') return [];
      return images
        .filter((image) => image.y < galleryY)
        .map((image) => {
          galleryCount++;
          return {
            image,
            section: 'commercial' as const,
            caption: `Photo ${galleryCount}`,
            suggested: galleryCount <= UNCAPTIONED_SUGGESTED,
          };
        });
    },

    finish(fileName) {
      // "Volkswagen Polo 1.0 TSI Life - Essence - Automatique - 95 hp - 62.605 km"
      const name = title.split(' - ')[0];
      if (!name || !fields.has('kilometrage')) {
        throw new Error("Ce PDF ne ressemble pas à un rapport Openlane (véhicule introuvable).");
      }
      const { make, model, version } = splitName(name);
      const firstRegistration = isoDate(fields.get('premiere immatriculation'));
      const gearbox = fields.get('type de transmission');
      const car: Partial<CarInput> = {
        make,
        model,
        version: version ?? null,
        year: yearOf(firstRegistration),
        first_registration: firstRegistration,
        immatriculation: plate,
        mileage_km: integer(fields.get('kilometrage')) ?? undefined,
        fuel: toFuel(fields.get('type de carburant')),
        gearbox: toGearbox(gearbox),
        engine_cc: integer(fields.get('cylindree')),
        power_hp: toPowerHp(fields.get('puissance')),
        doors: integer(fields.get('portes')),
        seats: integer(fields.get('nombre de places')),
        color: fields.get('couleur exterieure') || null,
      };
      return {
        reportNumber: fileName.match(/CarReport-(\d+)/i)?.[1] ?? null,
        inspectedAt: null,
        vin: cleanVin(fields.get('numero de chassis')),
        car: withDescription(
          car,
          {
            fuel: fields.get('type de carburant'),
            gearbox: gearboxLabel(gearbox),
            keys: integer(fields.get('nombre de cles')),
          },
          equipmentText
        ),
        damages,
      };
    },
  };
}

// ── DEKRA Automotive Solutions "Rapport d'évaluation" ────────────────
// Three columns of "label  value" under green banners, an uncaptioned
// thumbnail gallery, then two columns of numbered damage cards
// (Elément / Position / Dommages / Intensité / Opération) next to their photo.
// Every photo links to its full-size original on DEKRA's server.

const DEKRA_COLUMNS = [0, 200, 375];
const DEKRA_HEADER = 740;
const DEKRA_FOOTER = 50;
const DEKRA_SECTIONS = new Set([
  'details vehicule',
  "details d'evaluation",
  'autres informations techniques',
  'options / equipements',
  'pneumatiques',
  'dommages',
]);
const DEKRA_CARD_LABELS = new Set(['element', 'position', 'dommages', 'intensite', 'operation']);
// Gallery order: exterior views, then dashboard and cluster.
const DEKRA_SUGGESTED = 6;

type DekraCard = { y: number; x: number; labelX: number; fields: Map<string, string> };

/** Damage cards of one page column, read top to bottom. */
function dekraCards(items: Item[]): DekraCard[] {
  const labels = items.filter((it) => DEKRA_CARD_LABELS.has(norm(it.str)));
  if (!labels.length) return [];
  const labelX = Math.min(...labels.map((it) => it.x));
  // Card numbers sit left of the labels and would break row reading.
  const body = items.filter((it) => !(it.x < labelX - 1 && /^\d+$/.test(it.str)));

  const cards: DekraCard[] = [];
  let card: DekraCard | null = null;
  let last = '';
  for (const row of toRows(body)) {
    const key = norm(row[0].str);
    if (Math.abs(row[0].x - labelX) < 5 && DEKRA_CARD_LABELS.has(key)) {
      if (key === 'element') {
        card = { y: row[0].y, x: row[0].x, labelX, fields: new Map() };
        cards.push(card);
      }
      card?.fields.set(key, rowText(row.slice(1)));
      last = key;
    } else if (card && last) {
      // Wrapped value: "Acceptable (Pour" / "mémoire)".
      card.fields.set(last, `${card.fields.get(last) ?? ''} ${rowText(row)}`.trim());
    }
  }
  return cards;
}

function dekraDamage(card: DekraCard): ReportDamage {
  const get = (k: string) => {
    const v = card.fields.get(k)?.trim();
    return v && v !== '-' ? v : '';
  };
  const part = [get('element'), get('position').toLowerCase()].filter(Boolean).join(' ');
  const what = [get('dommages'), get('intensite').toLowerCase()].filter(Boolean).join(', ');
  return {
    group: get('operation') || 'Dommages',
    label: what ? `${part} : ${what}` : part,
  };
}

function dekra(): LayoutParser {
  const fields = new Map<string, string>();
  const damages: ReportDamage[] = [];
  let section = '';
  let equipmentText = '';
  let otherText = '';
  let galleryCount = 0;
  const sheet = new SheetBuilder();
  const readOpts: ReadOptions = {
    columns: DEKRA_COLUMNS.map((from) => ({ from, valueFrom: from + 70 })),
    tableMin: 4,
  };

  return {
    sheet,
    source: 'dekra',
    page({ items: all, images }) {
      const items = all.filter((it) => it.y > DEKRA_FOOTER && it.y < DEKRA_HEADER);
      const pageStartSection = section;
      const sectionStarts: { y: number; name: string }[] = [];
      const damageItems: Item[] = [];
      const notCaption = captionFilter(images);
      sheet.newPage();

      for (const row of toRows(items)) {
        const text = rowText(row);
        const key = norm(text);
        if (row.length === 1 && row[0].x < 45 && DEKRA_SECTIONS.has(key)) {
          section = key;
          sectionStarts.push({ y: row[0].y, name: key });
          if (key !== 'dommages') sheet.section(text);
        } else if (section === 'dommages') {
          damageItems.push(...row);
        } else if (section === 'options / equipements') {
          equipmentText += ` ${text}`;
          sheet.list(row.map((it) => it.str));
        } else {
          if (section === 'details vehicule' || section === "details d'evaluation") {
            collectFields(row, DEKRA_COLUMNS, fields);
          } else if (section === 'autres informations techniques') {
            otherText += ` ${text}`;
          }
          const kept = row.filter(notCaption);
          if (section && kept.length) sheet.row(kept, readOpts);
        }
      }

      // Damage cards come in two columns; list them in reading order.
      const mid = 297;
      const cards = [
        ...dekraCards(damageItems.filter((it) => it.x < mid)),
        ...dekraCards(damageItems.filter((it) => it.x >= mid)),
      ].sort((a, b) => b.y - a.y || a.x - b.x);
      const firstCard = damages.length;
      damages.push(...cards.map(dekraDamage));

      const sectionAt = (y: number) => {
        const above = sectionStarts.filter((s) => s.y > y);
        return above.length ? above.reduce((a, b) => (b.y < a.y ? b : a)).name : pageStartSection;
      };

      const photos: PhotoSpec[] = [];
      for (const image of images) {
        if (image.y + image.h / 2 > DEKRA_HEADER) continue; // DEKRA / client logos
        const imageSection = sectionAt(image.y + image.h);
        if (imageSection === "details d'evaluation") {
          galleryCount++;
          photos.push({
            image,
            section: 'commercial',
            caption: `Photo ${galleryCount}`,
            suggested: galleryCount <= DEKRA_SUGGESTED,
          });
        } else if (imageSection === 'dommages') {
          // The card's labels start just right of its photo, top-aligned.
          const card = cards.find(
            (c) =>
              c.labelX > image.x &&
              c.labelX - image.x < 150 &&
              c.y >= image.y &&
              c.y <= image.y + image.h + 10
          );
          if (!card) continue;
          photos.push({
            image,
            section: 'damage',
            caption: dekraDamage(card).label,
            suggested: false,
            damage: firstCard + cards.indexOf(card),
            requireLink: true, // cards without photo show a "no photo" icon
          });
        }
      }
      return photos;
    },

    finish(fileName) {
      if (!fields.has('marque')) {
        throw new Error("Ce PDF ne ressemble pas à un rapport DEKRA (marque introuvable).");
      }
      // "Date d'immatriculation" wraps onto two lines, leaving "Date" as label.
      const firstRegistration = isoDate(fields.get("date d'immatriculation") ?? fields.get('date'));
      const transmission = fields.get('transmission');
      const speeds = integer(fields.get('vitesses'));
      const gearbox = transmission && `${transmission}${speeds ? ` ${speeds}` : ''}`;
      const metallic = norm(otherText).includes('peinture metal');
      const color = fields.get('couleur')?.replace(/^-$/, '');

      const car: Partial<CarInput> = {
        make: brandCase(fields.get('marque')!),
        // "208-P2-2019" → "208"
        model: fields.get('modele')?.replace(/-(?:[A-Z]\d+-)?(?:19|20)\d{2}$/i, ''),
        year: yearOf(firstRegistration),
        first_registration: firstRegistration,
        immatriculation: fields.get('immatriculation') || null,
        mileage_km: integer(fields.get('kilometrage')) ?? undefined,
        fuel: toFuel(fields.get('energie')),
        gearbox: toGearbox(gearbox || undefined),
        engine_cc: integer(fields.get('cylindree')),
        doors: integer(fields.get('portes')),
        seats: integer(fields.get('nb de places')),
        color: color ? `${color}${metallic ? ' métallisé' : ''}` : null,
      };
      return {
        reportNumber: fileName.match(/^(\d{5,})/)?.[1] ?? null,
        inspectedAt: fields.get("date d'evaluation") ?? null,
        vin: cleanVin(fields.get('vin')),
        car: withDescription(
          car,
          { fuel: fields.get('energie'), gearbox: gearboxLabel(gearbox || undefined) },
          equipmentText
        ),
        damages,
      };
    },
  };
}

function detectLayout(firstPage: Item[]): LayoutParser {
  const text = norm(firstPage.map((it) => it.str).join(' | '));
  if (firstPage.some((it) => it.str.startsWith('»'))) return macadamInspection();
  if (text.includes('kilometrage inspection')) return macadamAppraisal();
  // DEKRA is also titled "Rapport d'évaluation" — check it first.
  if (text.includes('details vehicule') && text.includes("details d'evaluation")) return dekra();
  if (text.includes("rapport d'evaluation")) return macadamEvaluation();
  if (text.includes("rapport d'inspection") && text.includes('informations sur le vehicule')) {
    return macadamEvaluation({ plainDamageHeadings: true });
  }
  if (text.includes('specifications') && text.includes('type de transmission')) return openlane();
  throw new Error(
    'Format de rapport non reconnu. Formats acceptés : Macadam (inspection, évaluation, appraisal), Openlane et DEKRA.'
  );
}

// ── Original photos ──────────────────────────────────────────────────

// www4.macadam.eu/picture/<id>.jpg only 302-redirects to this Azure container,
// and that redirect has no CORS header — so browsers must hit the blob directly.
const MACADAM_PICTURE = /^https:\/\/www\d*\.macadam\.eu\/picture\/([\w-]+\.jpe?g)/i;
const MACADAM_BLOB = 'https://macadam.blob.core.windows.net/picturesnext/';
// DEKRA serves originals without CORS — fetched through our admin-only proxy.
const DEKRA_PICTURE = /^https:\/\/dis\.dekra-automotivesolutions\.com\/Handlers\/d\.ashx\?/i;

function originalUrl(sourceUrl: string | null): string | null {
  if (!sourceUrl) return null;
  const file = sourceUrl.match(MACADAM_PICTURE)?.[1];
  if (file) return `${MACADAM_BLOB}${file}`;
  if (DEKRA_PICTURE.test(sourceUrl)) {
    return `/api/report-photo?u=${encodeURIComponent(sourceUrl)}`;
  }
  return null;
}

/**
 * Download the original JPEG behind a photo's link, or fall back to the copy
 * embedded in the PDF. `original` tells which one was returned.
 */
export async function fetchOriginalPhoto(
  photo: ReportPhoto
): Promise<{ blob: Blob; original: boolean }> {
  const url = originalUrl(photo.sourceUrl);
  if (url) {
    try {
      const res = await fetch(url);
      const blob = res.ok ? await res.blob() : null;
      if (blob?.type.startsWith('image/')) return { blob, original: true };
    } catch {
      // network / CORS failure — use the embedded copy
    }
  }
  return { blob: photo.blob, original: false };
}

// ── Main entry ───────────────────────────────────────────────────────

// Legacy build: the modern one needs very recent browsers (Uint8Array#toHex…).
// Loaded on demand, so its size never touches the public bundle.
async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
  return pdfjs;
}

export async function parseInspectionReport(
  file: File,
  onProgress?: (page: number, total: number) => void
): Promise<InspectionReport> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const { OPS } = pdfjs;

  const photos: ReportPhoto[] = [];
  const seenUrls = new Set<string>();
  let parser: LayoutParser | null = null;

  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const items: Item[] = content.items
        .filter((it) => 'str' in it && it.str.trim() !== '')
        .map((it) => {
          const t = it as { str: string; transform: number[]; width: number };
          return { str: t.str.trim(), x: t.transform[4], y: t.transform[5], w: t.width };
        });
      parser ??= detectLayout(items);

      // Images: walk the operator list tracking the transform matrix.
      const ops = await page.getOperatorList();
      const images: Placement[] = [];
      let ctm: Matrix = [1, 0, 0, 1, 0, 0];
      const stack: Matrix[] = [];
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        const args = ops.argsArray[i];
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
        else if (fn === OPS.transform) ctm = multiply(ctm, args);
        else if (fn === OPS.paintImageXObject) {
          const [w, , , h, x, y] = ctm;
          if (w < MIN_PHOTO_WIDTH || h < MIN_PHOTO_HEIGHT) continue; // logos, icons
          images.push({ id: `${p}-${i}`, name: args[0], x, y, w, h });
        }
      }

      const specs = parser.page({ num: p, items, images });

      // Macadam wraps each photo in a link to its original file.
      const links = specs.length
        ? (await page.getAnnotations())
            .filter((a) => a.subtype === 'Link' && typeof a.url === 'string')
            .map((a) => ({ rect: a.rect as number[], url: a.url as string }))
        : [];
      const linkAt = (cx: number, cy: number) =>
        links.find(({ rect: [x1, y1, x2, y2] }) => cx >= x1 && cx <= x2 && cy >= y1 && cy <= y2)
          ?.url ?? null;

      for (const { image, requireLink, damage = null, ...spec } of specs) {
        const sourceUrl = linkAt(image.x + image.w / 2, image.y + image.h / 2);
        if (requireLink && !sourceUrl) continue;
        // The large cover photo and its thumbnail link to the same original.
        if (sourceUrl && seenUrls.has(sourceUrl)) continue;

        const img = await getImageObject(page, image.name);
        const canvas = img && imageToCanvas(img);
        const blob = canvas && (await encodeCanvas(canvas));
        if (!blob) continue;

        if (sourceUrl) seenUrls.add(sourceUrl);
        photos.push({ id: image.id, ...spec, damage, blob, sourceUrl });
      }

      page.cleanup();
      onProgress?.(p, doc.numPages);
    }
  } finally {
    await task.destroy();
  }

  if (!parser) throw new Error('Ce PDF est vide.');
  return {
    ...parser.finish(file.name),
    source: parser.source,
    sections: pruneSections(parser.sheet.sections),
    photos,
  };
}

/** Drop empty fields ("Puissance:" with no value), then empty blocks and sections. */
function pruneSections(sections: ExpertiseSection[]): ExpertiseSection[] {
  return sections
    .map((s) => ({
      title: s.title,
      blocks: s.blocks
        .map((b): ExpertiseBlock => {
          if (b.type !== 'fields') return b;
          return {
            type: 'fields',
            rows: b.rows
              .map((r) => ({ label: r.label.replace(/\s*:\s*$/, ''), value: r.value }))
              .filter((r) => r.value && r.value !== '-' && r.label),
          };
        })
        .filter((b) =>
          b.type === 'fields' ? b.rows.length > 0 : b.type === 'list' ? b.items.length > 0 : b.type === 'table' ? b.rows.length > 0 : !!b.text.trim()
        ),
    }))
    .filter((s) => s.blocks.some((b) => b.type !== 'heading'));
}
