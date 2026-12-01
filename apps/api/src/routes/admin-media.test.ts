import rateLimit from '@fastify/rate-limit';
import type { AdminContent, AdminMedia, PublishResult } from '@portfolio/shared-types/admin';
import type { Project } from '@portfolio/shared-types/project';
import type { Tool } from '@portfolio/shared-types/tool';
import argon2 from 'argon2';
import Fastify, { type FastifyInstance, type InjectOptions } from 'fastify';
import fp from 'fastify-plugin';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, before, beforeEach, describe, it } from 'node:test';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';

import { loadConfig } from '../config.ts';
import { type OpenDatabase, openDatabase } from '../db/open-database.ts';
import { ARTWORKS, PROJECTS } from '../db/seed/content.ts';
import { mediaAssets } from '../db/schema.ts';
import { MEDIA } from '../db/seed/media.ts';
import { seedContent } from '../db/seed/seed.ts';
import { STACK } from '../db/seed/stack.ts';
import { TOOLS } from '../db/seed/tools.ts';
import { memoryStorage } from '../lib/memory-storage.ts';
import { base32Decode, totpCode, totpStep } from '../lib/totp/totp.ts';
import authPlugin from '../plugins/auth.ts';
import adminMediaRoutes from './admin-media.ts';
import adminSessionRoutes from './admin-session.ts';
import adminToolRoutes from './admin-tools.ts';
import adminWorkRoutes from './admin-works.ts';
import contentRoutes from './content.ts';

const EMAIL = 'owner@example.com';
const PASSWORD = 'correct horse battery staple';
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const KASA = PROJECTS.find((project) => project.cover)!;

let hash: string;
let directory: string;
let database: OpenDatabase;
let storage: ReturnType<typeof memoryStorage>;
let app: FastifyInstance;
let admin: { cookie: string; csrfToken: string };
let photo: Buffer;

before(async () => {
  hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  photo = await sharp({
    create: { width: 1600, height: 1000, channels: 3, background: '#336699' },
  })
    .jpeg()
    .toBuffer();
});

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'portfolio-admin-media-'));
  database = openDatabase(join(directory, 'media.sqlite'));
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
  storage = memoryStorage();
  app = Fastify();
  await app.register(fp(async (i) => void i.decorate('config', config), { name: 'config' }));
  await app.register(fp(async (i) => void i.decorate('db', database.db), { name: 'db' }));
  await app.register(fp(async (i) => void i.decorate('storage', storage), { name: 'storage' }));
  await app.register(rateLimit, { max: 1000, timeWindow: '1 minute' });
  await app.register(authPlugin);
  await app.register(adminSessionRoutes, { failureDelayMs: 0 });
  await app.register(adminWorkRoutes);
  await app.register(adminToolRoutes);
  await app.register(adminMediaRoutes);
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

const upload = (query: string, body: Buffer | string, type = 'image/jpeg') =>
  as({
    method: 'POST',
    url: `/api/admin/media?${query}`,
    payload: body,
    headers: { 'content-type': type },
  });

const named = async (media: AdminMedia) =>
  as({
    method: 'PATCH',
    url: `/api/admin/media/${media.id}`,
    payload: { alt: { fr: 'Une capture', en: 'A screenshot' } },
  });

const pendingKeys = () => [...storage.objects.keys()].filter((key) => key.startsWith('pending/'));

describe('an upload', () => {
  it('needs the session before its body is even read', async () => {
    const anonymous = await app.inject({
      method: 'POST',
      url: '/api/admin/media?purpose=render',
      payload: photo,
      headers: { 'content-type': 'image/jpeg' },
    });
    assert.equal(anonymous.statusCode, 401);
    assert.equal(storage.objects.size, 0);
  });

  it('lands under pending/ with its variants, private, read back through the admin', async () => {
    const response = await upload('purpose=render', photo);
    assert.equal(response.statusCode, 201);
    const render = response.json<AdminMedia>();
    assert.equal(render.pending, true);
    assert.equal(render.width, 1600);
    assert.match(render.src, /^\/api\/admin\/media\/pending\/[0-9a-f-]+\.jpg$/);
    assert.deepEqual(pendingKeys().sort(), [
      `pending/${render.id}-1280.webp`,
      `pending/${render.id}-1600.webp`,
      `pending/${render.id}-640.webp`,
      `pending/${render.id}-960.webp`,
      `pending/${render.id}.jpg`,
    ]);

    const file = await as({ method: 'GET', url: render.src });
    assert.equal(file.statusCode, 200);
    assert.equal(file.headers['content-type'], 'image/jpeg');
    assert.match(String(file.headers['content-security-policy']), /sandbox/);
    const stranger = await app.inject({ method: 'GET', url: render.src });
    assert.equal(stranger.statusCode, 401);
    const missing = await as({ method: 'GET', url: '/api/admin/media/pending/../x.jpg' });
    assert.equal(missing.statusCode, 404);
    // Moved on publication, or never there: a plain 404, not an image header over an error.
    storage.objects.delete(`pending/${render.id}.jpg`);
    const gone = await as({ method: 'GET', url: render.src });
    assert.equal(gone.statusCode, 404);
    assert.match(String(gone.headers['content-type']), /json/);
  });

  it('judges the file by its bytes, its size and its pixels, not by what it claims', async () => {
    assert.equal((await upload('purpose=render', Buffer.from('not an image'))).statusCode, 415);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>';
    assert.equal((await upload('purpose=render', svg, 'image/svg+xml')).statusCode, 415);
    assert.equal((await upload('purpose=logo', photo)).statusCode, 415);
    assert.equal((await upload('purpose=avatar', photo)).statusCode, 400);
    const huge = await sharp({
      create: { width: 9000, height: 9000, channels: 3, background: '#000' },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    assert.equal((await upload('purpose=render', huge, 'image/png')).statusCode, 413);
    assert.equal(storage.objects.size, 0);
  });

  it('crops a cover to 4:3 and keeps its original, private, to crop it again', async () => {
    assert.equal((await upload('purpose=cover', photo)).statusCode, 400);
    const response = await upload('purpose=cover&crop=0.1,0,0.75,1', photo);
    const cover = response.json<AdminMedia>();
    assert.equal(cover.width / cover.height, 4 / 3);
    assert.deepEqual(cover.crop, { x: 0.1, y: 0, width: 0.75, height: 1 });
    const original = await as({ method: 'GET', url: `/api/admin/media/${cover.id}/original` });
    assert.equal(original.rawPayload.length, photo.length);

    await named(cover);
    const again = await as({
      method: 'POST',
      url: `/api/admin/media/${cover.id}/crop`,
      payload: { crop: { x: 0, y: 0, width: 0.5, height: 0.6 } },
    });
    assert.equal(again.statusCode, 201);
    const recropped = again.json<AdminMedia>();
    assert.notEqual(recropped.id, cover.id);
    assert.equal(recropped.alt.en, 'A screenshot');
    assert.equal(recropped.width, 800);

    const render = (await upload('purpose=render', photo)).json<AdminMedia>();
    const none = await as({
      method: 'POST',
      url: `/api/admin/media/${render.id}/crop`,
      payload: { crop: { x: 0, y: 0, width: 1, height: 1 } },
    });
    assert.equal(none.statusCode, 404);
    const outside = await as({
      method: 'POST',
      url: `/api/admin/media/${cover.id}/crop`,
      payload: { crop: { x: 0.5, y: 0, width: 0.75, height: 1 } },
    });
    assert.equal(outside.statusCode, 400);
  });

  it('takes a logo as a sanitized SVG', async () => {
    const svg =
      '<svg viewBox="0 0 40 20" onload="alert(1)"><script>alert(1)</script><path d="M0 0h40v20z"/></svg>';
    const logo = (await upload('purpose=logo', svg, 'image/svg+xml')).json<AdminMedia>();
    assert.equal(logo.width, 40);
    const stored = storage.objects.get(`pending/${logo.id}.svg`)!.body.toString();
    assert.doesNotMatch(stored, /script|onload/);
    const unsafe = '<svg viewBox="0 0 1 1"><style>@import url(https://x.test/a.css);</style></svg>';
    assert.equal((await upload('purpose=logo', unsafe, 'image/svg+xml')).statusCode, 422);
  });
});

describe('an image’s text alternative', () => {
  it('changes in place, one language at a time, and is listed for the drawer', async () => {
    const render = (await upload('purpose=render', photo)).json<AdminMedia>();
    const half = await as({
      method: 'PATCH',
      url: `/api/admin/media/${render.id}`,
      payload: { alt: { fr: 'Un rendu', en: '' } },
    });
    assert.equal(half.json<AdminMedia>().alt.fr, 'Un rendu');
    const content = (await as({ method: 'GET', url: '/api/admin/content' })).json<AdminContent>();
    assert.equal(content.media.find((media) => media.id === render.id)?.alt.fr, 'Un rendu');
    assert.ok(content.media.every((media) => media.purpose !== 'mark'));

    const unknown = '00000000-0000-4000-8000-000000000000';
    const missing = await as({
      method: 'PATCH',
      url: `/api/admin/media/${unknown}`,
      payload: { alt: { fr: '', en: '' } },
    });
    assert.equal(missing.statusCode, 404);
    const tooLong = await as({
      method: 'PATCH',
      url: `/api/admin/media/${render.id}`,
      payload: { alt: { fr: 'x'.repeat(201), en: '' } },
    });
    assert.equal(tooLong.statusCode, 400);
  });
});

describe('publishing a work with new images', () => {
  it('waits for their text, then moves them to public keys and drops pending/', async () => {
    const cover = (await upload('purpose=cover&crop=0,0,0.8,1', photo)).json<AdminMedia>();
    const presentation = (await upload('purpose=presentation', photo)).json<AdminMedia>();
    await as({
      method: 'PUT',
      url: `/api/admin/works/dev/${KASA.id}/draft`,
      payload: {
        revision: 0,
        visible: true,
        deleted: false,
        document: { ...KASA, cover: cover.id, presentation: presentation.id },
      },
    });

    const blocked = (await as({ method: 'POST', url: '/api/admin/publish' })).json<PublishResult>();
    assert.deepEqual(
      blocked.blocked[0]?.issues.map((issue) => issue.path.join('.')),
      ['cover.alt.fr', 'cover.alt.en', 'presentation.alt.fr', 'presentation.alt.en'],
    );
    assert.ok(pendingKeys().length > 0);
    assert.ok([...storage.objects.keys()].every((key) => !key.startsWith('projects/')));

    await named(cover);
    await named(presentation);
    const result = (await as({ method: 'POST', url: '/api/admin/publish' })).json<PublishResult>();
    assert.deepEqual(result.blocked, []);
    assert.deepEqual(pendingKeys(), []);

    const projects = (await app.inject({ method: 'GET', url: '/api/projects' })).json<Project[]>();
    const published = projects.find((project) => project.id === KASA.id)!;
    const short = cover.id.slice(0, 8);
    assert.equal(published.cover?.key, `projects/${KASA.slug.fr}-${short}.jpg`);
    assert.ok(storage.objects.has(`projects/${KASA.slug.fr}-${short}-640.webp`));
    assert.match(published.presentation?.key ?? '', /^projects\/[a-z0-9-]+-presentation-/);
    // The original stays private, to crop the published cover again.
    assert.ok([...storage.objects.keys()].some((key) => key.startsWith('originals/')));
  });
});

describe('publishing', () => {
  const age = (id: string) =>
    database.db
      .update(mediaAssets)
      .set({ createdAt: '2026-01-01T00:00:00.000Z' })
      .where(eq(mediaAssets.id, id))
      .run();
  const rowOf = (id: string) =>
    database.db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).get();

  it('deletes the images nothing uses any more, rows and files, and keeps the rest', async () => {
    const replaced = MEDIA.find((media) => media.id === KASA.cover)!;
    storage.objects.set(replaced.key, { body: photo, contentType: 'image/jpeg' });
    const cover = (await upload('purpose=cover&crop=0,0,0.8,1', photo)).json<AdminMedia>();
    await named(cover);
    const recropped = (
      await as({
        method: 'POST',
        url: `/api/admin/media/${cover.id}/crop`,
        payload: { crop: { x: 0, y: 0, width: 0.5, height: 0.6 } },
      })
    ).json<AdminMedia>();
    const abandoned = (await upload('purpose=render', photo)).json<AdminMedia>();
    const fresh = (await upload('purpose=render', photo)).json<AdminMedia>();
    for (const id of [cover.id, abandoned.id]) age(id);
    await as({
      method: 'PUT',
      url: `/api/admin/works/dev/${KASA.id}/draft`,
      payload: {
        revision: 0,
        visible: true,
        deleted: false,
        document: { ...KASA, cover: recropped.id },
      },
    });

    await as({ method: 'POST', url: '/api/admin/publish' });
    // The cover replaced, the first crop and the abandoned upload go…
    for (const id of [replaced.id, cover.id, abandoned.id]) assert.equal(rowOf(id), undefined);
    assert.equal(storage.objects.has(replaced.key), false);
    assert.ok([...storage.objects.keys()].every((key) => !key.includes(abandoned.id)));
    // …the new cover keeps the original it was cropped from, a fresh upload
    // waits for its draft, and the presentation, still used, stays.
    assert.ok(rowOf(recropped.id));
    const original = rowOf(recropped.id)!.originalKey!;
    assert.ok(storage.objects.has(original));
    assert.ok(rowOf(fresh.id));
    assert.ok(rowOf(KASA.presentation!));
    // The site's own files are never the API's to delete.
    assert.ok(
      database.db
        .select()
        .from(mediaAssets)
        .all()
        .some((row) => row.storage === 'site'),
    );
  });

  it('keeps an image’s text alternative through a later seed', async () => {
    await as({
      method: 'PATCH',
      url: `/api/admin/media/${KASA.cover}`,
      payload: { alt: { fr: 'Réécrit', en: 'Rewritten' } },
    });
    await as({
      method: 'PUT',
      url: `/api/admin/works/dev/${KASA.id}/draft`,
      payload: { revision: 0, visible: true, deleted: false, document: KASA },
    });
    await as({ method: 'POST', url: '/api/admin/publish' });
    seedContent(database.db, {
      media: MEDIA,
      tools: TOOLS,
      stack: STACK,
      projects: PROJECTS,
      artworks: ARTWORKS,
    });
    assert.equal(rowOf(KASA.cover!)?.alt.fr, 'Réécrit');
  });
});

describe('« Importer un SVG » for a tool', () => {
  it('stores a sanitized public mark that a tool then takes', async () => {
    const svg = '<svg width="24" height="24"><path d="M0 0h24v24z" onclick="x()"/></svg>';
    const response = await as({
      method: 'POST',
      url: '/api/admin/marks',
      payload: svg,
      headers: { 'content-type': 'image/svg+xml' },
    });
    assert.equal(response.statusCode, 201);
    const mark = response.json<{ id: string; src: string }>();
    assert.match(mark.src, /^\/medias\/marks\/[0-9a-f-]+\.svg$/);
    const key = mark.src.replace('/medias/', '');
    assert.doesNotMatch(storage.objects.get(key)!.body.toString(), /onclick/);

    const angular = TOOLS.find((tool) => tool.slug === 'angular')!;
    const changed = await as({
      method: 'PATCH',
      url: `/api/admin/tools/${angular.id}`,
      payload: { icon: { asset: mark.id } },
    });
    assert.equal(changed.json<Tool>().icon?.src, mark.src);

    const created = await as({
      method: 'POST',
      url: '/api/admin/tools',
      payload: { slug: 'qwik', label: { fr: 'Qwik', en: 'Qwik' }, icon: { asset: mark.id } },
    });
    assert.equal(created.json<Tool>().icon?.src, mark.src);

    const notAMark = MEDIA.find((media) => media.purpose === 'render')!;
    const wrong = await as({
      method: 'PATCH',
      url: `/api/admin/tools/${angular.id}`,
      payload: { icon: { asset: notAMark.id } },
    });
    assert.equal(wrong.statusCode, 400);
    const unknown = await as({
      method: 'POST',
      url: '/api/admin/tools',
      payload: {
        slug: 'solid',
        label: { fr: 'Solid', en: 'Solid' },
        icon: { asset: notAMark.id },
      },
    });
    assert.equal(unknown.statusCode, 400);
    const tooBig = await as({
      method: 'POST',
      url: '/api/admin/marks',
      payload: `<svg viewBox="0 0 1 1"><desc>${'x'.repeat(110_000)}</desc></svg>`,
      headers: { 'content-type': 'image/svg+xml' },
    });
    assert.equal(tooBig.statusCode, 413);
  });
});
