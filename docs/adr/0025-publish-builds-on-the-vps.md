# ADR-0025 — « Publier le site » builds on the VPS, not in GitHub Actions

- **Status**: Accepted
- **Date**: 2026-11-30
- **Amends**: ADR-0021 (its V1.1 paragraph), ADR-0023 (where the trees live)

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

## Alternatives considered

- **GitHub Actions on publish** (ADR-0021's plan): no load on the server and one build path, but a GitHub token on the VPS, 6 to 8 minutes, an image per publish and the approval gate to work around. Stéphane chose the VPS.
- **A Node process rendering the site on request** (SSR): no build at all, but ADR-0008 rejected a live Node server for the public site, and nothing here changes its reasons.
- **Rebuilding only the changed pages**: faster, but Angular's prerender builds the whole app; partial builds would be our own tooling to maintain, for a site of about sixty pages.
