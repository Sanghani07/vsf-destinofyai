#!/bin/zsh
# Redeploys the current code to Railway (project "destinofy", service "destinofy-app").
# Rebuild the websites first if the client changed:
#   (cd client && npx vite build --mode railway --outDir dist-railway && npx vite build --mode visitor --outDir dist-visitor-railway)
# dist-railway is the hosted build: its plain link opens the event home page.
# The online database and uploaded files are NOT touched...
#
#   ./deploy-railway/redeploy.sh --with-data
# ...unless --with-data is given: then the ONLINE DATABASE IS WIPED and replaced
# with a copy of the local one, and local uploads are added to the online ones.
set -e
cd "${0:A:h}/.."
B=$(mktemp -d)
cp package.json package-lock.json .npmrc deploy-railway/{Dockerfile,start.sh,import-db.mjs,reset-admin.mjs,.dockerignore} "$B/"
mkdir -p "$B/client" && cp client/package.json "$B/client/" && rsync -a --exclude face-models client/dist-railway/ "$B/client/dist/" && rsync -a client/dist-visitor-railway/ "$B/client/dist-visitor/"
rsync -a --exclude node_modules --exclude src --exclude tsconfig.json shared "$B/"
rsync -a --exclude node_modules --exclude '.env' --exclude '.env.*' --exclude tests --exclude 'public/uploads' --exclude Dockerfile --exclude .dockerignore server "$B/"
mkdir -p "$B/uploads-seed" "$B/server/public/uploads" "$B/seed-db"
if [ "${1:-}" = "--with-data" ]; then
  echo "Exporting the local database…"
  (cd server && node ../deploy-railway/export-db.mjs "$(grep '^MONGODB_URI=' .env | cut -d= -f2- | tr -d '\r')" "$B/seed-db/dump.json")
  rsync -a --exclude tmp server/public/uploads/ "$B/uploads-seed/"
fi
cd "$B" && ~/.local/railway-cli/node_modules/.bin/railway link --project destinofy --service destinofy-app --environment production >/dev/null
~/.local/railway-cli/node_modules/.bin/railway up --service destinofy-app --ci
