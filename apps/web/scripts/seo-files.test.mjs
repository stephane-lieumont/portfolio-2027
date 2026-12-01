import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { pageLastmod, sitemapEntry, sitemapXml } from './seo-files.mjs';

const head = (inner) => `<!doctype html><html><head>${inner}</head><body></body></html>`;
const CANONICAL = '<link rel="canonical" href="https://stephane-lieumont.fr/en/contact">';
const ALTERNATES =
  '<link rel="alternate" hreflang="fr" href="https://stephane-lieumont.fr/contact">' +
  '<link rel="alternate" hreflang="en" href="https://stephane-lieumont.fr/en/contact">';

describe('a sitemap entry', () => {
  it('is the page’s canonical with the alternates the page declares', () => {
    assert.deepEqual(sitemapEntry(head(`${CANONICAL}${ALTERNATES}`)), {
      loc: 'https://stephane-lieumont.fr/en/contact',
      alternates: [
        { hreflang: 'fr', href: 'https://stephane-lieumont.fr/contact' },
        { hreflang: 'en', href: 'https://stephane-lieumont.fr/en/contact' },
      ],
    });
  });

  it('is none for a page that names no canonical, like a redirect', () => {
    assert.equal(
      sitemapEntry(head('<meta http-equiv="refresh" content="0; url=/developpeur">')),
      null,
    );
  });

  // A canonical left on the 404 by mistake must still not list it.
  it('is none for a noindex page, canonical or not', () => {
    assert.equal(sitemapEntry(head(`${CANONICAL}<meta name="robots" content="noindex">`)), null);
  });
});

describe('the sitemap file', () => {
  it('escapes what XML reserves in an address', () => {
    const xml = sitemapXml([
      { loc: 'https://x.fr/a?b=1&c=2', lastmod: '2026-11-15', alternates: [] },
    ]);
    assert.ok(xml.includes('<loc>https://x.fr/a?b=1&amp;c=2</loc>'));
  });
});

describe('a page’s date in the sitemap', () => {
  const content = {
    projects: [
      { id: 'p1', slug: { fr: 'ledger', en: 'ledger' } },
      { id: 'p2', slug: { fr: 'linxea', en: 'linxea' } },
    ],
    artworks: [{ id: 'a1', slug: { fr: 'salon', en: 'living-room' } }],
    worldPages: {
      dev: { updatedAt: '2026-11-20T10:00:00Z' },
      cgi: { updatedAt: '2026-11-02T10:00:00Z' },
    },
    settings: { updatedAt: '2026-11-01T10:00:00Z' },
    contact: { updatedAt: '2026-11-05T10:00:00Z' },
    legal: { updatedAt: '2026-11-03T10:00:00Z' },
    workUpdates: {
      p1: '2026-11-10T10:00:00Z',
      p2: '2026-11-25T10:00:00Z',
      a1: '2026-11-08T10:00:00Z',
    },
  };
  const at = (path) => pageLastmod(`https://stephane-lieumont.fr${path}`, content);

  it('is a project page’s own project, in both trees', () => {
    assert.equal(at('/developpeur/ledger'), '2026-11-10');
    assert.equal(at('/en/developer/ledger'), '2026-11-10');
  });

  it('is the newest of a world’s text and the works it lists', () => {
    assert.equal(at('/developpeur'), '2026-11-25');
    assert.equal(at('/en/3d-art'), '2026-11-08');
    assert.equal(at('/en/3d-art/living-room'), '2026-11-08');
  });

  it('is the contact page’s and the legal notice’s own', () => {
    assert.equal(at('/contact'), '2026-11-05');
    assert.equal(at('/en/legal-notice'), '2026-11-03');
  });

  it('moves every page when the header’s settings change after them', () => {
    const later = { ...content, settings: { updatedAt: '2026-12-01T09:00:00Z' } };
    assert.equal(
      pageLastmod('https://stephane-lieumont.fr/developpeur/ledger', later),
      '2026-12-01',
    );
  });
});
