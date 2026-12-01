#!/bin/sh
# Starts the site container (ADR-0025). The pages live in the site volume,
# shared with the builder (apps/web/scripts/builder.mjs lays it out):
#   1. a new image version installs the release it carries and serves it;
#   2. nginx starts, including the volume's csp.conf;
#   3. a watcher reloads nginx whenever csp.conf changes, and writes the
#      SHA-256 of what it loaded to csp.applied, which the builder waits for.
set -eu

SITE=/srv/site
IMAGE_RELEASE="image-${SITE_RELEASE:?SITE_RELEASE missing}"

if [ "$(cat "$SITE/image-release" 2>/dev/null)" != "$SITE_RELEASE" ] || [ ! -e "$SITE/current" ]; then
  mkdir -p "$SITE/releases"
  rm -rf "$SITE/releases/.$IMAGE_RELEASE" "$SITE/releases/$IMAGE_RELEASE"
  cp -R /opt/release "$SITE/releases/.$IMAGE_RELEASE"
  mv "$SITE/releases/.$IMAGE_RELEASE" "$SITE/releases/$IMAGE_RELEASE"
  # nginx is not running yet: no page can be served between these two lines.
  cp "$SITE/releases/$IMAGE_RELEASE/csp.conf" "$SITE/csp.conf"
  ln -sfn "releases/$IMAGE_RELEASE" "$SITE/current"
  echo "$SITE_RELEASE" > "$SITE/image-release"
  echo "site-start: serving $IMAGE_RELEASE"
fi

# Never exits: a failed step is logged and tried again the next second,
# since every later publish waits on this loop.
watch_csp() {
  set +e
  applied=""
  refused=""
  while :; do
    current=$(sha256sum "$SITE/csp.conf" 2>/dev/null | cut -d' ' -f1)
    if [ -n "$current" ] && [ "$current" != "$applied" ] && [ "$current" != "$refused" ]; then
      if [ -z "$applied" ] || { nginx -t -q && nginx -s reload; }; then
        # The signal returns at once; the new workers take a moment to start.
        [ -n "$applied" ] && sleep 1
        if echo "$current" > "$SITE/csp.applied"; then
          [ -n "$applied" ] && echo "site-start: inline-script hashes reloaded"
          applied=$current
        else
          echo "site-start: could not write csp.applied" >&2
        fi
      else
        # Tried again only once the builder writes another csp.conf.
        refused=$current
        echo "site-start: nginx refused the new csp.conf" >&2
      fi
    fi
    sleep 1
  done
}
watch_csp &

exec /docker-entrypoint.sh nginx -g 'daemon off;'
