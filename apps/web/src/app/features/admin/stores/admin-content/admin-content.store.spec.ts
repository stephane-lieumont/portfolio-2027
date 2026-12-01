import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { AdminContent, AdminWork } from '@portfolio/shared-types/admin';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { API_BASE_URL } from '@core/config/api.config';
import { PUBLISHED_CONTENT } from '@core/stores/content/content.store';
import { AdminContentStore } from './admin-content.store';

const [online, second] = PUBLISHED_CONTENT.projects;
const PAGES = {
  worlds: PUBLISHED_CONTENT.worlds,
  stack: PUBLISHED_CONTENT.stack,
  settings: PUBLISHED_CONTENT.settings,
  contact: PUBLISHED_CONTENT.contact,
  legal: PUBLISHED_CONTENT.legal,
};
const record = {
  ...online,
  technologies: [],
  cover: undefined,
  presentation: undefined,
  logo: undefined,
};
const draftPreview = { ...online, title: { fr: 'Brouillon', en: 'Draft' } };

const published: AdminWork = {
  kind: 'dev',
  id: online.id,
  published: { visible: true, record, preview: online },
  draft: null,
  preview: online,
  issues: [],
};
const drafted: AdminWork = {
  ...published,
  draft: { revision: 3, visible: true, deleted: false, document: {}, updatedAt: 0 },
  preview: draftPreview,
};
const fresh: AdminWork = {
  kind: 'dev',
  id: second.id,
  published: null,
  draft: { revision: 1, visible: true, deleted: false, document: {}, updatedAt: 0 },
  preview: second,
  issues: [{ path: ['title', 'en'], code: 'too_small', message: '' }],
};

let store: AdminContentStore;
let http: HttpTestingController;

beforeEach(() => {
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: API_BASE_URL, useValue: '/api' },
      AdminContentStore,
    ],
  });
  store = TestBed.inject(AdminContentStore);
  http = TestBed.inject(HttpTestingController);
});

afterEach(() => http.verify());

async function load(works: readonly AdminWork[]): Promise<void> {
  const loading = store.load();
  const content: AdminContent = { works, tools: [], pages: [], preview: PAGES, live: PAGES };
  http.expectOne('/api/admin/content').flush(content);
  await loading;
}

describe('AdminContentStore', () => {
  it('renders the drafts in place, new works included, and what is online on demand', async () => {
    await load([fresh, drafted]);

    expect(store.content().projects.map((p) => p.title.fr)).toEqual([second.title.fr, 'Brouillon']);
    expect(store.content().artworks).toEqual([]);
    expect(store.content().worlds).toBe(PUBLISHED_CONTENT.worlds);
    expect(store.pending()).toHaveLength(2);

    store.view.set('live');
    expect(store.content().projects.map((p) => p.title.fr)).toEqual([online.title.fr]);
  });

  it('says when the content could not be loaded', async () => {
    const loading = store.load();
    http.expectOne('/api/admin/content').flush(null, { status: 500, statusText: 'Error' });
    await loading;
    expect(store.failed()).toBe(true);
    expect(store.loaded()).toBe(true);
  });

  it('autosaves with the revision it last read and the CSRF token', async () => {
    await load([drafted]);
    const saving = store.save(drafted, {
      document: { id: online.id },
      visible: true,
      deleted: false,
    });
    const request = http.expectOne(`/api/admin/works/dev/${online.id}/draft`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toMatchObject({ revision: 3 });
    expect(request.request.headers.has('X-CSRF-Token')).toBe(true);
    request.flush({ ...drafted, draft: { ...drafted.draft!, revision: 4 } });

    expect(await saving).toBe('saved');
    expect(store.work(online.id)?.draft?.revision).toBe(4);
  });

  it('sends a second save only once the first answered, with the revision it returned', async () => {
    await load([drafted]);
    const change = { document: { id: online.id }, visible: true, deleted: false };
    const first = store.save(drafted, change);
    const second = store.save(drafted, change);
    const url = `/api/admin/works/dev/${online.id}/draft`;
    http.expectOne(url).flush({ ...drafted, draft: { ...drafted.draft!, revision: 4 } });
    expect(await first).toBe('saved');

    const next = http.expectOne(url);
    expect(next.request.body).toMatchObject({ revision: 4 });
    next.flush({ ...drafted, draft: { ...drafted.draft!, revision: 5 } });
    expect(await second).toBe('saved');
  });

  it('reports a conflict, an expired session and a refusal for the status line', async () => {
    await load([drafted]);
    for (const [status, state] of [
      [409, 'conflict'],
      [401, 'signed-out'],
      [422, 'refused'],
      [0, 'offline'],
    ] as const) {
      const saving = store.save(drafted, { document: {}, visible: true, deleted: false });
      http
        .expectOne(`/api/admin/works/dev/${online.id}/draft`)
        .flush(null, { status, statusText: 'x' });
      expect(await saving).toBe(state);
      expect(store.saveState()[online.id]).toBe(state);
    }
  });

  it('creates a work first in the list', async () => {
    await load([published]);
    const creating = store.create('dev');
    http.expectOne('/api/admin/works/dev').flush(fresh);
    expect((await creating).id).toBe(second.id);
    expect(store.works()[0]?.id).toBe(second.id);
  });

  it('publishes, then reloads what is online', async () => {
    await load([drafted]);
    const publishing = store.publish();
    http
      .expectOne('/api/admin/publish')
      .flush({ published: [{ kind: 'dev', id: online.id }], blocked: [] });
    await Promise.resolve();
    http
      .expectOne('/api/admin/content')
      .flush({ works: [published], tools: [], pages: [], preview: PAGES, live: PAGES });
    expect((await publishing).published).toHaveLength(1);
    expect(store.pending()).toHaveLength(0);
  });

  it('drops one draft, or all of them, then reloads', async () => {
    await load([drafted]);
    const dropping = store.discardDraft(drafted);
    http.expectOne(`/api/admin/works/dev/${online.id}/draft`).flush(null);
    await Promise.resolve();
    http
      .expectOne('/api/admin/content')
      .flush({ works: [published], tools: [], pages: [], preview: PAGES, live: PAGES });
    await dropping;

    const all = store.discardAll();
    http.expectOne('/api/admin/drafts').flush(null);
    await Promise.resolve();
    http
      .expectOne('/api/admin/content')
      .flush({ works: [published], tools: [], pages: [], preview: PAGES, live: PAGES });
    await all;
    expect(store.pending()).toHaveLength(0);
  });

  it('lists the versions and restores one into the draft', async () => {
    await load([published]);
    const listing = store.versions(published);
    const version = { id: 'v1', publishedAt: '2026-12-01T10:00:00.000Z', record };
    http.expectOne(`/api/admin/works/dev/${online.id}/versions`).flush([version]);
    expect(await listing).toEqual([version]);

    const restoring = store.restore(published, version);
    http.expectOne(`/api/admin/works/dev/${online.id}/versions/v1/restore`).flush(drafted);
    await restoring;
    expect(store.work(online.id)?.draft?.revision).toBe(3);
  });
});
