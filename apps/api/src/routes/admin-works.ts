import {
  type AdminContent,
  type AdminPage,
  type AdminWork,
  DRAFT_MAX_BYTES,
  type PageKey,
  type PageVersion,
  pageDraftInputSchema,
  pageDraftRefusals,
  pageKeySchema,
  type PublishResult,
  type WorkIssue,
  type WorkVersion,
  draftRefusals,
  publishIssues,
  workDraftInputSchema,
  workParamsSchema,
} from '@portfolio/shared-types/admin';
import {
  type ArtworkRecord,
  type ProjectRecord,
  type WorkKind,
  artworkRecordSchema,
  projectRecordSchema,
  workKindSchema,
} from '@portfolio/shared-types/project';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { loadReferences } from '../db/load-references.ts';
import { listAdminMedia } from '../db/media/admin-media.ts';
import { pruneMedia } from '../db/media/prune-media.ts';
import { type UploadMove, altIssues, copyUploads } from '../db/media/publish-uploads.ts';
import { siteChanged } from '../db/publications/publications.ts';
import { pageIssues, pagesPreview, publishPage, publishedPage } from '../db/pages/pages.ts';
import {
  mediaAssets,
  pageDrafts,
  pageVersions,
  workDrafts,
  workVersions,
  works,
} from '../db/schema.ts';
import { previewArtwork, previewProject } from '../lib/preview-work/preview-work.ts';
import {
  type References,
  resolveArtwork,
  resolveProject,
  resolveTool,
} from '../lib/resolve-content/resolve-content.ts';

type WorkRow = typeof works.$inferSelect;
type DraftRow = typeof workDrafts.$inferSelect;

const kindParamsSchema = z.object({ kind: workKindSchema });
const pageParamsSchema = z.object({ key: pageKeySchema });
const versionParamsSchema = workParamsSchema.extend({ versionId: z.uuid() });

function parseRecord(kind: WorkKind, document: unknown): ProjectRecord | ArtworkRecord {
  return kind === 'dev' ? projectRecordSchema.parse(document) : artworkRecordSchema.parse(document);
}

/** The schema's issues and the images' missing text, then whether every tool and image it names exists. */
function issuesOf(
  references: References,
  kind: WorkKind,
  document: Readonly<Record<string, unknown>>,
): WorkIssue[] {
  const issues = [...publishIssues(kind, document), ...altIssues(references, kind, document)];
  if (issues.length > 0) return issues;
  try {
    if (kind === 'dev') resolveProject(references, projectRecordSchema.parse(document));
    else resolveArtwork(references, artworkRecordSchema.parse(document));
    return [];
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [{ path: [], code: 'reference', message }];
  }
}

function adminWork(
  references: References,
  kind: WorkKind,
  id: string,
  row: WorkRow | undefined,
  draft: DraftRow | undefined,
): AdminWork {
  const shared = {
    id,
    draft: draft
      ? {
          revision: draft.revision,
          visible: draft.visible,
          deleted: draft.deleted,
          document: draft.document,
          updatedAt: draft.updatedAt,
        }
      : null,
    issues: draft && !draft.deleted ? issuesOf(references, kind, draft.document) : [],
  };
  const shown = draft?.document ?? row?.document;
  if (kind === 'dev') {
    return {
      ...shared,
      kind,
      published: row
        ? {
            visible: row.visible,
            record: projectRecordSchema.parse(row.document),
            preview: previewProject(references, row.document),
          }
        : null,
      preview: previewProject(references, shown),
    };
  }
  return {
    ...shared,
    kind,
    published: row
      ? {
          visible: row.visible,
          record: artworkRecordSchema.parse(row.document),
          preview: previewArtwork(references, row.document),
        }
      : null,
    preview: previewArtwork(references, shown),
  };
}

/**
 * The back office's writes (spec 04 §3b–§3c). Everything here needs the
 * session, and every write its CSRF token (ADR-0019); nothing here changes
 * what the public routes serve until « Publier le site ».
 */
export default async function adminWorkRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', app.requireAdmin);
  app.addHook('onSend', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
  });

  const rowOf = (kind: WorkKind, id: string) =>
    app.db
      .select()
      .from(works)
      .where(and(eq(works.kind, kind), eq(works.id, id)))
      .get();
  const draftOf = (kind: WorkKind, id: string) =>
    app.db
      .select()
      .from(workDrafts)
      .where(and(eq(workDrafts.kind, kind), eq(workDrafts.id, id)))
      .get();
  const workOf = (kind: WorkKind, id: string) =>
    adminWork(loadReferences(app.db), kind, id, rowOf(kind, id), draftOf(kind, id));

  app.get('/api/admin/content', async (): Promise<AdminContent> => {
    const references = loadReferences(app.db);
    const rows = app.db
      .select()
      .from(works)
      .orderBy(sql`${works.releasedAt} is null desc`, desc(works.releasedAt), sql`rowid`)
      .all();
    const drafts = app.db.select().from(workDrafts).orderBy(desc(workDrafts.createdAt)).all();
    const draftKey = (kind: string, id: string) => `${kind}:${id}`;
    const byKey = new Map(drafts.map((draft) => [draftKey(draft.kind, draft.id), draft]));
    const published = new Set(rows.map((row) => draftKey(row.kind, row.id)));
    return {
      works: [
        // A work never published opens the list, newest first.
        ...drafts
          .filter((draft) => !published.has(draftKey(draft.kind, draft.id)))
          .map((draft) => adminWork(references, draft.kind, draft.id, undefined, draft)),
        ...rows.map((row) =>
          adminWork(references, row.kind, row.id, row, byKey.get(draftKey(row.kind, row.id))),
        ),
      ],
      tools: [...references.tools.values()].map((tool) => resolveTool(references, tool)),
      media: listAdminMedia(app.db),
      pages: pageKeySchema.options.map((key) => adminPage(references, key)),
      preview: pagesPreview(app.db, references, pageDraftMap()),
      live: pagesPreview(app.db, references, new Map()),
    };
  });

  const pageDraftOf = (key: PageKey) =>
    app.db.select().from(pageDrafts).where(eq(pageDrafts.key, key)).get();
  const pageDraftMap = () =>
    new Map(
      app.db
        .select()
        .from(pageDrafts)
        .all()
        .map((draft) => [draft.key, draft.document]),
    );
  function adminPage(references: References, key: PageKey): AdminPage {
    const draft = pageDraftOf(key);
    return {
      key,
      published: publishedPage(app.db, key),
      draft: draft ? { revision: draft.revision, document: draft.document } : null,
      issues: draft ? pageIssues(references, key, draft.document) : [],
    };
  }

  app.put(
    '/api/admin/pages/:key/draft',
    { bodyLimit: DRAFT_MAX_BYTES + 1024 },
    async (request, reply) => {
      const key = pageParamsSchema.safeParse(request.params);
      if (!key.success) return reply.code(404).send({ error: 'not-found' });
      const pageKey = key.data.key;
      const input = pageDraftInputSchema.safeParse(request.body);
      if (!input.success) return reply.code(400).send({ error: 'invalid-draft' });
      const { revision, document } = input.data;
      const draft = pageDraftOf(pageKey);
      if ((draft?.revision ?? 0) !== revision) {
        return reply
          .code(409)
          .send({ error: 'conflict', page: adminPage(loadReferences(app.db), pageKey) });
      }
      const refusals = pageDraftRefusals(pageKey, document);
      if (refusals.length > 0) return reply.code(422).send({ error: 'invalid-draft', refusals });
      const now = Date.now();
      app.db
        .insert(pageDrafts)
        .values({ key: pageKey, revision: revision + 1, document, createdAt: now, updatedAt: now })
        .onConflictDoUpdate({
          target: pageDrafts.key,
          set: { revision: revision + 1, document, updatedAt: now },
        })
        .run();
      const references = loadReferences(app.db);
      return {
        page: adminPage(references, pageKey),
        preview: pagesPreview(app.db, references, pageDraftMap()),
      };
    },
  );

  app.delete('/api/admin/pages/:key/draft', async (request, reply) => {
    const key = pageParamsSchema.safeParse(request.params);
    if (!key.success) return reply.code(404).send({ error: 'not-found' });
    const pageKey = key.data.key;
    app.db.delete(pageDrafts).where(eq(pageDrafts.key, pageKey)).run();
    return reply.code(204).send();
  });

  app.get('/api/admin/pages/:key/versions', async (request, reply) => {
    const key = pageParamsSchema.safeParse(request.params);
    if (!key.success) return reply.code(404).send({ error: 'not-found' });
    const pageKey = key.data.key;
    return app.db
      .select()
      .from(pageVersions)
      .where(eq(pageVersions.key, pageKey))
      .orderBy(desc(pageVersions.publishedAt), desc(sql`rowid`))
      .all()
      .map((version): PageVersion => ({
        id: version.id,
        publishedAt: version.publishedAt,
        document: Object.fromEntries(Object.entries(version.document ?? {})),
      }));
  });

  app.post('/api/admin/pages/:key/versions/:versionId/restore', async (request, reply) => {
    const params = z.object({ key: pageKeySchema, versionId: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: 'not-found' });
    const { key, versionId } = params.data;
    const version = app.db
      .select()
      .from(pageVersions)
      .where(and(eq(pageVersions.id, versionId), eq(pageVersions.key, key)))
      .get();
    if (!version) return reply.code(404).send({ error: 'not-found' });
    const document = Object.fromEntries(Object.entries(version.document ?? {}));
    const draft = pageDraftOf(key);
    const now = Date.now();
    app.db
      .insert(pageDrafts)
      .values({ key, revision: 1, document, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: pageDrafts.key,
        set: { revision: (draft?.revision ?? 0) + 1, document, updatedAt: now },
      })
      .run();
    return adminPage(loadReferences(app.db), key);
  });

  app.post('/api/admin/works/:kind', async (request, reply) => {
    const params = kindParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: 'not-found' });
    const { kind } = params.data;
    const id = randomUUID();
    const now = Date.now();
    app.db
      .insert(workDrafts)
      .values({
        kind,
        id,
        revision: 1,
        visible: true,
        deleted: false,
        document: { id },
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return reply.code(201).send(workOf(kind, id));
  });

  app.put(
    '/api/admin/works/:kind/:id/draft',
    { bodyLimit: DRAFT_MAX_BYTES + 1024 },
    async (request, reply) => {
      const params = workParamsSchema.safeParse(request.params);
      if (!params.success) return reply.code(404).send({ error: 'not-found' });
      const { kind, id } = params.data;
      const input = workDraftInputSchema.safeParse(request.body);
      if (!input.success) return reply.code(400).send({ error: 'invalid-draft' });
      const { revision, visible, deleted, document } = input.data;

      const row = rowOf(kind, id);
      const draft = draftOf(kind, id);
      if (!row && !draft) return reply.code(404).send({ error: 'not-found' });
      if ((draft?.revision ?? 0) !== revision) {
        return reply.code(409).send({ error: 'conflict', work: workOf(kind, id) });
      }
      const refusals = [
        ...(document['id'] === id ? [] : [{ path: ['id'], code: 'id', message: 'not this work' }]),
        ...draftRefusals(kind, document),
      ];
      if (refusals.length > 0) return reply.code(422).send({ error: 'invalid-draft', refusals });

      const now = Date.now();
      app.db
        .insert(workDrafts)
        .values({
          kind,
          id,
          revision: revision + 1,
          visible,
          deleted,
          document,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [workDrafts.kind, workDrafts.id],
          set: { revision: revision + 1, visible, deleted, document, updatedAt: now },
        })
        .run();
      return workOf(kind, id);
    },
  );

  // Back to what is online; a work never published goes with its draft.
  app.delete('/api/admin/works/:kind/:id/draft', async (request, reply) => {
    const params = workParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: 'not-found' });
    const { kind, id } = params.data;
    app.db
      .delete(workDrafts)
      .where(and(eq(workDrafts.kind, kind), eq(workDrafts.id, id)))
      .run();
    return reply.code(204).send();
  });

  app.get('/api/admin/works/:kind/:id/versions', async (request, reply) => {
    const params = workParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: 'not-found' });
    const { kind, id } = params.data;
    return app.db
      .select()
      .from(workVersions)
      .where(and(eq(workVersions.kind, kind), eq(workVersions.workId, id)))
      .orderBy(desc(workVersions.publishedAt), desc(sql`rowid`))
      .all()
      .map((version): WorkVersion => ({
        id: version.id,
        publishedAt: version.publishedAt,
        record: parseRecord(kind, version.document),
      }));
  });

  // A version comes back as the draft; the site changes only when it is published.
  app.post('/api/admin/works/:kind/:id/versions/:versionId/restore', async (request, reply) => {
    const params = versionParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: 'not-found' });
    const { kind, id, versionId } = params.data;
    const version = app.db
      .select()
      .from(workVersions)
      .where(
        and(
          eq(workVersions.id, versionId),
          eq(workVersions.kind, kind),
          eq(workVersions.workId, id),
        ),
      )
      .get();
    if (!version) return reply.code(404).send({ error: 'not-found' });
    const record = parseRecord(kind, version.document);
    const draft = draftOf(kind, id);
    const now = Date.now();
    const visible = draft?.visible ?? rowOf(kind, id)?.visible ?? true;
    app.db
      .insert(workDrafts)
      .values({
        kind,
        id,
        revision: 1,
        visible,
        deleted: false,
        document: { ...record },
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [workDrafts.kind, workDrafts.id],
        set: {
          revision: (draft?.revision ?? 0) + 1,
          deleted: false,
          document: { ...record },
          updatedAt: now,
        },
      })
      .run();
    return workOf(kind, id);
  });

  // « Tout abandonner »: every pending change goes; what is online and its history stay.
  app.delete('/api/admin/drafts', async (_request, reply) => {
    app.db.delete(workDrafts).run();
    app.db.delete(pageDrafts).run();
    return reply.code(204).send();
  });

  /**
   * « Publier le site »: every complete draft goes online together, in one
   * transaction; an incomplete one stays a draft and says why. What was published
   * asks for a rebuild of the static site, which the builder picks up (ADR-0025).
   */
  app.post('/api/admin/publish', async (): Promise<PublishResult> => {
    const references = loadReferences(app.db);
    // A publishable work's uploads leave `pending/` first, copied to their
    // public keys: the storage cannot join the database's transaction.
    const moves = new Map<string, UploadMove[]>();
    for (const draft of app.db.select().from(workDrafts).all()) {
      if (draft.deleted || issuesOf(references, draft.kind, draft.document).length > 0) continue;
      const record = parseRecord(draft.kind, draft.document);
      moves.set(
        `${draft.kind}:${draft.id}`,
        await copyUploads(app.storage, references, draft.kind, record),
      );
    }
    const moved: UploadMove[] = [];
    const published: { kind: WorkKind; id: string }[] = [];
    const blocked: PublishResult['blocked'][number][] = [];
    const publishedPages: PageKey[] = [];
    const blockedPages: PublishResult['blockedPages'][number][] = [];
    app.db.transaction((tx) => {
      const now = new Date().toISOString();
      for (const draft of tx.select().from(workDrafts).all()) {
        const { kind, id } = draft;
        const where = and(eq(works.kind, kind), eq(works.id, id));
        const forDraft = and(eq(workDrafts.kind, kind), eq(workDrafts.id, id));
        if (draft.deleted) {
          const row = tx.select().from(works).where(where).get();
          tx.delete(workDrafts).where(forDraft).run();
          if (!row) continue;
          tx.delete(works).where(where).run();
          // Its versions stay, with what it last was: a version is what tells
          // the seed the back office owns the works, so the next seed does not
          // bring this one back, even when it was never edited before.
          tx.insert(workVersions)
            .values({
              id: randomUUID(),
              kind,
              workId: id,
              document: row.document,
              publishedAt: now,
            })
            .run();
          published.push({ kind, id });
          continue;
        }
        const issues = issuesOf(references, kind, draft.document);
        const record = issues.length === 0 ? parseRecord(kind, draft.document) : null;
        if (record) {
          const slugColumns = [
            [works.slugFr, record.slug.fr],
            [works.slugEn, record.slug.en],
          ] as const;
          for (const [column, slug] of slugColumns) {
            const taken = tx
              .select({ id: works.id })
              .from(works)
              .where(and(eq(works.kind, kind), eq(column, slug), ne(works.id, id)))
              .get();
            if (taken) issues.push({ path: ['slug'], code: 'slug-taken', message: slug });
          }
        }
        if (!record || issues.length > 0) {
          blocked.push({ kind, id, issues });
          continue;
        }
        const columns = {
          status: 'published' as const,
          slugFr: record.slug.fr,
          slugEn: record.slug.en,
          releasedAt: record.releasedAt,
          document: record,
          visible: draft.visible,
          publishedAt: now,
          updatedAt: now,
        };
        tx.insert(works)
          .values({ id, kind, createdAt: now, ...columns })
          .onConflictDoUpdate({ target: works.id, set: columns })
          .run();
        tx.insert(workVersions)
          .values({ id: randomUUID(), kind, workId: id, document: record, publishedAt: now })
          .run();
        tx.delete(workDrafts).where(forDraft).run();
        for (const move of moves.get(`${kind}:${id}`) ?? []) {
          tx.update(mediaAssets)
            .set({ key: move.to, updatedAt: now })
            .where(eq(mediaAssets.id, move.id))
            .run();
          moved.push(move);
        }
        published.push({ kind, id });
      }
      for (const draft of tx.select().from(pageDrafts).all()) {
        const key = pageKeySchema.parse(draft.key);
        const issues = pageIssues(references, key, draft.document);
        if (issues.length > 0) {
          blockedPages.push({ key, issues });
          continue;
        }
        publishPage(tx, key, draft.document, now);
        tx.delete(pageDrafts).where(eq(pageDrafts.key, key)).run();
        publishedPages.push(key);
      }
    });
    // What moved leaves `pending/`; a copy whose work stayed a draft goes;
    // and every image nothing uses any more, its row and its files.
    const left = [...moves.values()].flat().filter((move) => !moved.includes(move));
    // With a builder, an image the live pages still use waits for the
    // rebuild that drops them (routes/publications.ts); without one, the
    // pages change at the next deploy and it goes now.
    const builder = app.config.BUILDER_TOKEN !== '';
    await app.storage
      .remove([
        ...moved.flatMap((move) => move.from),
        ...left.flatMap((move) => move.copies),
        ...(builder ? [] : pruneMedia(app.db, Date.now())),
      ])
      .catch((error: unknown) => app.log.warn({ error }, 'publish: files left behind'));
    if (published.length + publishedPages.length > 0) siteChanged(app);
    return { published, blocked, publishedPages, blockedPages };
  });
}
