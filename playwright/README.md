# 🎭 Tests E2E web — Playwright

> 🇬🇧 [English version below](#english-version)

> Pour l'architecture transverse du monorepo, voir [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md).

## Vue d'ensemble

Tests end-to-end du front web (Next.js) contre le backend (`web-back`) et une
vraie base PostgreSQL — parcours complets navigateur → API → DB. **Pas de
suite E2E web séparée pour mobile-back** : voir
[`mobile-front-e2e/`](../mobile-front-e2e/) (Detox) pour le mobile.

⚠️ **Lancer via `pnpm test:e2e:web` depuis la racine du monorepo**, pas
directement `pnpm test:e2e` ici : les E2E visent le build de production
(déterministe, CSP par zone stricte), l'outil racine (`tools/test-e2e-web.ts`) bascule d'abord le
conteneur `web-front` en **build production** (override
`docker-compose.e2e.yml`, image taguée `:e2e-prod`), lance les tests, puis
remet `web-front` en dev (`--force-recreate --renew-anon-volumes`, pour que
`node_modules` reparte de l'image dev).

## Base de données : partagée avec le dev

Les tests utilisent la **même base `mydb` que le dev** : le back (Docker) lit
`postgresql://user:password@db:5432/mydb`, Playwright écrit dans
`postgresql://user:password@localhost:5432/mydb` (port exposé). `cleanDatabase()`
([`tests/helpers/db.ts`](tests/helpers/db.ts)) vide la base à chaque test : **chaque
passage E2E remet la base de dev à zéro**. Pour reprendre le travail ensuite :
`pnpm db:seed`.

**Pourquoi pas une base séparée** : une seconde base dans le même conteneur ne
suffit pas. Playwright écrit ses fixtures par Prisma direct, mais c'est **le back**
qui répond aux requêtes (login, signup…). S'il lit `mydb` pendant que Playwright
écrit dans `mydb_test`, il ne voit jamais les fixtures et tous les tests passant par
l'API échouent. Isoler pour de vrai impose de basculer le back lui-même sur la base
de test (surcharge Compose et redémarrage, ou seconde instance) : trop de
complexité pour le bénéfice.

Risques acceptés : un crash en plein test laisse une base partiellement nettoyée (on
relance) ; impossible de conserver des données de dev hors du seed.

**Mails et outbox pendant les tests** : le back tourne avec `MAILER_ADAPTER=in-memory`
(aucun appel Brevo). Le worker outbox tourne en tâche de fond pendant les tests :
réinitialiser l'`InMemoryMailer` et vider la table `outbox` entre les tests évite les
interférences. Les helpers relisent les codes et tokens émis directement dans
l'outbox (`getLatestEmailVerificationCodeFromOutbox`).

## Structure

```
playwright/
├── tests/
│   ├── app-health/            # health API, login page, error page, landing
│   ├── auth/
│   │   ├── login/               # login.spec.ts, login-blocked.spec.ts
│   │   ├── login-recovery/       # code de récupération après échecs
│   │   ├── logout/
│   │   ├── me/                   # GET /auth/me
│   │   ├── refresh/
│   │   ├── reset-password/       # forgot-password + reset-password
│   │   ├── signup/
│   │   ├── two-factor/           # second facteur par mail, TOTP des administrateurs
│   │   └── verify-email/
│   ├── admin/                 # admin-security.spec.ts (RBAC)
│   ├── users/                 # users.spec.ts, user-infos.spec.ts, rgpd-consent.spec.ts
│   └── helpers/
│       ├── db.ts                # accès direct DB (Prisma) — seed/cleanup/assertions
│       ├── encryption.ts         # (dé)chiffrement pour asserter les données en DB
│       ├── auth.ts               # connexions avec second facteur (mail ou TOTP)
│       ├── totp.ts               # calcul des codes TOTP (joue l'application d'authentification)
│       └── csrf.ts               # récupération du token CSRF pour les requêtes API directes
├── prisma.config.ts          # pointe directement vers packages/db-schema/prisma/schema.prisma
├── playwright.config.ts      # 1 worker séquentiel (cleanup DB entre tests), baseURL mondomain.localhost
└── global-teardown.ts        # ferme la connexion Prisma en fin de suite
```

Le détail des `it`/`describe` vit dans les fichiers eux-mêmes — les noms de
fichiers ci-dessus indiquent le périmètre couvert.

## Prérequis : binaire navigateur

`pnpm install` installe uniquement la librairie JS Playwright — **jamais**
les binaires de navigateur (des centaines de Mo). C'est le fonctionnement
normal de Playwright, indépendant du gestionnaire de paquets, pas une
config spécifique à ce repo. Étape séparée obligatoire :

```bash
cd playwright && npx playwright install chromium
```

⚠️ **À refaire à chaque bump de version de `playwright`/`@playwright/test`**
(catalog `pnpm-workspace.yaml`) — chaque version attend un binaire précis ;
sans cette étape, tous les tests échouent d'un coup avec
`browserType.launch: Executable doesn't exist at ...` (pas des dizaines de bugs
différents, un seul binaire manquant).

## Configuration

`.env` (voir `.env.example`) :

```bash
DATABASE_URL="postgresql://user:password@localhost:5432/mydb?schema=public"
ENABLE_DATA_ENCRYPTION=false   # données en clair pour faciliter les assertions
ENCRYPTION_KEY=…              # mêmes valeurs que apps/web-back/.env (requises même
BLIND_INDEX_KEY=…             # sans chiffrement : emailHash est toujours calculé)
```

Le port **5432** doit être exposé par `docker-compose.yml` (déjà le cas en
dev). ⚠️ **Ne jamais exposer ce port en production.**

`prisma.config.ts` pointe **directement** sur
[`packages/db-schema/prisma/schema.prisma`](../packages/db-schema/prisma/schema.prisma)
— pas de copie locale du schéma. Après une modification du schéma (côté
web-back, seul owner des migrations) :

```bash
cd playwright && npx prisma generate
```

## Lancer

Depuis la **racine** du monorepo (prérequis : stack Docker de base up,
`docker compose up -d`) :

```bash
pnpm test:e2e:web              # toute la suite, bascule build prod
pnpm test:e2e:web tests/auth/login   # sous-ensemble (args transmis à Playwright)
pnpm test:e2e:web:ui           # mode UI interactif (même bascule build prod)
```

Depuis `playwright/` directement (nécessite déjà un `web-front` en build prod
— généralement pas ce qu'on veut, préférer les scripts racine ci-dessus) :

```bash
pnpm test:e2e     # playwright test
pnpm test:ui      # mode UI
pnpm test:headed  # navigateur visible
pnpm test:debug   # mode debug pas-à-pas
pnpm check        # typage des tests (tsc, aussi lancé par pnpm check à la racine et en CI)
```

## Sélecteurs : data-testid

Tous les tests ciblent des `data-testid`, pas des sélecteurs CSS (stables
aux refactorings de style, indépendants de la langue) :

```typescript
await page.getByTestId('login-email-input').fill('test@example.com');
await page.getByTestId('login-submit-button').click();
```

## Helpers de test

### `helpers/db.ts` — accès direct à la DB

`cleanDatabase()`, `createTestUser(data)`, `createTestAdmin(data)`,
`getUserByEmail`, `getAdminByEmail`, `blockUser`, `getUserInfosByEmail`,
`getRefreshTokensByEmail`, `getOutboxEventsByUserId`,
`getLatestOutboxEvent(eventType)` + variantes spécialisées
`getLatestVerificationTokenFromOutbox`,
`getLatestPasswordResetTokenFromOutbox`,
`getLatestLoginRecoveryCodeFromOutbox` (lisent le token/code envoyé par mail
directement dans la table `outbox`, sans dépendre d'un vrai envoi — cf.
`MAILER_ADAPTER` du `web-back` en environnement de test), `disconnectPrisma()`
(fermeture propre en fin de suite, appelée par `global-teardown.ts`).

### `helpers/encryption.ts`

`isEncryptionEnabled()`, `encrypt`/`decrypt`, `decryptEmail`, `emailHash`, `storedEmail`,
`emailHash` (pour chercher un user par email en DB via le blind index),
`hashPassword` — miroir de `@od-project/encryption` pour vérifier les
données stockées en base.

### `helpers/csrf.ts`

`getCsrfToken(page)`, `initializeCsrf(page)` — pour les tests qui appellent
l'API directement (hors formulaire front) et doivent poser le header
`x-csrf-token`.

### `helpers/auth.ts` et `helpers/totp.ts` — second facteur

`loginAdminUi`, `loginViaApiWithTwoFactor` et `enterTwoFactorCode` passent le
second facteur selon la méthode du compte (`secondFactorCode`) : code lu dans
l'outbox pour la méthode mail, code TOTP calculé pour un administrateur en TOTP.
`helpers/totp.ts` reprend l'algorithme RFC 6238 du back avec `node:crypto`
(importer `nest-two-factor` tirerait NestJS) ; `freshTotpCode` choisit un pas
jamais utilisé (le back refuse un code rejoué), en attendant le pas suivant si
besoin. Dans `helpers/db.ts` : `createTestAdmin` crée par défaut un admin dont
l'application d'authentification est déjà activée (obligatoire pour accéder à
l'administration) ; `totp: false` donne un admin qui doit encore l'activer
(code par mail, puis `/totp-setup`), `superAdmin: true` un super admin (seul à
créer, débloquer, révoquer un admin ou réinitialiser son TOTP).
`enableTotpForAdmin(email)` passe en TOTP un admin créé avec `totp: false`,
`getTotpState`, `getTwoFactorMethod`, `nextTotpCode`.

## Bonnes pratiques

- **Isolation** : `cleanDatabase()` en `beforeEach`/`afterEach`.
- **1 worker, séquentiel** (`playwright.config.ts`) : tous les tests
  partagent la même base de données de dev (`mydb`), le parallélisme
  provoquerait des collisions. Voir
  « Base de données : partagée avec le dev » plus haut pour la justification.
- **Attentes explicites** : toujours `await expect(...)`, jamais `expect(...)` seul.
- **Vérification en DB** après une action UI, pas seulement l'état visible à l'écran.

## Debugging

```bash
pnpm test:e2e:web:ui       # mode UI interactif (breakpoints, inspection DOM, pas-à-pas)
```

Playwright prend automatiquement des screenshots/traces en cas d'échec
(`test-results/`, `trace: 'on-first-retry'` dans `playwright.config.ts`) :

```bash
npx playwright show-trace test-results/.../trace.zip
```

## Troubleshooting

**"Can't reach database"** — le port 5432 n'est pas accessible : vérifier
`docker compose ps` et que `docker-compose.yml` expose bien 5432 en dev.

**"Cannot find module @prisma/client" / erreurs de types Prisma** — client
pas généré ou désynchronisé du schéma :
```bash
cd playwright && npx prisma generate
```

**Tests timeout** — vérifier que la stack tourne (`docker compose ps`) ; si
lancé hors `pnpm test:e2e:web`, vérifier que `web-front` est bien en build
prod (les E2E sont écrits pour ce build, pas pour le serveur de dev).

**Faux échecs sur `login-recovery.spec.ts` / `reset-password.spec.ts` en
relançant vite** — les rate-limiters anti-spam par email
(`LoginRecoveryRequestRateLimiter`, `PasswordResetRequestRateLimiter`,
`EmailResendRateLimiter`) sont **in-memory côté process `web-back`**, pas
réinitialisés par `cleanDatabase()`. Relancer moins de 60s après un run
précédent sur les mêmes emails de test throttle silencieusement l'envoi
(réponse anti-énumération identique) → le test ne trouve pas de nouveau
token/code dans l'outbox. **Solution** : `docker restart web-back` (reset
l'état mémoire) avant de relancer, ou attendre 60s. `pnpm test:e2e:web` le fait
lui-même (recréation de `web-back`, cf. `tools/lib/e2e-web.ts`).

**Aucun vrai mail** : `pnpm test:e2e:web` force aussi `MAILER_ADAPTER=in-memory` dans
`web-back` recréé, puis vérifie la valeur dans le conteneur et s'arrête si elle n'est
pas `in-memory` (`tools/lib/mailer-guard.ts`). En lançant `playwright test`
directement, s'assurer soi-même que `docker exec web-back printenv MAILER_ADAPTER`
répond `in-memory`.

**Base locale seulement** : les helpers de `tests/helpers/db.ts` refusent de s'ouvrir
sur une base distante ou avec `NODE_ENV=production` (`tests/helpers/safe-target.ts`) :
`cleanDatabase()` vide tous les comptes entre les tests.

## CI/CD

**Pas intégrés à la CI GitHub Actions** — il faudrait une base PostgreSQL de
préproduction dédiée. Lancés manuellement. Voir [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) (§ CI).

## Ressources

- [Playwright Documentation](https://playwright.dev/)
- [Best Practices](https://playwright.dev/docs/best-practices)

---

# English version

## 🎭 Web E2E tests — Playwright

> For the monorepo's cross-cutting architecture, see [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md).

### Overview

End-to-end tests of the web front end (Next.js) against the back end (`web-back`) and a
real PostgreSQL database — full browser → API → DB journeys. **No separate web E2E
suite for mobile-back**: see [`mobile-front-e2e/`](../mobile-front-e2e/) (Detox) for mobile.

⚠️ **Run through `pnpm test:e2e:web` from the monorepo root**, not
`pnpm test:e2e` directly here: the E2Es target the production build
(deterministic, strict per-zone CSP), so the root tool (`tools/test-e2e-web.ts`) first switches the
`web-front` container to a **production build** (override
`docker-compose.e2e.yml`, image tagged `:e2e-prod`), runs the tests, then puts
`web-front` back in dev (`--force-recreate --renew-anon-volumes`, so that
`node_modules` starts again from the dev image).

### Database: shared with dev

The tests use the **same `mydb` database as dev**: the back end (Docker) reads
`postgresql://user:password@db:5432/mydb`, Playwright writes to
`postgresql://user:password@localhost:5432/mydb` (exposed port). `cleanDatabase()`
([`tests/helpers/db.ts`](tests/helpers/db.ts)) empties the database on every test: **every
E2E run resets the dev database to zero**. To resume work afterwards:
`pnpm db:seed`.

**Why not a separate database**: a second database in the same container is not
enough. Playwright writes its fixtures through Prisma directly, but it is **the back end**
that answers the requests (login, signup…). If it reads `mydb` while Playwright
writes to `mydb_test`, it never sees the fixtures and every test going through the
API fails. Real isolation requires switching the back end itself to the test database
(Compose override and restart, or a second instance): too much complexity for the benefit.

Accepted risks: a crash in the middle of a test leaves a partially cleaned database (just
rerun); dev data cannot be kept outside of the seed.

**Emails and outbox during the tests**: the back end runs with `MAILER_ADAPTER=in-memory`
(no Brevo call). The outbox worker runs in the background during the tests:
resetting the `InMemoryMailer` and emptying the `outbox` table between tests avoids
interference. The helpers read the codes and tokens issued directly from the
outbox (`getLatestEmailVerificationCodeFromOutbox`).

### Structure

```
playwright/
├── tests/
│   ├── app-health/            # health API, login page, error page, landing
│   ├── auth/
│   │   ├── login/               # login.spec.ts, login-blocked.spec.ts
│   │   ├── login-recovery/       # recovery code after failures
│   │   ├── logout/
│   │   ├── me/                   # GET /auth/me
│   │   ├── refresh/
│   │   ├── reset-password/       # forgot-password + reset-password
│   │   ├── signup/
│   │   ├── two-factor/           # email second factor, administrators' TOTP
│   │   └── verify-email/
│   ├── admin/                 # admin-security.spec.ts (RBAC)
│   ├── users/                 # users.spec.ts, user-infos.spec.ts, rgpd-consent.spec.ts
│   └── helpers/
│       ├── db.ts                # direct DB access (Prisma) — seed/cleanup/assertions
│       ├── encryption.ts         # (de)encryption to assert the data in DB
│       ├── auth.ts               # logins with a second factor (email or TOTP)
│       ├── totp.ts               # TOTP code computation (plays the authenticator app)
│       └── csrf.ts               # fetches the CSRF token for direct API requests
├── prisma.config.ts          # points directly to packages/db-schema/prisma/schema.prisma
├── playwright.config.ts      # 1 sequential worker (DB cleanup between tests), baseURL mondomain.localhost
└── global-teardown.ts        # closes the Prisma connection at the end of the suite
```

The detail of the `it`/`describe` blocks lives in the files themselves — the file
names above indicate the scope covered.

### Prerequisite: browser binary

`pnpm install` installs only the Playwright JS library — **never**
the browser binaries (hundreds of MB). This is Playwright's normal behavior,
independent of the package manager, not a configuration specific to this repo. A
separate step is mandatory:

```bash
cd playwright && npx playwright install chromium
```

⚠️ **Redo it on every version bump of `playwright`/`@playwright/test`**
(`pnpm-workspace.yaml` catalog) — each version expects a specific binary;
without this step, all the tests fail at once with
`browserType.launch: Executable doesn't exist at ...` (not dozens of
different bugs, a single missing binary).

### Configuration

`.env` (see `.env.example`):

```bash
DATABASE_URL="postgresql://user:password@localhost:5432/mydb?schema=public"
ENABLE_DATA_ENCRYPTION=false   # plain-text data to ease assertions
ENCRYPTION_KEY=…              # same values as apps/web-back/.env (required even
BLIND_INDEX_KEY=…             # without encryption: emailHash is always computed)
```

Port **5432** must be exposed by `docker-compose.yml` (already the case in
dev). ⚠️ **Never expose this port in production.**

`prisma.config.ts` points **directly** to
[`packages/db-schema/prisma/schema.prisma`](../packages/db-schema/prisma/schema.prisma)
— no local copy of the schema. After a schema change (on the
web-back side, sole owner of the migrations):

```bash
cd playwright && npx prisma generate
```

### Run

From the monorepo **root** (prerequisite: base Docker stack up,
`docker compose up -d`):

```bash
pnpm test:e2e:web              # the whole suite, production build switch
pnpm test:e2e:web tests/auth/login   # subset (args forwarded to Playwright)
pnpm test:e2e:web:ui           # interactive UI mode (same production build switch)
```

From `playwright/` directly (already requires a `web-front` in production build
— generally not what you want, prefer the root scripts above):

```bash
pnpm test:e2e     # playwright test
pnpm test:ui      # UI mode
pnpm test:headed  # visible browser
pnpm test:debug   # step-by-step debug mode
pnpm check        # typing of the tests (tsc, also run by pnpm check at the root and in CI)
```

### Selectors: data-testid

All the tests target `data-testid` attributes, not CSS selectors (stable
across style refactorings, independent of the language):

```typescript
await page.getByTestId('login-email-input').fill('test@example.com');
await page.getByTestId('login-submit-button').click();
```

### Test helpers

#### `helpers/db.ts` — direct DB access

`cleanDatabase()`, `createTestUser(data)`, `createTestAdmin(data)`,
`getUserByEmail`, `getAdminByEmail`, `blockUser`, `getUserInfosByEmail`,
`getRefreshTokensByEmail`, `getOutboxEventsByUserId`,
`getLatestOutboxEvent(eventType)` + specialized variants
`getLatestVerificationTokenFromOutbox`,
`getLatestPasswordResetTokenFromOutbox`,
`getLatestLoginRecoveryCodeFromOutbox` (they read the token/code sent by email
directly from the `outbox` table, without depending on a real send — see
`web-back`'s `MAILER_ADAPTER` in the test environment), `disconnectPrisma()`
(clean shutdown at the end of the suite, called by `global-teardown.ts`).

#### `helpers/encryption.ts`

`isEncryptionEnabled()`, `encrypt`/`decrypt`, `decryptEmail`, `emailHash`, `storedEmail`,
`emailHash` (to look up a user by email in DB through the blind index),
`hashPassword` — mirror of `@od-project/encryption` to verify the data
stored in the database.

#### `helpers/csrf.ts`

`getCsrfToken(page)`, `initializeCsrf(page)` — for the tests that call
the API directly (outside the front-end form) and must set the
`x-csrf-token` header.

#### `helpers/auth.ts` and `helpers/totp.ts` — second factor

`loginAdminUi`, `loginViaApiWithTwoFactor` and `enterTwoFactorCode` pass the
second factor according to the account's method (`secondFactorCode`): code read
from the outbox for the email method, computed TOTP code for an administrator using
TOTP. `helpers/totp.ts` reproduces the back's RFC 6238 algorithm with
`node:crypto` (importing `nest-two-factor` would pull NestJS); `freshTotpCode`
picks a step never used before (the back refuses a replayed code), waiting for the
next step if needed. In `helpers/db.ts`: `createTestAdmin` creates by default an
admin whose authenticator app is already enrolled (required to reach the
administration); `totp: false` gives an admin who still has to enroll it (email
code, then `/totp-setup`), `superAdmin: true` a super admin (the only one who
creates, unblocks, revokes an admin or resets their TOTP). `enableTotpForAdmin(email)`
switches to TOTP an admin created with `totp: false`, `getTotpState`,
`getTwoFactorMethod`, `nextTotpCode`.

### Good practices

- **Isolation**: `cleanDatabase()` in `beforeEach`/`afterEach`.
- **1 worker, sequential** (`playwright.config.ts`): all the tests
  share the same dev database (`mydb`), parallelism would cause collisions.
  See "Database: shared with dev" above for the rationale.
- **Explicit waits**: always `await expect(...)`, never `expect(...)` alone.
- **DB verification** after a UI action, not only the state visible on screen.

### Debugging

```bash
pnpm test:e2e:web:ui       # interactive UI mode (breakpoints, DOM inspection, step-by-step)
```

Playwright automatically takes screenshots/traces on failure
(`test-results/`, `trace: 'on-first-retry'` in `playwright.config.ts`):

```bash
npx playwright show-trace test-results/.../trace.zip
```

### Troubleshooting

**"Can't reach database"** — port 5432 is not reachable: check
`docker compose ps` and that `docker-compose.yml` does expose 5432 in dev.

**"Cannot find module @prisma/client" / Prisma type errors** — client
not generated or out of sync with the schema:
```bash
cd playwright && npx prisma generate
```

**Tests time out** — check that the stack is running (`docker compose ps`); if
launched outside `pnpm test:e2e:web`, check that `web-front` is in production
build (the E2Es are written for that build, not for the dev server).

**False failures on `login-recovery.spec.ts` / `reset-password.spec.ts` when
rerunning quickly** — the per-email anti-spam rate limiters
(`LoginRecoveryRequestRateLimiter`, `PasswordResetRequestRateLimiter`,
`EmailResendRateLimiter`) are **in-memory in the `web-back` process**, not
reset by `cleanDatabase()`. Rerunning less than 60 s after a previous run
on the same test emails silently throttles the send (identical anti-enumeration
response) → the test finds no new token/code in the outbox. **Fix**:
`docker restart web-back` (resets the in-memory state) before rerunning, or wait 60 s. `pnpm test:e2e:web` does it itself (recreates `web-back`, see `tools/lib/e2e-web.ts`).

**No real email**: `pnpm test:e2e:web` also forces `MAILER_ADAPTER=in-memory` in the recreated `web-back`, then checks the value inside the container and stops if it is not `in-memory` (`tools/lib/mailer-guard.ts`). When running `playwright test` directly, check yourself that `docker exec web-back printenv MAILER_ADAPTER` answers `in-memory`.

**Local database only**: the helpers in `tests/helpers/db.ts` refuse to open a remote database or to run with `NODE_ENV=production` (`tests/helpers/safe-target.ts`): `cleanDatabase()` empties every account between tests.

### CI/CD

**Not integrated into the GitHub Actions CI** — a dedicated pre-production
PostgreSQL database would be needed. Run manually. See [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) (§ CI).

### Resources

- [Playwright Documentation](https://playwright.dev/)
- [Best Practices](https://playwright.dev/docs/best-practices)
