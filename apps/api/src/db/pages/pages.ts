import {
  type PageKey,
  type PagesPreview,
  type WorkIssue,
  pagePublishIssues,
  publishablePage,
  stackSectionSchema,
} from '@portfolio/shared-types/admin';
import { legalPageSchema } from '@portfolio/shared-types/legal';
import { type StackEntry, expertisePointSchema } from '@portfolio/shared-types/stack';
import {
  type WorldKey,
  contactPageSchema,
  siteSettingsSchema,
  worldPageSchema,
} from '@portfolio/shared-types/world';
import { asc, eq, ne } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';

import { type References, resolveTool } from '../../lib/resolve-content/resolve-content.ts';
import type { Db } from '../open-database.ts';
import { pageVersions, pages, stack } from '../schema.ts';
import { CONTACT_PAGE, LEGAL_PAGE, SITE_SETTINGS, WORLD_PAGES } from '../seed/pages.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Reader = Db | Tx;

export const STORED_PAGES = {
  'world-dev': WORLD_PAGES.dev,
  'world-cgi': WORLD_PAGES.cgi,
  settings: SITE_SETTINGS,
  contact: CONTACT_PAGE,
  legal: LEGAL_PAGE,
} as const;

const stackDomain = (key: PageKey): WorldKey | null =>
  key === 'stack-dev' ? 'dev' : key === 'stack-cgi' ? 'cgi' : null;

const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {};

/** Writes each page the database does not have yet; never rewrites one (it is the back office's). */
export function seedPages(tx: Tx, stamp: string): number {
  let written = 0;
  for (const [key, document] of Object.entries(STORED_PAGES)) {
    written += tx
      .insert(pages)
      .values({ key, document: { ...document, updatedAt: stamp }, updatedAt: stamp })
      .onConflictDoNothing()
      .run().changes;
  }
  return written;
}

/** A page as it is online, without the `updatedAt` publishing stamps. */
export function publishedPage(db: Reader, key: PageKey): Record<string, unknown> {
  const domain = stackDomain(key);
  if (domain) {
    const entries = db
      .select({ id: stack.id, tool: stack.tool, points: stack.points })
      .from(stack)
      .where(eq(stack.domain, domain))
      .orderBy(asc(stack.position))
      .all();
    return { entries };
  }
  const row = db.select().from(pages).where(eq(pages.key, key)).get();
  return Object.fromEntries(
    Object.entries(fields(row?.document)).filter(([name]) => name !== 'updatedAt'),
  );
}

/** The schema's issues, then whether the tools it names exist. */
export function pageIssues(references: References, key: PageKey, document: unknown): WorkIssue[] {
  const issues = pagePublishIssues(key, document);
  if (issues.length > 0) return issues;
  const slugs = new Set([...references.tools.values()].map((tool) => tool.slug));
  const eyebrow = fields(document)['eyebrowTools'];
  if (Array.isArray(eyebrow)) {
    eyebrow.forEach((slug, index) => {
      if (typeof slug === 'string' && !slugs.has(slug)) {
        issues.push({ path: ['eyebrowTools', index], code: 'reference', message: slug });
      }
    });
  }
  if (stackDomain(key)) {
    stackSectionSchema.parse(document).entries.forEach((entry, index) => {
      if (!references.tools.has(entry.tool)) {
        issues.push({ path: ['entries', index, 'tool'], code: 'reference', message: entry.tool });
      }
    });
  }
  return issues;
}

function stackEntries(references: References, domain: WorldKey, section: unknown): StackEntry[] {
  const entries = fields(section)['entries'];
  return (Array.isArray(entries) ? entries : []).flatMap((value, position) => {
    const entry = fields(value);
    const tool =
      typeof entry['tool'] === 'string' ? references.tools.get(entry['tool']) : undefined;
    if (!tool) return [];
    return [
      {
        id: typeof entry['id'] === 'string' ? entry['id'] : `${domain}-${position}`,
        domain,
        position,
        tool: resolveTool(references, tool),
        points: expertisePointSchema.array().safeParse(entry['points']).data ?? [],
      },
    ];
  });
}

/**
 * A draft over what is online, field by field: a field the draft holds and
 * its schema accepts wins, anything else keeps the online value, so a draft
 * still being written never breaks the page.
 */
function overlay<T>(
  schema: z.ZodObject<Record<string, z.ZodType>>,
  parse: (value: unknown) => T,
  online: Record<string, unknown>,
  draft: Record<string, unknown> | undefined,
): T {
  const merged = { ...online };
  for (const [key, value] of Object.entries(draft ?? {})) {
    const field: z.ZodType | undefined = schema.shape[key];
    if (field?.safeParse(value).success) merged[key] = value;
  }
  return parse(merged);
}

export function pagesPreview(
  db: Reader,
  references: References,
  drafts: ReadonlyMap<string, Record<string, unknown>>,
): PagesPreview {
  const stamp = { updatedAt: new Date(0).toISOString() };
  const online = (key: PageKey) => ({ ...publishedPage(db, key), ...stamp });
  const world = (key: 'world-dev' | 'world-cgi') =>
    overlay(worldPageSchema, (value) => worldPageSchema.parse(value), online(key), drafts.get(key));
  const section = (key: PageKey) => drafts.get(key) ?? publishedPage(db, key);
  return {
    worlds: { dev: world('world-dev'), cgi: world('world-cgi') },
    stack: [
      ...stackEntries(references, 'dev', section('stack-dev')),
      ...stackEntries(references, 'cgi', section('stack-cgi')),
    ],
    settings: overlay(
      siteSettingsSchema,
      (value) => siteSettingsSchema.parse(value),
      online('settings'),
      drafts.get('settings'),
    ),
    contact: overlay(
      contactPageSchema,
      (value) => contactPageSchema.parse(value),
      online('contact'),
      drafts.get('contact'),
    ),
    legal: overlay(
      legalPageSchema,
      (value) => legalPageSchema.parse(value),
      online('legal'),
      drafts.get('legal'),
    ),
  };
}

/** Puts a complete page draft online and keeps its version. Inside the publish transaction. */
export function publishPage(tx: Tx, key: PageKey, draft: Record<string, unknown>, now: string) {
  const document = publishablePage(key, draft);
  const domain = stackDomain(key);
  if (domain) {
    const { entries } = stackSectionSchema.parse(document);
    // Entry ids come from the browser and the table's key spans both worlds:
    // one already taken elsewhere gets a fresh id rather than failing the publish.
    const taken = new Set(
      tx
        .select({ id: stack.id })
        .from(stack)
        .where(ne(stack.domain, domain))
        .all()
        .map((row) => row.id),
    );
    tx.delete(stack).where(eq(stack.domain, domain)).run();
    entries.forEach((entry, position) => {
      const id = taken.has(entry.id) ? randomUUID() : entry.id;
      taken.add(id);
      tx.insert(stack)
        .values({ ...entry, id, domain, position, createdAt: now, updatedAt: now })
        .run();
    });
  } else {
    const stored = { ...document, updatedAt: now };
    tx.insert(pages)
      .values({ key, document: stored, updatedAt: now })
      .onConflictDoUpdate({ target: pages.key, set: { document: stored, updatedAt: now } })
      .run();
  }
  tx.insert(pageVersions).values({ id: randomUUID(), key, document, publishedAt: now }).run();
}
