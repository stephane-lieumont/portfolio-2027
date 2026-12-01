import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { AdminWork } from '@portfolio/shared-types/admin';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
  await settle(50);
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
    await settle();
    expect(host.querySelector('.adm-dialog [role="status"]')?.textContent).toContain(
      '1 modification(s) publiée(s), 1 encore à compléter.',
    );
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
});
