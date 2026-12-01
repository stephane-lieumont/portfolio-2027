// Builds the builder image and runs one publication through it (ADR-0025),
// as on the VPS: the builder asks for work, builds both trees from a content
// API, swaps the release in the site volume, and the site container serves
// it. The API here is the seeded read routes behind a stand-in for the
// builder routes. Needs `pnpm build:site` first, for the site image.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

const root = join(import.meta.dirname, '..');
const api = join(root, 'apps', 'api');
const ID = `${process.pid}`;
const BUILDER_IMAGE = `portfolio-builder:test-${ID}`;
const SITE_IMAGE = `portfolio-site:test-builder-${ID}`;
const BUILDER = `portfolio-builder-test-${ID}`;
const SITE = `portfolio-site-test-builder-${ID}`;
const VOLUME = `portfolio-site-test-builder-${ID}`;
const TOKEN = 't'.repeat(40);

function docker(...args) {
  const result = spawnSync('docker', args, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`docker ${args[0]}: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

const listening = (server) =>
  new Promise((resolve) => server.listen(0, '0.0.0.0', () => resolve(server.address().port)));

function get(url) {
  return new Promise((resolve, reject) => {
    request(url, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () =>
        resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }),
      );
    })
      .on('error', reject)
      .end();
  });
}

let directory;
let content;
let front;
let sitePort;
const reports = [];
let handedOut = false;

before(async () => {
  docker('build', '-q', '-f', 'apps/web/builder.Dockerfile', '-t', BUILDER_IMAGE, root);
  docker(
    'build',
    '-q',
    '--build-arg',
    'SITE_RELEASE=test',
    '-t',
    SITE_IMAGE,
    join(root, 'apps', 'web'),
  );

  // The seeded read routes, as `pnpm build:site` serves them.
  directory = mkdtempSync(join(tmpdir(), 'portfolio-builder-'));
  const probe = createServer();
  const port = await listening(probe);
  probe.close();
  const env = {
    ...process.env,
    DATABASE_FILE: join(directory, 'content.sqlite'),
    HOST: '127.0.0.1',
    PORT: String(port),
  };
  const seeded = spawnSync(process.execPath, ['src/scripts/seed-content.ts'], { cwd: api, env });
  assert.equal(seeded.status, 0, `seeding the content API failed: ${seeded.stderr}`);
  content = spawn(process.execPath, ['src/content-server.ts'], {
    cwd: api,
    env,
    stdio: 'inherit',
  });
  const contentUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20_000;
  while (!(await get(`${contentUrl}/api/tools`).catch(() => null))) {
    if (Date.now() > deadline) throw new Error('the content API did not start');
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  // The builder routes stand in for the API's: one publication, then nothing.
  front = createServer((req, res) => {
    const forBuilder = req.url.startsWith('/api/builder/');
    if (forBuilder && req.headers.authorization !== `Bearer ${TOKEN}`) {
      return res.writeHead(404).end();
    }
    if (req.url === '/api/builder/next') {
      if (handedOut) return res.writeHead(204).end();
      handedOut = true;
      return res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":1}');
    }
    if (req.url === '/api/builder/result') {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        reports.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        res.writeHead(204).end();
      });
      return undefined;
    }
    req.pipe(
      request(
        `${contentUrl}${req.url}`,
        { method: req.method, headers: req.headers },
        (upstream) => {
          res.writeHead(upstream.statusCode, upstream.headers);
          upstream.pipe(res);
        },
      ),
    );
    return undefined;
  });
  const frontPort = await listening(front);

  const probeSite = createServer();
  sitePort = await listening(probeSite);
  probeSite.close();
  docker(
    'run',
    '-d',
    '--name',
    SITE,
    '--read-only',
    '--tmpfs',
    '/tmp',
    '-v',
    `${VOLUME}:/srv/site`,
    '-p',
    `127.0.0.1:${sitePort}:8080`,
    SITE_IMAGE,
  );
  docker(
    'run',
    '-d',
    '--name',
    BUILDER,
    '--add-host=host.docker.internal:host-gateway',
    '-e',
    `CONTENT_API_URL=http://host.docker.internal:${frontPort}`,
    '-e',
    `BUILDER_TOKEN=${TOKEN}`,
    '-v',
    `${VOLUME}:/srv/site`,
    BUILDER_IMAGE,
  );
});

after(async () => {
  for (const name of [BUILDER, SITE]) spawnSync('docker', ['rm', '-f', name]);
  spawnSync('docker', ['volume', 'rm', '-f', VOLUME]);
  spawnSync('docker', ['rmi', '-f', BUILDER_IMAGE, SITE_IMAGE]);
  front?.close();
  if (content && content.exitCode === null) {
    const exited = once(content, 'exit');
    content.kill();
    await exited;
  }
  if (directory) rmSync(directory, { recursive: true, force: true });
});

describe('a publication through the builder image', () => {
  it('builds both trees and the site serves them, the image’s release kept for a rollback', async () => {
    const deadline = Date.now() + 8 * 60_000;
    while (reports.length === 0) {
      if (Date.now() > deadline) {
        throw new Error(`no report from the builder: ${docker('logs', BUILDER)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    const [report] = reports;
    assert.equal(report.ok, true, report.log);
    assert.match(report.release, /^\d{8}-\d{6}$/);

    const serving = docker('exec', SITE, 'readlink', '/srv/site/current');
    assert.equal(serving, `releases/${report.release}`);
    assert.deepEqual(docker('exec', SITE, 'ls', '/srv/site/releases').split('\n').sort(), [
      report.release,
      'image-test',
    ]);
    for (const path of ['/developpeur', '/en/3d-art', '/developpeur/ledger']) {
      assert.equal((await get(`http://127.0.0.1:${sitePort}${path}`)).status, 200, path);
    }
  });

  it('stops at once when it has nothing to do, as a deploy asks it to', () => {
    const started = Date.now();
    docker('stop', '-t', '30', BUILDER);
    assert.ok(Date.now() - started < 10_000);
    assert.equal(docker('inspect', '-f', '{{.State.ExitCode}}', BUILDER), '0');
  });
});
