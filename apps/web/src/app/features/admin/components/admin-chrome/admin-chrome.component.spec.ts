import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { AdminWork, Publication } from '@portfolio/shared-types/admin';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { API_BASE_URL } from '@core/config/api.config';
import { PUBLISHED_CONTENT } from '@core/stores/content/content.store';
import { AdminContentStore } from '@features/admin/stores/admin-content/admin-content.store';
import { AdminChromeComponent, workTitle } from './admin-chrome.component';

const [project] = PUBLISHED_CONTENT.projects;
const record = {
  ...project,
  technologies: [],
  cover: undefined,
  presentation: undefined,
  logo: undefined,
};
const ready: AdminWork = {
  kind: 'dev',
  id: project.id,
  published: { visible: true, record, preview: project },
  draft: { revision: 1, visible: true, deleted: false, document: record, updatedAt: 0 },
  preview: project,
  issues: [],
};
const blocked: AdminWork = {
  ...ready,
  id: 'new-id',
  published: null,
  preview: { ...project, id: 'new-id', title: { fr: '', en: '' } },
  issues: [{ path: ['title', 'fr'], code: 'too_small', message: '' }],
};

/** Stands in for a public page: one work, tagged as the real cards are. */
@Component({
  selector: 'app-fake-page',
  template: `<div class="work__head"></div>
    <ul>
      <li [attr.data-work]="id"><a href="/developpeur/x">card</a></li>
    </ul>`,
})
class FakePageComponent {
  protected readonly id = project.id;
}

let fixture: ComponentFixture<AdminChromeComponent>;
let host: HTMLElement;
let http: HttpTestingController;

const settle = async (ms = 0) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
  fixture.detectChanges();
  await fixture.whenStable();
};
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;

beforeEach(async () => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: API_BASE_URL, useValue: '/api' },
      provideRouter([{ path: 'developpeur', component: FakePageComponent }]),
      AdminContentStore,
    ],
  });
  http = TestBed.inject(HttpTestingController);
  fixture = TestBed.createComponent(AdminChromeComponent);
  host = fixture.nativeElement as HTMLElement;
  document.body.appendChild(host);
  fixture.detectChanges();
  http
    .expectOne('/api/admin/content')
    .flush({ works: [ready, blocked], tools: [], pages: [], preview: null, live: null });
  http
    .expectOne('/api/admin/publications')
    .flush({ latest: null, lastLive: null, builderSeenAt: null });
  await settle(50);
});

const build = (status: Publication['status'], log: string | null = null): Publication => ({
  id: 1,
  status,
  requestedAt: '2026-12-01T12:00:00.000Z',
  startedAt: null,
  finishedAt: status === 'live' ? new Date().toISOString() : null,
  log,
});

afterEach(() => {
  host.remove();
  http.verify();
});

describe('AdminChromeComponent', () => {
  it('opens on the developer page and puts a pencil on its work', async () => {
    await settle(50);
    const card = host.querySelector<HTMLElement>('[data-work]');
    expect(card?.dataset['admState']).toBe('draft');
    expect(card?.querySelector('.adm-pencil')?.getAttribute('aria-label')).toContain(
      project.title.fr,
    );
    expect(host.querySelector('.adm-pending')?.textContent).toContain(
      '2 modification(s) en attente',
    );
  });

  it('offers the same page in English, the other tree, as a plain link', () => {
    const link = [...host.querySelectorAll<HTMLAnchorElement>('.adm-bar a')].find((a) =>
      a.textContent?.includes('Aperçu EN'),
    );
    expect(link?.getAttribute('href')).toBe('/en/developer');
    expect(link?.getAttribute('hreflang')).toBe('en');
  });

  it('opens the drawer of a work clicked in the page instead of following its link', async () => {
    await settle(50);
    host.querySelector<HTMLAnchorElement>('[data-work] a')!.click();
    await settle();
    expect(host.querySelector('app-work-drawer')).not.toBeNull();
  });

  it('lists the pending changes, publishes the ready one and says what is left', async () => {
    button('Publier le site').click();
    await settle();
    const rows = [...host.querySelectorAll('.adm-list__row')].map((row) => row.textContent);
    expect(rows.some((row) => row?.includes('Prête'))).toBe(true);
    expect(rows.some((row) => row?.includes('1 à compléter'))).toBe(true);

    button('Publier 1').click();
    await settle();
    http.expectOne('/api/admin/publish').flush({
      published: [{ kind: 'dev', id: ready.id }],
      blocked: [{ kind: 'dev', id: 'new-id', issues: [] }],
      publishedPages: [],
      blockedPages: [],
    });
    await settle();
    http
      .expectOne('/api/admin/content')
      .flush({ works: [blocked], tools: [], pages: [], preview: null, live: null });
    http
      .expectOne('/api/admin/publications')
      .flush({ latest: build('queued'), lastLive: null, builderSeenAt: new Date().toISOString() });
    await settle();
    const said = host.querySelector('.adm-dialog [role="status"]')?.textContent;
    expect(said).toContain('1 modification(s) publiée(s), 1 encore à compléter.');
    expect(said).toContain('Le site public se reconstruit');
    // The bar's slot still counts the draft left to complete.
    expect(host.querySelector('.adm-pending')?.textContent).toContain('1 modification(s)');
  });

  it('follows the rebuild until the public site is up to date', async () => {
    // Everything published: the bar's slot says where the public site stands.
    fixture.componentInstance['store'].works.set([]);
    vi.useFakeTimers();
    try {
      fixture.componentInstance['store'].publications.set({
        latest: build('building'),
        lastLive: null,
        builderSeenAt: new Date().toISOString(),
      });
      void fixture.componentInstance['store'].refreshPublications();
      http.expectOne('/api/admin/publications').flush({
        latest: build('building'),
        lastLive: null,
        builderSeenAt: new Date().toISOString(),
      });
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      expect(host.querySelector('.adm-pending')?.textContent).toContain('Mise en ligne…');
      expect(host.querySelector('.adm-pending .adm-spinner')).not.toBeNull();

      await vi.advanceTimersByTimeAsync(4_000);
      http.expectOne('/api/admin/publications').flush({
        latest: build('live'),
        lastLive: build('live'),
        builderSeenAt: new Date().toISOString(),
      });
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      const slot = host.querySelector('.adm-pending');
      expect(slot?.textContent).toContain('Tout est en ligne');
      expect(slot?.querySelector('.adm-spinner')).toBeNull();
      expect(slot?.getAttribute('title')).toMatch(/Site public à jour à \d\d:\d\d/);
      await vi.advanceTimersByTimeAsync(10_000);
      http.expectNone('/api/admin/publications');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says a rebuild failed, shows its log and starts it again on request', async () => {
    fixture.componentInstance['store'].publications.set({
      latest: build('failed', 'JavaScript heap out of memory'),
      lastLive: null,
      builderSeenAt: new Date().toISOString(),
    });
    await settle();
    // Failure shows in the bar's slot once nothing is left to publish.
    fixture.componentInstance['store'].works.set([]);
    await settle();
    expect(host.querySelector('.adm-pending.is-failed')?.textContent).toContain('échouée');
    button('Publier le site').click();
    await settle();
    expect(host.querySelector('.adm-log')?.textContent).toContain('heap out of memory');

    button('Relancer la mise en ligne').click();
    await settle();
    http
      .expectOne(
        (request) => request.method === 'POST' && request.url === '/api/admin/publications',
      )
      .flush({ latest: build('queued'), lastLive: null, builderSeenAt: new Date().toISOString() });
    await settle();
    http
      .expectOne((request) => request.method === 'GET' && request.url === '/api/admin/publications')
      .flush({ latest: build('queued'), lastLive: null, builderSeenAt: new Date().toISOString() });
    await settle();
    expect(host.querySelector('.adm-failed')).toBeNull();
    expect(host.querySelector('.adm-pending')?.textContent).toContain('Mise en ligne…');
  });

  it('asks before dropping every draft, naming them', async () => {
    button('Publier le site').click();
    await settle();
    button('Tout abandonner…').click();
    await settle();
    expect(host.querySelector('.adm-dialog [role="alert"]')?.textContent).toContain(
      project.title.fr,
    );
    button('Tout abandonner').click();
    await settle();
    http.expectOne('/api/admin/drafts').flush(null);
    await settle();
    http
      .expectOne('/api/admin/content')
      .flush({ works: [], tools: [], pages: [], preview: null, live: null });
    await settle();
    expect(host.querySelector('.adm-dialog')?.hasAttribute('open')).toBe(false);
  });

  it('adds a work in the current world and opens it', async () => {
    await settle(50);
    host.querySelector<HTMLButtonElement>('.adm-add')!.click();
    await settle();
    http.expectOne('/api/admin/works/dev').flush(blocked);
    await settle();
    expect(host.querySelector('app-work-drawer')).not.toBeNull();
  });

  it('switches the page between the drafts and what is online', async () => {
    const store = TestBed.inject(AdminContentStore);
    button('En ligne').click();
    await settle();
    expect(store.view()).toBe('live');
    button('Brouillon').click();
    expect(store.view()).toBe('draft');
  });
});

describe('workTitle', () => {
  it('names a work by its French title, else its English one, else what it is', () => {
    expect(workTitle(ready)).toBe(project.title.fr);
    expect(workTitle(blocked)).toBe('Projet sans titre');
  });

  it('says a rebuild is stuck when the builder stopped asking for work', async () => {
    fixture.componentInstance['store'].works.set([]);
    fixture.componentInstance['store'].publications.set({
      latest: build('queued'),
      lastLive: null,
      builderSeenAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    });
    await settle();
    const slot = host.querySelector('.adm-pending.is-failed');
    expect(slot?.textContent).toContain('Mise en ligne bloquée');
    expect(slot?.getAttribute('title')).toContain('builder ne répond plus');
  });
});
