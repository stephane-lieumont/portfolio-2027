import rateLimit from '@fastify/rate-limit';
import type { PublicationsState } from '@portfolio/shared-types/admin';
import argon2 from 'argon2';
import Fastify, { type FastifyInstance, type InjectOptions } from 'fastify';
import fp from 'fastify-plugin';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, before, beforeEach, describe, it } from 'node:test';

import { loadConfig } from '../config.ts';
import { type OpenDatabase, openDatabase } from '../db/open-database.ts';
import { BUILD_TIMEOUT_MS, requestBuild } from '../db/publications/publications.ts';
import { publications } from '../db/schema.ts';
import { base32Decode, totpCode, totpStep } from '../lib/totp/totp.ts';
import authPlugin from '../plugins/auth.ts';
import adminSessionRoutes from './admin-session.ts';
import publicationRoutes from './publications.ts';

const EMAIL = 'owner@example.com';
const PASSWORD = 'correct horse battery staple';
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const TOKEN = 'b'.repeat(40);

let hash: string;
let directory: string;
let database: OpenDatabase;
let app: FastifyInstance;

before(async () => {
  hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
});

async function start(builderToken = TOKEN) {
  directory = mkdtempSync(join(tmpdir(), 'portfolio-publications-'));
  database = openDatabase(join(directory, 'publications.sqlite'));
  const config = loadConfig({
    ADMIN_EMAIL: EMAIL,
    ADMIN_PASSWORD_HASH: hash,
    ADMIN_TOTP_SECRET: SECRET,
    BUILDER_TOKEN: builderToken,
  });
  app = Fastify();
  await app.register(fp(async (i) => void i.decorate('config', config), { name: 'config' }));
  await app.register(fp(async (i) => void i.decorate('db', database.db), { name: 'db' }));
  await app.register(rateLimit, { max: 1000, timeWindow: '1 minute' });
  await app.register(authPlugin);
  await app.register(adminSessionRoutes, { failureDelayMs: 0 });
  await app.register(publicationRoutes);
}

beforeEach(() => start());

afterEach(async () => {
  await app.close();
  database.close();
  rmSync(directory, { recursive: true, force: true });
});

const builder = (options: InjectOptions, token = TOKEN) =>
  app.inject({ ...options, headers: { authorization: `Bearer ${token}`, ...options.headers } });
const next = () => builder({ method: 'POST', url: '/api/builder/next' });
const report = (payload: object) =>
  builder({ method: 'POST', url: '/api/builder/result', payload });

async function asAdmin(options: InjectOptions) {
  const code = totpCode(base32Decode(SECRET), totpStep(Date.now()));
  const session = await app.inject({
    method: 'POST',
    url: '/api/admin/session',
    payload: { email: EMAIL, password: PASSWORD, code },
  });
  const cookie = session.cookies.find((c) => c.name === 'admin_session')!;
  const { csrfToken } = session.json<{ csrfToken: string }>();
  return app.inject({
    ...options,
    headers: { cookie: `${cookie.name}=${cookie.value}`, 'x-csrf-token': csrfToken },
  });
}

const adminState = async () =>
  (await asAdmin({ method: 'GET', url: '/api/admin/publications' })).json<PublicationsState>();

describe('the builder routes', () => {
  it('are not there without the builder’s token, or when no builder is set up', async () => {
    assert.equal(
      (await builder({ method: 'POST', url: '/api/builder/next' }, 'x')).statusCode,
      404,
    );
    assert.equal((await app.inject({ method: 'POST', url: '/api/builder/next' })).statusCode, 404);
    await app.close();
    database.close();
    rmSync(directory, { recursive: true, force: true });
    await start('');
    assert.equal((await builder({ method: 'POST', url: '/api/builder/next' }, '')).statusCode, 404);
  });

  it('hand out one build at a time, every publish since folded into it', async () => {
    assert.equal((await next()).statusCode, 204);
    requestBuild(database.db, Date.now());
    requestBuild(database.db, Date.now());
    const { id } = (await next()).json<{ id: number }>();
    assert.equal((await next()).statusCode, 204);

    // A publish during the build waits for the next one.
    requestBuild(database.db, Date.now());
    assert.equal((await report({ id, ok: true, release: '20261201-120000' })).statusCode, 204);
    const second = (await next()).json<{ id: number }>();
    assert.notEqual(second.id, id);
    assert.equal(database.db.select().from(publications).all().length, 2);
  });

  it('record a failed build with the end of its output, the site left as it was', async () => {
    requestBuild(database.db, Date.now());
    const { id } = (await next()).json<{ id: number }>();
    await report({ id, ok: false, log: `${'x'.repeat(5000)}the end` });
    const state = await adminState();
    assert.equal(state.latest?.status, 'failed');
    assert.equal(state.latest?.log?.length, 4000);
    assert.ok(state.latest?.log?.endsWith('the end'));
    assert.equal(state.lastLive, null);
  });

  it('refuse a report that is malformed or not about the running build', async () => {
    assert.equal((await report({ id: 1, ok: 'yes' })).statusCode, 400);
    assert.equal((await report({ id: 1, ok: true, release: '../x' })).statusCode, 400);
    assert.equal((await report({ id: 99, ok: true })).statusCode, 409);
  });

  it('give up on a build that never reported, so the next one can start', async () => {
    requestBuild(database.db, Date.now());
    const { id } = (await next()).json<{ id: number }>();
    database.db
      .update(publications)
      .set({ startedAt: Date.now() - BUILD_TIMEOUT_MS - 1 })
      .run();
    requestBuild(database.db, Date.now());
    const later = (await next()).json<{ id: number }>();
    assert.notEqual(later.id, id);
    assert.equal(
      database.db
        .select()
        .from(publications)
        .all()
        .find((row) => row.id === id)?.status,
      'failed',
    );
  });
});

describe('the publications state', () => {
  it('needs the session', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/admin/publications' });
    assert.equal(response.statusCode, 401);
  });

  it('names the latest build and the last one that went live', async () => {
    requestBuild(database.db, Date.now());
    const { id } = (await next()).json<{ id: number }>();
    await report({ id, ok: true, release: 'r1' });
    requestBuild(database.db, Date.now());
    const state = await adminState();
    assert.equal(state.latest?.status, 'queued');
    assert.equal(state.lastLive?.id, id);
    assert.ok(state.lastLive?.finishedAt);
  });

  it('asks for a new build after a failed one, from the admin only', async () => {
    requestBuild(database.db, Date.now());
    const { id } = (await next()).json<{ id: number }>();
    await report({ id, ok: false, log: 'out of memory' });
    const anonymous = await app.inject({ method: 'POST', url: '/api/admin/publications' });
    assert.equal(anonymous.statusCode, 401);
    const retried = await asAdmin({ method: 'POST', url: '/api/admin/publications' });
    assert.equal(retried.statusCode, 200, retried.body);
    assert.equal(retried.json<PublicationsState>().latest?.status, 'queued');
  });
});
