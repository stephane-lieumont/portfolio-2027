import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { Tool } from '@portfolio/shared-types';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { API_BASE_URL } from '@core/config/api.config';
import { PUBLISHED_CONTENT } from '@core/stores/content/content.store';
import { AdminContentStore } from '@features/admin/stores/admin-content/admin-content.store';
import { ToolFormComponent } from './tool-form.component';

let fixture: ComponentFixture<ToolFormComponent>;
let host: HTMLElement;
let http: HttpTestingController;
let created: Tool[];
let closed: number;

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
  await fixture.whenStable();
};
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
const submit = () => host.querySelector('form')!.dispatchEvent(new Event('submit'));

async function open(name: string): Promise<void> {
  fixture = TestBed.createComponent(ToolFormComponent);
  fixture.componentRef.setInput('name', name);
  created = [];
  closed = 0;
  fixture.componentInstance.created.subscribe((tool) => created.push(tool));
  fixture.componentInstance.closed.subscribe(() => (closed += 1));
  host = fixture.nativeElement as HTMLElement;
  await settle();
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
});

afterEach(() => http.verify());

describe('ToolFormComponent', () => {
  it('starts from the name typed: both labels, a slug and the icon found by name', async () => {
    await open('Node.js');
    const [fr, en] = host.querySelectorAll<HTMLInputElement>('app-bilingual-field input');
    expect([fr?.value, en?.value]).toEqual(['Node.js', 'Node.js']);
    expect(host.querySelector<HTMLInputElement>('#tool-form-slug')?.value).toBe('node-js');
    expect(host.querySelector('.tool-form__icon')?.textContent).toContain('Node.js');
  });

  it('creates the tool and hands it over', async () => {
    await open('Outil maison');
    expect(host.querySelector('.tool-form__icon')?.textContent).toContain('icône par défaut');
    const slug = host.querySelector<HTMLInputElement>('#tool-form-slug')!;
    slug.value = 'maison';
    slug.dispatchEvent(new Event('input'));
    submit();
    const request = http.expectOne('/api/admin/tools');
    expect(request.request.body).toEqual({
      slug: 'maison',
      label: { fr: 'Outil maison', en: 'Outil maison' },
      icon: null,
    });
    const tool = { ...PUBLISHED_CONTENT.tools[0]!, slug: 'maison' };
    request.flush(tool, { status: 201, statusText: 'Created' });
    await settle();
    expect(created).toEqual([tool]);
    expect(closed).toBe(1);
  });

  it('offers the tool that already has the name instead of a twin', async () => {
    await open('angular');
    submit();
    const angular = PUBLISHED_CONTENT.tools.find((tool) => tool.slug === 'angular')!;
    http
      .expectOne('/api/admin/tools')
      .flush({ error: 'duplicate', tool: angular }, { status: 409, statusText: 'Conflict' });
    await settle();
    expect(host.textContent).toContain('Un outil existe déjà');
    button('Utiliser').click();
    expect(created).toEqual([angular]);
  });

  it('says why a creation failed, and keeps the form', async () => {
    await open('Svelte');
    submit();
    http.expectOne('/api/admin/tools').flush(null, { status: 0, statusText: 'offline' });
    await settle();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Le serveur ne répond pas');
    expect(closed).toBe(0);
  });

  it('follows the French name with the slug until the slug is edited', async () => {
    await open('Svelte');
    const fr = host.querySelector<HTMLInputElement>('app-bilingual-field input')!;
    fr.value = 'Tests unitaires';
    fr.dispatchEvent(new Event('input'));
    await settle();
    expect(host.querySelector<HTMLInputElement>('#tool-form-slug')?.value).toBe('tests-unitaires');
  });

  it('opens the icon picker and takes its choice', async () => {
    await open('Outil maison');
    host.querySelector<HTMLButtonElement>('.tool-form__icon')!.click();
    await settle();
    const search = host.querySelector<HTMLInputElement>('#picker-search')!;
    search.value = 'docker';
    search.dispatchEvent(new Event('input'));
    await settle();
    [...host.querySelectorAll<HTMLButtonElement>('.picker__icon')]
      .find((b) => b.textContent?.includes('Docker'))!
      .click();
    await settle();
    expect(host.querySelector('app-icon-picker')).toBeNull();
    expect(host.querySelector('.tool-form__icon')?.textContent).toContain('Docker');
  });

  it('closes on Cancel, and has no accessibility violation', async () => {
    await open('Svelte');
    const results = await axe.run(host, { rules: { region: { enabled: false } } });
    expect(results.violations).toEqual([]);
    button('Annuler').click();
    expect(closed).toBe(1);
  });
});
