#!/bin/sh
# Container start-up: apply migrations, seed (safe to repeat), then run the API.
set -e

echo "[entrypoint] Applying database migrations..."
node node_modules/node-pg-migrate/bin/node-pg-migrate.js up -m migrations

echo "[entrypoint] Seeding the database..."
node dist/seed.js

echo "[entrypoint] Starting the API server..."
exec node dist/server.js
