# ADR-0025 — « Publier le site » builds on the VPS, not in GitHub Actions

- **Status**: Accepted
- **Date**: 2026-11-30
- **Amends**: ADR-0021 (its V1.1 paragraph), ADR-0023 (where the trees live)
- **Amended**: 2026-12-01, see « Amendment » (how the builder and the API talk, the CSP swap, the measured memory)

## Context

The public site is prerendered (ADR-0008): a change in the back office reaches visitors only through a new build of both trees. ADR-0021 planned that build for V1.1 as a re-run of the release workflow's site steps, triggered by `workflow_dispatch` from the API with a fine-grained GitHub token stored on the server.

Designing the back office (spec 04 §3c) surfaced what that path costs on every publish: a GitHub token on the VPS, 6 to 8 minutes per publish, a site image per publish in GHCR, and the production environment's manual approval, which a publish would have to bypass. On 2026-11-30 Stéphane chose to build on the VPS instead (« Sur le VPS »), knowing it takes the build's memory on the server.

## Decision

- **A `builder` service on the VPS builds the site on demand.** It runs the same image as CI's site build (Node, the workspace, `apps/web`), with no public port. The API asks it to build over the internal Docker network; it builds from the production API's published content (`CONTENT_API_URL` pointing at the API inside the network), writes both trees, the sitemap and `csp-inline-scripts.conf`, then swaps them in atomically.
- **The trees move out of the site image into a volume.** The site container (ADR-0023's nginx, unchanged otherwise) serves `/srv/site/current`, a symlink. A build writes `/srv/site/releases/<timestamp>`, then repoints `current` in one rename and asks nginx to reload so the new CSP hashes apply. The last three releases are kept for a rollback.
- **One build at a time.** The API records each publication (`queued`, `building`, `live`, `failed` with the end of the build log). A publish during a build is queued, and queued publishes merge into the next build. « En ligne » in the back office means the swap happened, not that the database says published.
- **A version tag still deploys everything** (ADR-0021 steps 1 to 4): the tag's site image carries a first release into the volume, so a code change and a content change never race; a tag deployment waits for a running build.
- **No GitHub token on the server**; ADR-0021's `workflow_dispatch` path is dropped. « Run workflow » in GitHub stays the manual fallback for a full redeploy.

## Consequences

- A publish is live in about 2 to 3 minutes, with its state shown in the back office.
- **The build uses the VPS's CPU and about 2 GB of memory while it runs**, beside the live site, the API and MinIO. If the server lacks the memory, the build fails (state `failed`, the live site untouched) rather than slow the site; the builder gets a memory limit and the lowest CPU priority. The server's memory has to be checked before V1.1 ships.
- The builder image holds the workspace and its dependencies: a larger image to pull on each tag, and a second place where the build must behave as in CI. The e2e suite keeps running in CI on every tag; a publish runs only the build and the prerender's own checks.
- Content changes no longer produce an image: what is live is the volume's `current`, and GHCR holds only code releases. A rollback of content is a version restore in the back office, or repointing `current` to an earlier release.
- ADR-0023's image no longer copies the trees; its nginx config, routing, cache and CSP rules stay as they are, read from the volume.

## Amendment — 2026-12-01, as built (issue #56)

Stéphane approved these refinements before the code was written (« vas y »).

- **The builder asks the API; the API never calls the builder.** Every 5 s the builder posts to `/api/builder/next` and reports to `/api/builder/result`, with a token `deploy.sh` generates on the server (`BUILDER_TOKEN`, never in GitHub). The API needs neither the builder's address nor Docker. The builder listens on no port. Without the token, the routes answer 404, and nginx refuses `/api/builder/` from outside as well. There is one builder, and it asks only when idle: a build still marked running when it asks again died with it (a restart, a kill), and is marked failed at once. The API remembers when the builder last asked, and the back office says « Mise en ligne bloquée » when a request has waited a minute with no builder asking.
- **The CSP never lags the pages.** nginx includes `/srv/site/csp.conf`, outside the release. A swap goes in three steps:
  1. the builder writes the merged hashes of both releases;
  2. `current` moves in one rename;
  3. the builder writes the new hashes alone.
     The site container reloads its own nginx when `csp.conf` changes, and writes what it loaded to `csp.applied`. The builder waits for that before each next step. No container holds the Docker socket.
- **A tag deploy stops the builder.** On SIGTERM the builder finishes the build in hand and then exits, within a 5-minute grace that fits the deploy job. A deploy therefore never races a swap. The site image installs the release it carries only when its version changes, so a plain restart keeps a newer published release. After a site deploy, `deploy.sh` asks for a rebuild: the tag's pages were built in CI minutes earlier, and a redeployed older tag would otherwise bring back old content. `deploy.sh` never rolls back by itself onto a site image that predates the volume. Those images serve from `/srv/site`, which the volume hides, so it stops and asks for a manual rollback.
- **A reviewer's findings, fixed before merge:**
  - **Old tabs keep their chunks.** A tab opened before a swap still loads its lazy chunks: a new release carries the hashed bundle files of the release it replaces, one generation back.
  - **Images are deleted after the rebuild.** A replaced image's files go once the rebuild that drops it is live, not at publish, so the pages still online never lose an image, even when a build fails.
  - **In-place edits rebuild too.** Editing a tool or the text alternative of an image already online asks for a rebuild, as a publish does.
  - **The token stays out of the build.** The build runs without the builder's token in its environment, so a failure log cannot show it.
- **Measured memory, not estimated:**
  - the full build peaks at **1.64 GB**;
  - with 1.2 GB of RAM it is killed, with or without a second CPU;
  - with 2 GB of swap it passes: 35 s on one CPU on a Mac, 42 s end to end in Docker, a few hundred MB swapped.
    The VPS (1 vCPU, 1.9 GB) got a 2 GB swap file with `vm.swappiness=10` the same day. The builder runs at `nice 19` with one build worker.
- **Where no builder runs**, in development and in tests, a publish queues nothing, and the back office says the pages change at the next deploy.

## Alternatives considered

- **GitHub Actions on publish** (ADR-0021's plan): no load on the server and one build path, but a GitHub token on the VPS, 6 to 8 minutes, an image per publish and the approval gate to work around. Stéphane chose the VPS.
- **A Node process rendering the site on request** (SSR): no build at all, but ADR-0008 rejected a live Node server for the public site, and nothing here changes its reasons.
- **Rebuilding only the changed pages**: faster, but Angular's prerender builds the whole app; partial builds would be our own tooling to maintain, for a site of about sixty pages.
