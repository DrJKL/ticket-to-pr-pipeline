#!/bin/sh
set -e

corepack enable && corepack prepare pnpm@9.15.0 --activate

# Install deps if node_modules is missing (first run with volume mount)
if [ ! -d "node_modules" ]; then
  pnpm install --frozen-lockfile
fi

exec pnpm --filter "@pipeline/${APP_NAME}" dev
