import { type PublicationsState, buildReportSchema } from '@portfolio/shared-types/admin';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash, timingSafeEqual } from 'node:crypto';

import { pruneMedia } from '../db/media/prune-media.ts';
import {
  claimBuild,
  publicationsState,
  reportBuild,
  requestBuild,
} from '../db/publications/publications.ts';

const sha256 = (value: string) => createHash('sha256').update(value).digest();

/**
 * The static site's rebuilds (ADR-0025). The builder, on the VPS's internal
 * network, asks for work and reports back with its token; nginx keeps
 * `/api/builder/` from the outside as well. The back office reads the state.
 */
export default async function publicationRoutes(app: FastifyInstance): Promise<void> {
  const token = app.config.BUILDER_TOKEN;
  // The builder polls every few seconds: one that stopped asking is down.
  let builderSeenAt: number | null = null;

  const requireBuilder = async (request: FastifyRequest, reply: FastifyReply) => {
    const header = request.headers.authorization ?? '';
    const given = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (token === '' || !timingSafeEqual(sha256(given), sha256(token))) {
      // The same answer as an unknown address: the route is not there for anyone else.
      return reply.code(404).send({ error: 'Not Found' });
    }
  };

  app.post('/api/builder/next', { onRequest: requireBuilder }, async (_request, reply) => {
    builderSeenAt = Date.now();
    const id = claimBuild(app.db, builderSeenAt);
    return id === null ? reply.code(204).send() : { id };
  });

  app.post('/api/builder/result', { onRequest: requireBuilder }, async (request, reply) => {
    const report = buildReportSchema.safeParse(request.body);
    if (!report.success) return reply.code(400).send({ error: 'Invalid report' });
    builderSeenAt = Date.now();
    if (!reportBuild(app.db, report.data, builderSeenAt)) {
      return reply.code(409).send({ error: 'Not the running build' });
    }
    if (!report.data.ok) {
      app.log.warn({ id: report.data.id }, 'publish: the build failed');
      return reply.code(204).send();
    }
    // The live pages stopped using a replaced image only now: its files can
    // go. A failed build leaves them for the pages still online.
    await app.storage
      .remove(pruneMedia(app.db, Date.now()))
      .catch((error: unknown) => app.log.warn({ error }, 'publish: files left behind'));
    return reply.code(204).send();
  });

  // « Relancer » after a failed build: the content is already published.
  app.post(
    '/api/admin/publications',
    { onRequest: app.requireAdmin },
    async (_request, reply): Promise<PublicationsState> => {
      if (token === '') return reply.code(404).send({ error: 'No builder' });
      requestBuild(app.db, Date.now());
      return publicationsState(app.db, builderSeenAt);
    },
  );

  app.get(
    '/api/admin/publications',
    { onRequest: app.requireAdmin },
    async (): Promise<PublicationsState> => publicationsState(app.db, builderSeenAt),
  );
}
