// sitemap.xml and robots.txt, written from the pages the build prerendered.
// A page is listed when it says it is indexable: a canonical address and no
// noindex. Its alternates are the hreflang links it carries, so the sitemap
// can never disagree with the pages themselves.
import { JSDOM } from 'jsdom';

import { SECTIONS, SITE_ORIGIN } from '../src/app/core/i18n/site-paths.ts';

export const SITEMAP_URL = `${SITE_ORIGIN}/sitemap.xml`;

/** A page's sitemap entry, or null when it is not to be indexed. */
export function sitemapEntry(html) {
  const { head } = new JSDOM(html).window.document;
  const robots = head.querySelector('meta[name="robots"]')?.getAttribute('content') ?? '';
  const loc = head.querySelector('link[rel="canonical"]')?.getAttribute('href');
  if (!loc || /noindex/i.test(robots)) return null;
  const alternates = Array.from(
    head.querySelectorAll('link[rel="alternate"][hreflang]'),
    (link) => ({ hreflang: link.getAttribute('hreflang'), href: link.getAttribute('href') }),
  );
  return { loc, alternates };
}

const escape = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * When a page last changed, by what it shows (Stéphane, 2026-11-15), not by
 * the build, which runs on every publish: a project page by its project, a
 * world by its own text and every work it lists, contact and the legal
 * notice by theirs, every page by the site settings its header carries.
 * The day, as most crawlers read it.
 */
export function pageLastmod(loc, content) {
  const { projects, artworks, worldPages, settings, contact, legal, workUpdates } = content;
  const segments = new URL(loc).pathname.split('/').filter(Boolean);
  const locale = segments[0] === 'en' ? 'en' : 'fr';
  const [section, slug] = locale === 'en' ? segments.slice(1) : segments;
  const dates = [settings.updatedAt];
  for (const [world, works] of [
    ['dev', projects],
    ['cgi', artworks],
  ]) {
    if (section !== SECTIONS[world][locale]) continue;
    if (slug) {
      const work = works.find((candidate) => candidate.slug[locale] === slug);
      if (work) dates.push(workUpdates[work.id]);
    } else {
      dates.push(worldPages[world].updatedAt, ...works.map((work) => workUpdates[work.id]));
    }
  }
  if (section === SECTIONS.contact[locale]) dates.push(contact.updatedAt);
  if (section === SECTIONS.legal[locale]) dates.push(legal.updatedAt);
  return dates.filter(Boolean).sort().at(-1).slice(0, 10);
}

/** The sitemap, its entries in address order, each dated by its page. */
export function sitemapXml(entries) {
  const urls = [...entries]
    .sort((a, b) => a.loc.localeCompare(b.loc))
    .map(({ loc, lastmod, alternates }) =>
      [
        '  <url>',
        `    <loc>${escape(loc)}</loc>`,
        `    <lastmod>${lastmod}</lastmod>`,
        ...alternates.map(
          ({ hreflang, href }) =>
            `    <xhtml:link rel="alternate" hreflang="${escape(hreflang)}" href="${escape(href)}"/>`,
        ),
        '  </url>',
      ].join('\n'),
    );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

/**
 * Everything may be crawled. Nothing is disallowed by path: a Disallow line
 * would publish the address of what it hides (the back office keeps itself
 * out of the index with noindex instead).
 */
export function robotsTxt() {
  return ['User-agent: *', 'Allow: /', '', `Sitemap: ${SITEMAP_URL}`, ''].join('\n');
}
