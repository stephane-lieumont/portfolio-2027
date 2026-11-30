import cookie from '@fastify/cookie';
import argon2 from 'argon2';
import { eq, lt } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { adminSessions } from '../db/schema.ts';
import { base32Decode, matchTotp } from '../lib/totp/totp.ts';

const IDLE_MS = 2 * 60 * 60 * 1000;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface AdminSession {
  csrfToken: string;
}

export interface AuthApi {
  verifyCredentials(email: string, password: string, code: string): Promise<boolean>;
  openSession(reply: FastifyReply): AdminSession;
  findSession(request: FastifyRequest): AdminSession | null;
  closeSession(request: FastifyRequest, reply: FastifyReply): void;
}

declare module 'fastify' {
  interface FastifyInstance {
    auth: AuthApi;
    requireAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function sameText(a: string, b: string): boolean {
  return timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
}

async function authPlugin(app: FastifyInstance): Promise<void> {
  const { config, db } = app;
  await app.register(cookie);

  const production = config.NODE_ENV === 'production';
  // `__Host-` needs `Secure`, which a plain-HTTP localhost cannot honour.
  const cookieName = production ? '__Host-admin' : 'admin_session';
  const lifetimeMs = config.SESSION_TTL_HOURS * 60 * 60 * 1000;
  const configured = config.ADMIN_PASSWORD_HASH !== '' && config.ADMIN_TOTP_SECRET !== '';
  const totpSecret = base32Decode(config.ADMIN_TOTP_SECRET);
  const fingerprint = sha256(
    [config.ADMIN_EMAIL, config.ADMIN_PASSWORD_HASH, config.ADMIN_TOTP_SECRET].join('\n'),
  );
  // One process, one admin: a code is spent once it opens a session.
  let lastAcceptedStep = -1;

  const auth: AuthApi = {
    async verifyCredentials(email, password, code) {
      if (!configured) return false;
      const emailMatches = sameText(email.trim().toLowerCase(), config.ADMIN_EMAIL.toLowerCase());
      const passwordMatches = await argon2
        .verify(config.ADMIN_PASSWORD_HASH, password)
        .catch(() => false);
      const step = matchTotp(totpSecret, code, Date.now());
      if (!emailMatches || !passwordMatches || step === null || step <= lastAcceptedStep) {
        return false;
      }
      lastAcceptedStep = step;
      return true;
    },

    openSession(reply) {
      const now = Date.now();
      const id = randomBytes(32).toString('base64url');
      const session = { csrfToken: randomBytes(32).toString('base64url') };
      db.delete(adminSessions).where(lt(adminSessions.expiresAt, now)).run();
      db.insert(adminSessions)
        .values({
          idHash: sha256(id),
          csrfToken: session.csrfToken,
          fingerprint,
          createdAt: now,
          lastSeenAt: now,
          expiresAt: now + lifetimeMs,
        })
        .run();
      reply.setCookie(cookieName, id, {
        httpOnly: true,
        secure: production,
        sameSite: 'strict',
        path: '/',
        maxAge: lifetimeMs / 1000,
      });
      return session;
    },

    findSession(request) {
      const id = request.cookies[cookieName];
      if (!id) return null;
      const idHash = sha256(id);
      const row = db.select().from(adminSessions).where(eq(adminSessions.idHash, idHash)).get();
      if (!row) return null;
      const now = Date.now();
      const stale =
        row.expiresAt <= now || now - row.lastSeenAt > IDLE_MS || row.fingerprint !== fingerprint;
      if (stale) {
        db.delete(adminSessions).where(eq(adminSessions.idHash, idHash)).run();
        return null;
      }
      db.update(adminSessions)
        .set({ lastSeenAt: now })
        .where(eq(adminSessions.idHash, idHash))
        .run();
      return { csrfToken: row.csrfToken };
    },

    closeSession(request, reply) {
      const id = request.cookies[cookieName];
      if (id)
        db.delete(adminSessions)
          .where(eq(adminSessions.idHash, sha256(id)))
          .run();
      reply.clearCookie(cookieName, { path: '/', secure: production, sameSite: 'strict' });
    },
  };

  app.decorate('auth', auth);
  app.decorate('requireAdmin', async (request, reply) => {
    const session = auth.findSession(request);
    if (session === null) {
      await reply.code(401).send({ error: 'unauthorized', message: 'Authentification requise.' });
      return;
    }
    const token = request.headers['x-csrf-token'];
    if (
      !SAFE_METHODS.has(request.method) &&
      (typeof token !== 'string' || !sameText(token, session.csrfToken))
    ) {
      await reply.code(403).send({ error: 'forbidden', message: 'Jeton de sécurité invalide.' });
    }
  });
}

export default fp(authPlugin, { name: 'auth', dependencies: ['config', 'db'] });
