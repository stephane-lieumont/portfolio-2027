# The site image (ADR-0021, ADR-0025): nginx, and the two prerendered trees
# of this version as its first release. Nothing is built here; CI runs
# `pnpm build:site` first, then builds with apps/web as the context:
#   docker build --build-arg SITE_RELEASE=v1.2.0 -t portfolio-site apps/web
# The pages are served from the site volume at /srv/site, which the builder
# also writes after « Publier le site »; see nginx/site-start.sh.
FROM nginxinc/nginx-unprivileged:1.30.6-alpine3.24

ARG SITE_RELEASE=local
ENV SITE_RELEASE=$SITE_RELEASE
# Tells deploy.sh this image serves its pages from the site volume: an older
# one would have them hidden by it, so it is never rolled back to with it.
LABEL org.portfolio.site-volume="1"

COPY nginx/nginx.conf /etc/nginx/nginx.conf
COPY --chmod=755 nginx/site-start.sh /usr/local/bin/site-start.sh
COPY dist/web/nginx/csp-inline-scripts.conf /opt/release/csp.conf
COPY dist/web/browser /opt/release/browser

USER root
RUN mkdir -p /srv/site && chown 101:101 /srv/site
USER 101

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
ENTRYPOINT ["/usr/local/bin/site-start.sh"]
