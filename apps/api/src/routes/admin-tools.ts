import {
  type ToolDuplicate,
  type ToolInput,
  type ToolUsage,
  toolChangeSchema,
  toolInputSchema,
} from '@portfolio/shared-types/admin';
import { ICON_CATALOG } from '@portfolio/shared-types/icon-catalog';
import type { Tool } from '@portfolio/shared-types/tool';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { loadReferences } from '../db/load-references.ts';
import type { Db } from '../db/open-database.ts';
import { mediaAssets, tools } from '../db/schema.ts';
import { toolUsage } from '../db/tool-usage/tool-usage.ts';
import { resolveTool } from '../lib/resolve-content/resolve-content.ts';
import { siteChanged } from '../db/publications/publications.ts';

const toolParamsSchema = z.object({ id: z.uuid() });

/** Names compared as an admin reads them: « Node.js », « nodejs » and « Node JS » are one tool. */
const sameName = (a: string, b: string) => {
  const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9#+]/g, '');
  return plain(a) === plain(b);
};

/**
 * The `mark` asset a tool's icon is drawn from: an imported one as it is, a
 * catalog one created the first time a tool takes it. Undefined for an
 * imported mark that does not exist.
 */
function markOf(
  db: Pick<Db, 'select' | 'insert'>,
  choice: ToolInput['icon'],
  now: string,
): string | null | undefined {
  if (choice === null) return null;
  if (typeof choice === 'object') {
    const imported = db
      .select({ id: mediaAssets.id, purpose: mediaAssets.purpose })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, choice.asset))
      .get();
    return imported?.purpose === 'mark' ? imported.id : undefined;
  }
  const icon = ICON_CATALOG.find((candidate) => candidate.slug === choice);
  if (!icon) return null;
  const existing = db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(eq(mediaAssets.key, icon.src))
    .get();
  if (existing) return existing.id;
  const id = randomUUID();
  db.insert(mediaAssets)
    .values({
      id,
      purpose: 'mark',
      storage: 'site',
      key: icon.src,
      contentType: icon.src.endsWith('.png') ? 'image/png' : 'image/svg+xml',
      width: icon.width,
      height: icon.height,
      alt: { fr: '', en: '' },
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

/**
 * The tools as the back office manages them (spec 04 §3c): created, renamed
 * and given an icon in place, behind the admin session like every write.
 */
export default async function adminToolRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', app.requireAdmin);
  app.addHook('onSend', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
  });

  const resolved = (id: string): Tool | null => {
    const references = loadReferences(app.db);
    const tool = references.tools.get(id);
    return tool ? resolveTool(references, tool) : null;
  };

  app.post('/api/admin/tools', async (request, reply) => {
    const input = toolInputSchema.safeParse(request.body);
    if (!input.success) return reply.code(400).send({ error: 'invalid-tool' });
    const { slug, label, icon } = input.data;

    const twin = app.db
      .select({ id: tools.id, slug: tools.slug, label: tools.label })
      .from(tools)
      .all()
      .find(
        (tool) =>
          tool.slug === slug ||
          sameName(tool.label.fr, label.fr) ||
          sameName(tool.label.en, label.en),
      );
    const existing = twin && resolved(twin.id);
    if (existing) {
      const duplicate: ToolDuplicate = { error: 'duplicate', tool: existing };
      return reply.code(409).send(duplicate);
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const created = app.db.transaction((tx) => {
      const mark = markOf(tx, icon, now);
      if (mark === undefined) return false;
      tx.insert(tools)
        .values({ id, slug, label, icon: mark, createdAt: now, updatedAt: now })
        .run();
      return true;
    });
    if (!created) return reply.code(400).send({ error: 'invalid-tool' });
    return reply.code(201).send(resolved(id));
  });

  app.patch('/api/admin/tools/:id', async (request, reply) => {
    const params = toolParamsSchema.safeParse(request.params);
    const change = toolChangeSchema.safeParse(request.body);
    if (!params.success) return reply.code(404).send({ error: 'not-found' });
    if (!change.success) return reply.code(400).send({ error: 'invalid-tool' });
    const { id } = params.data;
    const { label, icon } = change.data;
    const now = new Date().toISOString();
    const changes = app.db.transaction((tx) => {
      const mark = icon === undefined ? undefined : markOf(tx, icon, now);
      if (icon !== undefined && mark === undefined) return null;
      return tx
        .update(tools)
        .set({
          ...(label ? { label } : {}),
          ...(mark !== undefined ? { icon: mark } : {}),
          updatedAt: now,
        })
        .where(eq(tools.id, id))
        .run().changes;
    });
    if (changes === null) return reply.code(400).send({ error: 'invalid-tool' });
    if (changes === 0) return reply.code(404).send({ error: 'not-found' });
    // A tool changes in place, on every page that shows it.
    siteChanged(app);
    return resolved(id);
  });

  app.get('/api/admin/tools/:id/usage', async (request, reply): Promise<ToolUsage> => {
    const params = toolParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: 'not-found' });
    return toolUsage(app.db, params.data.id);
  });
}
