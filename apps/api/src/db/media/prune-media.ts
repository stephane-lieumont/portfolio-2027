import { inArray } from 'drizzle-orm';

import { variantKey } from '../../lib/media-variants.ts';
import type { Db } from '../open-database.ts';
import { mediaAssets, pageDrafts, pages, tools, workDrafts, works } from '../schema.ts';

/**
 * A draft's file sent a moment ago may not be in its draft yet: autosave follows the
 * upload by a second, a slow line by more. It is left for a later publication.
 */
export const UPLOAD_GRACE_MS = 60 * 60 * 1000;

/** Every string in a document: the ids it names, wherever its schema keeps them. */
function strings(value: unknown, into: Set<string>): Set<string> {
  if (typeof value === 'string') into.add(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, into);
  else if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) strings(item, into);
  }
  return into;
}

/**
 * The bucket images nothing uses any more, once a publication has settled
 * what is online (Stéphane, 2026-12-01): one replaced or removed, a draft's
 * upload whose draft went. Used means named by a work, a page or their
 * drafts, or a tool's mark. The versions do not keep an image alive: a
 * version restored without it asks for a new one. The site's own files
 * (`public/`) are never touched. Deletes the rows and returns the files to
 * remove: each image, its variants, and its original when no image left
 * was cropped from it.
 */
export function pruneMedia(db: Db, now: number): string[] {
  return db.transaction((tx) => {
    const used = new Set<string>();
    for (const table of [works, workDrafts, pages, pageDrafts]) {
      for (const row of tx.select({ document: table.document }).from(table).all()) {
        strings(row.document, used);
      }
    }
    for (const tool of tx.select({ icon: tools.icon }).from(tools).all()) {
      if (tool.icon) used.add(tool.icon);
    }

    const assets = tx.select().from(mediaAssets).all();
    const unused = assets.filter(
      (asset) =>
        asset.storage === 'bucket' &&
        !used.has(asset.id) &&
        (!asset.key.startsWith('pending/') || now - Date.parse(asset.createdAt) > UPLOAD_GRACE_MS),
    );
    if (unused.length === 0) return [];
    const gone = new Set(unused.map((asset) => asset.id));
    const keptOriginals = new Set(
      assets.filter((asset) => !gone.has(asset.id)).map((asset) => asset.originalKey),
    );

    tx.delete(mediaAssets)
      .where(inArray(mediaAssets.id, [...gone]))
      .run();
    return unused.flatMap((asset) => [
      asset.key,
      ...(asset.variants ?? []).map((width) => variantKey(asset.key, width)),
      ...(asset.originalKey && !keptOriginals.has(asset.originalKey) ? [asset.originalKey] : []),
    ]);
  });
}
