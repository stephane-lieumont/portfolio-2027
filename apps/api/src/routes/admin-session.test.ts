import rateLimit from '@fastify/rate-limit';
import argon2 from 'argon2';
import Fastify, { type FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, before, beforeEach, describe, it } from 'node:test';

import { type AppConfig, loadConfig } from '../config.ts';
import { type OpenDatabase, openDatabase } from '../db/open-database.ts';
import { adminSessions } from '../db/schema.ts';
import { base32Decode, totpCode, totpStep } from '../lib/totp/totp.ts';
import authPlugin from '../plugins/auth.ts';
import adminSessionRoutes from './admin-session.ts';

const EMAIL = 'owner@example.com';
const PASSWORD = 'correct horse battery staple';
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
let hash: string;

const code = (offsetSteps = 0) =>
  totpCode(base32Decode(SECRET), totpStep(Date.now()) + offsetSteps);

let directory: string;
let database: OpenDatabase;
const apps: FastifyInstance[] = [];

before(async () => {
  hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
});

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'portfolio-admin-'));
  database = openDatabase(join(directory, 'admin.sqlite'));
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  database.close();
  rmSync(directory, { recursive: true, force: true });
});

async function buildApp(env: Record<string, string> = {}): Promise<FastifyInstance> {
  const config: AppConfig = loadConfig({
    ADMIN_EMAIL: EMAIL,
    ADMIN_PASSWORD_HASH: hash,
    ADMIN_TOTP_SECRET: SECRET,
    ...env,
  });
  const app = Fastify();
  await app.register(
    fp(
      async (instance) => {
        instance.decorate('config', config);
      },
      { name: 'config' },
    ),
  );
  await app.register(
    fp(
      async (instance) => {
        instance.decorate('db', database.db);
      },
      { name: 'db' },
    ),
  );
  await app.register(rateLimit, { max: 120, timeWindow: '1 minute' });
  await app.register(authPlugin);
  await app.register(adminSessionRoutes, { failureDelayMs: 0 });
  apps.push(app);
  return app;
}

const signIn = (app: FastifyInstance, body: Record<string, string>) =>
  app.inject({ method: 'POST', url: '/api/admin/session', payload: body });

function cookieOf(response: { cookies: { name: string; value: string }[] }): string {
  const cookie = response.cookies.find(
    (c) => c.name === 'admin_session' || c.name === '__Host-admin',
  );
  assert.ok(cookie, 'a session cookie');
  return `${cookie.name}=${cookie.value}`;
}

describe('POST /api/admin/session', () => {
  it('opens a session with the email, the password and the current code', async () => {
    const app = await buildApp();
    const response = await signIn(app, { email: EMAIL, password: PASSWORD, code: code() });

    assert.equal(response.statusCode, 200);
    const body = response.json<{ email: string; csrfToken: string }>();
    assert.equal(body.email, EMAIL);
    assert.ok(body.csrfToken.length >= 32);
    const cookie = response.cookies.find((c) => c.name === 'admin_session');
    assert.ok(cookie);
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.sameSite, 'Strict');
    assert.equal(cookie['path'], '/');
    assert.equal(response.headers['cache-control'], 'no-store');
  });

  it('stores only a hash of the session id', async () => {
    const app = await buildApp();
    const response = await signIn(app, { email: EMAIL, password: PASSWORD, code: code() });
    const id = cookieOf(response).split('=')[1];

    const rows = database.db.select().from(adminSessions).all();
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0]?.idHash, id);
  });

  it('answers every refusal the same way, whichever factor failed', async () => {
    const app = await buildApp();
    const attempts = [
      { email: 'someone@example.com', password: PASSWORD, code: code() },
      { email: EMAIL, password: 'wrong password', code: code() },
      { email: EMAIL, password: PASSWORD, code: code(5) },
      { email: EMAIL, password: PASSWORD, code: 'abcdef' },
      { email: EMAIL },
    ];
    for (const attempt of attempts) {
      const response = await signIn(app, attempt);
      assert.equal(response.statusCode, 401);
      assert.deepEqual(response.json(), {
        error: 'unauthorized',
        message: 'Identifiants invalides.',
      });
      assert.equal(response.cookies.length, 0);
    }
  });

  it('accepts the email in any case', async () => {
    const app = await buildApp();
    const response = await signIn(app, {
      email: 'Owner@Example.com',
      password: PASSWORD,
      code: code(),
    });
    assert.equal(response.statusCode, 200);
  });

  it('spends a code once: a code seen over a shoulder opens nothing', async () => {
    const app = await buildApp();
    const current = code();
    assert.equal(
      (await signIn(app, { email: EMAIL, password: PASSWORD, code: current })).statusCode,
      200,
    );
    assert.equal(
      (await signIn(app, { email: EMAIL, password: PASSWORD, code: current })).statusCode,
      401,
    );
  });

  it('allows five attempts per address per quarter of an hour', async () => {
    const app = await buildApp();
    for (let i = 0; i < 5; i++) {
      assert.equal(
        (await signIn(app, { email: EMAIL, password: 'nope', code: code() })).statusCode,
        401,
      );
    }
    const sixth = await signIn(app, { email: EMAIL, password: PASSWORD, code: code() });
    assert.equal(sixth.statusCode, 429);
  });

  it('refuses everything when the admin is not configured', async () => {
    const app = await buildApp({ ADMIN_TOTP_SECRET: '' });
    const response = await signIn(app, { email: EMAIL, password: PASSWORD, code: code() });
    assert.equal(response.statusCode, 401);
  });

  it('waits before answering a refusal', async () => {
    const config = loadConfig({
      ADMIN_EMAIL: EMAIL,
      ADMIN_PASSWORD_HASH: hash,
      ADMIN_TOTP_SECRET: SECRET,
    });
    const app = Fastify();
    await app.register(
      fp(
        async (i) => {
          i.decorate('config', config);
        },
        { name: 'config' },
      ),
    );
    await app.register(
      fp(
        async (i) => {
          i.decorate('db', database.db);
        },
        { name: 'db' },
      ),
    );
    await app.register(authPlugin);
    await app.register(adminSessionRoutes, { failureDelayMs: 150 });
    apps.push(app);

    const started = Date.now();
    await signIn(app, { email: EMAIL, password: 'nope', code: code() });
    assert.ok(Date.now() - started >= 140);
  });
});

describe('GET and DELETE /api/admin/session', () => {
  async function signedIn() {
    const app = await buildApp();
    const response = await signIn(app, { email: EMAIL, password: PASSWORD, code: code() });
    return {
      app,
      cookie: cookieOf(response),
      csrf: response.json<{ csrfToken: string }>().csrfToken,
    };
  }

  it('reads the open session and its CSRF token', async () => {
    const { app, cookie, csrf } = await signedIn();
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/session',
      headers: { cookie },
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { email: EMAIL, csrfToken: csrf });
  });

  it('answers 401 without a session or with a forged one', async () => {
    const app = await buildApp();
    assert.equal((await app.inject({ method: 'GET', url: '/api/admin/session' })).statusCode, 401);
    const forged = await app.inject({
      method: 'GET',
      url: '/api/admin/session',
      headers: { cookie: 'admin_session=forged' },
    });
    assert.equal(forged.statusCode, 401);
  });

  it('signs out only with the CSRF token, and the session is gone for good', async () => {
    const { app, cookie, csrf } = await signedIn();

    const without = await app.inject({
      method: 'DELETE',
      url: '/api/admin/session',
      headers: { cookie },
    });
    assert.equal(without.statusCode, 403);
    const wrong = await app.inject({
      method: 'DELETE',
      url: '/api/admin/session',
      headers: { cookie, 'x-csrf-token': 'x'.repeat(43) },
    });
    assert.equal(wrong.statusCode, 403);

    const out = await app.inject({
      method: 'DELETE',
      url: '/api/admin/session',
      headers: { cookie, 'x-csrf-token': csrf },
    });
    assert.equal(out.statusCode, 204);
    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/admin/session', headers: { cookie } }))
        .statusCode,
      401,
    );
    assert.equal(database.db.select().from(adminSessions).all().length, 0);
  });

  it('ends a session idle for more than two hours', async () => {
    const { app, cookie } = await signedIn();
    database.db
      .update(adminSessions)
      .set({ lastSeenAt: Date.now() - 2 * 60 * 60 * 1000 - 1 })
      .run();

    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/admin/session', headers: { cookie } }))
        .statusCode,
      401,
    );
  });

  it('ends a session past its absolute lifetime', async () => {
    const { app, cookie } = await signedIn();
    database.db
      .update(adminSessions)
      .set({ expiresAt: Date.now() - 1 })
      .run();

    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/admin/session', headers: { cookie } }))
        .statusCode,
      401,
    );
  });

  it('revokes every session when a secret rotates', async () => {
    const { cookie } = await signedIn();
    const rotated = await buildApp({
      ADMIN_PASSWORD_HASH: await argon2.hash('another long password', { type: argon2.argon2id }),
    });

    const response = await rotated.inject({
      method: 'GET',
      url: '/api/admin/session',
      headers: { cookie },
    });
    assert.equal(response.statusCode, 401);
  });
});

describe('the production cookie', () => {
  it('is __Host- prefixed and Secure', async () => {
    const app = await buildApp({
      NODE_ENV: 'production',
      SMTP_PASSWORD: 'app-password',
      CONTACT_TO: 'owner@example.com',
      TURNSTILE_SECRET: '0x4AAAAAAA-real-secret',
    });
    const response = await signIn(app, { email: EMAIL, password: PASSWORD, code: code() });

    const cookie = response.cookies.find((c) => c.name === '__Host-admin');
    assert.ok(cookie);
    assert.equal(cookie.secure, true);
    assert.equal(cookie['domain'], undefined);
  });
});
