import { describe, expect, it } from 'vitest';

import { ARTWORKS, PROJECTS } from '@core/data/content/content.generated';
import {
  type PageRef,
  SITE_LOCALE,
  languageCookie,
  pageAt,
  pageHref,
  pagePath,
} from './site-locale';

const PAGES: PageRef[] = [
  { page: 'dev' },
  { page: 'cgi' },
  { page: 'contact' },
  { page: 'legal' },
  ...PROJECTS.map((p) => ({ page: 'project' as const, id: p.id })),
  ...ARTWORKS.map((a) => ({ page: 'piece' as const, id: a.id })),
];

const projectId = (fr: string) => PROJECTS.find((p) => p.slug.fr === fr)?.id;
const pieceId = (fr: string) => ARTWORKS.find((a) => a.slug.fr === fr)?.id;

describe('site addresses', () => {
  it('builds in French by default, the source language', () => {
    expect(SITE_LOCALE).toBe('fr');
  });

  it('gives the English tree English section names under /en', () => {
    expect(pageHref({ page: 'dev' }, 'en')).toBe('/en/developer');
    expect(pageHref({ page: 'cgi' }, 'en')).toBe('/en/3d-art');
    expect(pageHref({ page: 'contact' }, 'en')).toBe('/en/contact');
    expect(pageHref({ page: 'legal' }, 'en')).toBe('/en/legal-notice');
    expect(pageHref({ page: 'project', id: projectId('ledger') }, 'en')).toBe(
      '/en/developer/ledger',
    );
    expect(pageHref({ page: 'piece', id: pieceId('gorgotte') }, 'en')).toBe('/en/3d-art/gorgotte');
  });

  // Every project's slug is a proper name today, the same in both trees; the
  // pieces carry the translated ones.
  it('gives a piece its English slug in the English tree', () => {
    expect(pageHref({ page: 'piece', id: pieceId('salon-nuit') }, 'en')).toBe(
      '/en/3d-art/living-room-night',
    );
  });

  it('does not take one tree’s slug for a record in the other', () => {
    expect(pageAt('/3d-art/salon-nuit', 'en')).toEqual({ page: 'not-found' });
    expect(pageAt('/graphisme-3d/living-room-night', 'fr')).toEqual({ page: 'not-found' });
  });

  it('keeps every French address where it was', () => {
    expect(pageHref({ page: 'dev' }, 'fr')).toBe('/developpeur');
    expect(pageHref({ page: 'cgi' }, 'fr')).toBe('/graphisme-3d');
    expect(pageHref({ page: 'legal' }, 'fr')).toBe('/mentions-legales');
    expect(pageHref({ page: 'project', id: projectId('case-tes-potes-mobile') }, 'fr')).toBe(
      '/developpeur/case-tes-potes-mobile',
    );
  });

  // The switcher and hreflang go through the page key: reading a path back
  // must find the page it was built from, in both trees, for every record.
  it('reads back every page from its own path, in both trees', () => {
    for (const locale of ['fr', 'en'] as const) {
      for (const ref of PAGES) expect(pageAt(pagePath(ref, locale), locale)).toEqual(ref);
    }
  });

  it('switches the back office’s language on the same page', () => {
    expect(pageAt('/admin/developpeur', 'fr')).toEqual({ page: 'admin', section: 'dev' });
    expect(pageHref(pageAt('/admin/developpeur', 'fr'), 'en')).toBe('/en/admin/developer');
    expect(pageHref(pageAt('/admin/3d-art/some-piece', 'en'), 'fr')).toBe('/admin/graphisme-3d');
    expect(pageHref(pageAt('/admin/mentions-legales', 'fr'), 'en')).toBe('/en/admin/legal-notice');
    expect(pageHref(pageAt('/admin', 'en'), 'fr')).toBe('/admin');
  });

  it('does not read one tree’s sections in the other', () => {
    expect(pageAt('/developpeur', 'en')).toEqual({ page: 'not-found' });
    expect(pageAt('/3d-art', 'fr')).toEqual({ page: 'not-found' });
  });

  it('treats anything outside the sections as the 404, which opens the other tree on its first page', () => {
    expect(pageAt('/', 'fr')).toEqual({ page: 'not-found' });
    expect(pageAt('/contact/x', 'fr')).toEqual({ page: 'not-found' });
    expect(pageHref({ page: 'not-found' }, 'en')).toBe('/en/developer');
  });

  it('remembers the choice for a year, site-wide, and nothing else', () => {
    expect(languageCookie('en')).toBe('lang=en; Max-Age=31536000; Path=/; SameSite=Lax; Secure');
  });
});
