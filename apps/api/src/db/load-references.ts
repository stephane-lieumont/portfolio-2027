import type { MediaAsset } from '@portfolio/shared-types/media';
import { sql } from 'drizzle-orm';

import { type References, referencesOf } from '../lib/resolve-content/resolve-content.ts';
import type { Db } from './open-database.ts';
import { mediaAssets, tools } from './schema.ts';

/** Every asset and tool, which records point at by id: a few dozen rows, read whole. */
export function loadReferences(db: Db): References {
  const media = db
    .select({
      id: mediaAssets.id,
      purpose: mediaAssets.purpose,
      storage: mediaAssets.storage,
      key: mediaAssets.key,
      contentType: mediaAssets.contentType,
      width: mediaAssets.width,
      height: mediaAssets.height,
      alt: mediaAssets.alt,
      averageColor: mediaAssets.averageColor,
      variants: mediaAssets.variants,
    })
    .from(mediaAssets)
    .all()
    .map(({ averageColor, variants, ...asset }): MediaAsset => ({
      ...asset,
      ...(averageColor ? { averageColor } : {}),
      ...(variants ? { variants } : {}),
    }));
  const toolRecords = db
    .select({ id: tools.id, slug: tools.slug, label: tools.label, icon: tools.icon })
    .from(tools)
    .orderBy(sql`rowid`)
    .all();
  return referencesOf(media, toolRecords);
}
