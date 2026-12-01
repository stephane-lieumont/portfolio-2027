import type { WorkIssue } from '@portfolio/shared-types/admin';
import type { MediaAsset } from '@portfolio/shared-types/media';
import type { WorkKind } from '@portfolio/shared-types/project';

import { variantKey } from '../../lib/media-variants.ts';
import type { References } from '../../lib/resolve-content/resolve-content.ts';
import type { Storage } from '../../plugins/storage.ts';

/** The fields of a work that name an image. */
export const IMAGE_SLOTS: Readonly<Record<WorkKind, readonly string[]>> = {
  dev: ['cover', 'presentation', 'logo'],
  cgi: ['image'],
};

function imagesOf(
  references: References,
  kind: WorkKind,
  document: Readonly<Record<string, unknown>>,
): { slot: string; asset: MediaAsset }[] {
  return IMAGE_SLOTS[kind].flatMap((slot) => {
    const id = document[slot];
    const asset = typeof id === 'string' ? references.media.get(id) : undefined;
    return asset ? [{ slot, asset }] : [];
  });
}

/** Every image a published work shows is named in both languages (spec 04 §3b). */
export function altIssues(
  references: References,
  kind: WorkKind,
  document: Readonly<Record<string, unknown>>,
): WorkIssue[] {
  return imagesOf(references, kind, document).flatMap(({ slot, asset }) =>
    (['fr', 'en'] as const)
      .filter((language) => asset.alt[language].trim() === '')
      .map((language) => ({ path: [slot, 'alt', language], code: 'missing-alt', message: '' })),
  );
}

/**
 * Where a published upload goes: under its world's folder, named after the
 * work and its own id, so a replacement never lands on the file it replaces.
 */
export function publicKey(slug: string, asset: MediaAsset): string {
  const extension = asset.key.slice(asset.key.lastIndexOf('.') + 1);
  const folder =
    asset.purpose === 'render' ? 'cgi' : asset.purpose === 'logo' ? 'logos' : 'projects';
  const suffix = asset.purpose === 'presentation' ? '-presentation' : '';
  return `${folder}/${slug}${suffix}-${asset.id.slice(0, 8)}.${extension}`;
}

export interface UploadMove {
  readonly id: string;
  readonly to: string;
  readonly from: readonly string[];
  readonly copies: readonly string[];
}

/**
 * Copies a work's pending uploads, and their variants, to their public keys.
 * The rows switch to them in the publishing transaction; the pending files go
 * once it has committed.
 */
export async function copyUploads(
  storage: Storage,
  references: References,
  kind: WorkKind,
  document: Readonly<Record<string, unknown>> & { slug: { fr: string } },
): Promise<UploadMove[]> {
  const moves: UploadMove[] = [];
  for (const { asset } of imagesOf(references, kind, document)) {
    if (asset.storage !== 'bucket' || !asset.key.startsWith('pending/')) continue;
    const to = publicKey(document.slug.fr, asset);
    const widths = asset.variants ?? [];
    const from = [asset.key, ...widths.map((width) => variantKey(asset.key, width))];
    const copies = [to, ...widths.map((width) => variantKey(to, width))];
    for (const [index, key] of from.entries()) await storage.copy(key, copies[index]);
    moves.push({ id: asset.id, to, from, copies });
  }
  return moves;
}
