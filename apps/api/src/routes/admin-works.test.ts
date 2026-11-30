import rateLimit from '@fastify/rate-limit';
import type {
  AdminContent,
  AdminWork,
  PublishResult,
  WorkVersion,
} from '@portfolio/shared-types/admin';
import type { Project } from '@portfolio/shared-types/project';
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
import adminWorkRoutes from './admin-works.ts';
import contentRoutes from './content.ts';

const EMAIL = 'owner@example.com';
const PASSWORD = 'correct horse battery staple';
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const LEDGER = PROJECTS.find((project) => project.slug.fr === 'ledger')!;
const PIECE = ARTWORKS[0];

let hash: string;
let directory: string;
let database: OpenDatabase;
let app: FastifyInstance;
let admin: { cookie: string; csrfToken: string };

before(async () => {
  hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
});

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'portfolio-admin-works-'));
  database = openDatabase(join(directory, 'works.sqlite'));
  seedContent(database.db, {
    media: MEDIA,
    tools: TOOLS,
    stack: STACK,
    projects: PROJECTS,
    artworks: ARTWORKS,
  });
  const config = loadConfig({
    ADMIN_EMAIL: EMAIL,
    ADMIN_PASSWORD_HASH: hash,
    ADMIN_TOTP_SECRET: SECRET,
  });
  app = Fastify();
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
  await app.register(rateLimit, { max: 1000, timeWindow: '1 minute' });
  await app.register(authPlugin);
  await app.register(adminSessionRoutes, { failureDelayMs: 0 });
  await app.register(adminWorkRoutes);
  await app.register(contentRoutes);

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

const content = async () =>
  (await as({ method: 'GET', url: '/api/admin/content' })).json<AdminContent>();

const workIn = (all: AdminContent, id: string) => all.works.find((work) => work.id === id)!;

const save = (
  kind: 'dev' | 'cgi',
  id: string,
  document: object,
  { revision = 0, visible = true, deleted = false } = {},
) =>
  as({
    method: 'PUT',
    url: `/api/admin/works/${kind}/${id}/draft`,
    payload: { revision, visible, deleted, document },
  });

const publish = async () =>
  (await as({ method: 'POST', url: '/api/admin/publish' })).json<PublishResult>();

const publicTitles = async () =>
  (await app.inject({ method: 'GET', url: '/api/projects' }))
    .json<Project[]>()
    .map((project) => project.title.fr);

describe('the admin work routes', () => {
  it('need the session, and the CSRF token to write', async () => {
    const anonymous = await app.inject({ method: 'GET', url: '/api/admin/content' });
    assert.equal(anonymous.statusCode, 401);

    const forged = await app.inject({
      method: 'PUT',
      url: `/api/admin/works/dev/${LEDGER.id}/draft`,
      headers: { cookie: admin.cookie },
      payload: { revision: 0, visible: true, deleted: false, document: LEDGER },
    });
    assert.equal(forged.statusCode, 403);
    assert.equal((await content()).works.filter((work) => work.draft).length, 0);
  });

  it('list every work, published ones resolved for the page, with every tool', async () => {
    const all = await content();
    assert.equal(all.works.length, PROJECTS.length + ARTWORKS.length);
    const ledger = workIn(all, LEDGER.id);
    assert.equal(ledger.draft, null);
    assert.deepEqual(ledger.published?.record, LEDGER);
    assert.equal(ledger.preview.title.fr, LEDGER.title.fr);
    assert.equal(all.tools.length, TOOLS.length);
  });
});

describe('a draft', () => {
  it('is saved with the next revision and shown in the preview, never on the public routes', async () => {
    const response = await save('dev', LEDGER.id, {
      ...LEDGER,
      title: { fr: 'Ledger, brouillon', en: 'Ledger, draft' },
    });
    assert.equal(response.statusCode, 200);
    const work = response.json<AdminWork>();
    assert.equal(work.draft?.revision, 1);
    assert.equal(work.preview.title.fr, 'Ledger, brouillon');
    assert.equal(work.published?.preview.title.fr, LEDGER.title.fr);
    assert.deepEqual(work.issues, []);

    assert.ok((await publicTitles()).includes(LEDGER.title.fr));
    assert.ok(!(await publicTitles()).includes('Ledger, brouillon'));
  });

  it('written meanwhile elsewhere answers a conflict', async () => {
    await save('dev', LEDGER.id, LEDGER);
    const stale = await save('dev', LEDGER.id, LEDGER, { revision: 0 });
    assert.equal(stale.statusCode, 409);
    assert.equal(stale.json<{ work: AdminWork }>().work.draft?.revision, 1);
  });

  it('may be incomplete, and says what keeps it from being published', async () => {
    const response = await save('dev', LEDGER.id, {
      ...LEDGER,
      title: { fr: 'Ledger', en: '' },
      websiteUrl: 'htt',
    });
    assert.equal(response.statusCode, 200);
    const paths = response.json<AdminWork>().issues.map((issue) => issue.path.join('.'));
    assert.deepEqual(paths.sort(), ['title.en', 'websiteUrl']);
  });

  it('refuses a wrong type, a value too long, an unknown key or another work’s id', async () => {
    for (const document of [
      { ...LEDGER, title: 'Ledger' },
      { ...LEDGER, title: { fr: 'x'.repeat(161), en: 'Ledger' } },
      { ...LEDGER, script: '<script>' },
      { ...LEDGER, id: PIECE.id },
    ]) {
      const response = await save('dev', LEDGER.id, document);
      assert.equal(response.statusCode, 422, JSON.stringify(document).slice(0, 80));
    }
    assert.equal(workIn(await content(), LEDGER.id).draft, null);
  });

  it('goes back to what is online when dropped', async () => {
    await save('dev', LEDGER.id, { ...LEDGER, title: { fr: 'Autre', en: 'Other' } });
    const dropped = await as({ method: 'DELETE', url: `/api/admin/works/dev/${LEDGER.id}/draft` });
    assert.equal(dropped.statusCode, 204);
    assert.equal(workIn(await content(), LEDGER.id).preview.title.fr, LEDGER.title.fr);
  });
});

describe('a new work', () => {
  it('exists as a draft only, first in the list, until it is published', async () => {
    const created = await as({ method: 'POST', url: '/api/admin/works/dev' });
    assert.equal(created.statusCode, 201);
    const work = created.json<AdminWork>();
    assert.equal(work.published, null);
    assert.equal(work.draft?.revision, 1);
    assert.equal((await content()).works[0]?.id, work.id);
    assert.ok(work.issues.length > 0);

    const result = await publish();
    assert.deepEqual(
      result.blocked.map((entry) => entry.id),
      [work.id],
    );
    assert.equal((await publicTitles()).length, PROJECTS.length);
  });
});

describe('« Publier le site »', () => {
  it('puts complete drafts online together and keeps a version of each', async () => {
    await save('dev', LEDGER.id, { ...LEDGER, title: { fr: 'Ledger V2', en: 'Ledger V2' } });
    await save('cgi', PIECE.id, { ...PIECE, featured: !PIECE.featured });

    const result = await publish();
    assert.equal(result.published.length, 2);
    assert.deepEqual(result.blocked, []);
    assert.ok((await publicTitles()).includes('Ledger V2'));
    assert.equal(workIn(await content(), LEDGER.id).draft, null);

    const versions = await as({ method: 'GET', url: `/api/admin/works/dev/${LEDGER.id}/versions` });
    assert.deepEqual(
      versions.json<WorkVersion[]>().map((version) => version.record.title.fr),
      ['Ledger V2'],
    );
  });

  it('leaves an incomplete draft as it is and says why', async () => {
    await save('dev', LEDGER.id, { ...LEDGER, summary: { fr: '', en: '' } });
    const result = await publish();
    assert.equal(result.published.length, 0);
    assert.deepEqual(result.blocked[0]?.issues.map((issue) => issue.path.join('.')).sort(), [
      'summary.en',
      'summary.fr',
    ]);
    assert.ok((await publicTitles()).includes(LEDGER.title.fr));
  });

  it('refuses a slug another work already has', async () => {
    const other = PROJECTS.find((project) => project.id !== LEDGER.id)!;
    await save('dev', LEDGER.id, { ...LEDGER, slug: other.slug });
    const result = await publish();
    assert.equal(result.blocked[0]?.issues[0]?.code, 'slug-taken');
  });

  it('hides a work from the public routes and keeps it in the admin', async () => {
    await save('dev', LEDGER.id, LEDGER, { visible: false });
    await publish();
    assert.ok(!(await publicTitles()).includes(LEDGER.title.fr));
    assert.equal(workIn(await content(), LEDGER.id).published?.visible, false);
  });

  it('deletes a work, with its history, only once published', async () => {
    await save('dev', LEDGER.id, LEDGER);
    await publish();
    await save('dev', LEDGER.id, LEDGER, { deleted: true });
    assert.ok((await publicTitles()).includes(LEDGER.title.fr));

    await publish();
    assert.ok(!(await publicTitles()).includes(LEDGER.title.fr));
    assert.equal(
      (await content()).works.find((work) => work.id === LEDGER.id),
      undefined,
    );
    const versions = await as({ method: 'GET', url: `/api/admin/works/dev/${LEDGER.id}/versions` });
    assert.deepEqual(versions.json(), []);
  });
});

describe('the history', () => {
  it('restores a version into the draft, not onto the site', async () => {
    await save('dev', LEDGER.id, { ...LEDGER, title: { fr: 'Première', en: 'First' } });
    await publish();
    await save('dev', LEDGER.id, { ...LEDGER, title: { fr: 'Seconde', en: 'Second' } });
    await publish();
    const versions = (
      await as({ method: 'GET', url: `/api/admin/works/dev/${LEDGER.id}/versions` })
    ).json<WorkVersion[]>();
    const first = versions.find((version) => version.record.title.fr === 'Première')!;

    const restored = await as({
      method: 'POST',
      url: `/api/admin/works/dev/${LEDGER.id}/versions/${first.id}/restore`,
    });
    assert.equal(restored.json<AdminWork>().preview.title.fr, 'Première');
    assert.ok((await publicTitles()).includes('Seconde'));
  });
});

describe('« Tout abandonner »', () => {
  it('drops every pending change, new works included, and nothing online', async () => {
    await save('dev', LEDGER.id, { ...LEDGER, title: { fr: 'Autre', en: 'Other' } });
    await as({ method: 'POST', url: '/api/admin/works/cgi' });
    const response = await as({ method: 'DELETE', url: '/api/admin/drafts' });
    assert.equal(response.statusCode, 204);
    const all = await content();
    assert.equal(all.works.filter((work) => work.draft).length, 0);
    assert.equal(all.works.length, PROJECTS.length + ARTWORKS.length);
  });
});
