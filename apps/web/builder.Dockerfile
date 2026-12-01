# The builder (ADR-0025): rebuilds the site on the VPS after « Publier le
# site », from the production API, and swaps the release in the site volume.
# Built by CI with the repository as the context:
#   docker build -f apps/web/builder.Dockerfile -t portfolio-builder .
FROM node:22.23.2-bookworm AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/web/package.json apps/web/
COPY packages/shared-types/package.json packages/shared-types/
RUN pnpm install --frozen-lockfile --filter @portfolio/web...

FROM node:22.23.2-bookworm-slim
WORKDIR /app
COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared-types packages/shared-types
# The build reads how the API resolves content (apps/web/scripts/content.mjs).
COPY apps/api/src/lib apps/api/src/lib
COPY apps/web apps/web
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=deps /app/packages/shared-types/node_modules ./packages/shared-types/node_modules

# The site container runs as 101 too: both write the site volume.
RUN mkdir -p /srv/site && chown -R 101:101 /app/apps/web /srv/site
USER 101
ENV SITE_ROOT=/srv/site
ENTRYPOINT ["node", "apps/web/scripts/builder.mjs"]
