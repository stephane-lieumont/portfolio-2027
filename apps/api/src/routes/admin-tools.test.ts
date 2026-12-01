import rateLimit from '@fastify/rate-limit';
import type { ToolDuplicate, ToolUsage } from '@portfolio/shared-types/admin';
import type { Tool } from '@portfolio/shared-types/tool';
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
import { ARTWORKS, PROJECTS } from '../db/seed/content.ts';
import { MEDIA } from '../db/seed/media.ts';
import { seedContent } from '../db/seed/seed.ts';
import { STACK } from '../db/seed/stack.ts';
import { TOOLS } from '../db/seed/tools.ts';
import { base32Decode, totpCode, totpStep } from '../lib/totp/totp.ts';
import authPlugin from '../plugins/auth.ts';
import adminSessionRoutes from './admin-session.ts';
import adminToolRoutes from './admin-tools.ts';

const EMAIL = 'owner@example.com';
const PASSWORD = 'correct horse battery staple';
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const SEED = { media: MEDIA, tools: TOOLS, stack: STACK, projects: PROJECTS, artworks: ARTWORKS };

let hash: string;
let directory: string;
let database: OpenDatabase;
let app: FastifyInstance;
let admin: { cookie: string; csrfToken: string };

before(async () => {
  hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
});

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'portfolio-admin-tools-'));
  database = openDatabase(join(directory, 'tools.sqlite'));
  seedContent(database.db, SEED);
  const config = loadConfig({
    ADMIN_EMAIL: EMAIL,
    ADMIN_PASSWORD_HASH: hash,
    ADMIN_TOTP_SECRET: SECRET,
  });
  app = Fastify();
  await app.register(fp(async (i) => void i.decorate('config', config), { name: 'config' }));
  await app.register(fp(async (i) => void i.decorate('db', database.db), { name: 'db' }));
  await app.register(rateLimit, { max: 1000, timeWindow: '1 minute' });
  await app.register(authPlugin);
  await app.register(adminSessionRoutes, { failureDelayMs: 0 });
  await app.register(adminToolRoutes);

  const code = totpCode(base32Decode(SECRET), totpStep(Date.now()));
  const response = await app.inject({
    method: 'POST',
    url: '/api/admin/session',
    payload: { email: EMAIL, password: PASSWORD, code },
  });
  const cookie = response.cookies.find((c) => c.name === 'admin_session')!;
  admin = {
    cookie: `${cookie.name}=${cookie.value}`,
    csrfToken: response.json<{ csrfToken: string }>().csrfToken,
  };
});

afterEach(async () => {
  await app.close();
  database.close();
  rmSync(directory, { recursive: true, force: true });
});

const as = (options: InjectOptions) =>
  app.inject({
    ...options,
    headers: { cookie: admin.cookie, 'x-csrf-token': admin.csrfToken, ...options.headers },
  });

const create = (payload: object) => as({ method: 'POST', url: '/api/admin/tools', payload });

const SVELTE = { slug: 'svelte', label: { fr: 'Svelte', en: 'Svelte' }, icon: 'svelte' };

describe('the admin tool routes', () => {
  it('need the session and the CSRF token', async () => {
    const anonymous = await app.inject({
      method: 'POST',
      url: '/api/admin/tools',
      payload: SVELTE,
    });
    assert.equal(anonymous.statusCode, 401);
    const forged = await as({
      method: 'POST',
      url: '/api/admin/tools',
      payload: SVELTE,
      headers: { 'x-csrf-token': 'nope' },
    });
    assert.equal(forged.statusCode, 403);
  });

  it('create a tool with a catalog icon, drawn from the site’s marks', async () => {
    const response = await create(SVELTE);
    assert.equal(response.statusCode, 201);
    const tool = response.json<Tool>();
    assert.equal(tool.slug, 'svelte');
    assert.deepEqual(tool.icon, { src: '/logos/simple-icons/svelte.svg', width: 24, height: 24 });

    // A second tool with the same mark shares its asset.
    const kit = await create({ ...SVELTE, slug: 'sveltekit', label: { fr: 'Kit', en: 'Kit' } });
    assert.equal(kit.json<Tool>().icon?.src, tool.icon?.src);
  });

  it('reuse the asset a seeded tool already draws from', async () => {
    const response = await create({
      ...SVELTE,
      slug: 'ng',
      label: { fr: 'Ng', en: 'Ng' },
      icon: 'angular',
    });
    assert.equal(response.json<Tool>().icon?.src, '/logos/simple-icons/angular.svg');
  });

  it('refuse a duplicate by slug or by name, naming the tool that exists', async () => {
    const bySlug = await create({ ...SVELTE, slug: 'angular' });
    assert.equal(bySlug.statusCode, 409);
    assert.equal(bySlug.json<ToolDuplicate>().tool.slug, 'angular');
    const byName = await create({
      ...SVELTE,
      slug: 'node-js',
      label: { fr: 'node JS', en: 'Node' },
    });
    assert.equal(byName.statusCode, 409);
    assert.equal(byName.json<ToolDuplicate>().tool.slug, 'node');
  });

  it('refuse an icon outside the catalog, a blank label and an unknown key', async () => {
    assert.equal((await create({ ...SVELTE, icon: 'evil' })).statusCode, 400);
    assert.equal((await create({ ...SVELTE, label: { fr: ' ', en: 'x' } })).statusCode, 400);
    assert.equal((await create({ ...SVELTE, script: 'x' })).statusCode, 400);
  });

  it('change a tool’s icon, back to the default, and its labels', async () => {
    const angular = TOOLS.find((tool) => tool.slug === 'angular')!;
    const url = `/api/admin/tools/${angular.id}`;
    const none = await as({ method: 'PATCH', url, payload: { icon: null } });
    assert.equal(none.json<Tool>().icon, null);
    const renamed = await as({
      method: 'PATCH',
      url,
      payload: { label: { fr: 'Angular 22', en: 'Angular 22' }, icon: 'angular' },
    });
    assert.equal(renamed.json<Tool>().label.fr, 'Angular 22');
    assert.equal(renamed.json<Tool>().icon?.src, '/logos/simple-icons/angular.svg');

    // The seed never undoes it.
    seedContent(database.db, SEED);
    const again = await as({ method: 'PATCH', url, payload: {} });
    assert.equal(again.json<Tool>().label.fr, 'Angular 22');
  });

  it('answer 404 for an unknown tool and 400 for a slug change', async () => {
    const unknown = '00000000-0000-4000-8000-000000000000';
    const missing = await as({ method: 'PATCH', url: `/api/admin/tools/${unknown}`, payload: {} });
    assert.equal(missing.statusCode, 404);
    assert.equal(
      (await as({ method: 'PATCH', url: '/api/admin/tools/x', payload: {} })).statusCode,
      404,
    );
    const angular = TOOLS.find((tool) => tool.slug === 'angular')!;
    const slug = await as({
      method: 'PATCH',
      url: `/api/admin/tools/${angular.id}`,
      payload: { slug: 'ng' },
    });
    assert.equal(slug.statusCode, 400);
  });

  it('say where a tool is used', async () => {
    const angular = TOOLS.find((tool) => tool.slug === 'angular')!;
    const usage = (
      await as({ method: 'GET', url: `/api/admin/tools/${angular.id}/usage` })
    ).json<ToolUsage>();
    assert.ok(usage.works.length > 0);
    assert.ok(usage.stack.some((entry) => entry.domain === 'dev'));
    assert.equal((await as({ method: 'GET', url: '/api/admin/tools/x/usage' })).statusCode, 404);
  });
});
