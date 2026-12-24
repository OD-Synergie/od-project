# Build context : ROOT du monorepo (cf. docker-compose.yml `context: .`)
# Référencé via `dockerfile: apps/web-front/Dockerfile`.
# Raison : pnpm catalogs nécessite l'accès à pnpm-workspace.yaml (racine) et la
# dep workspace `@od-project/shared` doit être résolvable.
#
# Stages : development (hot reload Next, base de l'override E2E) et production (image
# standalone optimisée, serveur Node autonome).

# ==============================================
# Stage 1: Base
# ==============================================
FROM node:24.22.1-alpine AS base
WORKDIR /app
# pnpm via corepack : la version est celle du champ `packageManager` du package.json racine
# (source unique, mise à jour par Dependabot) — plus d'épinglage séparé ici.
RUN corepack enable

# ==============================================
# Stage 2: Dependencies (résolution monorepo)
# ==============================================
FROM base AS dependencies
COPY pnpm-workspace.yaml ./
COPY pnpm-lock.yaml* ./
COPY package.json ./
COPY apps/web-front/package.json apps/web-front/
COPY packages/shared/ packages/shared/
WORKDIR /app/apps/web-front
RUN pnpm install --frozen-lockfile

# ==============================================
# Stage 3: Development (Next hot reload)
# ==============================================
FROM dependencies AS development
# Pré-créer .next AVANT le chown : le volume anonyme (cf. docker-compose) hérite
# alors de l'ownership node:node. Sinon Docker l'initialise root-owned et Next
# échoue à écrire (EACCES sur mkdir .next/dev) car le conteneur tourne en `node`.
RUN mkdir -p /app/apps/web-front/.next && chown -R node:node /app || true
USER node
WORKDIR /app/apps/web-front
EXPOSE 3002
CMD ["pnpm", "dev"]

# ==============================================
# Stage 4: Builder (next build → output: 'standalone')
# ==============================================
FROM dependencies AS builder
# `@od-project/shared` est résolu via son entrée package (dist) puis transpilé
# par Next (transpilePackages) → on build son dist d'abord.
RUN cd /app/packages/shared && pnpm install --frozen-lockfile && pnpm build
# Code applicatif uniquement (le .dockerignore exclut node_modules/.next de
# l'hôte → on ne masque pas les deps alpine installées au stage dependencies).
COPY apps/web-front/ ./
RUN pnpm build

# ==============================================
# Stage 5: Production (runner standalone minimal)
# ==============================================
# `output: 'standalone'` produit un serveur Node autonome. On ne copie QUE :
#   - .next/standalone : server.js + node_modules tracé + packages workspace
#   - .next/static     : assets hashés (non inclus dans standalone)
#   - public/          : absent ici → non copié
# `outputFileTracingRoot` = racine monorepo, donc l'arbo standalone est préfixée
# par apps/web-front/ (d'où le chemin du server.js ci-dessous).
FROM node:24.22.1-alpine AS production
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3002
ENV HOSTNAME=0.0.0.0
COPY --from=builder /app/apps/web-front/.next/standalone ./
COPY --from=builder /app/apps/web-front/.next/static ./apps/web-front/.next/static
# Le serveur peut écrire dans .next/cache (fetch cache) → propriété node.
RUN mkdir -p /app/apps/web-front/.next/cache \
    && chown -R node:node /app/apps/web-front/.next
USER node
EXPOSE 3002
CMD ["node", "apps/web-front/server.js"]
