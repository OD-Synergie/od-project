#!/bin/sh
set -e

echo "🔍 Waiting for database..."
until nc -z db 5432; do
  echo "⏳ Database is unavailable - sleeping"
  sleep 1
done

echo "✅ Database is up - executing command"
echo "🔧 Generating Prisma client..."
pnpm prisma generate

echo "🔧 Running migrations..."
pnpm prisma migrate deploy

echo "🚀 Starting application..."
exec "$@"

