// Writes sitemap.xml and robots.txt at the root of the build, once for both
// trees: crawlers read them from the site's root only, so the English tree
// gets no copy of its own.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ARTWORKS,
  CONTACT_PAGE,
  LEGAL_PAGE,
  PROJECTS,
  SITE_SETTINGS,
  WORK_UPDATES,
  WORLD_PAGES,
} from '../src/app/core/data/content/content.generated.ts';
import { pageLastmod, robotsTxt, sitemapEntry, sitemapXml } from './seo-files.mjs';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'web');
const browser = join(dist, 'browser');

const { routes } = JSON.parse(await readFile(join(dist, 'prerendered-routes.json'), 'utf8'));

const content = {
  projects: PROJECTS,
  artworks: ARTWORKS,
  worldPages: WORLD_PAGES,
  settings: SITE_SETTINGS,
  contact: CONTACT_PAGE,
  legal: LEGAL_PAGE,
  workUpdates: WORK_UPDATES,
};
const entries = [];
for (const route of Object.keys(routes)) {
  const entry = sitemapEntry(await readFile(join(browser, route, 'index.html'), 'utf8'));
  if (entry) entries.push({ ...entry, lastmod: pageLastmod(entry.loc, content) });
}

await writeFile(join(browser, 'sitemap.xml'), sitemapXml(entries));
await writeFile(join(browser, 'robots.txt'), robotsTxt());
const newest = entries
  .map((entry) => entry.lastmod)
  .sort()
  .at(-1);
console.log(
  `sitemap.xml: ${entries.length} pages, dated by their content (newest ${newest}); robots.txt`,
);
