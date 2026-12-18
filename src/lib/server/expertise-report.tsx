import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import sharp from 'sharp';

import { displayTitle, type Expertise, type ExpertiseBlock, type ExpertisePhoto } from '@/lib/expertise';
import { formatDate, formatLongDate, formatNumber } from '@/lib/format';
import { loadCarImage } from '@/lib/server/car-image-store';
import { C, Logo, clean, registerFonts } from '@/lib/server/car-report';
import { SITE } from '@/lib/site';
import type { Car } from '@/lib/types';

/**
 * "Rapport d'expertise" — the imported inspection report (lib/expertise.ts)
 * printed again, section by section, under the SKH Global Motors brand:
 * same fonts, dark header band and brand red as the "fiche véhicule".
 * Admin-only (VIN, plate, full damage list).
 */

type Loaded = ExpertisePhoto & { src: Buffer };

/** Stored WebP copies → JPEG (react-pdf embeds JPEG/PNG only), order kept. */
async function preparePhotos(photos: ExpertisePhoto[]): Promise<Map<string, Buffer>> {
  const out = new Map<string, Buffer>();
  for (let i = 0; i < photos.length; i += 6) {
    await Promise.all(
      photos.slice(i, i + 6).map(async (photo, j) => {
        const stored = await loadCarImage(photo.path);
        if (!stored) return;
        try {
          const hero = i + j === 0;
          const data = await sharp(stored.body)
            .rotate()
            .resize({ width: hero ? 1400 : 700, withoutEnlargement: true })
            .flatten({ background: '#ffffff' })
            .jpeg({ quality: hero ? 80 : 70, mozjpeg: true })
            .toBuffer();
          out.set(photo.path, data);
        } catch {
          // unreadable file — skipped
        }
      })
    );
  }
  return out;
}

const s = StyleSheet.create({
  page: { fontFamily: 'Inter', fontSize: 8.5, color: C.text, paddingTop: 84, paddingBottom: 52, backgroundColor: '#ffffff' },
  header: { position: 'absolute', top: 0, left: 0, right: 0 },
  band: { backgroundColor: C.header, paddingHorizontal: 36, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rule: { height: 3, backgroundColor: C.red },
  body: { paddingHorizontal: 36 },
  eyebrow: { fontSize: 8, fontWeight: 700, color: C.red, letterSpacing: 1.6, textTransform: 'uppercase' },
  h1: { fontFamily: 'Sora', fontSize: 21, fontWeight: 700, color: C.ink, marginTop: 4, lineHeight: 1.2 },
  h2Row: { flexDirection: 'row', alignItems: 'center', marginTop: 18, marginBottom: 8 },
  h2Bar: { width: 3, height: 13, backgroundColor: C.red, borderRadius: 2, marginRight: 7 },
  h2: { fontFamily: 'Sora', fontSize: 12, fontWeight: 700, color: C.ink },
  h3: { fontSize: 7.5, fontWeight: 700, color: C.red, letterSpacing: 1, textTransform: 'uppercase', marginTop: 8, marginBottom: 4 },
  muted: { color: C.muted },
  footer: { position: 'absolute', bottom: 18, left: 36, right: 36, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7, color: C.muted },
});

function SectionTitle({ children }: { children: string }) {
  return (
    <View style={s.h2Row} minPresenceAhead={60} wrap={false}>
      <View style={s.h2Bar} />
      <Text style={s.h2}>{clean(children)}</Text>
    </View>
  );
}

function Fields({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 }}>
      {rows.map((r, i) =>
        r.value.length > 48 ? (
          // Long values (remarks, addresses) read better full width.
          <View key={i} style={{ width: '100%', paddingHorizontal: 6 }} wrap={false}>
            <View style={{ borderBottomWidth: 0.6, borderBottomColor: C.line, paddingVertical: 4 }}>
              <Text style={{ color: C.muted }}>{clean(r.label)}</Text>
              <Text style={{ color: C.ink, fontWeight: 600, marginTop: 2, lineHeight: 1.4 }}>{clean(r.value)}</Text>
            </View>
          </View>
        ) : (
        <View key={i} style={{ width: '50%', paddingHorizontal: 6 }} wrap={false}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 0.6, borderBottomColor: C.line, paddingVertical: 4 }}>
            <Text style={{ color: C.muted, width: '48%', paddingRight: 6 }}>{clean(r.label)}</Text>
            <Text style={{ color: C.ink, fontWeight: 600, width: '52%', textAlign: 'right' }}>{clean(r.value)}</Text>
          </View>
        </View>
        )
      )}
    </View>
  );
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  // Column widths follow their longest content ("Nr" stays narrow).
  const weights = head.map((h, i) =>
    Math.min(30, Math.max(4, h.length * 0.7, ...rows.map((r) => (r[i] ?? '').length)))
  );
  const cell = (i: number) => ({ flexGrow: weights[i], flexBasis: 0, paddingVertical: 4, paddingHorizontal: 4 });
  return (
    <View style={{ borderRadius: 6, borderWidth: 0.8, borderColor: C.line, overflow: 'hidden', marginVertical: 4 }}>
      <View style={{ flexDirection: 'row', backgroundColor: C.header }} wrap={false} minPresenceAhead={36}>
        {head.map((h, i) => (
          <Text key={i} style={{ ...cell(i), color: '#ffffff', fontWeight: 700, fontSize: 7.5 }}>
            {clean(h)}
          </Text>
        ))}
      </View>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', backgroundColor: r % 2 ? C.soft : '#ffffff' }} wrap={false}>
          {weights.map((_w, i) => (
            <Text key={i} style={{ ...cell(i), color: C.ink }}>
              {clean(row[i] ?? '')}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 }}>
      {items.map((item, i) => (
        <View key={i} style={{ width: '50%', paddingHorizontal: 6, paddingVertical: 1.6, flexDirection: 'row' }} wrap={false}>
          <View style={{ width: 3, height: 3, borderRadius: 2, backgroundColor: C.red, marginTop: 3.6, marginRight: 5 }} />
          <Text style={{ flex: 1, fontSize: 7.6, lineHeight: 1.3 }}>{clean(item)}</Text>
        </View>
      ))}
    </View>
  );
}

function Block({ block }: { block: ExpertiseBlock }) {
  switch (block.type) {
    case 'fields':
      return <Fields rows={block.rows} />;
    case 'table':
      return <Table head={block.head} rows={block.rows} />;
    case 'list':
      return <List items={block.items} />;
    case 'heading':
      return <Text style={s.h3} minPresenceAhead={40}>{clean(displayTitle(block.text))}</Text>;
    case 'text':
      return <Text style={{ lineHeight: 1.45, marginVertical: 3 }}>{clean(block.text)}</Text>;
  }
}

/**
 * Statements about the source document itself, not about the car
 * ("Cet exemplaire a été généré par voie électronique…"): not reprinted.
 */
const SOURCE_BOILERPLATE = /exemplaire a été généré|valable sans signature/i;

function printable(sections: Expertise['sections']): Expertise['sections'] {
  return sections
    .map((sec) => ({
      ...sec,
      blocks: sec.blocks.filter((b) => !(b.type === 'text' && SOURCE_BOILERPLATE.test(b.text))),
    }))
    .filter((sec) => sec.blocks.some((b) => b.type !== 'heading'));
}

/** "Photo 12" captions carry nothing — only real captions are printed. */
const meaningful = (caption: string) => !/^Photo( \d+)?$/i.test(caption.trim());

function PhotoGrid({ photos, perRow, height, captions = false }: { photos: Loaded[]; perRow: number; height: number; captions?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 }}>
      {photos.map((p, i) => (
        <View key={i} style={{ width: `${100 / perRow}%`, padding: 3 }} wrap={false}>
          <Image src={p.src} style={{ width: '100%', height, objectFit: 'cover', borderRadius: 5 }} />
          {captions && meaningful(p.caption) && (
            <Text style={{ fontSize: 6.8, color: C.muted, marginTop: 2 }}>{clean(p.caption)}</Text>
          )}
        </View>
      ))}
    </View>
  );
}

function Header({ ref_, title, today }: { ref_: string; title: string; today: string }) {
  return (
    <View style={s.header} fixed>
      <View style={s.band}>
        <Logo width={132} />
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontFamily: 'Sora', fontSize: 11, fontWeight: 700, color: '#ffffff' }}>Rapport d’expertise</Text>
          <Text style={{ fontSize: 7.5, color: '#969eac', marginTop: 3 }}>
            {clean(`Réf. ${ref_} · ${title} · Émis le ${formatLongDate(today, 'fr')}`)}
          </Text>
        </View>
      </View>
      <View style={s.rule} />
    </View>
  );
}

function Footer() {
  return (
    <View style={s.footer} fixed>
      <Text style={{ maxWidth: '80%' }}>
        {clean(`${SITE.legal.name} · ${SITE.legal.legalForm} · SIREN ${SITE.legal.siren} · ${SITE.showroom.street}, ${SITE.showroom.postalCode} ${SITE.showroom.city} · ${SITE.phone} · ${SITE.url.replace(/^https?:\/\//, '')}`)}
      </Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} / ${totalPages}`} />
    </View>
  );
}

function ExpertiseDocument({ car, expertise: e, photos }: { car: Car; expertise: Expertise; photos: Map<string, Buffer> }) {
  const loaded = (list: ExpertisePhoto[]) =>
    list.flatMap((p) => (photos.has(p.path) ? [{ ...p, src: photos.get(p.path)! }] : []));
  const vehiclePhotos = loaded(e.photos.filter((p) => p.damage == null));
  const [hero, ...rest] = vehiclePhotos;
  const strip = rest.slice(0, 4);
  const gallery = rest.slice(4);

  const today = new Date().toISOString().slice(0, 10);
  const ref = car.id.slice(0, 8).toUpperCase();
  const title = clean([car.make, car.model].filter(Boolean).join(' ') || e.vehicle);
  const inspected = e.inspectedAt?.split(' ')[0] ?? null;
  const mileage = e.mileageKm ?? car.mileage_km;
  const firstReg = e.firstRegistration ?? car.first_registration;

  const identity = [
    ['Immatriculation', e.plate ?? car.immatriculation],
    ['N° de châssis (VIN)', e.vin],
    ['Kilométrage', mileage ? `${formatNumber(mileage, 'fr')} km` : null],
    ['1ère immatriculation', firstReg ? formatDate(firstReg) : null],
    ['Date de l’inspection', inspected],
    ['Dommages relevés', String(e.damages.length)],
  ].filter((x): x is [string, string] => !!x[1]);

  // Damages with their photos, grouped like the original report.
  const groups = Map.groupBy(
    e.damages.map((d, i) => ({ ...d, n: i + 1, photos: loaded(e.photos.filter((p) => p.damage === i)) })),
    (d) => d.group || 'Dommages'
  );

  return (
    <Document
      title={`Rapport d’expertise — ${title} — ${SITE.name}`}
      author={SITE.name}
      subject="Rapport d’expertise"
      creator={SITE.name}
      producer={SITE.name}
      language="fr"
    >
      <Page size="A4" style={s.page}>
        <Header ref_={ref} title={title} today={today} />
        <View style={s.body}>
          {/* Vehicle */}
          <Text style={s.eyebrow}>{clean(`${car.make} · ${car.year}`)}</Text>
          <Text style={s.h1}>{title}</Text>
          {car.version && <Text style={[s.muted, { fontSize: 10, marginTop: 2 }]}>{clean(car.version)}</Text>}

          {hero && (
            <View style={{ marginTop: 12 }}>
              <Image src={hero.src} style={{ width: '100%', height: 220, objectFit: 'cover', borderRadius: 8 }} />
              {strip.length > 0 && (
                <View style={{ marginTop: 3 }}>
                  <PhotoGrid photos={strip} perRow={4} height={62} captions />
                </View>
              )}
            </View>
          )}

          {/* Identification */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 12, marginHorizontal: -3 }} wrap={false}>
            {identity.map(([label, value]) => (
              <View key={label} style={{ width: '33.33%', padding: 3 }}>
                <View style={{ backgroundColor: C.soft, borderRadius: 6, paddingVertical: 7, paddingHorizontal: 8 }}>
                  <Text style={{ fontSize: 7, color: C.muted }}>{label}</Text>
                  <Text style={{ fontSize: 9.5, fontWeight: 600, color: label === 'Dommages relevés' && e.damages.length ? C.red : C.ink, marginTop: 2 }}>
                    {clean(value)}
                  </Text>
                </View>
              </View>
            ))}
          </View>

          {/* Every section of the original report, in its order */}
          {printable(e.sections).map((section, i) => (
            <View key={i}>
              <SectionTitle>{displayTitle(section.title)}</SectionTitle>
              {section.blocks.map((block, j) => (
                <Block key={j} block={block} />
              ))}
            </View>
          ))}

          {/* Damages, each with its photos */}
          {e.damages.length > 0 && (
            <View>
              <SectionTitle>{`Dommages relevés (${e.damages.length})`}</SectionTitle>
              {[...groups].map(([group, list]) => (
                <View key={group}>
                  {groups.size > 1 || group !== 'Dommages' ? (
                    <Text style={s.h3} minPresenceAhead={80}>{clean(displayTitle(group))}</Text>
                  ) : null}
                  {list.map((d) => (
                    <View key={d.n} style={{ borderWidth: 0.8, borderColor: C.line, borderRadius: 6, padding: 8, marginBottom: 6 }} wrap={false}>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={{ fontFamily: 'Sora', fontWeight: 700, fontSize: 8, color: '#ffffff', backgroundColor: C.red, borderRadius: 8, paddingVertical: 1.5, paddingHorizontal: 5.5, marginRight: 7 }}>
                          {String(d.n)}
                        </Text>
                        <Text style={{ flex: 1, fontWeight: 600, color: C.ink, fontSize: 9 }}>{clean(d.label)}</Text>
                      </View>
                      {d.photos.length > 0 && (
                        <View style={{ marginTop: 5 }}>
                          <PhotoGrid photos={d.photos} perRow={4} height={88} />
                        </View>
                      )}
                    </View>
                  ))}
                </View>
              ))}
            </View>
          )}

          {/* Remaining vehicle photos */}
          {gallery.length > 0 && (
            <View>
              <SectionTitle>{`Photos du véhicule (${vehiclePhotos.length})`}</SectionTitle>
              <PhotoGrid photos={gallery} perRow={3} height={118} captions />
            </View>
          )}

          <Text style={{ fontSize: 6.8, color: C.muted, marginTop: 14, lineHeight: 1.4 }}>
            {clean(
              `Rapport établi par ${SITE.name} sur la base de l’inspection du véhicule${inspected ? ` réalisée le ${inspected}` : ''}. ` +
                'Il décrit l’état constaté à cette date ; kilométrage et état peuvent avoir évolué depuis.'
            )}
          </Text>
        </View>
        <Footer />
      </Page>
    </Document>
  );
}

export async function renderExpertiseReport(car: Car, expertise: Expertise): Promise<Buffer> {
  registerFonts();
  const photos = await preparePhotos(expertise.photos);
  return renderToBuffer(<ExpertiseDocument car={car} expertise={expertise} photos={photos} />);
}
