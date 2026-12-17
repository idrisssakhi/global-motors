import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';

import { PRO_DOC_MAX_BYTES } from '@/lib/pro';

export const PRO_DOCS_BUCKET = 'pro-documents';

export type DocKind = 'kbis' | 'id-recto' | 'id-verso' | 'franchise';

export type PreparedDoc = { bytes: Buffer; contentType: string; ext: string };

/**
 * Checks an uploaded document by its content (not its declared type) and
 * returns what to store. Photos are re-encoded: that drops EXIF metadata such
 * as GPS position, fixes the orientation and caps their size.
 */
export async function prepareDocument(
  file: FormDataEntryValue | null
): Promise<PreparedDoc | 'missing' | 'too_large' | 'bad_type'> {
  if (!(file instanceof File) || file.size === 0) return 'missing';
  if (file.size > PRO_DOC_MAX_BYTES) return 'too_large';

  const bytes = Buffer.from(await file.arrayBuffer());
  const head = bytes.subarray(0, 12);

  if (head.subarray(0, 5).toString('latin1') === '%PDF-') {
    return { bytes, contentType: 'application/pdf', ext: 'pdf' };
  }

  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng = head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp = head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) return 'bad_type';

  try {
    const out = await sharp(bytes, { limitInputPixels: 80_000_000 })
      .rotate()
      .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();
    return { bytes: out, contentType: 'image/jpeg', ext: 'jpg' };
  } catch {
    return 'bad_type';
  }
}

/** Stores a prepared document under <userId>/<kind>-<random>.<ext>. */
export async function storeDocument(
  service: SupabaseClient,
  userId: string,
  kind: DocKind,
  doc: PreparedDoc
): Promise<string> {
  const path = `${userId}/${kind}-${crypto.randomUUID().slice(0, 8)}.${doc.ext}`;
  const { error } = await service.storage
    .from(PRO_DOCS_BUCKET)
    .upload(path, doc.bytes, { contentType: doc.contentType, upsert: false });
  if (error) throw new Error(`upload ${kind}: ${error.message}`);
  return path;
}

/** Best-effort removal; storage paths may be null. */
export async function removeDocuments(
  client: SupabaseClient,
  paths: (string | null | undefined)[]
): Promise<void> {
  const list = paths.filter((p): p is string => Boolean(p));
  if (list.length === 0) return;
  const { error } = await client.storage.from(PRO_DOCS_BUCKET).remove(list);
  if (error) console.error('removeDocuments:', error.message);
}
