import {
  type AdminMedia,
  type Crop,
  UPLOAD_LIMITS,
  type UploadPurpose,
  mediaChangeSchema,
  mediaUploadQuerySchema,
  recropInputSchema,
} from '@portfolio/shared-types/admin';
import type { ToolIcon } from '@portfolio/shared-types/tool';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { type MediaRow, adminMediaOf } from '../db/media/admin-media.ts';
import { mediaAssets } from '../db/schema.ts';
import { buildVariants } from '../lib/media-variants.ts';
import {
  type PreparedImage,
  UploadError,
  prepareImage,
  rasterInfo,
  sanitizeSvg,
} from '../lib/media-upload/media-upload.ts';
import { bucketSrc } from '../lib/resolve-content/resolve-content.ts';
import { siteChanged } from '../db/publications/publications.ts';

const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'];

const idParamsSchema = z.object({ id: z.uuid() });
const pendingParamsSchema = z.object({
  file: z.string().regex(/^[0-9a-f-]{36}(?:-\d+)?\.(?:jpg|png|svg|webp)$/),
});

const TYPE_OF: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

const STATUS: Readonly<Record<UploadError['refusal'], number>> = {
  'unsupported-type': 415,
  'too-large': 413,
  'too-many-pixels': 413,
  'unsafe-svg': 422,
  'svg-without-size': 422,
  'crop-required': 400,
};

function refuse(reply: FastifyReply, error: unknown) {
  if (!(error instanceof UploadError)) throw error;
  return reply.code(STATUS[error.refusal]).send({ error: error.refusal });
}

/**
 * The back office's uploads (spec 04 §3c). A work's image lands under
 * `pending/`, which visitors never read, and moves to its public key when the
 * work is published; until then the admin reads it through this route. A
 * cover's original stays private under `originals/`, to be cropped again.
 */
export default async function adminMediaRoutes(app: FastifyInstance): Promise<void> {
  // Before the body is read: a stranger's file is never buffered.
  app.addHook('onRequest', app.requireAdmin);
  app.addHook('onSend', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
  });
  app.addContentTypeParser(
    UPLOAD_TYPES,
    { parseAs: 'buffer', bodyLimit: UPLOAD_LIMITS.rasterBytes },
    (_request, body, done) => done(null, body),
  );

  const rowOf = (id: string) =>
    app.db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).get();

  /** Writes the image and its WebP variants under `pending/`, then records it. */
  async function store(
    purpose: UploadPurpose,
    image: PreparedImage,
    extra: Pick<MediaRow, 'alt' | 'originalKey' | 'crop'>,
  ): Promise<MediaRow> {
    const id = randomUUID();
    const key = `pending/${id}.${image.extension}`;
    await app.storage.put(key, image.body, image.contentType);
    const variants = image.extension === 'svg' ? [] : await buildVariants(key, image.body);
    for (const variant of variants) {
      await app.storage.put(variant.key, variant.body, 'image/webp');
    }
    const now = new Date().toISOString();
    const row: MediaRow = {
      id,
      purpose,
      storage: 'bucket',
      key,
      contentType: image.contentType,
      width: image.width,
      height: image.height,
      alt: extra.alt,
      averageColor: image.averageColor,
      variants: variants.length > 0 ? variants.map((variant) => variant.width) : null,
      byteSize: image.body.length,
      originalKey: extra.originalKey,
      crop: extra.crop,
      createdAt: now,
      updatedAt: now,
    };
    app.db.insert(mediaAssets).values(row).run();
    return row;
  }

  app.post('/api/admin/media', async (request, reply) => {
    const query = mediaUploadQuerySchema.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'invalid-upload' });
    if (!Buffer.isBuffer(request.body)) return reply.code(415).send({ error: 'unsupported-type' });
    const body = request.body;
    const { purpose, crop } = query.data;
    try {
      const image = await prepareImage(body, purpose, crop);
      let originalKey: string | null = null;
      if (purpose === 'cover') {
        const { format } = await rasterInfo(body);
        originalKey = `originals/${randomUUID()}.${format === 'jpeg' ? 'jpg' : format}`;
        await app.storage.put(originalKey, body, TYPE_OF[format === 'jpeg' ? 'jpg' : format]);
      }
      const row = await store(purpose, image, {
        alt: { fr: '', en: '' },
        originalKey,
        crop: crop ?? null,
      });
      return reply.code(201).send(adminMediaOf(row));
    } catch (error) {
      return refuse(reply, error);
    }
  });

  // « Recadrer »: a new image from the kept original, so the published one
  // stays as it is until the work is published again.
  app.post('/api/admin/media/:id/crop', async (request, reply) => {
    const params = idParamsSchema.safeParse(request.params);
    const row = params.success ? rowOf(params.data.id) : undefined;
    if (!row?.originalKey) return reply.code(404).send({ error: 'not-found' });
    const input = recropInputSchema.safeParse(request.body);
    if (!input.success) return reply.code(400).send({ error: 'invalid-crop' });
    const crop: Crop = input.data.crop;
    const image = await prepareImage(await app.storage.get(row.originalKey), 'cover', crop);
    const copy = await store('cover', image, {
      alt: row.alt,
      originalKey: row.originalKey,
      crop,
    });
    return reply.code(201).send(adminMediaOf(copy));
  });

  // The text alternative changes in place, as a tool's name does (spec 04 §3c).
  app.patch('/api/admin/media/:id', async (request, reply): Promise<AdminMedia> => {
    const params = idParamsSchema.safeParse(request.params);
    const change = mediaChangeSchema.safeParse(request.body);
    if (!params.success) return reply.code(404).send({ error: 'not-found' });
    if (!change.success) return reply.code(400).send({ error: 'invalid-media' });
    const updated = app.db
      .update(mediaAssets)
      .set({ alt: change.data.alt, updatedAt: new Date().toISOString() })
      .where(eq(mediaAssets.id, params.data.id))
      .returning()
      .get();
    if (!updated || updated.purpose === 'mark') return reply.code(404).send({ error: 'not-found' });
    // An image already online shows its new text at once; a draft's waits for its publish.
    if (!updated.key.startsWith('pending/')) siteChanged(app);
    return adminMediaOf(updated);
  });

  // Read first: a file already gone answers 404, not an image header over an error.
  const sendFile = async (reply: FastifyReply, key: string) => {
    let body: Buffer;
    try {
      body = await app.storage.get(key);
    } catch {
      return reply.code(404).send({ error: 'not-found' });
    }
    const extension = key.slice(key.lastIndexOf('.') + 1);
    // An SVG opened on its own runs nothing, sanitized or not.
    return reply
      .header('Content-Type', TYPE_OF[extension] ?? 'application/octet-stream')
      .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
      .send(body);
  };

  app.get('/api/admin/media/pending/:file', async (request, reply) => {
    const params = pendingParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: 'not-found' });
    return sendFile(reply, `pending/${params.data.file}`);
  });

  app.get('/api/admin/media/:id/original', async (request, reply) => {
    const params = idParamsSchema.safeParse(request.params);
    const row = params.success ? rowOf(params.data.id) : undefined;
    if (!row?.originalKey) return reply.code(404).send({ error: 'not-found' });
    return sendFile(reply, row.originalKey);
  });

  /**
   * « Importer un SVG » for a tool's mark: sanitized, then public at once,
   * since a tool changes in place (spec 04 §3c).
   */
  app.post('/api/admin/marks', async (request, reply) => {
    if (!Buffer.isBuffer(request.body)) return reply.code(415).send({ error: 'unsupported-type' });
    try {
      const image = sanitizeSvg(request.body);
      const id = randomUUID();
      const key = `marks/${id}.svg`;
      await app.storage.put(key, image.body, image.contentType);
      const now = new Date().toISOString();
      app.db
        .insert(mediaAssets)
        .values({
          id,
          purpose: 'mark',
          storage: 'bucket',
          key,
          contentType: image.contentType,
          width: image.width,
          height: image.height,
          alt: { fr: '', en: '' },
          byteSize: image.body.length,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      const mark: ToolIcon & { id: string } = {
        id,
        src: bucketSrc(key),
        width: image.width,
        height: image.height,
      };
      return reply.code(201).send(mark);
    } catch (error) {
      return refuse(reply, error);
    }
  });
}
