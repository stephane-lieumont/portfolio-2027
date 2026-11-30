import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { AdminWork } from '@portfolio/shared-types/admin';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { API_BASE_URL } from '@core/config/api.config';
import { PUBLISHED_CONTENT } from '@core/stores/content/content.store';
import { AdminContentStore } from '@features/admin/stores/admin-content/admin-content.store';
import { WorkDrawerComponent } from './work-drawer.component';

const [project] = PUBLISHED_CONTENT.projects;
const [tool] = PUBLISHED_CONTENT.tools;
const record = {
  ...project,
  technologies: [tool.id],
  cover: undefined,
  presentation: undefined,
  logo: undefined,
};
const WORK: AdminWork = {
  kind: 'dev',
  id: project.id,
  published: { visible: true, record, preview: project },
  draft: null,
  preview: project,
  issues: [],
};

let fixture: ComponentFixture<WorkDrawerComponent>;
let host: HTMLElement;
let http: HttpTestingController;
let store: AdminContentStore;

const settle = async (ms = 0) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
  fixture.detectChanges();
  await fixture.whenStable();
};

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
      AdminContentStore,
    ],
  });
  http = TestBed.inject(HttpTestingController);
  store = TestBed.inject(AdminContentStore);
  store.works.set([WORK]);
  store.tools.set(PUBLISHED_CONTENT.tools);
  fixture = TestBed.createComponent(WorkDrawerComponent);
  fixture.componentRef.setInput('work', WORK);
  host = fixture.nativeElement as HTMLElement;
  await settle();
});

afterEach(() => http.verify());

const input = (selector: string) => host.querySelector<HTMLInputElement>(selector)!;
const tab = (label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((t) =>
    t.textContent?.includes(label),
  )!;

describe('WorkDrawerComponent', () => {
  it('opens on the work as it is online, both languages of each text', () => {
    expect(host.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    expect(host.querySelector('#drawer-title')?.textContent?.trim()).toBe(project.title.fr);
    const [fr, en] = [...host.querySelectorAll<HTMLInputElement>('input[lang]')];
    expect(fr?.value).toBe(project.title.fr);
    expect(en?.value).toBe(project.title.en);
    expect(host.textContent).toContain('À jour avec le site');
  });

  it('has no accessibility violation', async () => {
    const results = await axe.run(host, { rules: { region: { enabled: false } } });
    expect(results.violations).toEqual([]);
  });

  it('saves what is typed as a draft after a pause, and flags the missing language', async () => {
    const english = host.querySelectorAll<HTMLInputElement>('input[lang="en"]')[0]!;
    english.value = '';
    english.dispatchEvent(new Event('input'));
    await settle();
    expect(host.textContent).toContain('À écrire aussi en anglais');
    expect(host.textContent).toContain('Modifications en attente');

    await settle(800);
    const request = http.expectOne(`/api/admin/works/dev/${project.id}/draft`);
    expect(request.request.body).toMatchObject({
      revision: 0,
      visible: true,
      deleted: false,
      document: { id: project.id, title: { fr: project.title.fr, en: '' } },
    });
    request.flush({
      ...WORK,
      draft: { revision: 1, visible: true, deleted: false, document: {}, updatedAt: 0 },
      issues: [{ path: ['title', 'en'], code: 'too_small', message: '' }],
    });
    await settle();
    expect(host.textContent).toContain('Brouillon enregistré');
    expect(tab('Vérifier').textContent).toContain('1');
  });

  it('lists what blocks publishing, each with the way to it', async () => {
    store.works.set([
      { ...WORK, issues: [{ path: ['summary', 'fr'], code: 'too_small', message: '' }] },
    ]);
    tab('Vérifier').click();
    await settle();
    expect(host.textContent).toContain('Résumé (FR) — À remplir.');

    [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Corriger'))!.click();
    await settle();
    expect(tab('Textes').getAttribute('aria-selected')).toBe('true');
  });

  it('hides the work from the site through its visibility switch', async () => {
    const visible = [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].at(-1)!;
    visible.checked = false;
    visible.dispatchEvent(new Event('change'));
    await settle(800);
    const request = http.expectOne(`/api/admin/works/dev/${project.id}/draft`);
    expect(request.request.body).toMatchObject({ visible: false });
    request.flush(WORK);
    await settle();
  });

  it('asks before deleting, then saves the deletion as a draft', async () => {
    [...host.querySelectorAll('button')]
      .find((b) => b.textContent?.includes('Supprimer…'))!
      .click();
    await settle();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Supprimer définitivement');

    [...host.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Supprimer')!
      .click();
    await settle();
    const request = http.expectOne(`/api/admin/works/dev/${project.id}/draft`);
    expect(request.request.body).toMatchObject({ deleted: true });
    request.flush(WORK);
    await settle();
    expect(host.querySelector('dialog')?.hasAttribute('open')).toBe(false);
  });

  it('shows the history and restores a version into the draft', async () => {
    tab('Historique').click();
    await settle();
    const version = { id: 'v1', publishedAt: '2026-12-01T10:30:00.000Z', record };
    http.expectOne(`/api/admin/works/dev/${project.id}/versions`).flush([version]);
    await settle();
    expect(host.textContent).toContain('2026-12-01 à 10:30');

    [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Restaurer'))!.click();
    await settle();
    http.expectOne(`/api/admin/works/dev/${project.id}/versions/v1/restore`).flush({
      ...WORK,
      draft: { revision: 1, visible: true, deleted: false, document: record, updatedAt: 0 },
    });
    await settle();
    expect(tab('Essentiel').getAttribute('aria-selected')).toBe('true');
  });

  it('edits the tools and the mission steps', async () => {
    tab('Technos').click();
    await settle();
    expect(host.querySelectorAll('.chip')).toHaveLength(1);
    host.querySelector<HTMLButtonElement>('.chip__remove')!.click();
    await settle();

    tab('Textes').click();
    await settle();
    const steps = host.querySelectorAll('.steps__item').length;
    [...host.querySelectorAll('button')]
      .find((b) => b.textContent?.includes('Ajouter une étape'))!
      .click();
    await settle();
    expect(host.querySelectorAll('.steps__item')).toHaveLength(steps + 1);

    await settle(800);
    const request = http.expectOne(`/api/admin/works/dev/${project.id}/draft`);
    expect(request.request.body.document.technologies).toEqual([]);
    expect(request.request.body.document.missionSteps).toHaveLength(steps + 1);
    request.flush(WORK);
    await settle();
  });

  it('fills the address from the title', async () => {
    const title = input('input[lang="fr"]');
    title.value = 'Mon Projet Été';
    title.dispatchEvent(new Event('input'));
    [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Générer'))!.click();
    await settle();
    const slugs = host.querySelectorAll<HTMLInputElement>('input[lang="fr"]');
    expect(slugs[1]?.value).toBe('mon-projet-ete');
    await settle(800);
    http.expectOne(`/api/admin/works/dev/${project.id}/draft`).flush(WORK);
    await settle();
  });
});
