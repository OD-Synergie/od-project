# Build context : ROOT du monorepo (cf. docker-compose.yml `context: .`)
# Le Dockerfile doit être référencé via `dockerfile: apps/web-back/Dockerfile`.
# Raison : pnpm catalogs nécessite l'accès à pnpm-workspace.yaml qui est à la racine,
# et la dep workspace `@od-project/shared` doit être résolvable.

# ==============================================
# Stage 1: Base
# ==============================================
FROM node:24.22.1-alpine AS base
RUN apk add --no-cache bash build-base openssl
WORKDIR /usr/src/app
# pnpm via corepack : la version est celle du champ `packageManager` du package.json racine
# (source unique, mise à jour par Dependabot).
RUN corepack enable

# ==============================================
# Stage 2: Dependencies (résolution monorepo)
# ==============================================
FROM base AS dependencies
# Fichiers de gestion de deps du monorepo
COPY pnpm-workspace.yaml ./
COPY pnpm-lock.yaml* ./
COPY package.json ./
# Manifests des workspaces référencés (cf. `package.json` de l'app et de chaque package)
COPY apps/web-back/package.json apps/web-back/
COPY packages/shared/ packages/shared/
COPY packages/db-schema/ packages/db-schema/
COPY packages/encryption/ packages/encryption/
COPY packages/nest-common/ packages/nest-common/
COPY packages/nest-mailer/ packages/nest-mailer/
COPY packages/nest-outbox/ packages/nest-outbox/
COPY packages/nest-email-verification/ packages/nest-email-verification/
COPY packages/nest-users/ packages/nest-users/
COPY packages/nest-password-reset/ packages/nest-password-reset/
COPY packages/nest-login-recovery/ packages/nest-login-recovery/
COPY packages/nest-two-factor/ packages/nest-two-factor/
COPY packages/nest-audit/ packages/nest-audit/
COPY packages/nest-auth/ packages/nest-auth/
COPY packages/reencryption/ packages/reencryption/
# Install dans le contexte du workspace web-back
WORKDIR /usr/src/app/apps/web-back
RUN pnpm install --frozen-lockfile
# Client Prisma (packages/db-schema/generated/, exclu par .dockerignore) : généré
# avant le build des packages, dont plusieurs importent `@od-project/db-schema`.
RUN pnpm --filter @od-project/db-schema generate
# Build des packages workspace consommés en CJS (web-back est CJS via tsc).
# Sans ce build, l'import depuis dist/cjs échoue (les .d.ts/index.js n'existent pas).
RUN pnpm --filter @od-project/shared build \
    && pnpm --filter @od-project/encryption build \
    && pnpm --filter @od-project/nest-common build \
    && pnpm --filter @od-project/nest-mailer build \
    && pnpm --filter @od-project/nest-outbox build \
    && pnpm --filter @od-project/nest-email-verification build \
    && pnpm --filter @od-project/nest-users build \
    && pnpm --filter @od-project/nest-password-reset build \
    && pnpm --filter @od-project/nest-login-recovery build \
    && pnpm --filter @od-project/nest-two-factor build \
    && pnpm --filter @od-project/nest-audit build \
    && pnpm --filter @od-project/nest-auth build \
    && pnpm --filter @od-project/reencryption build

# ==============================================
# Stage 3: Builder
# ==============================================
FROM dependencies AS builder
COPY apps/web-back/ .
RUN pnpm build

# ==============================================
# Stage 4: Production
# ==============================================
FROM node:24.22.1-alpine AS production
RUN apk add --no-cache openssl
WORKDIR /usr/src/app/apps/web-back
ENV NODE_ENV=production

# pnpm via corepack : la version est celle du champ `packageManager` du package.json racine
# (source unique, mise à jour par Dependabot).
RUN corepack enable

# Setup monorepo minimal pour résoudre catalog + workspace shared
COPY pnpm-workspace.yaml /usr/src/app/
COPY pnpm-lock.yaml /usr/src/app/
COPY package.json /usr/src/app/
COPY apps/web-back/package.json /usr/src/app/apps/web-back/
# --from=dependencies (pas le contexte hôte) : .dockerignore exclut tous les
# dist/ du contexte envoyé à Docker, ils n'existent donc QUE dans l'image où
# `pnpm --filter ... build` a tourné (stage dependencies ci-dessus) — copier
# depuis le contexte hôte ici livrerait des packages sans dist/, cassant le
# require() de ces modules workspace au runtime.
COPY --from=dependencies /usr/src/app/packages/shared/ /usr/src/app/packages/shared/
# Schéma + migrations partagés. Pas de dist/ ici (pas de `pnpm build` sur ce package),
# le contexte hôte suffit. ⚠️ Ils ne permettent PAS de lancer `prisma migrate deploy`
# depuis cette image : elle n'embarque ni la CLI Prisma (devDependency, absente après
# `--prod`), ni `prisma.config.ts`, ni `dotenv`, et docker-entrypoint.sh n'existe qu'en
# stage `development`. Les migrations se lancent avec la cible `migrate` (stage 6 ci-dessous).
COPY packages/db-schema/ /usr/src/app/packages/db-schema/
# Package utilitaire crypto (factory AES-256-GCM/CTR) : dist/ consommé par web-back.
COPY --from=dependencies /usr/src/app/packages/encryption/ /usr/src/app/packages/encryption/
# Packages Nest internes `nest-*` et `reencryption` (CLI de rotation de clé, lancée via `pnpm reencrypt`) : leurs dist/ sont consommés par web-back.
COPY --from=dependencies /usr/src/app/packages/nest-common/ /usr/src/app/packages/nest-common/
COPY --from=dependencies /usr/src/app/packages/nest-mailer/ /usr/src/app/packages/nest-mailer/
COPY --from=dependencies /usr/src/app/packages/nest-outbox/ /usr/src/app/packages/nest-outbox/
COPY --from=dependencies /usr/src/app/packages/nest-email-verification/ /usr/src/app/packages/nest-email-verification/
COPY --from=dependencies /usr/src/app/packages/nest-users/ /usr/src/app/packages/nest-users/
COPY --from=dependencies /usr/src/app/packages/nest-password-reset/ /usr/src/app/packages/nest-password-reset/
COPY --from=dependencies /usr/src/app/packages/nest-login-recovery/ /usr/src/app/packages/nest-login-recovery/
COPY --from=dependencies /usr/src/app/packages/nest-two-factor/ /usr/src/app/packages/nest-two-factor/
COPY --from=dependencies /usr/src/app/packages/nest-audit/ /usr/src/app/packages/nest-audit/
COPY --from=dependencies /usr/src/app/packages/nest-auth/ /usr/src/app/packages/nest-auth/
COPY --from=dependencies /usr/src/app/packages/reencryption/ /usr/src/app/packages/reencryption/

COPY --from=builder /usr/src/app/apps/web-back/dist ./dist
# Client Prisma généré (output custom défini dans packages/db-schema/prisma/
# schema.prisma : "../generated/client", pas l'emplacement node_modules/.prisma
# par défaut) — packages/db-schema/generated/ est exclu par .dockerignore, donc absent
# du COPY depuis le contexte hôte ci-dessus : il vient du builder.
COPY --from=builder /usr/src/app/packages/db-schema/generated/client /usr/src/app/packages/db-schema/generated/client

# Le cache pnpm (~/.local/share/pnpm/store) garde les artefacts des
# devDependencies installées lors du `pnpm install` non-`--prod` du stage
# `dependencies` (esbuild et son binaire Go notamment) — ~600MB de résidu
# inutile dans l'image finale, repéré par le scan Trivy (cf.
# CONTRIBUTING.md, « Dépendances et veille sécurité ») : CVE critique sur le runtime
# Go embarqué dans ce binaire jamais exécuté en prod. Purge après install.
RUN pnpm install --prod --frozen-lockfile \
    && rm -rf /root/.local/share/pnpm/store

USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]

# ==============================================
# Stage 5: Development (hot reload)
# ==============================================
FROM dependencies AS development
RUN apk add --no-cache netcat-openbsd
# Le code source est bind-mount via docker-compose, on ne le COPY pas ici
COPY apps/web-back/docker-entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
RUN chown -R node:node /usr/src/app || true
USER node
WORKDIR /usr/src/app/apps/web-back
EXPOSE 3000
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["pnpm", "start:dev"]

# ==============================================
# Stage 6: Migrate (image dédiée à `prisma migrate deploy`)
# ==============================================
# L'image `production` n'embarque ni la CLI Prisma (devDependency), ni
# prisma.config.ts, ni dotenv : elle ne peut pas appliquer les migrations. Cette cible
# part de `dependencies` (CLI Prisma de la version du projet, schéma + migrations de
# packages/db-schema) et n'ajoute que la config. Elle n'est JAMAIS déployée comme
# service : elle sert uniquement à `docker compose run --rm migrate` au déploiement
# (cf. docker-compose.prod.yml). DATABASE_URL = rôle de migration (DDL).
FROM dependencies AS migrate
COPY apps/web-back/prisma.config.ts ./
USER node
# CLI Prisma appelée directement (pas via pnpm) : l'utilisateur `node` n'a pas pnpm en cache
# et corepack le téléchargerait à chaque exécution — inutile et impossible sans Internet.
CMD ["./node_modules/.bin/prisma", "migrate", "deploy"]
