import { loginInputSchema } from '@portfolio/shared-types/auth';
import type { FastifyInstance } from 'fastify';
import { setTimeout as sleep } from 'node:timers/promises';

export interface AdminSessionOptions {
  /** Every refused sign-in takes at least this long, so timing tells nothing (ADR-0019). */
  failureDelayMs?: number;
}

const REFUSED = { error: 'unauthorized', message: 'Identifiants invalides.' };

export default async function adminSessionRoutes(
  app: FastifyInstance,
  { failureDelayMs = 1000 }: AdminSessionOptions,
): Promise<void> {
  app.addHook('onSend', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
  });

  app.post(
    '/api/admin/session',
    { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const started = Date.now();
      const parsed = loginInputSchema.safeParse(request.body);
      const accepted =
        parsed.success &&
        (await app.auth.verifyCredentials(
          parsed.data.email,
          parsed.data.password,
          parsed.data.code,
        ));
      if (!accepted) {
        request.log.warn('admin: sign-in refused');
        await sleep(Math.max(0, failureDelayMs - (Date.now() - started)));
        return reply.code(401).send(REFUSED);
      }
      const { csrfToken } = app.auth.openSession(reply);
      return reply.send({ email: app.config.ADMIN_EMAIL, csrfToken });
    },
  );

  app.get('/api/admin/session', async (request, reply) => {
    const session = app.auth.findSession(request);
    if (session === null) {
      return reply.code(401).send({ error: 'unauthorized', message: 'Authentification requise.' });
    }
    return reply.send({ email: app.config.ADMIN_EMAIL, csrfToken: session.csrfToken });
  });

  app.delete('/api/admin/session', { preHandler: app.requireAdmin }, async (request, reply) => {
    app.auth.closeSession(request, reply);
    return reply.code(204).send();
  });
}
