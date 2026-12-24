# Boilerplate Full-Stack — Web + Mobile

> 🇬🇧 [English version below](#english-version)

Monorepo prêt à l'emploi : un **web Next.js** et une **app mobile React Native / Expo**, chacun avec son backend **NestJS + Prisma**, sur une base **PostgreSQL** partagée. Authentification complète (signup avec code email, login, refresh, mot de passe oublié, récupération de connexion), chiffrement des données, journal d'audit.

## Stack

- **Web** : Next.js 16 (App Router), React 19, Tailwind CSS 4, shadcn / base-ui, TanStack Query
- **Mobile** : React Native 0.88, Expo SDK 58, React Navigation, React Native Paper
- **Backends** : NestJS 11, Prisma 7, PostgreSQL 18, Argon2id, JWT (jose)
- **Infra** : Docker Compose, Traefik (TLS local via mkcert), pnpm + Turborepo
- **Tests** : Vitest, Jest (mobile), Playwright (E2E web), Detox (E2E mobile)

```
apps/       web-back · web-front · mobile-back · mobile-front
packages/   shared · db-schema · encryption · nest-* · reencryption
playwright/ · mobile-front-e2e/ · traefik/ · tools/ · scripts/ · docs/
```

## Prérequis

- Docker et Docker Compose (2.24 ou plus)
- Node.js — version de [.nvmrc](.nvmrc) ; pnpm est fourni par corepack (`corepack enable`)
- [mkcert](https://github.com/FiloSottile/mkcert) (certificats TLS locaux)
- Mobile natif uniquement : Xcode 26+ (iOS) ou Android Studio + SDK 36 (Android)

## Démarrage rapide (web)

```bash
git clone https://github.com/OD-Synergie/od-project.git
cd od-project
corepack enable
pnpm install
```

**1. Certificats TLS locaux** (détails et dépannage : [traefik/README.md](traefik/README.md))

```bash
brew install mkcert nss        # macOS (Linux : paquet mkcert)
mkcert -install
mkdir -p traefik/certificates
mkcert -cert-file traefik/certificates/fullchain.pem \
  -key-file traefik/certificates/privkey.pem \
  mondomain.localhost "*.mondomain.localhost"
```

**2. Nom de domaine local**

```bash
echo "127.0.0.1 mondomain.localhost" | sudo tee -a /etc/hosts
```

**3. Configuration du backend**

```bash
cp .env.db.example .env.db
cp apps/web-back/.env.example apps/web-back/.env
```

`.env.db` contient les seuls identifiants de la base, lus par le conteneur Postgres ;
le `DATABASE_URL` de `apps/web-back/.env` reprend les mêmes valeurs (celles des deux
modèles concordent).

Dans `apps/web-back/.env`, remplacer chaque `__REPLACE_…__` par une valeur générée (une valeur **différente** pour chaque variable : `JWT_SECRET`, `COOKIE_SECRET`, `ENCRYPTION_KEY`, `BLIND_INDEX_KEY`) :

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Pour ne pas envoyer de vrais mails en local, mettre `MAILER_ADAPTER=in-memory` (la clé `BREVO_API_KEY` n'est alors pas requise).

**4. Lancer la stack et créer des comptes de test**

```bash
pnpm start       # build des packages, puis db, web-back, web-front, traefik
pnpm db:seed     # 10 users + 10 admins, mot de passe Admin-Password1!
```

Au premier lancement, `pnpm start` construit les images Docker (plusieurs minutes).

Le code du front et des backs est rechargé à chaud dans les conteneurs, y compris
derrière Traefik (https://mondomain.localhost) : le front tourne en `next dev --webpack`
et le polling de fichiers est activé dans `docker-compose.yml`. Détails :
[apps/web-front/README.md](apps/web-front/README.md).

Comptes : `user1@seed.test` … `user10@seed.test`, `admin1@seed.test` … `admin10@seed.test`.
Mot de passe : Admin-Password1!

Les administrateurs ont une application d'authentification obligatoire. `admin1` et `admin2` sont super administrateurs, avec une application déjà activée : `pnpm dev:totp admin1@seed.test` affiche le code qu'elle montrerait. Les autres admins (`admin3`…) se connectent une première fois par code mail, puis doivent activer une application. `pnpm dev:last-code admin3@seed.test` affiche le dernier code envoyé à cette adresse (lu dans l'outbox de la base locale), y compris avec `MAILER_ADAPTER=in-memory`, où rien ne part.

**Explorer l'app tant que le mailer n'est pas configuré** : sans envoi réel de mails, le code de vérification d'un nouveau compte n'arrive pas. Jouer `pnpm db:seed`, puis retrouver en base de données un compte utilisateur déjà vérifié (les comptes ci-dessus) et s'en servir pour se connecter.

## Adresses utiles

| Service | URL |
|---|---|
| Application | https://mondomain.localhost/ |
| API (Swagger) | https://mondomain.localhost/api/docs |
| Dashboard Traefik | http://localhost:8180/dashboard/ |
| Storybook | http://localhost:6006/ (`pnpm storybook`) |

Port déjà utilisé : `pnpm check-ports`. Arrêter la stack : `pnpm stop`.

## Mobile

```bash
cp apps/mobile-back/.env.example apps/mobile-back/.env
pnpm start:mobile                                        # stack web + mobile-back (port 3001)

cp apps/mobile-front/.env.example apps/mobile-front/.env.development
pnpm start:ios        # compile, installe et ouvre l'app, avec Metro (ou : pnpm start:android)
```

| Plateforme | URL du backend mobile |
|---|---|
| Simulateur iOS | `http://localhost:3001` |
| Émulateur Android | `http://10.0.2.2:3001` (ou `adb reverse tcp:3001 tcp:3001`) |
| Appareil physique | `http://<IP-LAN>:3001` |

Dans `apps/mobile-back/.env` : générer un `JWT_SECRET` **distinct** de celui du web-back, mais recopier **à l'identique** `ENCRYPTION_KEY` et `BLIND_INDEX_KEY` du web-back (la base est partagée : un autre `BLIND_INDEX_KEY` rendrait les comptes introuvables). Même réglage `MAILER_ADAPTER` que le web.

Prérequis natifs détaillés (Ruby, variables d'environnement, émulateur) : [apps/mobile-front/README.md](apps/mobile-front/README.md).

## Tests E2E

Les helpers E2E accèdent directement à la base : ils ont besoin des clés de chiffrement du back.

```bash
cp playwright/.env.example playwright/.env               # E2E web
cp mobile-front-e2e/.env.example mobile-front-e2e/.env   # E2E mobile
```

Dans chacun, recopier `ENCRYPTION_KEY` et `BLIND_INDEX_KEY` depuis `apps/web-back/.env` (identiques dans `apps/mobile-back/.env`). Les lanceurs `pnpm test:e2e:*` s'arrêtent avec une consigne si le fichier manque ou n'est pas rempli. Détails : [playwright/README.md](playwright/README.md) et [mobile-front-e2e/README.md](mobile-front-e2e/README.md).

## Commandes

Toutes se lancent depuis la racine (`pnpm <commande>`). La liste complète est dans la section `scripts` de [package.json](package.json).

| Commande | Rôle |
|---|---|
| `start` / `stop` | Démarre / arrête la stack web (db, web-back, web-front, traefik) |
| `start:mobile` / `stop:mobile` | Ajoute / arrête mobile-back, Metro et les simulateurs. `stop:mobile` arrête aussi la base (partagée) |
| `start:ios`, `start:android` | Compile et ouvre l'app mobile sur le simulateur / l'émulateur, avec Metro (`pnpm --filter @od-project/mobile ios`) |
| `start:metro` | Metro seul, quand l'app est déjà installée (`i` ou `a` pour l'ouvrir) |
| `restart:<service>` | Reconstruit et relance un service (`web-back`, `web-front`, `mobile-back`) après un changement de Dockerfile, de `.env` ou de dépendance |
| `rebuild:<service>` | Idem en supprimant aussi les volumes `node_modules` : nécessaire après l'ajout d'un nouveau package workspace |
| `build`, `lint`, `check` | Build, lint et type-check de tous les workspaces (un seul : `pnpm turbo run lint --filter=@od-project/web-back`) |
| `lint:fix` | Lint avec correction automatique (`lint` ne fait que signaler) |
| `format`, `format:check` | Formate le code avec Prettier / vérifie le formatage (contrôlé en CI) |
| `build:packages` | Build des `packages/*` et génération du client Prisma (lancé par `start` et `start:mobile`) |
| `test` | Tests unitaires de tous les workspaces (un seul : `pnpm --filter @od-project/web-back test`) |
| `test:coverage` | Idem avec couverture |
| `test:mutation` | Tests de mutation Stryker, **longs** (un seul : `pnpm --filter @od-project/nest-auth test:mutation`) |
| `test:e2e:web`, `test:e2e:web:ui` | E2E web Playwright (build prod le temps des tests) ; vide les users, relancer `db:seed` |
| `test:e2e:ios[:build]`, `test:e2e:android[:build]` | E2E mobile Detox ; `:build` compile l'app native, à faire une fois puis après un changement natif |
| `test:mailer:real` | Envoie de **vrais mails** via Brevo (manuel) |
| `db:generate` | Génère le client Prisma (schéma unique dans `packages/db-schema`) |
| `db:seed`, `db:seed:reset` | Crée les comptes de test ; `:reset` **vide toute la base de dev** avant |
| `dev:last-code <email>` | Dernier code à 6 chiffres envoyé par mail à cette adresse (double authentification, vérification, récupération), base de dev seulement |
| `dev:totp <email>` | Code courant de l'application d'authentification de ce compte (super admins de seed), base de dev seulement |
| `reencrypt` | Rotation de `ENCRYPTION_KEY` ([packages/reencryption](packages/reencryption/README.md)) |
| `admin:create-super <email> <prénom> <nom>` | Crée un super administrateur (2 au plus) et lui envoie son code d'activation, dans le conteneur web-back ([apps/web-back](apps/web-back/README.md)) |
| `admin:super <email> on\|off` | Donne ou retire le statut de super administrateur à un admin existant (jamais plus de 2, jamais 0) |
| `admin:reset-totp <email>` | Retire l'application d'authentification d'un administrateur qui a perdu son téléphone, quand aucun super administrateur ne peut le faire depuis le panel ([packages/nest-two-factor](packages/nest-two-factor/README.md)) |
| `storybook`, `storybook:build` | Storybook du front web (port 6006) |
| `check-ports` | Ports utilisés par la stack et processus fautif |
| `audit:monthly` | Audit mensuel des dépendances : failles connues, paquets obsolètes ou abandonnés, overrides utiles, à retirer ou hors plage, gestes de correction |
| `health-check <url>` | Sondes de santé d'une instance déployée, puis page d'accueil (code de sortie 1 à la première en échec) |
| `clean` | Supprime les caches et `node_modules` (puis `pnpm install`) |

Les commandes `start`, `start:mobile`, `stop:mobile`, `check-ports`, `audit:monthly`, `health-check` et `test:e2e:*` lancent un outil TypeScript de [tools/](tools/README.md), exécuté directement par Node. [scripts/](scripts/README.md) ne contient que les scripts shell du **serveur de production** (déploiement, rotation des secrets JWT, surveillance), absents du `package.json`.

## Documentation

- [docs/](docs/) : [ARCHITECTURE.md](docs/ARCHITECTURE.md) (vue d'ensemble, divergences web/mobile, infra, tests, CI) et [DEPLOYMENT.md](docs/DEPLOYMENT.md) (déploiement en production).
- Chaque app et chaque package a son propre `README.md` (`apps/*/`, `packages/*/`).
- Outils du dépôt : [tools/README.md](tools/README.md) · Scripts du serveur : [scripts/README.md](scripts/README.md) · Reverse proxy : [traefik/README.md](traefik/README.md) · E2E web : [playwright/README.md](playwright/README.md)
- Rotation de `ENCRYPTION_KEY` : [packages/reencryption/README.md](packages/reencryption/README.md)

## Contribuer et sécurité

- [CONTRIBUTING.md](CONTRIBUTING.md) : mise en place, vérifications avant une PR, conventions.
- [SECURITY.md](SECURITY.md) : signaler une vulnérabilité en privé.

## Licence

[MIT](LICENSE). Le projet est fourni tel quel, sans garantie : avant une mise en production, faites votre propre revue de sécurité et tenez les dépendances à jour.

---

# English version

## Full-Stack Boilerplate — Web + Mobile

A ready-to-use monorepo: a **Next.js web app** and a **React Native / Expo mobile app**, each with its own **NestJS + Prisma** backend, on a shared **PostgreSQL** database. Complete authentication (signup with email code, login, refresh, forgot password, login recovery), data encryption, audit log.

### Stack

- **Web**: Next.js 16 (App Router), React 19, Tailwind CSS 4, shadcn / base-ui, TanStack Query
- **Mobile**: React Native 0.88, Expo SDK 58, React Navigation, React Native Paper
- **Backends**: NestJS 11, Prisma 7, PostgreSQL 18, Argon2id, JWT (jose)
- **Infra**: Docker Compose, Traefik (local TLS via mkcert), pnpm + Turborepo
- **Tests**: Vitest, Jest (mobile), Playwright (web E2E), Detox (mobile E2E)

```
apps/       web-back · web-front · mobile-back · mobile-front
packages/   shared · db-schema · encryption · nest-* · reencryption
playwright/ · mobile-front-e2e/ · traefik/ · tools/ · scripts/ · docs/
```

### Prerequisites

- Docker and Docker Compose (2.24 or later)
- Node.js — version from [.nvmrc](.nvmrc); pnpm is provided by corepack (`corepack enable`)
- [mkcert](https://github.com/FiloSottile/mkcert) (local TLS certificates)
- Native mobile only: Xcode 26+ (iOS) or Android Studio + SDK 36 (Android)

### Quick start (web)

```bash
git clone https://github.com/OD-Synergie/od-project.git
cd od-project
corepack enable
pnpm install
```

**1. Local TLS certificates** (details and troubleshooting: [traefik/README.md](traefik/README.md))

```bash
brew install mkcert nss        # macOS (Linux: mkcert package)
mkcert -install
mkdir -p traefik/certificates
mkcert -cert-file traefik/certificates/fullchain.pem \
  -key-file traefik/certificates/privkey.pem \
  mondomain.localhost "*.mondomain.localhost"
```

**2. Local domain name**

```bash
echo "127.0.0.1 mondomain.localhost" | sudo tee -a /etc/hosts
```

**3. Backend configuration**

```bash
cp .env.db.example .env.db
cp apps/web-back/.env.example apps/web-back/.env
```

`.env.db` holds only the database credentials, read by the Postgres container; the
`DATABASE_URL` in `apps/web-back/.env` uses the same values (both templates match).

In `apps/web-back/.env`, replace every `__REPLACE_…__` with a generated value (a **different** value for each variable: `JWT_SECRET`, `COOKIE_SECRET`, `ENCRYPTION_KEY`, `BLIND_INDEX_KEY`):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

To avoid sending real emails locally, set `MAILER_ADAPTER=in-memory` (`BREVO_API_KEY` is then not required).

**4. Start the stack and create test accounts**

```bash
pnpm start       # builds the packages, then db, web-back, web-front, traefik
pnpm db:seed     # 10 users + 10 admins, password Admin-Password1!
```

On the first run, `pnpm start` builds the Docker images (several minutes).

The front end and back end code is hot-reloaded inside the containers, including
behind Traefik (https://mondomain.localhost): the front end runs `next dev --webpack`
and file polling is enabled in `docker-compose.yml`. Details:
[apps/web-front/README.md](apps/web-front/README.md).

Accounts: `user1@seed.test` … `user10@seed.test`, `admin1@seed.test` … `admin10@seed.test`.

Administrators must use an authenticator app. `admin1` and `admin2` are super administrators with an app already enrolled: `pnpm dev:totp admin1@seed.test` prints the code it would show. The other admins (`admin3`…) log in once with an email code, then must enroll an app. `pnpm dev:last-code admin3@seed.test` prints the last code sent to that address (read from the local database outbox), including with `MAILER_ADAPTER=in-memory`, where nothing is sent.

**Exploring the app while the mailer is not configured**: without real email sending, the verification code of a new account never arrives. Run `pnpm db:seed`, then find an already verified user account in the database (the accounts above) and use it to log in.

### Useful addresses

| Service | URL |
|---|---|
| Application | https://mondomain.localhost/ |
| API (Swagger) | https://mondomain.localhost/api/docs |
| Traefik dashboard | http://localhost:8180/dashboard/ |
| Storybook | http://localhost:6006/ (`pnpm storybook`) |

Port already in use: `pnpm check-ports`. Stop the stack: `pnpm stop`.

### Mobile

```bash
cp apps/mobile-back/.env.example apps/mobile-back/.env
pnpm start:mobile                                        # web stack + mobile-back (port 3001)

cp apps/mobile-front/.env.example apps/mobile-front/.env.development
pnpm start:ios        # builds, installs and opens the app, with Metro (or: pnpm start:android)
```

| Platform | Mobile backend URL |
|---|---|
| iOS simulator | `http://localhost:3001` |
| Android emulator | `http://10.0.2.2:3001` (or `adb reverse tcp:3001 tcp:3001`) |
| Physical device | `http://<LAN-IP>:3001` |

In `apps/mobile-back/.env`: generate a `JWT_SECRET` **different** from the web-back one, but copy `ENCRYPTION_KEY` and `BLIND_INDEX_KEY` **exactly** from the web-back (the database is shared: a different `BLIND_INDEX_KEY` would make accounts unfindable). Use the same `MAILER_ADAPTER` setting as the web.

Detailed native prerequisites (Ruby, environment variables, emulator): [apps/mobile-front/README.md](apps/mobile-front/README.md).

### E2E tests

The E2E helpers access the database directly: they need the back's encryption keys.

```bash
cp playwright/.env.example playwright/.env               # web E2E
cp mobile-front-e2e/.env.example mobile-front-e2e/.env   # mobile E2E
```

In each, copy `ENCRYPTION_KEY` and `BLIND_INDEX_KEY` from `apps/web-back/.env` (identical in `apps/mobile-back/.env`). The `pnpm test:e2e:*` launchers stop with an instruction if the file is missing or not filled in. Details: [playwright/README.md](playwright/README.md) and [mobile-front-e2e/README.md](mobile-front-e2e/README.md).

### Commands

All are run from the root (`pnpm <command>`). The full list is in the `scripts` section of [package.json](package.json).

| Command | Purpose |
|---|---|
| `start` / `stop` | Start / stop the web stack (db, web-back, web-front, traefik) |
| `start:mobile` / `stop:mobile` | Add / stop mobile-back, Metro and the simulators. `stop:mobile` also stops the (shared) database |
| `start:ios`, `start:android` | Build and open the mobile app on the simulator / emulator, with Metro (`pnpm --filter @od-project/mobile ios`) |
| `start:metro` | Metro alone, once the app is installed (`i` or `a` to open it) |
| `restart:<service>` | Rebuild and restart a service (`web-back`, `web-front`, `mobile-back`) after a Dockerfile, `.env` or dependency change |
| `rebuild:<service>` | Same, but also removes the `node_modules` volumes: required after adding a new workspace package |
| `build`, `lint`, `check` | Build, lint and type-check all workspaces (a single one: `pnpm turbo run lint --filter=@od-project/web-back`) |
| `lint:fix` | Lint with automatic fixes (`lint` only reports) |
| `format`, `format:check` | Format the code with Prettier / check the formatting (enforced in CI) |
| `build:packages` | Build `packages/*` and generate the Prisma client (run by `start` and `start:mobile`) |
| `test` | Unit tests of all workspaces (a single one: `pnpm --filter @od-project/web-back test`) |
| `test:coverage` | Same, with coverage |
| `test:mutation` | Stryker mutation tests, **slow** (a single one: `pnpm --filter @od-project/nest-auth test:mutation`) |
| `test:e2e:web`, `test:e2e:web:ui` | Playwright web E2E (production build for the duration of the tests); empties users, re-run `db:seed` |
| `test:e2e:ios[:build]`, `test:e2e:android[:build]` | Detox mobile E2E; `:build` compiles the native app, run it once and after a native change |
| `test:mailer:real` | Sends **real emails** via Brevo (manual) |
| `db:generate` | Generate the Prisma client (single schema in `packages/db-schema`) |
| `db:seed`, `db:seed:reset` | Create the test accounts; `:reset` **empties the whole dev database** first |
| `dev:last-code <email>` | Last 6-digit code emailed to that address (two-factor, verification, recovery), dev database only |
| `dev:totp <email>` | Current authenticator app code of that account (seed super admins), dev database only |
| `reencrypt` | `ENCRYPTION_KEY` rotation ([packages/reencryption](packages/reencryption/README.md)) |
| `admin:create-super <email> <first> <last>` | Creates a super administrator (at most 2) and sends their activation code, in the web-back container ([apps/web-back](apps/web-back/README.md)) |
| `admin:super <email> on\|off` | Grants or removes the super administrator status of an existing admin (never more than 2, never 0) |
| `admin:reset-totp <email>` | Removes the authenticator app of an administrator who lost their phone, when no super administrator can do it from the panel ([packages/nest-two-factor](packages/nest-two-factor/README.md)) |
| `storybook`, `storybook:build` | Web front Storybook (port 6006) |
| `check-ports` | Ports used by the stack and the offending process |
| `audit:monthly` | Monthly dependency audit: known vulnerabilities, outdated or deprecated packages, overrides still useful, removable or out of range, fixing steps |
| `health-check <url>` | Health probes of a deployed instance, then the home page (exit code 1 on the first failure) |
| `clean` | Remove caches and `node_modules` (then `pnpm install`) |

The commands `start`, `start:mobile`, `stop:mobile`, `check-ports`, `audit:monthly`, `health-check` and `test:e2e:*` run a TypeScript tool from [tools/](tools/README.md), executed directly by Node. [scripts/](scripts/README.md) only holds the shell scripts of the **production server** (deployment, JWT secret rotation, monitoring), which are not in `package.json`.

### Documentation

- [docs/](docs/): [ARCHITECTURE.md](docs/ARCHITECTURE.md) (overview, web/mobile differences, infra, tests, CI) and [DEPLOYMENT.md](docs/DEPLOYMENT.md) (production deployment).
- Every app and package has its own `README.md` (`apps/*/`, `packages/*/`).
- Repository tools: [tools/README.md](tools/README.md) · Server scripts: [scripts/README.md](scripts/README.md) · Reverse proxy: [traefik/README.md](traefik/README.md) · Web E2E: [playwright/README.md](playwright/README.md)
- `ENCRYPTION_KEY` rotation: [packages/reencryption/README.md](packages/reencryption/README.md)

### Contributing and security

- [CONTRIBUTING.md](CONTRIBUTING.md): setup, checks before a PR, conventions.
- [SECURITY.md](SECURITY.md): report a vulnerability privately.

### License

[MIT](LICENSE). The project is provided as is, without warranty: before going to production, do your own security review and keep the dependencies up to date.
