# 📚 Documentation Back-End Mobile (NestJS)

> 🇬🇧 [English version below](#english-version)

> Vue d'ensemble pratique de `apps/mobile-back/`. Pour l'architecture
> transverse du monorepo (packages partagés, séparation web/mobile, DB
> partagée, infra) voir [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) à la racine.
>
> `mobile-back` est un **équivalent mobile de [`web-back`](../web-back/README.md)** :
> mêmes feature modules NestJS, même sécurité mot de passe/chiffrement/rate
> limiting. Ce README se concentre sur ce qui **diffère**.

## Différences avec web-back

| | web-back | mobile-back |
|---|---|---|
| Transport auth | Cookies HttpOnly (`__session`/`__refresh`) | **Bearer** — tokens dans le **body** de login/refresh, header `Authorization: Bearer <token>` |
| CSRF | Double-submit (`csrf-csrf`) | **Aucun** — pas de cookies à protéger |
| CORS | `app.enableCors()` avec `FRONT_URL` | **Aucun** — client natif, pas de navigateur cross-origin |
| Feature `csrf/` | Présente | **Absente** |
| Port host (Docker) | 3000 | **3001** |
| DB | Owner des migrations Prisma | Consomme la **même** DB, `prisma generate` uniquement |
| `FRONT_URL` | Pointe vers lui-même | Pointe vers le **front web** (liens des mails de reset émis par web-back et traités par ce worker ; l'app mobile n'utilise que des codes, sans lien) |

Le reste (feature modules, patterns controller/service/DTO/adapter/port,
Argon2id, chiffrement AES, outbox, rate limiting, blocage/login-recovery par
code) est **identique** à web-back — voir son README pour le détail.

## Architecture

```
apps/mobile-back/src/
├── features/
│   ├── auth/         # signup/login/logout/refresh/verify-email-code/forgot-password/
│   │   │              # reset-password/login-with-code/resend-*
│   │   └── guards/     # AuthGuard (vérifie le Bearer token)
│   └── users/         # controller + DTO locaux (logique dans @od-project/nest-users)
├── shared/audit/      # IP et appareil de la requête, pour le journal
├── lib/               # env.ts (validation des variables d'environnement)
├── prisma/            # PrismaService (@Global)
└── main.ts            # bootstrap : Helmet/CSP, PAS de CORS, ZodValidationPipe, Swagger (hors prod)
```

Comme web-back, `features/users/` (controller/DTO uniquement) délègue la
logique à `@od-project/nest-users`, et consomme aussi `@od-project/nest-auth`
(parcours d'authentification), `@od-project/nest-common` (journal, erreurs, sondes),
`@od-project/nest-email-verification`, `@od-project/nest-mailer`,
`@od-project/nest-outbox`, `@od-project/nest-password-reset`,
`@od-project/nest-login-recovery`, `@od-project/nest-audit` (journal d'audit, source
`mobile`) — **les mêmes packages que web-back**, hors `@od-project/reencryption`
(rotation de clé, uniquement dans l'image web-back), avec
`app.set('trust proxy', 1)` et une limite de payload à 10kb identiques.

## API

Toutes les routes préfixées `/api`. Endpoints identiques à web-back :

```
# auth
POST   /api/auth/signup
POST   /api/auth/login              # renvoie { accessToken, refreshToken } dans le BODY,
                                    # ou { twoFactorRequired, challengeToken } (second facteur)
POST   /api/auth/login/verify-2fa   # { challengeToken, otp } → jetons + trustToken
POST   /api/auth/login/resend-2fa   # { challengeToken }
PATCH  /api/auth/two-factor         # Bearer ; { enabled, password? }
POST   /api/auth/logout
POST   /api/auth/refresh            # refreshToken envoyé dans le BODY
POST   /api/auth/verify-email-code
POST   /api/auth/resend-verification
POST   /api/auth/forgot-password
POST   /api/auth/reset-password
POST   /api/auth/change-password    # Bearer ; { currentPassword, newPassword } → { accessToken, refreshToken }
POST   /api/auth/login-with-code
POST   /api/auth/resend-login-code
GET    /api/auth/me                 # Authorization: Bearer <token>

# users
DELETE /api/users/:id
PATCH  /api/users/me/rgpd-consent

# health
GET    /api/health
GET    /api/health/ready
GET    /api/health/live
```

Swagger sur `/api/docs`, désactivé en production (`!isProd`).

**Mot de passe oublié et récupération de connexion** : codes à 6 chiffres (5 par
compte sur 24 h). Au quota, un lien de réinitialisation part à la place (page web,
il débloque aussi le compte) ; les écrans de code le mentionnent. Anti-énumération
et ses limites : mêmes règles que web-back (cf. son README, « Autres mesures du
code »).

**Second facteur** (`@od-project/nest-two-factor`, mêmes règles que web-back) :
obligatoire pour un ADMIN, au choix d'un USER. Après un code réussi, la réponse
contient un `trustToken` (64 hex) que l'app garde dans le trousseau et renvoie dans le
corps de `POST /api/auth/login` : il dispense du code pendant `TWO_FACTOR_TRUST_HOURS`
(18 h par défaut, `TWO_FACTOR_ADMIN_TRUST_HOURS` = 9 h pour un administrateur). Côté
web, ce même jeton voyage dans un cookie HttpOnly. Un administrateur se connecte
avec le code de son application d'authentification (TOTP, obligatoire) :
`POST /api/auth/login` rend `method: 'TOTP'`, aucun mail ne part, le renvoi répond
`TWO_FACTOR_RESEND_UNAVAILABLE` et 5 échecs consécutifs font passer le compte en
récupération de connexion. L'activation et le remplacement du TOTP n'existent que côté
web : un administrateur qui ne l'a pas encore activé est refusé à la connexion, après
un mot de passe correct (403 `TOTP_ENROLLMENT_REQUIRED`). `/me` expose
`totpEnrollmentRequired` et `isSuperAdmin`.

## Configuration

Copier `.env.example` vers `.env`. Variables obligatoires : `JWT_SECRET` (64
hex chars — **distinct** du `JWT_SECRET` du web-back, rotations
indépendantes), `DATABASE_URL` (même DB que web-back), et en **production** `FRONT_URL`
(origine du front web, base des liens des mails : le démarrage échoue si elle manque, plutôt
que d'envoyer des liens vers l'adresse de dev). Pas de
`COOKIE_SECRET` (Bearer-only). Le reste (
`LOGIN_RECOVERY_THRESHOLD`, `THROTTLE_*`, `MAILER_ADAPTER`/`BREVO_*`,
`ENABLE_DATA_ENCRYPTION`/`ENCRYPTION_KEY`) a les mêmes règles que web-back —
voir [le README web-back](../web-back/README.md#configuration) et les
commentaires de `.env.example`.

⚠️ **`THROTTLE_*` ignorées en production**, mêmes défauts durs forcés dans
`throttleLimit` de `nest-common` (100 global / 5 login-signup / 3 refresh).

## Base de données (Prisma)

Schéma centralisé dans
[`packages/db-schema/prisma/schema.prisma`](../../packages/db-schema/prisma/schema.prisma).
**mobile-back ne lance JAMAIS de migration** — web-back est seul owner
(`docker-entrypoint.sh`). mobile-back fait uniquement :

```bash
pnpm db:generate   # depuis la racine : génère le client Prisma à partir du schéma existant
```

## Développement

```bash
pnpm start:mobile                       # depuis la racine : web stack + mobile-back (profile `mobile`)
docker compose --profile mobile up -d   # équivalent direct
```

`pnpm start` (sans profile, à la racine) ne lance **pas** le mobile-back par
défaut — évite de payer son coût RAM si on ne travaille pas dessus.

```bash
cd apps/mobile-back
pnpm dev            # nest start --watch (charge .env via dotenv)
pnpm start:debug    # idem + debugger sur le port 9229
pnpm lint / pnpm check / pnpm build
```

### Accès dev (client mobile natif)

| Plateforme | URL de base |
|---|---|
| Android emulator | `http://10.0.2.2:3001` |
| iOS simulator | `http://localhost:3001` |
| Device physique sur le Wi-Fi | `http://<IP-LAN-de-cette-machine>:3001` |

Pas de Traefik en dev pour ce service (inutile pour un client natif).

## Tests

```bash
pnpm test              # Vitest (unitaire, mocks Prisma/ports — pas de DB)
pnpm test:coverage
pnpm test:mutation      # Stryker — cf. stryker.config.mjs
```

E2E : pas de suite Playwright dédiée à mobile-back (il est couvert
indirectement via les tests E2E Detox de `mobile-front-e2e/`, qui tapent
dessus en HTTP). Voir [`apps/mobile-front/README.md`](../mobile-front/README.md#tests-e2e-detox).

## Docker

```bash
pnpm restart:mobile-back     # depuis la racine : reconstruit l'image + recrée le conteneur
pnpm rebuild:mobile-back     # idem après suppression du conteneur ET de ses volumes anonymes
docker restart mobile-back
docker logs -f mobile-back
```

⚠️ Nouveau package workspace consommé → `restart:mobile-back` ne suffit pas (volume
anonyme `node_modules` périmé) : utiliser `pnpm rebuild:mobile-back`.

Le service démarre en profile `mobile` (`pnpm start:mobile`) et lance
`pnpm start:docker:debug` : l'inspector Node est ouvert sur `9229` dans le conteneur,
publié sur le port **9230** de la machine (web-back occupe `9229`).

### Le Dockerfile (`apps/mobile-back/Dockerfile`)

Même structure que celui de web-back (voir [son README](../web-back/README.md#le-dockerfile-appsweb-backdockerfile) pour le détail :
contexte de build à la racine, multi-étapes `base` → `dependencies` → `builder` → `production` / `development`,
`dist/` des packages construits dans `dependencies`, client Prisma pris dans `builder`, purge du cache pnpm,
exécution en utilisateur `node`, `EXPOSE 3000`, `CMD node dist/main.js`). Différences propres à mobile-back :

- **Pas de package `reencryption`** : l'outil de rotation de clé n'est embarqué que dans web-back
  (`pnpm reencrypt` lance le CLI dans le conteneur `web-back`).
- **Ne lance jamais de migration** : le `docker-entrypoint.sh` de l'étape `development` attend la base
  puis fait seulement `prisma generate` (web-back est seul propriétaire des migrations). L'image
  `production` n'a pas d'entrypoint.
- Le schéma Prisma est copié dans l'image uniquement pour **générer le client**.
- En production, l'image est exposée par Traefik sur un sous-domaine dédié (`MOBILE_API_DOMAIN`) avec son
  propre secret JWT (`MOBILE_JWT_SECRET`, distinct de celui de web-back) — cf.
  [`docker-compose.prod.yml`](../../docker-compose.prod.yml) et [traefik/README.md](../../traefik/README.md).

Comme web-back : pnpm via corepack (version = `packageManager`), `pnpm install --frozen-lockfile`, arrêt propre
(`app.enableShutdownHooks()`) et sonde de santé sur `127.0.0.1` dans `docker-compose.prod.yml`. Il n'a **pas
d'image de migration** puisqu'il n'exécute jamais de migration : elles passent par l'image `web-back-migrate`
(cf. [le README web-back](../web-back/README.md#migrations-en-production)).

## Ressources

- [apps/web-back/README.md](../web-back/README.md) — détail complet des patterns partagés (feature modules, sécurité, transactions)
- [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)

---

# English version

## 📚 Mobile Back-End Documentation (NestJS)

> Practical overview of `apps/mobile-back/`. For the monorepo's cross-cutting
> architecture (shared packages, web/mobile separation, shared DB,
> infra) see [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) at the root.
>
> `mobile-back` is a **mobile counterpart of [`web-back`](../web-back/README.md)**:
> same NestJS feature modules, same password/encryption/rate-limiting
> security. This README focuses on what **differs**.

### Differences with web-back

| | web-back | mobile-back |
|---|---|---|
| Auth transport | HttpOnly cookies (`__session`/`__refresh`) | **Bearer** — tokens in the **body** of login/refresh, `Authorization: Bearer <token>` header |
| CSRF | Double-submit (`csrf-csrf`) | **None** — no cookies to protect |
| CORS | `app.enableCors()` with `FRONT_URL` | **None** — native client, no cross-origin browser |
| `csrf/` feature | Present | **Absent** |
| Host port (Docker) | 3000 | **3001** |
| DB | Owner of the Prisma migrations | Consumes the **same** DB, `prisma generate` only |
| `FRONT_URL` | Points to itself | Points to the **web front end** (links in web-back's reset emails processed by this worker; the mobile app only uses codes, with no link) |

The rest (feature modules, controller/service/DTO/adapter/port patterns,
Argon2id, AES encryption, outbox, rate limiting, blocking/login-recovery by
code) is **identical** to web-back — see its README for details.

### Architecture

```
apps/mobile-back/src/
├── features/
│   ├── auth/         # signup/login/logout/refresh/verify-email-code/forgot-password/
│   │   │              # reset-password/login-with-code/resend-*
│   │   └── guards/     # AuthGuard (checks the Bearer token)
│   └── users/         # local controller + DTO (logic in @od-project/nest-users)
├── shared/audit/      # IP and device of the request, for the audit log
├── lib/               # env.ts (environment validation)
├── prisma/            # PrismaService (@Global)
└── main.ts            # bootstrap: Helmet/CSP, NO CORS, ZodValidationPipe, Swagger (not in prod)
```

Like web-back, `features/users/` (controller/DTO only) delegates the
logic to `@od-project/nest-users`, and also consumes `@od-project/nest-auth`
(authentication flows), `@od-project/nest-common` (logging, errors, probes),
`@od-project/nest-email-verification`, `@od-project/nest-mailer`,
`@od-project/nest-outbox`, `@od-project/nest-password-reset`,
`@od-project/nest-login-recovery`, `@od-project/nest-audit` (audit log, source
`mobile`) — **the same packages as web-back**, except `@od-project/reencryption`
(key rotation, only in the web-back image), with
`app.set('trust proxy', 1)` and a 10kb payload limit, identical.

### API

All routes prefixed with `/api`. Endpoints identical to web-back:

```
# auth
POST   /api/auth/signup
POST   /api/auth/login              # returns { accessToken, refreshToken } in the BODY,
                                    # or { twoFactorRequired, challengeToken } (second factor)
POST   /api/auth/login/verify-2fa   # { challengeToken, otp } → tokens + trustToken
POST   /api/auth/login/resend-2fa   # { challengeToken }
PATCH  /api/auth/two-factor         # Bearer; { enabled, password? }
POST   /api/auth/logout
POST   /api/auth/refresh            # refreshToken sent in the BODY
POST   /api/auth/verify-email-code
POST   /api/auth/resend-verification
POST   /api/auth/forgot-password
POST   /api/auth/reset-password
POST   /api/auth/change-password    # Bearer ; { currentPassword, newPassword } → { accessToken, refreshToken }
POST   /api/auth/login-with-code
POST   /api/auth/resend-login-code
GET    /api/auth/me                 # Authorization: Bearer <token>

# users
DELETE /api/users/:id
PATCH  /api/users/me/rgpd-consent

# health
GET    /api/health
GET    /api/health/ready
GET    /api/health/live
```

Swagger at `/api/docs`, disabled in production (`!isProd`).

**Forgot password and login recovery**: 6-digit codes (5 per account per 24 h). At the quota, a reset link is sent instead (web page, it also unblocks the account); the code screens mention it. Anti-enumeration and its limits: same rules as web-back (see its README, "Other measures in the code").

**Second factor** (`@od-project/nest-two-factor`, same rules as web-back):
mandatory for an ADMIN, optional for a USER. After a successful code, the response
contains a `trustToken` (64 hex) that the app keeps in the keychain and sends back in
the body of `POST /api/auth/login`: it exempts from the code for
`TWO_FACTOR_TRUST_HOURS` (18 h by default, `TWO_FACTOR_ADMIN_TRUST_HOURS` = 9 h for an
administrator). An administrator logs in with the code of their authenticator app
(TOTP, required): `POST /api/auth/login` returns `method: 'TOTP'`, no email is sent,
resend answers `TWO_FACTOR_RESEND_UNAVAILABLE`, and 5 consecutive failures put the
account into login recovery. Enrolling and replacing the app only exist on the web: an
administrator who has not enrolled yet is refused at login, after a correct password
(403 `TOTP_ENROLLMENT_REQUIRED`). `/me` exposes `totpEnrollmentRequired` and
`isSuperAdmin`. On the web, the same token travels in an
HttpOnly cookie.

### Environment configuration

Copy `.env.example` to `.env`. Required variables: `JWT_SECRET` (64
hex chars — **distinct** from web-back's `JWT_SECRET`, independent
rotations), `DATABASE_URL` (same DB as web-back), and in **production** `FRONT_URL`
(origin of the web front end, base of the email links: startup fails if it is missing, rather
than sending links to the dev address). No
`COOKIE_SECRET` (Bearer-only). The rest (
`LOGIN_RECOVERY_THRESHOLD`, `THROTTLE_*`, `MAILER_ADAPTER`/`BREVO_*`,
`ENABLE_DATA_ENCRYPTION`/`ENCRYPTION_KEY`) follows the same rules as web-back —
see [the web-back README](../web-back/README.md#environment-configuration) and the
comments in `.env.example`.

⚠️ **`THROTTLE_*` ignored in production**, same hard defaults forced in
`throttleLimit` from `nest-common` (100 global / 5 login-signup / 3 refresh).

### Database (Prisma)

Schema centralized in
[`packages/db-schema/prisma/schema.prisma`](../../packages/db-schema/prisma/schema.prisma).
**mobile-back NEVER runs a migration** — web-back is the sole owner
(`docker-entrypoint.sh`). mobile-back only does:

```bash
pnpm db:generate   # from the root: generates the Prisma client from the existing schema
```

### Development

```bash
pnpm start:mobile                       # from the root: web stack + mobile-back (`mobile` profile)
docker compose --profile mobile up -d   # direct equivalent
```

`pnpm start` (without profile, at the root) does **not** start mobile-back by
default — avoids paying its RAM cost when you are not working on it.

```bash
cd apps/mobile-back
pnpm dev            # nest start --watch (loads .env via dotenv)
pnpm start:debug    # same + debugger on port 9229
pnpm lint / pnpm check / pnpm build
```

#### Dev access (native mobile client)

| Platform | Base URL |
|---|---|
| Android emulator | `http://10.0.2.2:3001` |
| iOS simulator | `http://localhost:3001` |
| Physical device on Wi-Fi | `http://<LAN-IP-of-this-machine>:3001` |

No Traefik in dev for this service (useless for a native client).

### Tests

```bash
pnpm test              # Vitest (unit, Prisma/ports mocked — no DB)
pnpm test:coverage
pnpm test:mutation      # Stryker — see stryker.config.mjs
```

E2E: no Playwright suite dedicated to mobile-back (it is covered
indirectly by the Detox E2E tests in `mobile-front-e2e/`, which hit it
over HTTP). See [`apps/mobile-front/README.md`](../mobile-front/README.md#detox-e2e-tests).

### Docker

```bash
pnpm restart:mobile-back     # from the root: rebuilds the image + recreates the container
pnpm rebuild:mobile-back     # same after removing the container AND its anonymous volumes
docker restart mobile-back
docker logs -f mobile-back
```

⚠️ New workspace package consumed → `restart:mobile-back` is not enough (stale anonymous
`node_modules` volume): use `pnpm rebuild:mobile-back`.

The service starts in the `mobile` profile (`pnpm start:mobile`) and runs
`pnpm start:docker:debug`: the Node inspector is open on `9229` inside the container,
published on port **9230** of the machine (web-back occupies `9229`).

#### The mobile-back Dockerfile (`apps/mobile-back/Dockerfile`)

Same structure as web-back's (see [its README](../web-back/README.md#the-web-back-dockerfile-appsweb-backdockerfile) for details:
build context at the root, multi-stage `base` → `dependencies` → `builder` → `production` / `development`,
packages' `dist/` built in `dependencies`, Prisma client taken from `builder`, pnpm cache purge,
running as the `node` user, `EXPOSE 3000`, `CMD node dist/main.js`). Differences specific to mobile-back:

- **No `reencryption` package**: the key rotation tool is only embedded in web-back
  (`pnpm reencrypt` runs the CLI in the `web-back` container).
- **Never runs a migration**: the `docker-entrypoint.sh` of the `development` stage waits for the database
  then only does `prisma generate` (web-back is the sole owner of the migrations). The
  `production` image has no entrypoint.
- The Prisma schema is copied into the image only to **generate the client**.
- In production, the image is exposed by Traefik on a dedicated subdomain (`MOBILE_API_DOMAIN`) with its
  own JWT secret (`MOBILE_JWT_SECRET`, distinct from web-back's) — see
  [`docker-compose.prod.yml`](../../docker-compose.prod.yml) and [traefik/README.md](../../traefik/README.md).

Like web-back: pnpm via corepack (version = `packageManager`), `pnpm install --frozen-lockfile`, graceful shutdown
(`app.enableShutdownHooks()`) and health probe on `127.0.0.1` in `docker-compose.prod.yml`. It has **no
migration image** since it never runs a migration: they go through the `web-back-migrate` image
(see [the web-back README](../web-back/README.md#production-migrations)).

### Resources

- [apps/web-back/README.md](../web-back/README.md) — full detail of the shared patterns (feature modules, security, transactions)
- [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
