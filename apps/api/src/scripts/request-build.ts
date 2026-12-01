/**
 * Asks the builder for a rebuild, run by deploy.sh once a site version is
 * live (ADR-0025): that version's pages were built in CI, minutes before,
 * and a publish since, or a redeploy of an older tag, would otherwise leave
 * the site behind the published content until the next publish.
 *
 *   node src/scripts/request-build.ts
 */
import { loadConfig } from '../config.ts';
import { openDatabase } from '../db/open-database.ts';
import { requestBuild } from '../db/publications/publications.ts';

const { DATABASE_FILE } = loadConfig();
const database = openDatabase(DATABASE_FILE);
try {
  requestBuild(database.db, Date.now());
  console.log('request-build: the site will be rebuilt from the published content');
} finally {
  database.close();
}
