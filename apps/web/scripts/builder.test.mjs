import assert from 'node:assert/strict';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rm,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  activateRelease,
  installRelease,
  pruneReleases,
  releaseName,
  waitApplied,
} from './builder.mjs';
import { cspInlineScriptsConf } from './csp-hashes.mjs';

let root;
let site;

const conf = (hash) => cspInlineScriptsConf([{ scripts: [`'sha256-${hash}'`], handlers: [] }]);

async function fakeBuild(name, hash, page = name) {
  const dist = join(root, `dist-${name}`);
  await mkdir(join(dist, 'browser'), { recursive: true });
  await mkdir(join(dist, 'nginx'), { recursive: true });
  await writeFile(join(dist, 'browser', 'index.html'), page);
  await writeFile(join(dist, 'nginx', 'csp-inline-scripts.conf'), conf(hash));
  return installRelease(site, dist, name);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'portfolio-builder-'));
  site = join(root, 'site');
  await mkdir(join(site, 'releases'), { recursive: true });
});

afterEach(() => rm(root, { recursive: true, force: true }));

describe('a release', () => {
  it('is named by when it was built, so names sort by age', () => {
    assert.equal(releaseName(new Date('2026-12-01T18:05:09.123Z')), '20261201-180509');
  });

  it('is copied whole into the volume, not served until activated', async () => {
    await fakeBuild('r1', 'a');
    assert.equal(
      await readFile(join(site, 'releases', 'r1', 'browser', 'index.html'), 'utf8'),
      'r1',
    );
    assert.equal(await readFile(join(site, 'releases', 'r1', 'csp.conf'), 'utf8'), conf('a'));
    await assert.rejects(readlink(join(site, 'current')));
  });
});

describe('activating a release', () => {
  it('allows both releases’ scripts before the pages change, then only the new ones', async () => {
    await fakeBuild('r1', 'a');
    await activateRelease(site, 'r1', async () => {});
    await fakeBuild('r2', 'b');

    const seen = [];
    await activateRelease(site, 'r2', async (dir, loaded) => {
      seen.push({ loaded, serving: await readlink(join(dir, 'current')) });
    });

    assert.match(seen[0].loaded, /'sha256-a'/);
    assert.match(seen[0].loaded, /'sha256-b'/);
    assert.equal(seen[0].serving, join('releases', 'r1'));
    assert.equal(seen[1].loaded, conf('b'));
    assert.equal(seen[1].serving, join('releases', 'r2'));
    assert.equal(await readFile(join(site, 'csp.conf'), 'utf8'), conf('b'));
  });

  it('leaves the live release alone when nginx does not take the merged hashes', async () => {
    await fakeBuild('r1', 'a');
    await activateRelease(site, 'r1', async () => {});
    await fakeBuild('r2', 'b');
    await assert.rejects(
      activateRelease(site, 'r2', async () => {
        throw new Error('nginx did not reload');
      }),
    );
    assert.equal(await readlink(join(site, 'current')), join('releases', 'r1'));
  });

  it('waits for the site container to say which csp.conf nginx loaded', async () => {
    const loaded = conf('a');
    setTimeout(async () => {
      const { createHash } = await import('node:crypto');
      await writeFile(
        join(site, 'csp.applied'),
        `${createHash('sha256').update(loaded).digest('hex')}\n`,
      );
    }, 100);
    await waitApplied(site, loaded, 2_000);
    await assert.rejects(waitApplied(site, conf('other'), 300), /did not load/);
  });
});

describe('the releases kept', () => {
  it('are the newest three, and never the one being served', async () => {
    for (const [index, name] of ['r1', 'r2', 'r3', 'r4', 'r5'].entries()) {
      await fakeBuild(name, name);
      const at = new Date(Date.UTC(2026, 11, 1, 12, index));
      await utimes(join(site, 'releases', name), at, at);
    }
    // A rollback serves an old release: pruning keeps it.
    await activateRelease(site, 'r1', async () => {});
    await pruneReleases(site);
    assert.deepEqual((await readdir(join(site, 'releases'))).sort(), ['r1', 'r3', 'r4', 'r5']);
  });
});

describe('a tab opened before a swap', () => {
  it('still finds its lazy chunks in the new release', async () => {
    await fakeBuild('r1', 'a');
    await writeFile(join(site, 'releases', 'r1', 'browser', 'chunk-OLDhash1.js'), 'old');
    // As if r1's own build had made it.
    await writeFile(join(site, 'releases', 'r1', 'assets.txt'), 'chunk-OLDhash1.js\n');
    await writeFile(join(site, 'releases', 'r1', 'browser', 'robots.txt'), 'old robots');
    await activateRelease(site, 'r1', async () => {});

    const dist = join(root, 'dist-r2');
    await mkdir(join(dist, 'browser'), { recursive: true });
    await mkdir(join(dist, 'nginx'), { recursive: true });
    await writeFile(join(dist, 'browser', 'chunk-NEWhash2.js'), 'new');
    await writeFile(join(dist, 'browser', 'robots.txt'), 'new robots');
    await writeFile(join(dist, 'nginx', 'csp-inline-scripts.conf'), conf('b'));
    await installRelease(site, dist, 'r2');

    const browser = join(site, 'releases', 'r2', 'browser');
    assert.equal(await readFile(join(browser, 'chunk-OLDhash1.js'), 'utf8'), 'old');
    assert.equal(await readFile(join(browser, 'chunk-NEWhash2.js'), 'utf8'), 'new');
    // Only hashed bundles carry over: everything else is the new build's.
    assert.equal(await readFile(join(browser, 'robots.txt'), 'utf8'), 'new robots');
  });
});

describe('pruning', () => {
  it('removes a staging copy a killed builder left behind', async () => {
    await fakeBuild('r1', 'a');
    await activateRelease(site, 'r1', async () => {});
    await mkdir(join(site, 'releases', '.r2', 'browser'), { recursive: true });
    await pruneReleases(site);
    assert.deepEqual(await readdir(join(site, 'releases')), ['r1']);
  });
});

describe('chunks carried over', () => {
  it('go back one release only, so they do not pile up', async () => {
    const release = async (name, chunk) => {
      const dist = join(root, `dist-${name}`);
      await mkdir(join(dist, 'browser'), { recursive: true });
      await mkdir(join(dist, 'nginx'), { recursive: true });
      await writeFile(join(dist, 'browser', chunk), name);
      await writeFile(join(dist, 'nginx', 'csp-inline-scripts.conf'), conf(name));
      await installRelease(site, dist, name);
      await activateRelease(site, name, async () => {});
    };
    await release('r1', 'chunk-AAAAAAAA.js');
    await release('r2', 'chunk-BBBBBBBB.js');
    await release('r3', 'chunk-CCCCCCCC.js');
    const files = (await readdir(join(site, 'releases', 'r3', 'browser'))).sort();
    assert.deepEqual(files, ['chunk-BBBBBBBB.js', 'chunk-CCCCCCCC.js']);
  });
});
