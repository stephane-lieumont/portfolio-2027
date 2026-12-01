import { type PublicationsState, buildReportSchema } from '@portfolio/shared-types/admin';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash, timingSafeEqual } from 'node:crypto';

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

  const requireBuilder = async (request: FastifyRequest, reply: FastifyReply) => {
    const given = request.headers.authorization?.replace(/^Bearer /, '') ?? '';
    if (token === '' || !timingSafeEqual(sha256(given), sha256(token))) {
      // The same answer as an unknown address: the route is not there for anyone else.
      return reply.code(404).send({ error: 'Not Found' });
    }
  };

  app.post('/api/builder/next', { onRequest: requireBuilder }, async (_request, reply) => {
    const id = claimBuild(app.db, Date.now());
    return id === null ? reply.code(204).send() : { id };
  });

  app.post('/api/builder/result', { onRequest: requireBuilder }, async (request, reply) => {
    const report = buildReportSchema.safeParse(request.body);
    if (!report.success) return reply.code(400).send({ error: 'Invalid report' });
    if (!reportBuild(app.db, report.data, Date.now())) {
      return reply.code(409).send({ error: 'Not the running build' });
    }
    if (!report.data.ok) app.log.warn({ id: report.data.id }, 'publish: the build failed');
    return reply.code(204).send();
  });

  // « Relancer » after a failed build: the content is already published.
  app.post(
    '/api/admin/publications',
    { onRequest: app.requireAdmin },
    async (_request, reply): Promise<PublicationsState> => {
      if (token === '') return reply.code(404).send({ error: 'No builder' });
      requestBuild(app.db, Date.now());
      return publicationsState(app.db);
    },
  );

  app.get(
    '/api/admin/publications',
    { onRequest: app.requireAdmin },
    async (): Promise<PublicationsState> => publicationsState(app.db),
  );
}
