#!/bin/sh
# Entrypoint mobile-back :
# - PAS de `prisma migrate deploy` (le web-back est seul owner des migrations,
#   la DB est partagee). Le mobile-back se contente de generer son client.
set -e

echo "🔍 Waiting for database..."
until nc -z db 5432; do
  echo "⏳ Database is unavailable - sleeping"
  sleep 1
done

echo "✅ Database is up"
echo "🔧 Generating Prisma client..."
pnpm exec prisma generate

echo "🚀 Starting mobile-back..."
exec "$@"
