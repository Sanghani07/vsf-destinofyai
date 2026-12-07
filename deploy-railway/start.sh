#!/bin/sh
# Copy the uploads that shipped with the image into the volume (never overwrites).
mkdir -p /app/server/public/uploads/tmp
cp -Rn /app/uploads-seed/. /app/server/public/uploads/ 2>/dev/null || true
node /app/import-db.mjs || echo "snapshot import failed"
node /app/reset-admin.mjs || echo "reset-admin failed"
exec node src/server.js
