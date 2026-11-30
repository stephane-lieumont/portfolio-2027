import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { AdminPage, PageKey } from '@portfolio/shared-types/admin';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { API_BASE_URL } from '@core/config/api.config';
import { PUBLISHED_CONTENT } from '@core/stores/content/content.store';
import { AdminContentStore } from '@features/admin/stores/admin-content/admin-content.store';
import type { PageTarget } from '@features/admin/utils/page-form/page-form';
import { PageDrawerComponent } from './page-drawer.component';

// The pages as the admin API sends them: without the stamp publishing adds.
const withoutStamp = (page: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(page).filter(([key]) => key !== 'updatedAt'));
const world = PUBLISHED_CONTENT.worlds.dev;
const settings = PUBLISHED_CONTENT.settings;
const stackDev = {
  entries: PUBLISHED_CONTENT.stack
    .filter((entry) => entry.domain === 'dev')
    .map(({ id, tool, points }) => ({ id, tool: tool.id, points })),
};

const page = (key: PageKey, published: Record<string, unknown>): AdminPage => ({
  key,
  published,
  draft: null,
  issues: [],
});

let fixture: ComponentFixture<PageDrawerComponent>;
let host: HTMLElement;
let http: HttpTestingController;

const settle = async (ms = 0) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
  fixture.detectChanges();
  await fixture.whenStable();
};
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;

async function open(target: PageTarget): Promise<void> {
  fixture = TestBed.createComponent(PageDrawerComponent);
  fixture.componentRef.setInput('target', target);
  host = fixture.nativeElement as HTMLElement;
  await settle();
}

/** The next autosave of a page: its document, answered with the page saved. */
async function saved(key: PageKey): Promise<Record<string, unknown>> {
  await settle(800);
  const request = http.expectOne(`/api/admin/pages/${key}/draft`);
  const body = request.request.body as { document: Record<string, unknown> };
  request.flush({
    page: { ...page(key, {}), draft: { revision: 1, document: body.document } },
    preview: {
      worlds: PUBLISHED_CONTENT.worlds,
      stack: PUBLISHED_CONTENT.stack,
      settings: PUBLISHED_CONTENT.settings,
      contact: PUBLISHED_CONTENT.contact,
      legal: PUBLISHED_CONTENT.legal,
    },
  });
  await settle();
  return body.document;
}

beforeEach(() => {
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
      AdminContentStore,
    ],
  });
  http = TestBed.inject(HttpTestingController);
  const store = TestBed.inject(AdminContentStore);
  store.tools.set(PUBLISHED_CONTENT.tools);
  store.pages.set([
    page('world-dev', withoutStamp(world)),
    page('stack-dev', stackDev),
    page('settings', withoutStamp(settings)),
    page('contact', { ...PUBLISHED_CONTENT.contact }),
  ]);
});

afterEach(() => http.verify());

describe('PageDrawerComponent', () => {
  it('edits the header’s line, saved as a draft in both languages', async () => {
    await open({ section: 'brand', world: 'dev' });
    expect(host.querySelector('#page-drawer-title')?.textContent).toBe('Ligne du header');
    const fr = host.querySelector<HTMLInputElement>('input[lang="fr"]')!;
    expect(fr.value).toBe(settings.roleLine.fr);
    fr.value = 'Lead Tech & artiste 3D';
    fr.dispatchEvent(new Event('input'));
    expect((await saved('settings'))['roleLine']).toEqual({
      fr: 'Lead Tech & artiste 3D',
      en: settings.roleLine.en,
    });
  });

  it('has no accessibility violation', async () => {
    await open({ section: 'intro', world: 'dev' });
    const results = await axe.run(host, { rules: { region: { enabled: false } } });
    expect(results.violations).toEqual([]);
  });

  it('accents a letter of the role word and keeps the word in capitals', async () => {
    await open({ section: 'hero', world: 'dev' });
    const letters = host.querySelectorAll<HTMLButtonElement>('.accents__letter');
    expect([...letters].filter((l) => l.getAttribute('aria-pressed') === 'true')).toHaveLength(2);
    letters[0]!.click();
    const word = host.querySelectorAll<HTMLInputElement>('input[lang="fr"]')[0]!;
    word.value = 'cto';
    word.dispatchEvent(new Event('input'));
    const document = await saved('world-dev');
    expect(document['roleAccents']).toEqual({ fr: [0, 2], en: world.roleAccents.en });
    expect(document['roleWord']).toEqual({ fr: 'CTO', en: world.roleWord.en });
  });

  it('adds a key figure, up to six, and removes one down to three', async () => {
    await open({ section: 'intro', world: 'dev' });
    const facts = world.facts.length;
    button('Ajouter un chiffre clé').click();
    await settle();
    expect(host.querySelectorAll('.steps__item')).toHaveLength(facts + 1);
    host.querySelector<HTMLButtonElement>('[aria-label="Supprimer le chiffre clé 1"]')!.click();
    expect(((await saved('world-dev'))['facts'] as unknown[]).length).toBe(facts);
  });

  it('adds a tool to the Stack with two points, and opens its points', async () => {
    await open({ section: 'stack', world: 'dev' });
    const select = host.querySelector<HTMLSelectElement>('#stack-add')!;
    select.value = select.options[1]!.value;
    select.dispatchEvent(new Event('change'));
    await settle();
    expect(host.querySelectorAll('.stack-item')).toHaveLength(stackDev.entries.length + 1);
    button('Ajouter un point').click();
    const entries = (await saved('stack-dev'))['entries'] as { points: unknown[] }[];
    expect(entries.at(-1)?.points).toHaveLength(3);
  });

  it('edits the contact page’s copy', async () => {
    await open({ section: 'contact', world: 'dev' });
    expect(host.querySelectorAll('app-bilingual-field')).toHaveLength(3);
    expect(host.textContent).toContain('Les libellés du formulaire restent dans le code');
  });

  it('shows the history and what blocks publishing', async () => {
    const store = TestBed.inject(AdminContentStore);
    store.pages.update((pages) =>
      pages.map((candidate) =>
        candidate.key === 'world-dev'
          ? {
              ...candidate,
              draft: { revision: 1, document: withoutStamp(world) },
              issues: [{ path: ['scrub', 'fr'], code: 'too_small', message: '' }],
            }
          : candidate,
      ),
    );
    await open({ section: 'intro', world: 'dev' });
    button('Vérifier').click();
    await settle();
    expect(host.textContent).toContain('À compléter avant de publier');

    button('Historique').click();
    await settle();
    http.expectOne('/api/admin/pages/world-dev/versions').flush([]);
    await settle();
    expect(host.textContent).toContain('Aucune version publiée');

    button('Revenir à la version publiée').click();
    await settle();
    http.expectOne('/api/admin/pages/world-dev/draft').flush(null);
    await settle();
    http.expectOne('/api/admin/content').flush({
      works: [],
      tools: [],
      pages: [page('world-dev', withoutStamp(world))],
      preview: null,
      live: null,
    });
    await settle();
  });
});
