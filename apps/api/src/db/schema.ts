import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/**
 * Every image the content uses (ADR-0022). The file stays where it is, in the
 * bucket or in the site's `public/`; the row holds what a page needs to
 * render it, and records name it by `id`.
 */
export const mediaAssets = sqliteTable('media_assets', {
  id: text('id').primaryKey(),
  purpose: text('purpose', {
    enum: ['render', 'cover', 'presentation', 'logo', 'mark'],
  }).notNull(),
  storage: text('storage', { enum: ['bucket', 'site'] }).notNull(),
  key: text('key').notNull().unique(),
  contentType: text('content_type', {
    enum: ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'],
  }).notNull(),
  width: real('width').notNull(),
  height: real('height').notNull(),
  alt: text('alt', { mode: 'json' }).$type<{ fr: string; en: string }>().notNull(),
  averageColor: text('average_color'),
  variants: text('variants', { mode: 'json' }).$type<number[]>(),
  /** Known once the API receives the file itself (V1.1 upload, #55). */
  byteSize: integer('byte_size'),
  /**
   * A cropped image's original, kept private under `originals/` so it can be
   * cropped again, and where the crop sits in it (spec 04 §3b).
   */
  originalKey: text('original_key'),
  crop: text('crop', { mode: 'json' }).$type<{
    x: number;
    y: number;
    width: number;
    height: number;
  }>(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** The tools works are credited with (spec 04 §2). Works name them by id inside their document. */
export const tools = sqliteTable('tools', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  label: text('label', { mode: 'json' }).$type<{ fr: string; en: string }>().notNull(),
  icon: text('icon_id').references(() => mediaAssets.id, { onDelete: 'restrict' }),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/**
 * A world page's Stack section: one row per tool shown, its « Maîtrise »
 * points an ordered JSON array validated by `stackEntryRecordSchema`.
 */
export const stack = sqliteTable(
  'stack',
  {
    id: text('id').primaryKey(),
    tool: text('tool_id')
      .notNull()
      .references(() => tools.id, { onDelete: 'restrict' }),
    domain: text('domain', { enum: ['dev', 'cgi'] }).notNull(),
    position: integer('position').notNull(),
    points: text('points', { mode: 'json' }).$type<unknown>().notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [uniqueIndex('stack_tool_domain_unique').on(table.tool, table.domain)],
);

/**
 * Dev projects and 3D pieces, one row each (ADR-0022). The record itself is
 * `document`, validated by its kind's schema from `@portfolio/shared-types`
 * on the way in and on the way out; the columns beside it are copies of what
 * the API filters and sorts on, written in the same statement as the document.
 */
export const works = sqliteTable(
  'works',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: ['dev', 'cgi'] }).notNull(),
    status: text('status', { enum: ['draft', 'published'] })
      .notNull()
      .default('draft'),
    slugFr: text('slug_fr').notNull(),
    slugEn: text('slug_en').notNull(),
    releasedAt: text('released_at'),
    document: text('document', { mode: 'json' }).$type<unknown>().notNull(),
    /** Hidden works stay in the database and the admin, off the public site (spec 04 §3b). */
    visible: integer('visible', { mode: 'boolean' }).notNull().default(true),
    publishedAt: text('published_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('works_kind_slug_fr_unique').on(table.kind, table.slugFr),
    uniqueIndex('works_kind_slug_en_unique').on(table.kind, table.slugEn),
    index('works_kind_status_released_idx').on(table.kind, table.status, table.releasedAt),
  ],
);

/**
 * The admin's pending change to a work, one per work, saved as it is typed.
 * A work never published exists only here until it is. `deleted` is a
 * pending deletion, applied by the next publication (spec 04 §3c).
 */
export const workDrafts = sqliteTable(
  'work_drafts',
  {
    kind: text('kind', { enum: ['dev', 'cgi'] }).notNull(),
    id: text('id').notNull(),
    revision: integer('revision').notNull(),
    visible: integer('visible', { mode: 'boolean' }).notNull(),
    deleted: integer('deleted', { mode: 'boolean' }).notNull(),
    document: text('document', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.kind, table.id] })],
);

/** Every publication of a work, newest last: what « Restaurer » loads back into a draft. */
export const workVersions = sqliteTable(
  'work_versions',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: ['dev', 'cgi'] }).notNull(),
    workId: text('work_id').notNull(),
    document: text('document', { mode: 'json' }).$type<unknown>().notNull(),
    publishedAt: text('published_at').notNull(),
  },
  (table) => [index('work_versions_work_idx').on(table.kind, table.workId)],
);

/**
 * The single records beside the works (spec 04 §3b): each world's top
 * content, the site settings, the contact page. `document` is validated by its
 * key's schema from `@portfolio/shared-types/world`. The Stack sections are
 * the `stack` table's.
 */
export const pages = sqliteTable('pages', {
  key: text('key').primaryKey(),
  document: text('document', { mode: 'json' }).$type<unknown>().notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** The admin's pending change to a page (a world's top, its Stack, the settings, contact). */
export const pageDrafts = sqliteTable('page_drafts', {
  key: text('key').primaryKey(),
  revision: integer('revision').notNull(),
  document: text('document', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/** Every publication of a page: what « Restaurer » loads back. */
export const pageVersions = sqliteTable(
  'page_versions',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull(),
    document: text('document', { mode: 'json' }).$type<unknown>().notNull(),
    publishedAt: text('published_at').notNull(),
  },
  (table) => [index('page_versions_key_idx').on(table.key)],
);

/**
 * The admin's open sessions (ADR-0019). The cookie carries a random id; only
 * its SHA-256 is stored, so the table and its backups open nothing. The
 * fingerprint names the credentials a session was opened with: rotating a
 * secret makes every older session stale.
 */
export const adminSessions = sqliteTable('admin_sessions', {
  idHash: text('id_hash').primaryKey(),
  csrfToken: text('csrf_token').notNull(),
  fingerprint: text('fingerprint').notNull(),
  createdAt: integer('created_at').notNull(),
  lastSeenAt: integer('last_seen_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
});

/**
 * The static site's rebuilds (ADR-0025), one row per request. Publishes made
 * while one is queued join it: there is never more than one queued row.
 */
export const publications = sqliteTable('publications', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  status: text('status', { enum: ['queued', 'building', 'live', 'failed'] }).notNull(),
  requestedAt: integer('requested_at').notNull(),
  startedAt: integer('started_at'),
  finishedAt: integer('finished_at'),
  release: text('release'),
  log: text('log'),
});
