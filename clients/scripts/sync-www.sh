#!/usr/bin/env bash
# Sync the built web frontend into clients/www so the PC / Android / iOS
# shells bundle exactly what the Muse Space serves.
#
# The frontend depends on @hatch/space-sdk (a Muse-local package), so CI
# cannot rebuild it from source; the prebuilt bundle is committed instead.
# After changing client/src, rebuild the Space (or run `bun run build:client`)
# and re-run this script, then commit clients/www.
set -euo pipefail
cd "$(dirname "$0")/../.."

if [ ! -f client/dist/index.html ]; then
  echo "client/dist/index.html not found — build the client first (bun run build:client)" >&2
  exit 1
fi

rm -rf clients/www
mkdir -p clients/www
cp -R client/dist/. clients/www/
echo "clients/www synced from client/dist:"
find clients/www -type f | sort
