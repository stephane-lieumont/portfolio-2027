import type { AdminMedia } from '@portfolio/shared-types/admin';

import { bucketSrc } from '../../lib/resolve-content/resolve-content.ts';
import type { Db } from '../open-database.ts';
import { mediaAssets } from '../schema.ts';

export type MediaRow = typeof mediaAssets.$inferSelect;

/** An image as the drawer shows it, loadable by the admin wherever it lives. */
export function adminMediaOf(row: MediaRow): AdminMedia {
  return {
    id: row.id,
    purpose: row.purpose,
    src: row.storage === 'bucket' ? bucketSrc(row.key) : row.key,
    contentType: row.contentType,
    width: row.width,
    height: row.height,
    alt: row.alt,
    pending: row.key.startsWith('pending/'),
    crop: row.originalKey ? row.crop : null,
  };
}

/** The images works use, the tools' marks aside: a few dozen rows, read whole. */
export function listAdminMedia(db: Db): AdminMedia[] {
  return db
    .select()
    .from(mediaAssets)
    .all()
    .filter((row) => row.purpose !== 'mark')
    .map(adminMediaOf);
}
