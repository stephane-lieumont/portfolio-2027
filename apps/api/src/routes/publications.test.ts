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
import { requestBuild, siteChanged } from '../db/publications/publications.ts';
import { mediaAssets, publications } from '../db/schema.ts';
import { memoryStorage } from '../lib/memory-storage.ts';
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
let storage: ReturnType<typeof memoryStorage>;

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
  storage = memoryStorage();
  await app.register(fp(async (i) => void i.decorate('storage', storage), { name: 'storage' }));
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

  it('mark a build interrupted once the builder asks for work again', async () => {
    requestBuild(database.db, Date.now());
    const { id } = (await next()).json<{ id: number }>();
    // The builder restarted mid-build: it is idle, so that build is dead.
    requestBuild(database.db, Date.now());
    const later = (await next()).json<{ id: number }>();
    assert.notEqual(later.id, id);
    const dead = database.db
      .select()
      .from(publications)
      .all()
      .find((row) => row.id === id);
    assert.equal(dead?.status, 'failed');
    assert.match(dead?.log ?? '', /interrupted/);
  });

  it('want the token after “Bearer ”, not on its own', async () => {
    const bare = await app.inject({
      method: 'POST',
      url: '/api/builder/next',
      headers: { authorization: TOKEN },
    });
    assert.equal(bare.statusCode, 404);
  });

  it('remove a replaced image only once the site that used it is gone', async () => {
    const now = new Date().toISOString();
    database.db
      .insert(mediaAssets)
      .values({
        id: 'old-cover',
        purpose: 'cover',
        storage: 'bucket',
        key: 'projects/old.jpg',
        contentType: 'image/jpeg',
        width: 800,
        height: 600,
        alt: { fr: 'a', en: 'a' },
        createdAt: now,
        updatedAt: now,
      })
      .run();
    await storage.put('projects/old.jpg', Buffer.from('x'), 'image/jpeg');

    requestBuild(database.db, Date.now());
    const failed = (await next()).json<{ id: number }>();
    await report({ id: failed.id, ok: false, log: 'boom' });
    assert.ok(storage.objects.has('projects/old.jpg'), 'the live pages still show it');

    requestBuild(database.db, Date.now());
    const done = (await next()).json<{ id: number }>();
    await report({ id: done.id, ok: true, release: 'r2' });
    assert.equal(storage.objects.has('projects/old.jpg'), false);
    assert.equal(database.db.select().from(mediaAssets).all().length, 0);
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
    // When the builder last asked for work: the back office tells a down one.
    assert.ok(state.builderSeenAt);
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

describe('a change outside a publish', () => {
  it('asks for a rebuild where a builder runs, and for nothing elsewhere', () => {
    siteChanged({ config: { BUILDER_TOKEN: '' }, db: database.db });
    assert.equal(database.db.select().from(publications).all().length, 0);
    siteChanged({ config: { BUILDER_TOKEN: TOKEN }, db: database.db });
    assert.equal(database.db.select().from(publications).get()?.status, 'queued');
  });
});
