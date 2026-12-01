import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ContentStore, PUBLISHED_CONTENT, type SiteContent } from './content.store';

describe('ContentStore', () => {
  describe('on a public route', () => {
    let store: ContentStore;

    beforeEach(() => {
      TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
      store = TestBed.inject(ContentStore);
    });

    it('serves the published build', () => {
      expect(store.projects()).toBe(PUBLISHED_CONTENT.projects);
      expect(store.artworks()).toBe(PUBLISHED_CONTENT.artworks);
      expect(store.worlds()).toBe(PUBLISHED_CONTENT.worlds);
      expect(store.contact()).toBe(PUBLISHED_CONTENT.contact);
      expect(store.settings()).toBe(PUBLISHED_CONTENT.settings);
    });

    it('lists a world’s stack in its order, Angular first', () => {
      const dev = store.stackOf('dev');
      expect(dev[0]?.tool.slug).toBe('angular');
      expect(dev.map((entry) => entry.position)).toEqual(dev.map((_, i) => i));
      expect(store.stackOf('cgi').every((entry) => entry.domain === 'cgi')).toBe(true);
    });

    it('finds a tool by slug, and fails loudly on one it does not have', () => {
      expect(store.toolBySlug('angular').slug).toBe('angular');
      expect(() => store.toolBySlug('cobol')).toThrow(/no tool cobol/);
    });
  });

  it('shows edit mode’s drafts, then the published build again', () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const store = TestBed.inject(ContentStore);
    const drafts = signal<SiteContent>(PUBLISHED_CONTENT);
    const [first, ...others] = PUBLISHED_CONTENT.projects;

    store.showDrafts(drafts);
    drafts.set({ ...PUBLISHED_CONTENT, projects: others });
    expect(store.projects()).not.toContain(first);

    const angular = store.toolBySlug('angular');
    const stack = PUBLISHED_CONTENT.stack.filter((entry) => entry.domain === 'dev');
    drafts.set({
      ...PUBLISHED_CONTENT,
      stack: [{ ...stack[0], tool: angular, position: 99 }, ...stack.slice(1)],
    });
    expect(store.stackOf('dev').at(-1)?.position).toBe(99);

    store.showDrafts(null);
    expect(store.projects()).toBe(PUBLISHED_CONTENT.projects);
  });
});

describe('the pages', () => {
  // A page that imported the build's content directly would ignore the admin's
  // drafts, and the admin's preview would silently show the published page.
  it('read content through the store only', () => {
    const app = join(process.cwd(), 'src/app');
    const readers = ['common', 'features', 'layouts']
      .flatMap((layer) =>
        readdirSync(join(app, layer), { recursive: true, encoding: 'utf8' }).map((file) =>
          join(layer, file),
        ),
      )
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
      .filter((file) =>
        /content\.generated|\b(WORLD_PAGES|CONTACT_PAGE|SITE_SETTINGS)\b/.test(
          readFileSync(join(app, file), 'utf8'),
        ),
      );
    expect(readers).toEqual([]);
  });
});
