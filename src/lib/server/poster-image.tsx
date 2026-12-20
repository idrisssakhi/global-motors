/* eslint-disable @next/next/no-img-element -- next/og renders plain <img> */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { ImageResponse } from 'next/og';
import QRCode from 'qrcode';
import sharp from 'sharp';

import { BRAND_RED } from '@/components/logoPaths';
import { logoSrc } from '@/lib/og';
import { POSTER_SIZES, type CarPoster, type PosterFormat } from '@/lib/poster';
import { SITE } from '@/lib/site';
import type { FuelType, GearboxType } from '@/lib/types';

/**
 * Renders a CarPoster (rules: src/lib/poster.ts) to a JPEG: the same layout
 * as Facturily's "affiche" (photo first, as large as its shape allows and
 * never cropped on the sides, then price, selling points and the shop with a
 * QR code), in SKH branding. Facturily screenshots HTML in Chromium; here
 * Satori (next/og) draws the layout and sharp prepares the photos (blurred
 * fill behind a contained photo, which Satori cannot do itself).
 *
 * JPEG because Instagram rejects PNG/WebP for image_url.
 */

const FUEL: Record<FuelType, string> = {
  essence: 'Essence',
  diesel: 'Diesel',
  hybride: 'Hybride',
  electrique: 'Électrique',
  gpl: 'GPL',
};
const GEARBOX: Record<GearboxType, string> = { manuelle: 'Manuelle', automatique: 'Automatique' };

/** Per-format sizes. `info` = height of the text block under the photo. */
const LAYOUT: Record<
  PosterFormat,
  { footer: number; info: number; thumbs: number; thumbH: number; title: number; amount: number; facts: number; pad: number }
> = {
  feed: { footer: 150, info: 540, thumbs: 3, thumbH: 150, title: 64, amount: 80, facts: 26, pad: 48 },
  square: { footer: 140, info: 330, thumbs: 0, thumbH: 0, title: 56, amount: 70, facts: 24, pad: 44 },
  story: { footer: 190, info: 800, thumbs: 3, thumbH: 240, title: 80, amount: 104, facts: 30, pad: 60 },
};

const INK = '#f5f6f8';
const MUTED = '#a3aab8';
const PAGE = '#0b0c10';
const CHIP = '#1c1f28';

/** Intl uses U+202F/U+00A0 as thousands separators: the font subset may lack them. */
const plainSpaces = (s: string) => s.replace(/[\u202f\u00a0]/g, ' ');
const euros = (n: number) =>
  plainSpaces(new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(n)) + ' €';
const km = (n: number) => plainSpaces(new Intl.NumberFormat('fr-FR').format(n)) + ' km';
const monthYear = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

type PosterFont = { name: string; data: ArrayBuffer; weight: 500 | 700 | 800; style: 'normal' };
let fontsPromise: Promise<PosterFont[]> | null = null;
function fonts(): Promise<PosterFont[]> {
  fontsPromise ??= (async () => {
    const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), 'src/assets/fonts');
    const load = async (file: string) => {
      const buf = await readFile(path.join(dir, file));
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    };
    const list: PosterFont[] = [
      { name: 'Sora', data: await load('sora-800.ttf'), weight: 800, style: 'normal' },
      { name: 'Sora', data: await load('sora-700.ttf'), weight: 700, style: 'normal' },
      { name: 'Inter', data: await load('inter-500.ttf'), weight: 500, style: 'normal' },
      { name: 'Inter', data: await load('inter-700.ttf'), weight: 700, style: 'normal' },
    ];
    return list;
  })().catch((e) => {
    fontsPromise = null;
    throw e;
  });
  return fontsPromise;
}

const dataUri = (buf: Buffer, type = 'image/jpeg') => `data:${type};base64,${buf.toString('base64')}`;

/**
 * The cover photo sized exactly to its frame. Close to the frame's shape: a
 * light cover crop. Otherwise the whole photo, centred over a blurred,
 * darkened copy of itself (never cropped on the sides).
 */
async function framePhoto(body: Buffer, width: number, height: number): Promise<string> {
  const upright = await sharp(body).rotate().toBuffer({ resolveWithObject: true });
  const ratio = upright.info.width / upright.info.height;
  const frame = width / height;
  if (Math.abs(ratio / frame - 1) < 0.12) {
    const out = await sharp(upright.data).resize(width, height, { fit: 'cover' }).jpeg({ quality: 86 }).toBuffer();
    return dataUri(out);
  }
  const [bg, fg] = await Promise.all([
    sharp(upright.data)
      .resize(Math.round(width / 10), Math.round(height / 10), { fit: 'cover' })
      .blur(3)
      .modulate({ brightness: 0.65 })
      .resize(width, height)
      .toBuffer(),
    sharp(upright.data).resize(width, height, { fit: 'inside' }).toBuffer(),
  ]);
  const out = await sharp(bg).composite([{ input: fg, gravity: 'centre' }]).jpeg({ quality: 86 }).toBuffer();
  return dataUri(out);
}

async function thumbPhoto(body: Buffer, width: number, height: number): Promise<string | null> {
  try {
    const out = await sharp(body).rotate().resize(width, height, { fit: 'cover' }).jpeg({ quality: 80 }).toBuffer();
    return dataUri(out);
  } catch {
    return null;
  }
}

export interface RenderPosterInput {
  poster: CarPoster;
  format: PosterFormat;
  /** Car photos in display order (first = cover); may be empty. */
  photos: Buffer[];
  /** Car page URL, encoded in the QR code. */
  url: string;
}

/** The poster as a JPEG buffer. */
export async function renderPosterJpeg({ poster, format, photos, url }: RenderPosterInput): Promise<Buffer> {
  const { width: W, height: H } = POSTER_SIZES[format];
  const L = LAYOUT[format];
  const heroH = H - L.footer - L.info;
  const isExport = poster.audience === 'export';

  const [cover, ...others] = photos;
  const thumbW = Math.floor((W - L.pad * 2 - 24) / 3);
  const [heroSrc, thumbSrcs, qr, fontList] = await Promise.all([
    cover ? framePhoto(cover, W, heroH).catch(() => null) : Promise.resolve(null),
    Promise.all(others.slice(0, L.thumbs).map((b) => thumbPhoto(b, thumbW, L.thumbH))),
    QRCode.toDataURL(url, { margin: 1, width: L.footer - 40, color: { dark: '#07080b', light: '#ffffff' } }),
    fonts(),
  ]);
  const thumbs = thumbSrcs.filter((s): s is string => !!s);

  const facts = [
    km(poster.mileageKm),
    poster.firstRegistration ? monthYear(poster.firstRegistration) : null,
    GEARBOX[poster.gearbox],
    FUEL[poster.fuel],
    poster.powerHp ? `${poster.powerHp} ch` : null,
    poster.color,
  ].filter((f): f is string => !!f);

  const badges = [
    poster.promoPercent ? { text: `Promo −${poster.promoPercent} %`, bg: '#facc15', ink: '#111827' } : null,
    poster.arriving ? { text: 'En arrivage', bg: '#ffffff', ink: '#111827' } : null,
    poster.underThreeYears ? { text: 'Moins de 3 ans', bg: BRAND_RED, ink: '#ffffff' } : null,
  ].filter((b): b is { text: string; bg: string; ink: string } => !!b);

  const logoH = format === 'story' ? 76 : 64;
  const title = `${poster.make} ${poster.model}`;
  const where = `${SITE.showroom.city} · ${SITE.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;

  const image = new ImageResponse(
    (
      <div style={{ width: W, height: H, display: 'flex', flexDirection: 'column', background: PAGE, color: INK, fontFamily: 'Inter' }}>
        {/* Photo, with logo / export tag / badges on top. */}
        <div style={{ position: 'relative', width: W, height: heroH, display: 'flex', overflow: 'hidden', background: '#14161d' }}>
          {heroSrc ? (
            <img src={heroSrc} width={W} height={heroH} alt="" style={{ position: 'absolute', top: 0, left: 0 }} />
          ) : (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                padding: `0 ${L.pad}px`,
                backgroundImage: 'radial-gradient(circle at 80% 80%, rgba(212,16,27,0.35), rgba(11,12,16,0) 55%)',
              }}
            >
              <span style={{ fontFamily: 'Sora', fontWeight: 800, fontSize: L.title * 1.5, lineHeight: 1, textTransform: 'uppercase' }}>
                {poster.make}
              </span>
              <span style={{ fontFamily: 'Sora', fontWeight: 700, fontSize: L.title, color: MUTED, textTransform: 'uppercase', marginTop: 12 }}>
                {poster.model}
              </span>
            </div>
          )}
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: W,
              height: 220,
              display: 'flex',
              backgroundImage: 'linear-gradient(rgba(0,0,0,0.55), rgba(0,0,0,0))',
            }}
          />
          <div
            style={{
              position: 'absolute',
              top: 30,
              left: 30,
              display: 'flex',
              padding: '14px 22px',
              borderRadius: 22,
              background: 'rgba(7,8,11,0.78)',
            }}
          >
            <img src={logoSrc('horizontal')} height={logoH} width={Math.round(logoH * 4.85)} alt="" />
          </div>
          {isExport && (
            <div style={{ position: 'absolute', top: 34, right: 30, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 12 }}>
              <span
                style={{
                  background: BRAND_RED,
                  color: '#fff',
                  fontFamily: 'Sora',
                  fontWeight: 800,
                  fontSize: 30,
                  letterSpacing: 5,
                  padding: '12px 26px',
                  borderRadius: 999,
                }}
              >
                EXPORT
              </span>
              {poster.destinations.map((d) => (
                <span key={d} style={{ background: '#fff', color: '#111827', fontWeight: 700, fontSize: 24, padding: '8px 18px', borderRadius: 999 }}>
                  {d}
                </span>
              ))}
            </div>
          )}
          {badges.length > 0 && (
            <div style={{ position: 'absolute', left: 30, bottom: 30, display: 'flex', gap: 12 }}>
              {badges.map((b) => (
                <span
                  key={b.text}
                  style={{ background: b.bg, color: b.ink, fontWeight: 700, fontSize: 28, padding: '12px 24px', borderRadius: 999 }}
                >
                  {b.text}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Title, price, facts, thumbnails. */}
        <div
          style={{
            height: L.info,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: format === 'story' ? 30 : 20,
            padding: `0 ${L.pad}px`,
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: format === 'story' ? 'column' : 'row',
              alignItems: format === 'story' ? 'flex-start' : 'flex-end',
              justifyContent: 'space-between',
              gap: format === 'story' ? 26 : 30,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, ...(format === 'story' ? {} : { flex: 1 }) }}>
              <span style={{ fontFamily: 'Sora', fontWeight: 700, fontSize: 24, letterSpacing: 5, color: '#ef4650' }}>
                {isExport ? 'PRIX EXPORT' : 'À VENDRE'}
              </span>
              <span
                style={{
                  fontFamily: 'Sora',
                  fontWeight: 800,
                  fontSize: title.length > 22 ? L.title * 0.82 : L.title,
                  lineHeight: 1.02,
                  textTransform: 'uppercase',
                  marginTop: 8,
                  lineClamp: 2,
                }}
              >
                {title}
              </span>
              {poster.version && (
                <span
                  style={{
                    fontWeight: 700,
                    fontSize: L.facts,
                    color: MUTED,
                    textTransform: 'uppercase',
                    marginTop: 10,
                    lineClamp: 1,
                  }}
                >
                  {poster.version}
                </span>
              )}
            </div>
            {poster.price != null && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  background: BRAND_RED,
                  color: '#fff',
                  borderRadius: 26,
                  padding: '16px 28px 18px',
                  flexShrink: 0,
                }}
              >
                <span style={{ fontWeight: 700, fontSize: 20, letterSpacing: 3, opacity: 0.9 }}>
                  {isExport ? 'PRIX HORS TAXES' : 'PRIX TTC'}
                </span>
                {poster.oldPrice != null && (
                  <span style={{ fontWeight: 700, fontSize: 28, opacity: 0.8, textDecoration: 'line-through' }}>
                    {euros(poster.oldPrice)}
                  </span>
                )}
                <div style={{ display: 'flex', alignItems: 'baseline' }}>
                  <span style={{ fontFamily: 'Sora', fontWeight: 800, fontSize: L.amount, lineHeight: 1, letterSpacing: -2 }}>
                    {euros(poster.price)}
                  </span>
                  <span style={{ fontFamily: 'Sora', fontWeight: 700, fontSize: Math.round(L.amount * 0.4), marginLeft: 10 }}>
                    {poster.priceBasis}
                  </span>
                </div>
              </div>
            )}
          </div>

          {facts.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              {facts.map((f) => (
                <span key={f} style={{ background: CHIP, color: INK, fontWeight: 700, fontSize: L.facts, padding: '10px 20px', borderRadius: 14 }}>
                  {f}
                </span>
              ))}
            </div>
          )}

          {thumbs.length > 0 && (
            <div style={{ display: 'flex', gap: 12 }}>
              {thumbs.map((src, i) => (
                <img key={i} src={src} width={thumbW} height={L.thumbH} alt="" style={{ borderRadius: 18 }} />
              ))}
            </div>
          )}

          {isExport && (
            <span style={{ fontSize: 18, color: MUTED }}>
              Prix HT pour une livraison hors de l’Union européenne (exonération de TVA, art. 262 I du CGI).
            </span>
          )}
        </div>

        {/* Shop: phone, showroom, QR to the car page. */}
        <div
          style={{
            height: L.footer,
            display: 'flex',
            alignItems: 'center',
            gap: 28,
            padding: `0 ${L.pad}px`,
            background: '#050608',
            borderTop: `6px solid ${BRAND_RED}`,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
            <span style={{ fontFamily: 'Sora', fontWeight: 800, fontSize: format === 'story' ? 54 : 44, letterSpacing: 1 }}>
              {SITE.phone}
            </span>
            <span style={{ fontSize: 24, color: MUTED, marginTop: 4 }}>{`WhatsApp · ${where}`}</span>
          </div>
          <div style={{ display: 'flex', background: '#fff', borderRadius: 14, padding: 6 }}>
            <img src={qr} width={L.footer - 52} height={L.footer - 52} alt="" />
          </div>
        </div>
      </div>
    ),
    { width: W, height: H, fonts: fontList }
  );

  const png = Buffer.from(await image.arrayBuffer());
  return sharp(png).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}
