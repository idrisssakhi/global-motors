import sharp from 'sharp';

import { loadCarImage } from '@/lib/server/car-image-store';

/**
 * Car photos re-encoded for Meta: Instagram only accepts JPEG, at most 1440px
 * wide, with an aspect ratio between 4:5 and 1.91:1. Facebook uses the same
 * files. Portrait/panoramic photos are centre-cropped into that range.
 * Paths are immutable UUIDs, so the result is cached for a year.
 */

const MIN_RATIO = 4 / 5;
const MAX_RATIO = 1.91;
const MAX_WIDTH = 1440;

export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await ctx.params;
  const img = segments?.length ? await loadCarImage(segments.join('/')) : null;
  if (!img) {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } });
  }

  try {
    // Honour EXIF orientation first so the ratio is the one people see.
    const { data, info } = await sharp(img.body).rotate().toBuffer({ resolveWithObject: true });
    let { width, height } = info;

    const ratio = width / height;
    if (ratio < MIN_RATIO) height = Math.round(width / MIN_RATIO);
    else if (ratio > MAX_RATIO) width = Math.round(height * MAX_RATIO);
    const scale = Math.min(1, MAX_WIDTH / width);

    const jpeg = await sharp(data)
      .resize(Math.round(width * scale), Math.round(height * scale), { fit: 'cover', position: 'centre' })
      .toColourspace('srgb')
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();

    return new Response(new Uint8Array(jpeg), {
      headers: {
        'Content-Type': 'image/jpeg',
        'Content-Length': String(jpeg.byteLength),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return new Response('Unsupported image', { status: 415 });
  }
}
