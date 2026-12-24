# Architecture

> 🇬🇧 [English version below](#english-version)

Vue d'ensemble transverse du monorepo. Le détail de chaque app et de chaque package
est dans son propre `README.md` ; ce document relie les pièces entre elles.

## 1. Vue d'ensemble

```
                         ┌──────────────────────────┐
   navigateur  ───TLS──▶ │  Traefik (reverse proxy)  │
                         └────────────┬─────────────┘
                                      │ Host + PathPrefix
                     ┌────────────────┼─────────────────┐
                     ▼                ▼                  ▼
              mondomain.localhost   /api        mobile-api.<domaine>/api (prod)
              → web-front (3002)   → web-back (3000)  → mobile-back (3000)

   app mobile (RN/Expo) ──Bearer JWT──▶ mobile-back
     En dev, sans Traefik : http://localhost:3001 → conteneur mobile-back:3000

                     web-back  ─┐
                                ├──▶  PostgreSQL 18 (base PARTAGÉE, un seul schéma)
                     mobile-back┘
```

- **4 apps** : `apps/web-back` (NestJS), `apps/web-front` (Next.js App Router),
  `apps/mobile-back` (NestJS), `apps/mobile-front` (React Native + Expo).
- **2 backends NestJS alignés** : web (cookies + CSRF) et mobile (Bearer). La
  divergence est **volontaire** et limitée au transport d'authentification.
- **Base PostgreSQL partagée** : `web-back` est **seul propriétaire des migrations** ;
  `mobile-back` ne fait que `prisma generate`.
- **Packages partagés** dans `packages/` : `shared` (schémas Zod, types),
  `db-schema` (schéma Prisma), `encryption`, `reencryption` et les modules Nest
  `nest-*` (common, auth, mailer, outbox, users, email-verification,
  password-reset, login-recovery, two-factor, audit).

## 2. Structure du monorepo

**Workspaces** (`pnpm-workspace.yaml`) : `apps/*`, `packages/*`, `playwright` (E2E
web), `mobile-front-e2e` (E2E mobile, isolé pour garder les dépendances Node
crypto/Prisma hors du bundle React Native), `tests-integration/integration-mailer`.
Toutes les versions sont **épinglées** (pas de `^` ni `~`) dans le **catalogue** de
`pnpm-workspace.yaml`, réutilisé par tous les workspaces.

**Turborepo** (`turbo.json`) :
- `build` dépend d'abord du build des packages dont l'app dépend (ex. `shared` avant
  `web-front`) et met `dist/**` et `.next/**` en cache.
- `check` (types) dépend aussi du build des packages en amont, pour que TypeScript
  résolve leurs types compilés.
- `dev`/`start` sont des processus persistants, sans cache.
- `test` et `check` ne sont **pas mis en cache** : leur résultat peut dépendre de
  choses invisibles à Turbo (base, réseau), un succès en cache masquerait une
  régression.

**Backend NestJS** (`apps/<back>/src/`, identique web et mobile) : un module par
feature (`features/<auth|users|admin|csrf|health>/`), avec controller, service, DTO,
et selon le besoin `ports/` (vraies frontières I/O seulement), `adapters/` (mapping
Prisma → domaine : aucun type Prisma ne sort du service), `entities/` et `guards/`.
Flux : `controller → service → adapter | port → Prisma | service externe`. Une
feature en utilise une autre en important son module et en injectant son service.
Conventions détaillées : [apps/web-back/README.md](../apps/web-back/README.md).

## 3. Web et mobile : ce qui diverge

`mobile-back` et `web-back` partagent leur logique par les packages. Seul le **transport d'authentification** diffère :

| Aspect | web-back | mobile-back |
|---|---|---|
| Access token | cookie HttpOnly `__session` (path `/`) | en-tête `Authorization: Bearer` |
| Refresh token | cookie HttpOnly `__refresh` (path `/api/auth`) | dans le **corps** de la requête |
| Réponse de `login` | `{ user }` + `Set-Cookie` | `{ user, accessToken, refreshToken }` |
| Feature `csrf` | présente | absente |
| CORS | activé (`FRONT_URL`) | aucun (client natif) |
| Secret JWT en production | `JWT_SECRET` | `MOBILE_JWT_SECRET` (distinct, rotation indépendante) |
| Migrations Prisma | propriétaire | `prisma generate` seulement |
| Port hôte en dev | 3000 | 3001 (profil Compose `mobile`) |

**Décision** : les parcours d'authentification communs (connexion, sessions, codes,
suppression de compte) vivent dans [`nest-auth`](../packages/nest-auth/README.md) et le
socle HTTP (journal, erreurs, sondes, limites de débit, variables d'environnement) dans
[`nest-common`](../packages/nest-common/README.md). Chaque back garde ce qui diffère :
controllers, DTO, transport des jetons (cookies ou corps), forme du mot de passe oublié
(lien ou code), et, côté web seulement, activation du TOTP et invitations d'admin.

## 4. Frontends

**web-front** : le routage suit l'arborescence `app/` ; la logique applicative est en
Clean Architecture sous `src/`.

| Route | Rendu | Parcours |
|---|---|---|
| `/` | statique | landing |
| `(public)/home`, `login`, `signup`, `verify-email`, `forgot-password`, `reset-password`, `admin-invitation`, `error` | dynamique | accueil public (header : Login/Signup) et formulaires ; l'état d'une page à l'autre passe par les query params |
| `(app)/admin`, `user-infos` | dynamique | zone authentifiée (`AuthGuard` client), profil, RGPD, administration |

Providers : `ErrorProvider → QueryProvider → AuthProvider`, sous un
`ErrorBoundary`. Le client Axios utilise un `baseURL` relatif `/api`, ajoute
l'en-tête CSRF, et rejoue les requêtes après un refresh transparent (file d'attente
des requêtes concurrentes). CSP par zone et protection des routes :
[apps/web-front/README.md](../apps/web-front/README.md).

**mobile-front** : Clean Architecture (`domain → application → infrastructure →
presentation`), navigation conditionnée par `isAuthenticated`. Les codes de
vérification d'email, de réinitialisation du mot de passe et de récupération de
connexion se saisissent dans des écrans natifs : le parcours se termine *sur cet
appareil*. Détail :
[apps/mobile-front/README.md](../apps/mobile-front/README.md).

## 5. Infrastructure Docker

| Fichier | Quand | Lancé par |
|---|---|---|
| `docker-compose.yml` | **dev** quotidien | `pnpm start`, `pnpm start:mobile` |
| `docker-compose.e2e.yml` | **E2E web uniquement**, surcharge du précédent | `pnpm test:e2e:web[:ui]` (jamais à la main) |
| `docker-compose.prod.yml` | **production** | déploiement, cf. [DEPLOYMENT.md](DEPLOYMENT.md) |

**Dev** : `traefik`, `db` (postgres 18, port 5432), `web-back` (3000, debugger Node
9229, mode watch), `web-front` (Next en dev, port interne 3002), et `mobile-back`
(profil `mobile`, port hôte 3001). Le code et les packages workspace sont montés en
*bind mounts* pour le rechargement à chaud (polling activé, sans lequel les changements
de l'hôte ne sont pas vus dans les conteneurs ; le front tourne en `next dev --webpack`) ;
les `node_modules` sont des volumes anonymes. Réseau Compose `<projet>_app`, créé automatiquement.

**Production** : images déjà construites (`${REGISTRY}/${REGISTRY_NAMESPACE}/…`), pas
de bind mounts, pas de service `db` (base managée à part, `DATABASE_URL`), Traefik avec
Let's Encrypt, proxy de socket Docker en lecture seule, tableau de bord Traefik
désactivé, chiffrement des données imposé, variables passées explicitement (pas de
`.env` monté : une variable absente de la liste du compose n'atteint pas les backs).
Un service ponctuel `migrate` applique les migrations Prisma.

**Surcharge E2E.** Les E2E tournent sur le build de production : déterministe (pas de
compilation à la volée) et seul mode où la CSP par zone est stricte (en dev elle est en
`Report-Only`). `docker-compose.e2e.yml` ne change que le service `web-front` :
`build.target: production`, volumes et `command` remis à zéro (`!reset`, Docker
Compose 2.24 ou plus) et une image au nom distinct (`:e2e-prod`) pour ne pas écraser
celle du dev. Il ne sert pas à valider la configuration de `docker-compose.prod.yml`
(Traefik de production, redirection HTTP→HTTPS, en-têtes, certificat Let's Encrypt) :
cela ne se contrôle que contre un vrai déploiement
([traefik/README.md](../traefik/README.md), « Contrôles à mettre en place en
production »).

**Routage Traefik.** En dev : `Host(mondomain.localhost) && PathPrefix(/api)` →
web-back, `Host(mondomain.localhost)` → web-front (la règle `/api`, plus spécifique,
l'emporte), TLS mkcert. En production : `Host(${DOMAIN}) && PathPrefix(/api)` →
web-back, `Host(${DOMAIN})` → web-front, `Host(${MOBILE_API_DOMAIN}) &&
PathPrefix(/api)` → mobile-back, TLS Let's Encrypt. La CSP n'est pas posée par
Traefik mais par le front Next, zone par zone.

## 6. Tests

- **Unitaires** : Vitest pour les backs, `web-front` et les packages (fichiers
  `*.spec.ts` / `*.test.tsx` à côté du source, mocks des dépendances, **pas de base**) ;
  Jest/jest-expo + React Native Testing Library pour `mobile-front`.
- **E2E web** : Playwright, **1 worker** (séquentiel, base nettoyée entre les tests),
  contre le build de production du front : `pnpm test:e2e:web`
  ([playwright/README.md](../playwright/README.md)).
- **E2E mobile** : Detox, iOS et Android, workspace `mobile-front-e2e/`, Metro
  orchestré par `tools/test-e2e-mobile.ts`. `testID` joue le rôle de
  `data-testid`.
- **Mutation** : Stryker (`pnpm test:mutation`), long, un workspace à la fois.
- **Mails en test** : `MAILER_ADAPTER=in-memory`, aucun appel réseau.

## 7. CI

Workflows dans `.github/workflows/` :
- **CI** (push sur `develop`/`main`, chaque PR) : `pnpm install --frozen-lockfile`,
  formatage Prettier (`pnpm format:check`), `pnpm build`, ESLint et typage de tous les
  workspaces (E2E compris), tests unitaires de web-back, mobile-back, web-front,
  mobile-front (Jest), des 14 packages et de `tools/`, contrôle que les Dockerfiles utilisent la
  version de Node de `.nvmrc`, recherche de secrets (gitleaks) dans tout l'historique.
- **Security** (lundi 6 h UTC, à la demande, push sur `main`) : `pnpm audit` (bloquant
  au seuil `high` sur les dépendances livrées et `critical` sur tout le dépôt),
  build et scan Trivy des 4 images, SBOM.
- **CodeQL** : analyse statique.

Les E2E (base et simulateur requis), le build des images et le déploiement
(`scripts/deploy-tag.sh`, cf. [DEPLOYMENT.md](DEPLOYMENT.md)) sont manuels. Détail de la
veille sécurité : [CONTRIBUTING.md](../CONTRIBUTING.md).

## 8. Contrats « load-bearing » (à ne pas casser)

- **Chiffrement** : `BLIND_INDEX_KEY`, les labels HKDF des blind index
  (`od-project/email-blind-index/v1`, `od-project/ip-blind-index/v1`) et la
  normalisation `lowercase + trim` : les changer impose de ré-indexer `User.emailHash`
  et l'index d'IP. Le format `v<n>:iv:authTag:ciphertext` est aussi un contrat.
- **Politique de mot de passe** : 12 caractères et complexité, identique web et
  mobile (schéma partagé `passwordSchema`).
- **Tokens** : seul le hash SHA-256 est stocké (jamais le clair en base, hors event
  outbox) ; unicité de `User.emailHash`, `RefreshToken.tokenHash`,
  `PasswordResetToken.tokenHash`.
- **Outbox** : claim par `FOR UPDATE SKIP LOCKED`, index `(status, createdAt)`,
  handlers idempotents, 5 essais avec backoff.
- **Base** : `web-back` seul propriétaire des migrations.
- **Authentification** : une correction commune se fait dans `nest-auth` ; seul le
  transport des jetons est propre à chaque back.
- **Front Next** : E2E en build de production uniquement (déterministe, CSP stricte) ; CSP par zone (ne pas mettre `force-dynamic` sur la landing).

---

# English version

## Architecture

Cross-cutting overview of the monorepo. The detail of each app and each package is in its own `README.md`; this document links the pieces together.

### 1. Overview

```
                         ┌──────────────────────────┐
   browser     ───TLS──▶ │  Traefik (reverse proxy)  │
                         └────────────┬─────────────┘
                                      │ Host + PathPrefix
                     ┌────────────────┼─────────────────┐
                     ▼                ▼                  ▼
              mondomain.localhost   /api        mobile-api.<domain>/api (prod)
              → web-front (3002)   → web-back (3000)  → mobile-back (3000)

   mobile app (RN/Expo) ──Bearer JWT──▶ mobile-back
     In dev, without Traefik: http://localhost:3001 → mobile-back:3000 container

                     web-back  ─┐
                                ├──▶  PostgreSQL 18 (SHARED database, one schema)
                     mobile-back┘
```

- **4 apps**: `apps/web-back` (NestJS), `apps/web-front` (Next.js App Router), `apps/mobile-back` (NestJS), `apps/mobile-front` (React Native + Expo).
- **2 aligned NestJS backends**: web (cookies + CSRF) and mobile (Bearer). The divergence is **deliberate** and limited to the authentication transport.
- **Shared PostgreSQL database**: `web-back` is the **sole owner of migrations**; `mobile-back` only runs `prisma generate`.
- **Shared packages** in `packages/`: `shared` (Zod schemas, types), `db-schema` (Prisma schema), `encryption`, `reencryption` and the `nest-*` Nest modules (common, auth, mailer, outbox, users, email-verification, password-reset, login-recovery, two-factor, audit).

### 2. Monorepo structure

**Workspaces** (`pnpm-workspace.yaml`): `apps/*`, `packages/*`, `playwright` (web E2E), `mobile-front-e2e` (mobile E2E, isolated to keep the Node crypto/Prisma dependencies out of the React Native bundle), `tests-integration/integration-mailer`. All versions are **pinned** (no `^` or `~`) in the `pnpm-workspace.yaml` **catalog**, reused by every workspace.

**Turborepo** (`turbo.json`):
- `build` first depends on the build of the packages the app depends on (e.g. `shared` before `web-front`) and caches `dist/**` and `.next/**`.
- `check` (types) also depends on the upstream packages' build, so TypeScript resolves their compiled types.
- `dev`/`start` are persistent processes, with no cache.
- `test` and `check` are **not cached**: their result can depend on things Turbo cannot see (database, network); a cached success would hide a regression.

**NestJS backend** (`apps/<back>/src/`, identical for web and mobile): one module per feature (`features/<auth|users|admin|csrf|health>/`), with controller, service, DTO and, as needed, `ports/` (real I/O boundaries only), `adapters/` (Prisma → domain mapping: no Prisma type leaves the service), `entities/` and `guards/`. Flow: `controller → service → adapter | port → Prisma | external service`. A feature uses another by importing its module and injecting its service. Detailed conventions: [apps/web-back/README.md](../apps/web-back/README.md).

### 3. Web and mobile: where they differ

`mobile-back` and `web-back` share their logic through the packages. Only the **authentication transport** differs:

| Aspect | web-back | mobile-back |
|---|---|---|
| Access token | HttpOnly cookie `__session` (path `/`) | `Authorization: Bearer` header |
| Refresh token | HttpOnly cookie `__refresh` (path `/api/auth`) | in the request **body** |
| `login` response | `{ user }` + `Set-Cookie` | `{ user, accessToken, refreshToken }` |
| `csrf` feature | present | absent |
| CORS | enabled (`FRONT_URL`) | none (native client) |
| Production JWT secret | `JWT_SECRET` | `MOBILE_JWT_SECRET` (distinct, independent rotation) |
| Prisma migrations | owner | `prisma generate` only |
| Host port in dev | 3000 | 3001 (Compose profile `mobile`) |

**Decision**: the common authentication flows (login, sessions, codes, account deletion) live in [`nest-auth`](../packages/nest-auth/README.md) and the HTTP base (logging, errors, probes, rate limits, environment variables) in [`nest-common`](../packages/nest-common/README.md). Each back keeps what differs: controllers, DTOs, token transport (cookies or body), shape of the forgotten password flow (link or code) and, on the web only, TOTP enrolment and admin invitations.

### 4. Frontends

**web-front**: routing follows the `app/` tree; application logic uses Clean Architecture under `src/`.

| Route | Rendering | Journey |
|---|---|---|
| `/` | static | landing |
| `(public)/home`, `login`, `signup`, `verify-email`, `forgot-password`, `reset-password`, `admin-invitation`, `error` | dynamic | public home (header: Login/Signup) and forms; state between pages goes through query params |
| `(app)/admin`, `user-infos` | dynamic | authenticated area (client `AuthGuard`), profile, GDPR, administration |

Providers: `ErrorProvider → QueryProvider → AuthProvider`, under an `ErrorBoundary`. The Axios client uses a relative `/api` `baseURL`, adds the CSRF header, and replays requests after a transparent refresh (queue of concurrent requests). Per-zone CSP and route protection: [apps/web-front/README.md](../apps/web-front/README.md).

**mobile-front**: Clean Architecture (`domain → application → infrastructure → presentation`), navigation driven by `isAuthenticated`. The email verification, password reset and login recovery codes are entered in native screens, so the journey ends *on this device*. Detail: [apps/mobile-front/README.md](../apps/mobile-front/README.md).

### 5. Docker infrastructure

| File | When | Launched by |
|---|---|---|
| `docker-compose.yml` | daily **dev** | `pnpm start`, `pnpm start:mobile` |
| `docker-compose.e2e.yml` | **web E2E only**, override of the previous one | `pnpm test:e2e:web[:ui]` (never by hand) |
| `docker-compose.prod.yml` | **production** | deployment, see [DEPLOYMENT.md](DEPLOYMENT.md) |

**Dev**: `traefik`, `db` (postgres 18, port 5432), `web-back` (3000, Node debugger 9229, watch mode), `web-front` (Next in dev, internal port 3002), and `mobile-back` (profile `mobile`, host port 3001). Code and workspace packages are *bind-mounted* for hot reload (polling enabled, without which host changes are not seen inside the containers; the front end runs `next dev --webpack`); `node_modules` are anonymous volumes. Compose network `<project>_app`, created automatically.

**Production**: prebuilt images (`${REGISTRY}/${REGISTRY_NAMESPACE}/…`), no bind mounts, no `db` service (database managed separately, `DATABASE_URL`), Traefik with Let's Encrypt, read-only Docker socket proxy, Traefik dashboard disabled, data encryption enforced, variables passed explicitly (no mounted `.env`: a variable missing from the compose file's list does not reach the backs). A one-off `migrate` service applies the Prisma migrations.

**E2E override.** The E2Es run on the production build: deterministic (no on-the-fly compilation) and the only mode where the per-zone CSP is strict (in dev it is `Report-Only`). `docker-compose.e2e.yml` only changes the `web-front` service: `build.target: production`, volumes and `command` reset (`!reset`, Docker Compose 2.24 or later) and a distinct image name (`:e2e-prod`) so as not to overwrite the dev one. It is not meant to validate `docker-compose.prod.yml` (production Traefik, HTTP→HTTPS redirect, headers, Let's Encrypt certificate): that can only be checked against a real deployment ([traefik/README.md](../traefik/README.md), "Controls to put in place in production").

**Traefik routing.** In dev: `Host(mondomain.localhost) && PathPrefix(/api)` → web-back, `Host(mondomain.localhost)` → web-front (the more specific `/api` rule wins), mkcert TLS. In production: `Host(${DOMAIN}) && PathPrefix(/api)` → web-back, `Host(${DOMAIN})` → web-front, `Host(${MOBILE_API_DOMAIN}) && PathPrefix(/api)` → mobile-back, Let's Encrypt TLS. The CSP is not set by Traefik but by the Next front, zone by zone.

### 6. Tests

- **Unit**: Vitest for the backs, `web-front` and packages (`*.spec.ts` / `*.test.tsx` files next to the source, dependencies mocked, **no database**); Jest/jest-expo + React Native Testing Library for `mobile-front`.
- **Web E2E**: Playwright, **1 worker** (sequential, database cleaned between tests), against the front's production build: `pnpm test:e2e:web` ([playwright/README.md](../playwright/README.md)).
- **Mobile E2E**: Detox, iOS and Android, `mobile-front-e2e/` workspace, Metro orchestrated by `tools/test-e2e-mobile.ts`. `testID` plays the role of `data-testid`.
- **Mutation**: Stryker (`pnpm test:mutation`), slow, one workspace at a time.
- **Emails in tests**: `MAILER_ADAPTER=in-memory`, no network call.

### 7. CI

Workflows in `.github/workflows/`:
- **CI** (push to `develop`/`main`, every PR): `pnpm install --frozen-lockfile`, Prettier formatting (`pnpm format:check`), `pnpm build`, ESLint and typing of every workspace (E2E included), unit tests of web-back, mobile-back, web-front, mobile-front (Jest), the 14 packages and `tools/`, a check that the Dockerfiles use the Node version from `.nvmrc`, and a secret search (gitleaks) in the whole history.
- **Security** (Monday 6 am UTC, on demand, push to `main`): `pnpm audit` (blocking at the `high` threshold on shipped dependencies and `critical` on the whole repository), build and Trivy scan of the 4 images, SBOM.
- **CodeQL**: static analysis.

E2E (database and simulator required), image build and deployment are manual. Security monitoring detail: [CONTRIBUTING.md](../CONTRIBUTING.md).

### 8. "Load-bearing" contracts (do not break)

- **Encryption**: `BLIND_INDEX_KEY`, the blind index HKDF labels (`od-project/email-blind-index/v1`, `od-project/ip-blind-index/v1`) and the `lowercase + trim` normalization: changing them requires re-indexing `User.emailHash` and the IP index. The `v<n>:iv:authTag:ciphertext` format is also a contract.
- **Password policy**: 12 characters and complexity, identical on web and mobile (shared `passwordSchema`).
- **Tokens**: only the SHA-256 hash is stored (never the plaintext in the database, except in the outbox event); uniqueness of `User.emailHash`, `RefreshToken.tokenHash`, `PasswordResetToken.tokenHash`.
- **Outbox**: claim via `FOR UPDATE SKIP LOCKED`, `(status, createdAt)` index, idempotent handlers, 5 attempts with backoff.
- **Database**: `web-back` is the sole owner of migrations.
- **Authentication**: a common fix goes into `nest-auth`; only the token transport is specific to each back.
- **Next front**: E2E on the production build only (deterministic, strict CSP); per-zone CSP (do not put `force-dynamic` on the landing page).
