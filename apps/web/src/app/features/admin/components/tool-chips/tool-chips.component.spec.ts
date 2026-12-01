import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { Tool } from '@portfolio/shared-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { API_BASE_URL } from '@core/config/api.config';
import { PUBLISHED_CONTENT } from '@core/stores/content/content.store';
import { AdminContentStore } from '@features/admin/stores/admin-content/admin-content.store';
import { ToolChipsComponent } from './tool-chips.component';

const TOOLS = PUBLISHED_CONTENT.tools;
const angular = TOOLS.find((tool) => tool.slug === 'angular')!;

@Component({
  imports: [ToolChipsComponent],
  template: `<app-tool-chips [tools]="tools()" [value]="value()" (changed)="value.set($event)" />`,
})
class HostComponent {
  readonly tools = signal<readonly Tool[]>(TOOLS);
  readonly value = signal<readonly string[]>([angular.id]);
}

let fixture: ComponentFixture<HostComponent>;
let host: HTMLElement;
let http: HttpTestingController;

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
  await fixture.whenStable();
};
const type = async (text: string) => {
  const search = host.querySelector<HTMLInputElement>('#chips-search')!;
  search.value = text;
  search.dispatchEvent(new Event('input'));
  await settle();
  return search;
};
const enter = (search: HTMLInputElement) =>
  search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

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
  fixture = TestBed.createComponent(HostComponent);
  host = fixture.nativeElement as HTMLElement;
  await settle();
});

afterEach(() => http.verify());

describe('ToolChipsComponent', () => {
  it('adds the first tool found with Enter', async () => {
    const search = await type('typesc');
    enter(search);
    await settle();
    expect(fixture.componentInstance.value()).toHaveLength(2);
    expect(host.querySelectorAll('.chip')).toHaveLength(2);
  });

  it('offers no creation for a name a tool already has', async () => {
    await type('Angular');
    expect(host.textContent).not.toContain('Créer');
  });

  it('creates a tool from an unknown name, then adds it', async () => {
    const search = await type('Svelte');
    expect(host.querySelector('.chips__result--new')?.textContent).toContain('Créer « Svelte »');
    enter(search);
    await settle();
    expect(host.querySelector('app-tool-form')).not.toBeNull();

    host.querySelector('form')!.dispatchEvent(new Event('submit'));
    const svelte = { ...angular, id: '00000000-0000-4000-8000-000000000002', slug: 'svelte' };
    http.expectOne('/api/admin/tools').flush(svelte, { status: 201, statusText: 'Created' });
    await settle();
    await settle();
    expect(fixture.componentInstance.value()).toEqual([angular.id, svelte.id]);
    expect(host.querySelector('app-tool-form')).toBeNull();
  });
});
