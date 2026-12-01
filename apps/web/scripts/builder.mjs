// The builder on the VPS (ADR-0025): asks the API for a rebuild, builds both
// trees from the published content, and swaps them in under the site's nginx.
//
// The site volume, shared with the site container (apps/web/nginx/site-start.sh):
//   releases/<name>/browser      a build's two trees
//   releases/<name>/csp.conf     their inline-script hashes
//   current -> releases/<name>   what nginx serves
//   csp.conf                     what nginx includes
//   csp.applied                  the SHA-256 of the csp.conf nginx last loaded
//
//   node scripts/builder.mjs     CONTENT_API_URL, BUILDER_TOKEN, SITE_ROOT
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cp,
  mkdir,
  readFile,
  readdir,
  readlink,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mergeCspConfs } from './csp-hashes.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
export const KEPT_RELEASES = 3;
const POLL_MS = 5_000;
const LOG_TAIL = 8_000;

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A release's name: when it was built, sortable. */
export function releaseName(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
}

/** Resolves once nginx has loaded this csp.conf; the site container writes csp.applied. */
export async function waitApplied(site, conf, timeoutMs = 30_000) {
  const expected = sha256(conf);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const applied = await readFile(join(site, 'csp.applied'), 'utf8').catch(() => '');
    if (applied.trim() === expected) return;
    await pause(250);
  }
  throw new Error('nginx did not load the new inline-script hashes in time');
}

async function writeAtomically(path, content) {
  await writeFile(`${path}.tmp`, content);
  await rename(`${path}.tmp`, path);
}

/** Copies a build's output into the volume as a new release, not yet served. */
export async function installRelease(site, dist, name) {
  const release = join(site, 'releases', name);
  const staging = join(site, 'releases', `.${name}`);
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  await cp(join(dist, 'browser'), join(staging, 'browser'), { recursive: true });
  await cp(join(dist, 'nginx', 'csp-inline-scripts.conf'), join(staging, 'csp.conf'));
  await rename(staging, release);
  return release;
}

/**
 * Serves a release with no page left without its policy: nginx first allows
 * both releases' inline scripts, then `current` moves in one rename, then
 * the old hashes go.
 */
export async function activateRelease(site, name, wait = waitApplied) {
  const next = await readFile(join(site, 'releases', name, 'csp.conf'), 'utf8');
  const live = await readFile(join(site, 'csp.conf'), 'utf8').catch(() => '');
  const both = mergeCspConfs(live, next);
  await writeAtomically(join(site, 'csp.conf'), both);
  await wait(site, both);

  await rm(join(site, 'current.tmp'), { force: true });
  await symlink(join('releases', name), join(site, 'current.tmp'));
  await rename(join(site, 'current.tmp'), join(site, 'current'));

  // The release is live: if nginx is slow to drop the old hashes, it only
  // allows a little more for a while, so this wait does not fail the build.
  await writeAtomically(join(site, 'csp.conf'), next);
  await wait(site, next).catch(() => {});
}

/** Keeps the newest releases for a rollback, and never the one being served. */
export async function pruneReleases(site, keep = KEPT_RELEASES) {
  const releases = join(site, 'releases');
  const names = (await readdir(releases)).filter((name) => !name.startsWith('.'));
  const dated = await Promise.all(
    names.map(async (name) => ({ name, at: (await stat(join(releases, name))).mtimeMs })),
  );
  dated.sort((a, b) => b.at - a.at);
  const current = await readlink(join(site, 'current')).catch(() => '');
  for (const { name } of dated.slice(keep)) {
    if (join('releases', name) !== current) {
      await rm(join(releases, name), { recursive: true, force: true });
    }
  }
}

/** Builds both trees at low priority, one worker: the live site keeps the CPU (ADR-0025). */
function build(env) {
  return new Promise((resolve) => {
    let output = '';
    // npm runs the package's script with its node_modules/.bin, and the
    // builder image needs no package manager of its own for it.
    const child = spawn('nice', ['-n', '19', 'npm', 'run', '--silent', 'build'], {
      cwd: WEB,
      env: { ...process.env, ...env, CONTENT_API_REQUIRED: '1', NG_BUILD_MAX_WORKERS: '1' },
    });
    const keep = (chunk) => {
      output = (output + chunk.toString()).slice(-LOG_TAIL);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('close', (code) => resolve({ ok: code === 0, log: output }));
  });
}

async function main() {
  const api = (process.env.CONTENT_API_URL ?? '').replace(/\/$/, '');
  const token = process.env.BUILDER_TOKEN ?? '';
  const site = process.env.SITE_ROOT ?? '/srv/site';
  if (!api || token.length < 32) throw new Error('CONTENT_API_URL and BUILDER_TOKEN are required');
  const call = (path, body) =>
    fetch(`${api}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(10_000),
    });

  // A deploy stops the builder: it finishes the build in hand, then leaves.
  let stopping = false;
  process.on('SIGTERM', () => {
    stopping = true;
  });

  console.log(`builder: waiting for publications from ${api}`);
  while (!stopping) {
    const response = await call('/api/builder/next').catch((error) => {
      console.error(`builder: ${error.message}`);
      return null;
    });
    if (response?.status !== 200) {
      await pause(POLL_MS);
      continue;
    }
    const { id } = await response.json();
    console.log(`builder: publication ${id}, building`);
    const name = releaseName();
    let report;
    const result = await build({ CONTENT_API_URL: api });
    if (result.ok) {
      try {
        await installRelease(site, join(WEB, 'dist', 'web'), name);
        await activateRelease(site, name);
        await pruneReleases(site);
        report = { id, ok: true, release: name };
      } catch (error) {
        report = { id, ok: false, log: `${result.log}\n${error.message}`.slice(-LOG_TAIL) };
      }
    } else {
      report = { id, ok: false, log: result.log };
    }
    console.log(`builder: publication ${id} ${report.ok ? `live as ${name}` : 'failed'}`);
    await call('/api/builder/result', report).catch((error) =>
      console.error(`builder: could not report publication ${id}: ${error.message}`),
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
